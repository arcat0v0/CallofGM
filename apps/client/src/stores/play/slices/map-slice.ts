import {
	FogExplorationResetMessage,
	type SessionSnapshotPayload,
} from "@cogm/shared";
import {
	applyMapConfigUpdated,
	applyMapTempMessage,
	applySceneChanged,
	applySceneDocSnapshot,
	applySceneDocsDeleted,
	applySceneDocsUpserted,
	emptyMapSceneState,
	type MapSceneState,
	pruneTempState,
} from "@/features/map/store/map-state";
import type { PlaySet, PlaySliceCreator, PlayState } from "../types";

/**
 * 地图场景切片：当前地图实例与配置、场景文档、临时通道状态（光标/ping/标尺/拖动预览）。
 * 全部 reducer 在 `features/map/store/map-state.ts`，这里只负责把结果合进 play store。
 */
export type MapSliceData = MapSceneState & {
	/** GM 可以切回已离开的地图，包含没有模组模板的团内地图。 */
	sessionMaps: NonNullable<SessionSnapshotPayload["sessionMaps"]>;
	/** 探索视野缓存的失效通知，每次通知都会更新引用。 */
	fogExplorationReset: FogExplorationResetMessage | null;
};

export type MapSliceActions = {
	/** 清理过期的临时状态（光标、ping、标尺、拖动预览） */
	pruneMapTemp: (now?: number) => void;
};

export type MapSlice = MapSliceData & MapSliceActions;

export const mapDefaults: MapSliceData = {
	...emptyMapSceneState(),
	sessionMaps: [],
	fogExplorationReset: null,
};

export const createMapSlice: PlaySliceCreator<MapSlice> = (set) => ({
	...mapDefaults,
	pruneMapTemp: (now = Date.now()) =>
		set((state) => {
			const mapTemp = pruneTempState(state.mapTemp, now);
			return mapTemp === state.mapTemp ? state : { mapTemp };
		}),
});

/** 只把真正变化的字段写回 store，没有变化返回空补丁 */
function toPatch(
	previous: MapSceneState,
	next: MapSceneState,
): Partial<MapSliceData> {
	if (next === previous) {
		return {};
	}
	return {
		...(next.mapScene !== previous.mapScene ? { mapScene: next.mapScene } : {}),
		...(next.mapDocs !== previous.mapDocs ? { mapDocs: next.mapDocs } : {}),
		...(next.mapTemp !== previous.mapTemp ? { mapTemp: next.mapTemp } : {}),
	};
}

export function reduceMapSceneChanged(
	state: PlayState,
	payload: Record<string, unknown>,
): Partial<MapSliceData> {
	const next = applySceneChanged(state, payload);
	const patch = toPatch(state, next);
	const map = next.mapScene;
	if (
		state.viewer.isGm &&
		map &&
		map !== state.mapScene &&
		typeof payload.sceneId === "string"
	) {
		// sceneId 是模组场景 ID，只有本团创建的地图才与实例 ID 相同。
		const entry = {
			id: map.id,
			name: map.name,
			moduleSceneId: payload.sceneId === map.id ? null : payload.sceneId,
		};
		patch.sessionMaps = state.sessionMaps.some((item) => item.id === map.id)
			? state.sessionMaps.map((item) => (item.id === map.id ? entry : item))
			: [...state.sessionMaps, entry];
	}
	return patch;
}

export function reduceMapConfigUpdated(
	state: PlayState,
	payload: Record<string, unknown>,
): Partial<MapSliceData> {
	const next = applyMapConfigUpdated(state, payload);
	const patch = toPatch(state, next);
	const map = next.mapScene;
	if (state.viewer.isGm && map && state.mapScene?.name !== map.name) {
		patch.sessionMaps = state.sessionMaps.map((item) =>
			item.id === map.id ? { ...item, name: map.name } : item,
		);
	}
	return patch;
}

export function reduceSceneDocSnapshot(
	state: PlayState,
	payload: Record<string, unknown>,
): Partial<MapSliceData> {
	return toPatch(state, applySceneDocSnapshot(state, payload));
}

export function reduceSceneDocsUpserted(
	state: PlayState,
	payload: Record<string, unknown>,
): Partial<MapSliceData> {
	return toPatch(state, applySceneDocsUpserted(state, payload));
}

export function reduceSceneDocsDeleted(
	state: PlayState,
	payload: Record<string, unknown>,
): Partial<MapSliceData> {
	return toPatch(state, applySceneDocsDeleted(state, payload));
}

/** 直发的 `map:*` 临时消息 */
export function applyMapTemp(set: PlaySet, payload: unknown): void {
	set((state) =>
		toPatch(state, applyMapTempMessage(state, payload, Date.now())),
	);
}

export function applyFogExplorationReset(set: PlaySet, payload: unknown): void {
	const parsed = FogExplorationResetMessage.safeParse(payload);
	if (parsed.success) set({ fogExplorationReset: parsed.data });
}

// ---------- 命令回执等待 ----------

type CommandWaiter = {
	resolve: (payload: Record<string, unknown>) => void;
	reject: (error: Error) => void;
	timer: ReturnType<typeof setTimeout>;
};

const commandWaiters = new Map<string, CommandWaiter>();

const COMMAND_TIMEOUT_MS = 15_000;

export class MapCommandError extends Error {
	constructor(
		readonly code: string | null,
		message: string,
	) {
		super(message);
		this.name = "MapCommandError";
	}
}

/** 等待某条命令的回执（`command:accepted` 的 payload），拒绝或超时则 reject */
export function waitForMapCommand(
	commandId: string,
): Promise<Record<string, unknown>> {
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => {
			commandWaiters.delete(commandId);
			reject(new MapCommandError(null, "Command timed out"));
		}, COMMAND_TIMEOUT_MS);
		commandWaiters.set(commandId, { resolve, reject, timer });
	});
}

/** 由命令回执处理器调用；没有人等待时无操作 */
export function settleMapCommand(
	commandId: string,
	outcome:
		| { ok: true; payload: Record<string, unknown> }
		| { ok: false; code: string | null; message: string },
): void {
	const waiter = commandWaiters.get(commandId);
	if (!waiter) {
		return;
	}
	commandWaiters.delete(commandId);
	clearTimeout(waiter.timer);
	if (outcome.ok) {
		waiter.resolve(outcome.payload);
	} else {
		waiter.reject(new MapCommandError(outcome.code, outcome.message));
	}
}

/**
 * 等待所有待回执的地图命令落定（最多 `maxMs`）。
 * 服务端会在某些命令（放置怪物实例等）的回执之前发 `session:refresh`；
 * 客户端收到后会换连接，若此时还有命令在等回执，旧连接上随后到达的回执会丢失而误报超时，
 * 所以换连接前先让回执有机会到达。
 */
export function hasPendingMapCommands(): boolean {
	return commandWaiters.size > 0;
}

export async function waitForMapCommandsIdle(maxMs: number): Promise<void> {
	const deadline = Date.now() + maxMs;
	while (commandWaiters.size > 0 && Date.now() < deadline) {
		await new Promise((resolve) => setTimeout(resolve, 20));
	}
}

/** 断线/重置时拒绝全部待回执命令，避免永久悬挂 */
export function failPendingMapCommands(message: string): void {
	for (const [commandId, waiter] of commandWaiters) {
		clearTimeout(waiter.timer);
		waiter.reject(new MapCommandError(null, message));
		commandWaiters.delete(commandId);
	}
}
