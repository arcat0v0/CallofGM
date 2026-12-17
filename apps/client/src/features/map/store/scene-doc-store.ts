/**
 * `SceneDocStore`：MapEngine 与图层渲染器/工具读写地图数据的唯一入口。
 *
 * 两种实现：
 * - `SessionSceneDocStore`（团内）：数据来自 play store 的 `map-slice`，命令走已有的 WS 命令通道，
 *   并带有临时通道（光标 / ping / 标尺 / 拖动预览）。
 * - `ModuleSceneDocStore`（模组编辑器）：走 `/api/v1/gm/scenes/:id/docs` REST，无临时通道。
 *
 * 引擎与渲染器只依赖本接口，不关心数据来自哪里。
 */
import {
	canCreateSceneDoc,
	canDeleteSceneDoc,
	canUpdateSceneDoc,
	type MapConfig,
	type MapPoint,
	playerOwnsToken,
	SCENE_DOC_COLLECTIONS,
	type SceneActor,
	type SceneDoc,
	type SceneDocCollection,
	type SceneLevelId,
	type SceneDocDataMap,
	type SceneDocPolicyContext,
	type TokenMovePath,
	type TokenSpawn,
} from "@cogm/shared";
import {
	type MapSceneState,
	type PingStyle,
	type SceneTempState,
} from "./map-state";

/** 创建文档的输入：数据字段（缺省值由服务端补全）+ 信封字段；id 由服务端生成 */
export type SceneDocCreateInput<C extends SceneDocCollection> = Partial<
	SceneDocDataMap[C]
> & {
	hidden?: boolean;
	sort?: number;
} & (C extends "tokens" ? { spawn?: TokenSpawn } : unknown);

/** 修改文档的补丁：`id` + 要改的字段（token 移动可附带非持久化的 `movePath` 中间路点） */
export type SceneDocPatch<C extends SceneDocCollection> = { id: string } & Partial<
	SceneDocDataMap[C]
> & {
		hidden?: boolean;
		sort?: number;
	} & (C extends "tokens" ? { movePath?: TokenMovePath } : unknown);

export type SceneDocStoreChange =
	/** 场景切换（或进入/离开地图）：重新读取配置与全部集合 */
	| { type: "reset"; levelChanged?: boolean }
	/** 同一场景内的地图配置变化 */
	| { type: "config"; config: MapConfig; previous: MapConfig | null }
	| {
			type: "docs";
			collection: SceneDocCollection;
			added: SceneDoc[];
			updated: SceneDoc[];
			removedIds: string[];
	  }
	/** 权限相关输入变化（席位、认领人物、团设置） */
	| { type: "access" };

/** 当前用户的权限视图：与服务端同源（`@cogm/shared/map/permissions`），仅用于禁用工具，最终裁决在服务端 */
export interface SceneDocPermissions {
	readonly isGm: boolean;
	canCreate(collection: SceneDocCollection): boolean;
	canUpdate<C extends SceneDocCollection>(
		collection: C,
		doc: SceneDoc<C>,
		fields: readonly string[],
	): boolean;
	canDelete<C extends SceneDocCollection>(
		collection: C,
		doc: SceneDoc<C>,
	): boolean;
	/** 玩家是否拥有（可移动）该 token；GM 恒为 true */
	ownsToken(token: SceneDoc<"tokens">): boolean;
}

/** 临时通道：他人的光标、ping、标尺与拖动预览（含过期清理），以及本端的发送入口（已节流） */
export interface SceneTempChannel {
	getState(): SceneTempState;
	/** 临时状态变化（含过期清理） */
	subscribe(listener: () => void): () => void;
	sendCursor(position: MapPoint | null): void;
	sendPing(position: MapPoint, style?: PingStyle): void;
	sendRuler(waypoints: readonly MapPoint[], options?: { gmOnly?: boolean }): void;
	sendDragPreview(
		tokenId: string,
		position: MapPoint | null,
		options?: { gmOnly?: boolean },
	): void;
	/** 主动开启目标共享时同步本机目标；空数组表示关闭并清空 */
	sendTargets?(tokenIds: readonly string[]): void;
}

export interface SceneDocStore {
	readonly kind: "session" | "module";
	/** 文档命令使用的场景实例 id；当前不是地图场景时为 null */
	getSceneId(): string | null;
	getSceneName(): string | null;
	/** 当前地图配置；不是地图场景时为 null */
	getMapConfig(): MapConfig | null;
	getLevelId?(): SceneLevelId;
	setLevelId?(id: SceneLevelId): void;
	followToken?(id: string | undefined): void;
	getRegionsAcrossLevels?(): readonly SceneDoc<"regions">[];
	getDocsAcrossLevels?<C extends SceneDocCollection>(collection: C): readonly SceneDoc<C>[];
	getDocs<C extends SceneDocCollection>(collection: C): readonly SceneDoc<C>[];
	getDoc<C extends SceneDocCollection>(
		collection: C,
		id: string,
	): SceneDoc<C> | undefined;
	subscribe(listener: (change: SceneDocStoreChange) => void): () => void;
	/** 创建文档，返回服务端生成的 id（每批最多 200 个，超出自动分批） */
	create<C extends SceneDocCollection>(
		collection: C,
		docs: readonly SceneDocCreateInput<C>[],
	): Promise<string[]>;
	update<C extends SceneDocCollection>(
		collection: C,
		patches: readonly SceneDocPatch<C>[],
	): Promise<void>;
	remove(collection: SceneDocCollection, ids: readonly string[]): Promise<void>;
	toggleDoor?(wallId: string, action?: "toggle" | "lock" | "unlock"): Promise<void>;
	readonly permissions: SceneDocPermissions;
	/** 无实时通道的实现（模组编辑器）为 null */
	readonly temp: SceneTempChannel | null;
	dispose(): void;
}

// ---------- 权限 ----------

export function createScenePermissions(
	actor: SceneActor,
	policy: SceneDocPolicyContext,
): SceneDocPermissions {
	return {
		isGm: actor.isGm,
		canCreate: (collection) => canCreateSceneDoc(actor, collection, policy),
		canUpdate: (collection, doc, fields) =>
			canUpdateSceneDoc(
				actor,
				collection,
				{
					createdBy: doc.createdBy,
					hidden: doc.hidden,
					data: doc as {
						characterId?: string | null;
						ownerUserIds?: readonly string[];
						locked?: boolean;
					},
				},
				fields,
				policy,
			),
		canDelete: (collection, doc) =>
			canDeleteSceneDoc(
				actor,
				collection,
				{ createdBy: doc.createdBy, hidden: doc.hidden },
				policy,
			),
		ownsToken: (token) => actor.isGm || playerOwnsToken(actor, token),
	};
}

// ---------- 变化检测 ----------

function diffCollection(
	collection: SceneDocCollection,
	before: readonly SceneDoc[],
	after: readonly SceneDoc[],
): SceneDocStoreChange | null {
	if (before === after) {
		return null;
	}
	const previous = new Map(before.map((doc) => [doc.id, doc]));
	const added: SceneDoc[] = [];
	const updated: SceneDoc[] = [];
	const seen = new Set<string>();
	for (const doc of after) {
		seen.add(doc.id);
		const old = previous.get(doc.id);
		if (!old) {
			added.push(doc);
		} else if (old !== doc) {
			updated.push(doc);
		}
	}
	const removedIds = before.filter((doc) => !seen.has(doc.id)).map((doc) => doc.id);
	if (added.length === 0 && updated.length === 0 && removedIds.length === 0) {
		// 仅顺序变化（sort 调整后重排）也算一次更新，渲染器据此刷新叠放顺序
		return before.length === after.length &&
			before.some((doc, index) => doc !== after[index])
			? { type: "docs", collection, added, updated: [...after], removedIds }
			: null;
	}
	return { type: "docs", collection, added, updated, removedIds };
}

/**
 * 比较两个地图场景状态，产出订阅方需要的细粒度变化：
 * 场景 id 变化 → `reset`；配置对象变化 → `config`；各集合逐文档比对 → `docs`。
 */
export function diffSceneState(
	before: Pick<MapSceneState, "mapScene" | "mapDocs">,
	after: Pick<MapSceneState, "mapScene" | "mapDocs">,
): SceneDocStoreChange[] {
	if ((before.mapScene?.id ?? null) !== (after.mapScene?.id ?? null)) {
		return [{ type: "reset" }];
	}
	const changes: SceneDocStoreChange[] = [];
	if (
		before.mapScene &&
		after.mapScene &&
		before.mapScene.config !== after.mapScene.config
	) {
		changes.push({
			type: "config",
			config: after.mapScene.config,
			previous: before.mapScene.config,
		});
	}
	for (const collection of SCENE_DOC_COLLECTIONS) {
		const change = diffCollection(
			collection,
			before.mapDocs[collection],
			after.mapDocs[collection],
		);
		if (change) {
			changes.push(change);
		}
	}
	return changes;
}

// ---------- 小工具 ----------

/** 把数组按固定大小切批（每批不超过服务端单次命令上限） */
export function chunk<T>(items: readonly T[], size: number): T[][] {
	const batches: T[][] = [];
	for (let index = 0; index < items.length; index += size) {
		batches.push(items.slice(index, index + size));
	}
	return batches;
}

/**
 * 带尾随发送的节流：窗口内的多次发送只保留最后一个值，窗口结束后补发，
 * 保证拖动终点不丢；`flush` 立即发送并取消待发（用于「清除」类消息）。
 */
export function createTrailingThrottle<T>(
	intervalMs: number,
	send: (value: T) => void,
	clock: {
		now(): number;
		setTimeout(fn: () => void, ms: number): unknown;
		clearTimeout(handle: unknown): void;
	} = {
		now: () => Date.now(),
		setTimeout: (fn, ms) => setTimeout(fn, ms),
		clearTimeout: (handle) => clearTimeout(handle as number),
	},
): { push(value: T): void; flush(value: T): void; cancel(): void } {
	let lastSentAt = Number.NEGATIVE_INFINITY;
	let pending: { value: T } | null = null;
	let timer: unknown = null;

	const emit = (value: T) => {
		lastSentAt = clock.now();
		send(value);
	};
	const cancel = () => {
		if (timer !== null) {
			clock.clearTimeout(timer);
			timer = null;
		}
		pending = null;
	};

	return {
		push(value) {
			const wait = lastSentAt + intervalMs - clock.now();
			if (wait <= 0 && timer === null) {
				emit(value);
				return;
			}
			pending = { value };
			if (timer === null) {
				timer = clock.setTimeout(
					() => {
						timer = null;
						const next = pending;
						pending = null;
						if (next) {
							emit(next.value);
						}
					},
					Math.max(0, wait),
				);
			}
		},
		flush(value) {
			cancel();
			emit(value);
		},
		cancel,
	};
}
