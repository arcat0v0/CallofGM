/**
 * 地图场景状态与纯 reducer（不依赖 zustand / Pixi，可单测）。
 *
 * 团内（`SessionSceneDocStore`）与模组编辑器（`ModuleSceneDocStore`）共用这一套 reducer：
 * 前者把状态放进 play store 的 `map-slice`，后者放在实例内部。
 * 所有函数都是不可变更新：没有变化时返回原对象，便于订阅方按引用判断是否需要重算。
 */
import {
	emptySceneDocs,
	MAX_SCENE_DOCS_PER_COMMAND,
	MapConfig,
	type MapPoint,
	MapTempServerPayload,
	SCENE_DOC_COLLECTIONS,
	SceneChangedEvent,
	SceneMapUpdatedEvent,
	type SceneDoc,
	type SceneDocCollection,
	SceneDocsChangedEvent,
	SceneDocsDeletedEvent,
	type SceneDocsSnapshot,
} from "@cogm/shared";

export { MAX_SCENE_DOCS_PER_COMMAND };

export type SceneDocsByCollection = {
	[C in SceneDocCollection]: SceneDoc<C>[];
};

export interface MapSceneInfo {
	/** 团内地图实例 id（`scene-doc:*` 命令与事件以它为准）；模组编辑器为模组场景 id */
	id: string;
	name: string;
	config: MapConfig;
}

export function emptyDocsByCollection(): SceneDocsByCollection {
	return emptySceneDocs();
}

// ---------- 临时通道状态 ----------

export interface TempPeer {
	holderKey: string;
	name: string;
	color: string;
	isGm: boolean;
}

export interface TempCursor extends TempPeer {
	position: MapPoint;
	updatedAt: number;
}

export type PingStyle = "ping" | "alert" | "pull";

export interface TempPing extends TempPeer {
	id: string;
	position: MapPoint;
	style: PingStyle;
	createdAt: number;
}

export interface TempRuler extends TempPeer {
	waypoints: MapPoint[];
	gmOnly: boolean;
	updatedAt: number;
}

export interface TempDragPreview extends TempPeer {
	tokenId: string;
	position: MapPoint;
	updatedAt: number;
}

export interface TempSharedTargets extends TempPeer {
	tokenIds: string[];
	updatedAt: number;
}

export interface SceneTempState {
	cursors: Record<string, TempCursor>;
	pings: TempPing[];
	rulers: Record<string, TempRuler>;
	dragPreviews: Record<string, TempDragPreview>;
	sharedTargets?: Record<string, TempSharedTargets>;
}

export function emptyTempState(): SceneTempState {
	return {
		cursors: {},
		pings: [],
		rulers: {},
		dragPreviews: {},
		sharedTargets: {},
	};
}

/** 临时消息的存活时间（毫秒）：发送方消失（断线、关页）时靠它兜底清理 */
export const MAP_TEMP_TTL_MS = {
	cursor: 5_000,
	ping: 4_000,
	ruler: 15_000,
	dragPreview: 3_000,
	sharedTargets: 30_000,
} as const;

/** 同时保留的 ping 上限 */
export const MAX_TEMP_PINGS = 24;

export interface MapSceneState {
	/** 当前地图场景；舞台场景为 null */
	mapScene: MapSceneInfo | null;
	mapDocs: SceneDocsByCollection;
	mapTemp: SceneTempState;
}

export function emptyMapSceneState(): MapSceneState {
	return {
		mapScene: null,
		mapDocs: emptyDocsByCollection(),
		mapTemp: emptyTempState(),
	};
}

// ---------- 文档集合 ----------

function bySort<T extends { sort: number }>(a: T, b: T): number {
	return a.sort - b.sort;
}

/** 按 id 合并（覆盖或追加），结果按 sort 稳定排序；没有实际变化时返回原数组 */
export function upsertDocs<T extends { id: string; sort: number }>(
	current: readonly T[],
	incoming: readonly T[],
): T[] {
	if (incoming.length === 0) {
		return current as T[];
	}
	const byId = new Map(current.map((doc) => [doc.id, doc]));
	for (const doc of incoming) {
		byId.set(doc.id, doc);
	}
	return [...byId.values()].sort(bySort);
}

export function removeDocs<T extends { id: string }>(
	current: readonly T[],
	ids: readonly string[],
): T[] {
	if (ids.length === 0) {
		return current as T[];
	}
	const gone = new Set(ids);
	if (!current.some((doc) => gone.has(doc.id))) {
		return current as T[];
	}
	return current.filter((doc) => !gone.has(doc.id));
}

function isWireDoc(value: unknown): value is SceneDoc {
	return (
		typeof value === "object" &&
		value !== null &&
		typeof (value as { id?: unknown }).id === "string" &&
		typeof (value as { sort?: unknown }).sort === "number"
	);
}

function wireDocs(value: unknown): SceneDoc[] {
	return Array.isArray(value) ? value.filter(isWireDoc) : [];
}

export function docsFromSnapshot(docs: object): SceneDocsByCollection {
	const record = docs as Record<string, unknown>;
	const result = emptyDocsByCollection();
	for (const collection of SCENE_DOC_COLLECTIONS) {
		(result[collection] as SceneDoc[]) = wireDocs(record[collection]).sort(
			bySort,
		);
	}
	return result;
}

export function setCollection<C extends SceneDocCollection>(
	state: MapSceneState,
	collection: C,
	docs: SceneDoc<C>[],
): MapSceneState {
	if (state.mapDocs[collection] === docs) {
		return state;
	}
	return { ...state, mapDocs: { ...state.mapDocs, [collection]: docs } };
}

export function upsertInState(
	state: MapSceneState,
	collection: SceneDocCollection,
	incoming: readonly SceneDoc[],
): MapSceneState {
	const current = state.mapDocs[collection] as SceneDoc[];
	return setCollection(
		state,
		collection,
		upsertDocs(current, incoming) as never,
	);
}

export function removeFromState(
	state: MapSceneState,
	collection: SceneDocCollection,
	ids: readonly string[],
): MapSceneState {
	const current = state.mapDocs[collection] as SceneDoc[];
	return setCollection(state, collection, removeDocs(current, ids) as never);
}

// ---------- 服务端事件 reducer ----------

/** 从快照 / `scene:changed` 的字段构造地图场景信息；非地图场景返回 null */
export function mapSceneFromWire(input: {
	kind: "stage" | "map";
	sessionSceneId: string | null;
	name: string;
	map: MapConfig | null;
}): MapSceneInfo | null {
	if (input.kind !== "map" || !input.sessionSceneId) {
		return null;
	}
	return {
		id: input.sessionSceneId,
		name: input.name,
		config: input.map ?? MapConfig.parse({}),
	};
}

/** 全量快照（含重连、回滚后的刷新） */
export function stateFromSnapshot(
	previous: MapSceneState,
	currentScene: {
		kind: "stage" | "map";
		sessionSceneId: string | null;
		name: string;
		map: MapConfig | null;
	} | null,
	sceneDocs: SceneDocsSnapshot | null | undefined,
): MapSceneState {
	const mapScene = currentScene ? mapSceneFromWire(currentScene) : null;
	if (!mapScene) {
		return emptyMapSceneState();
	}
	const sameScene = previous.mapScene?.id === mapScene.id;
	return {
		mapScene,
		mapDocs:
			sceneDocs && sceneDocs.sceneId === mapScene.id
				? docsFromSnapshot(sceneDocs.docs)
				: emptyDocsByCollection(),
		// 同一场景的重连快照保留光标等瞬态显示避免闪烁，但清空共享目标防止断线期间遗留陈旧标记；切场景则全部清空
		mapTemp: sameScene
			? Object.keys(previous.mapTemp.sharedTargets ?? {}).length === 0
				? previous.mapTemp
				: { ...previous.mapTemp, sharedTargets: {} }
			: emptyTempState(),
	};
}

/** `scene:changed`：切到地图场景时清空文档（随后的 `scene-doc:snapshot` 补全），切回舞台时清空一切 */
export function applySceneChanged(
	state: MapSceneState,
	payload: unknown,
): MapSceneState {
	const parsed = SceneChangedEvent.safeParse(payload);
	if (!parsed.success) {
		return state;
	}
	const mapScene = mapSceneFromWire(parsed.data);
	if (!mapScene) {
		return state.mapScene === null ? state : emptyMapSceneState();
	}
	return {
		mapScene,
		mapDocs: emptyDocsByCollection(),
		mapTemp: emptyTempState(),
	};
}

/** `scene:map-updated`：团内地图配置（网格、底图）或名称被修改 */
export function applyMapConfigUpdated(
	state: MapSceneState,
	payload: unknown,
): MapSceneState {
	const parsed = SceneMapUpdatedEvent.safeParse(payload);
	if (!parsed.success || state.mapScene?.id !== parsed.data.sceneId) {
		return state;
	}
	return {
		...state,
		mapScene: {
			...state.mapScene,
			name: parsed.data.name,
			config: parsed.data.map,
		},
	};
}

/** `scene-doc:snapshot`：切换场景时下发的全量文档 */
export function applySceneDocSnapshot(
	state: MapSceneState,
	payload: unknown,
): MapSceneState {
	if (typeof payload !== "object" || payload === null) {
		return state;
	}
	const { sceneId, docs } = payload as { sceneId?: unknown; docs?: unknown };
	if (
		typeof sceneId !== "string" ||
		state.mapScene?.id !== sceneId ||
		typeof docs !== "object" ||
		docs === null
	) {
		return state;
	}
	return { ...state, mapDocs: docsFromSnapshot(docs) };
}

/** `scene-doc:created` 与 `scene-doc:updated`：载荷都是完整文档，按 id 覆盖/追加 */
export function applySceneDocsUpserted(
	state: MapSceneState,
	payload: unknown,
): MapSceneState {
	const parsed = SceneDocsChangedEvent.safeParse(payload);
	if (!parsed.success || state.mapScene?.id !== parsed.data.sceneId) {
		return state;
	}
	return upsertInState(
		state,
		parsed.data.collection,
		wireDocs(parsed.data.docs),
	);
}

function pruneSharedTargetTokens(
	sharedTargets: Record<string, TempSharedTargets>,
	removedIds: ReadonlySet<string>,
): Record<string, TempSharedTargets> {
	let changed = false;
	const next: Record<string, TempSharedTargets> = {};
	for (const [key, entry] of Object.entries(sharedTargets)) {
		const kept = entry.tokenIds.filter((id) => !removedIds.has(id));
		if (kept.length === entry.tokenIds.length) {
			next[key] = entry;
			continue;
		}
		changed = true;
		if (kept.length > 0) {
			next[key] = { ...entry, tokenIds: kept };
		}
	}
	return changed ? next : sharedTargets;
}

export function applySceneDocsDeleted(
	state: MapSceneState,
	payload: unknown,
): MapSceneState {
	const parsed = SceneDocsDeletedEvent.safeParse(payload);
	if (!parsed.success || state.mapScene?.id !== parsed.data.sceneId) {
		return state;
	}
	const next = removeFromState(
		state,
		parsed.data.collection,
		parsed.data.ids,
	);
	if (parsed.data.collection !== "tokens" || parsed.data.ids.length === 0) {
		return next;
	}
	const currentShared = next.mapTemp.sharedTargets;
	if (!currentShared) {
		return next;
	}
	const sharedTargets = pruneSharedTargetTokens(
		currentShared,
		new Set(parsed.data.ids),
	);
	return sharedTargets === currentShared
		? next
		: { ...next, mapTemp: { ...next.mapTemp, sharedTargets } };
}

// ---------- 临时通道 reducer ----------

/**
 * 应用服务端转发的 `map:*` 临时消息。`now` 由调用方传入（便于测试），
 * 消息里的场景 id 必须等于当前地图实例，否则丢弃。
 */
export function applyMapTempMessage(
	state: MapSceneState,
	payload: unknown,
	now: number,
): MapSceneState {
	const parsed = MapTempServerPayload.safeParse(payload);
	if (!parsed.success || !state.mapScene) {
		return state;
	}
	const { from, message } = parsed.data;
	if (message.sceneId !== state.mapScene.id) {
		return state;
	}
	const peer: TempPeer = {
		holderKey: from.holderKey,
		name: from.name,
		color: from.color,
		isGm: from.isGm,
	};
	const temp = state.mapTemp;
	switch (message.type) {
		case "map:cursor": {
			if (message.position === null) {
				if (!(peer.holderKey in temp.cursors)) {
					return state;
				}
				const { [peer.holderKey]: _gone, ...cursors } = temp.cursors;
				return { ...state, mapTemp: { ...temp, cursors } };
			}
			return {
				...state,
				mapTemp: {
					...temp,
					cursors: {
						...temp.cursors,
						[peer.holderKey]: {
							...peer,
							position: message.position,
							updatedAt: now,
						},
					},
				},
			};
		}
		case "map:ping": {
			const ping: TempPing = {
				...peer,
				id: `${peer.holderKey}:${now}`,
				position: message.position,
				style: message.style,
				createdAt: now,
			};
			return {
				...state,
				mapTemp: {
					...temp,
					pings: [...temp.pings, ping].slice(-MAX_TEMP_PINGS),
				},
			};
		}
		case "map:ruler": {
			if (message.waypoints.length === 0) {
				if (!(peer.holderKey in temp.rulers)) {
					return state;
				}
				const { [peer.holderKey]: _gone, ...rulers } = temp.rulers;
				return { ...state, mapTemp: { ...temp, rulers } };
			}
			return {
				...state,
				mapTemp: {
					...temp,
					rulers: {
						...temp.rulers,
						[peer.holderKey]: {
							...peer,
							waypoints: message.waypoints,
							gmOnly: message.gmOnly === true,
							updatedAt: now,
						},
					},
				},
			};
		}
		case "map:drag-preview": {
			if (message.position === null) {
				if (!(message.tokenId in temp.dragPreviews)) {
					return state;
				}
				const { [message.tokenId]: _gone, ...dragPreviews } =
					temp.dragPreviews;
				return { ...state, mapTemp: { ...temp, dragPreviews } };
			}
			return {
				...state,
				mapTemp: {
					...temp,
					dragPreviews: {
						...temp.dragPreviews,
						[message.tokenId]: {
							...peer,
							tokenId: message.tokenId,
							position: message.position,
							updatedAt: now,
						},
					},
				},
			};
		}
		case "map:targets": {
			const tokenIds = [...new Set(message.tokenIds)];
			const current = temp.sharedTargets ?? {};
			if (tokenIds.length === 0) {
				if (!(peer.holderKey in current)) {
					return state;
				}
				const { [peer.holderKey]: _gone, ...sharedTargets } = current;
				return { ...state, mapTemp: { ...temp, sharedTargets } };
			}
			return {
				...state,
				mapTemp: {
					...temp,
					sharedTargets: {
						...current,
						[peer.holderKey]: {
							...peer,
							tokenIds,
							updatedAt: now,
						},
					},
				},
			};
		}
	}
}

function pruneRecord<T extends { updatedAt: number }>(
	record: Record<string, T>,
	now: number,
	ttl: number,
): Record<string, T> {
	let changed = false;
	const next: Record<string, T> = {};
	for (const [key, value] of Object.entries(record)) {
		if (now - value.updatedAt > ttl) {
			changed = true;
		} else {
			next[key] = value;
		}
	}
	return changed ? next : record;
}

/** 清理过期的临时状态；没有任何过期项时返回原对象 */
export function pruneTempState(
	temp: SceneTempState,
	now: number,
): SceneTempState {
	const cursors = pruneRecord(temp.cursors, now, MAP_TEMP_TTL_MS.cursor);
	const rulers = pruneRecord(temp.rulers, now, MAP_TEMP_TTL_MS.ruler);
	const dragPreviews = pruneRecord(
		temp.dragPreviews,
		now,
		MAP_TEMP_TTL_MS.dragPreview,
	);
	const sharedTargets = temp.sharedTargets
		? pruneRecord(temp.sharedTargets, now, MAP_TEMP_TTL_MS.sharedTargets)
		: undefined;
	const pings = temp.pings.filter(
		(ping) => now - ping.createdAt <= MAP_TEMP_TTL_MS.ping,
	);
	if (
		cursors === temp.cursors &&
		rulers === temp.rulers &&
		dragPreviews === temp.dragPreviews &&
		sharedTargets === temp.sharedTargets &&
		pings.length === temp.pings.length
	) {
		return temp;
	}
	return {
		cursors,
		rulers,
		dragPreviews,
		...(sharedTargets !== undefined ? { sharedTargets } : {}),
		pings,
	};
}

export function isTempEmpty(temp: SceneTempState): boolean {
	return (
		temp.pings.length === 0 &&
		Object.keys(temp.cursors).length === 0 &&
		Object.keys(temp.rulers).length === 0 &&
		Object.keys(temp.dragPreviews).length === 0 &&
		Object.keys(temp.sharedTargets ?? {}).length === 0
	);
}
