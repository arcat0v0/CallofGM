import {
	MAP_CURSOR_HZ,
	MAP_DRAG_PREVIEW_HZ,
	MAP_TARGETS_HZ,
	MAX_SHARED_TARGETS,
	type MapConfig,
	type MapPoint,
	type MapTempClientMessage,
	type SceneActor,
	type SceneDoc,
	type SceneDocCollection,
	type SceneDocPolicyContext,
} from "@cogm/shared";
import {
	MapCommandError,
	waitForMapCommand,
} from "@/stores/play/slices/map-slice";
import { usePlayStore } from "@/stores/play-store";
import type { PlayState } from "@/stores/play/types";
import { sendSessionCommand, sendSessionMapTemp } from "@/lib/session-socket";
import {
	MAX_SCENE_DOCS_PER_COMMAND,
	type PingStyle,
	type SceneTempState,
} from "./map-state";
import {
	chunk,
	createScenePermissions,
	createTrailingThrottle,
	diffSceneState,
	type SceneDocCreateInput,
	type SceneDocPatch,
	type SceneDocPermissions,
	type SceneDocStore,
	type SceneDocStoreChange,
	type SceneTempChannel,
} from "./scene-doc-store";

type PlayStoreApi = Pick<typeof usePlayStore, "getState" | "subscribe">;

/** 与外界的全部副作用，测试时可替换 */
export interface SessionSceneDocStoreDeps {
	sendCommand(type: "door:toggle" | "scene-doc:create" | "scene-doc:update" | "scene-doc:delete", payload: unknown): string | null;
	waitForCommand(commandId: string): Promise<Record<string, unknown>>;
	sendTemp(message: MapTempClientMessage): boolean;
	setInterval(fn: () => void, ms: number): unknown;
	clearInterval(handle: unknown): void;
	now(): number;
}

const defaultDeps: SessionSceneDocStoreDeps = {
	sendCommand: (type, payload) => sendSessionCommand(type, payload),
	waitForCommand: waitForMapCommand,
	sendTemp: sendSessionMapTemp,
	setInterval: (fn, ms) => setInterval(fn, ms),
	clearInterval: (handle) => clearInterval(handle as number),
	now: () => Date.now(),
};

/** 临时状态过期清理的检查间隔 */
const TEMP_PRUNE_INTERVAL_MS = 1_000;

/** 由 play store 的席位与人物认领推出当前用户的场景权限身份 */
export function sceneActorFromPlayState(
	state: Pick<PlayState, "viewer" | "characters">,
): SceneActor {
	const { viewer, characters } = state;
	const claimed = characters.find(
		(character) =>
			character.claim?.holderKind === viewer.holderKind &&
			character.claim?.holderId === viewer.holderId &&
			character.claim?.role === "pc",
	);
	return {
		isGm: viewer.isGm,
		userId: viewer.holderKind === "user" ? viewer.holderId : null,
		seatRole: viewer.seatRole,
		characterId: claimed?.characterId ?? null,
	};
}

export function scenePolicyFromPlayState(
	state: Pick<PlayState, "settings">,
): SceneDocPolicyContext {
	return { allowPlayerDrawings: state.settings.allowPlayerDrawings };
}

function idsFromReply(reply: Record<string, unknown>): string[] {
	return Array.isArray(reply.ids)
		? reply.ids.filter((id): id is string => typeof id === "string")
		: [];
}

/**
 * 团内场景文档存储：读取来自 play store 的 `map-slice`（快照与事件已由 store 的 reducer 处理），
 * 写入走 WS 命令并等待回执；服务端权威，本地状态只随事件变化。
 */
export class SessionSceneDocStore implements SceneDocStore {
	readonly kind = "session" as const;
	readonly temp: SceneTempChannel;
	private readonly listeners = new Set<(change: SceneDocStoreChange) => void>();
	private unsubscribePlay: (() => void) | null = null;

	constructor(
		private readonly play: PlayStoreApi = usePlayStore,
		private readonly deps: SessionSceneDocStoreDeps = defaultDeps,
	) {
		this.temp = new SessionTempChannel(play, deps, () => this.getSceneId());
	}

	getSceneId(): string | null {
		return this.play.getState().mapScene?.id ?? null;
	}

	getSceneName(): string | null {
		return this.play.getState().mapScene?.name ?? null;
	}

	getMapConfig(): MapConfig | null {
		return this.play.getState().mapScene?.config ?? null;
	}

	getDocs<C extends SceneDocCollection>(collection: C): readonly SceneDoc<C>[] {
		return this.play.getState().mapDocs[collection];
	}

	getDoc<C extends SceneDocCollection>(
		collection: C,
		id: string,
	): SceneDoc<C> | undefined {
		return this.getDocs(collection).find((doc) => doc.id === id);
	}

	get permissions(): SceneDocPermissions {
		const state = this.play.getState();
		return createScenePermissions(
			sceneActorFromPlayState(state),
			scenePolicyFromPlayState(state),
		);
	}

	subscribe(listener: (change: SceneDocStoreChange) => void): () => void {
		this.listeners.add(listener);
		this.ensureSubscribed();
		return () => {
			this.listeners.delete(listener);
			if (this.listeners.size === 0) {
				this.unsubscribePlay?.();
				this.unsubscribePlay = null;
			}
		};
	}

	private ensureSubscribed(): void {
		if (this.unsubscribePlay) {
			return;
		}
		this.unsubscribePlay = this.play.subscribe((state, previous) => {
			const changes = diffSceneState(previous, state);
			if (
				state.viewer !== previous.viewer ||
				state.characters !== previous.characters ||
				state.settings !== previous.settings
			) {
				changes.push({ type: "access" });
			}
			for (const change of changes) {
				for (const listener of [...this.listeners]) {
					listener(change);
				}
			}
		});
	}

	private async run(
		type: "scene-doc:create" | "scene-doc:update" | "scene-doc:delete",
		collection: SceneDocCollection,
		docs: readonly unknown[],
	): Promise<Record<string, unknown>> {
		const sceneId = this.getSceneId();
		if (!sceneId) {
			throw new MapCommandError("SCENE_NOT_FOUND", "No active map scene");
		}
		const commandId = this.deps.sendCommand(type, { sceneId, collection, docs });
		if (!commandId) {
			throw new MapCommandError("NOT_CONNECTED", "Not connected to the session");
		}
		return this.deps.waitForCommand(commandId);
	}

	async toggleDoor(wallId: string, action: "toggle" | "lock" | "unlock" = "toggle"): Promise<void> {
		const sceneId = this.getSceneId();
		if (!sceneId) throw new MapCommandError("SCENE_NOT_FOUND", "No active map scene");
		const commandId = this.deps.sendCommand("door:toggle", { sceneId, wallId, action });
		if (!commandId) throw new MapCommandError("NOT_CONNECTED", "Not connected to the session");
		await this.deps.waitForCommand(commandId);
	}

	async create<C extends SceneDocCollection>(
		collection: C,
		docs: readonly SceneDocCreateInput<C>[],
	): Promise<string[]> {
		const ids: string[] = [];
		for (const batch of chunk(docs, MAX_SCENE_DOCS_PER_COMMAND)) {
			ids.push(...idsFromReply(await this.run("scene-doc:create", collection, batch)));
		}
		return ids;
	}

	async update<C extends SceneDocCollection>(
		collection: C,
		patches: readonly SceneDocPatch<C>[],
	): Promise<void> {
		for (const batch of chunk(patches, MAX_SCENE_DOCS_PER_COMMAND)) {
			await this.run("scene-doc:update", collection, batch);
		}
	}

	async remove(
		collection: SceneDocCollection,
		ids: readonly string[],
	): Promise<void> {
		for (const batch of chunk(ids, MAX_SCENE_DOCS_PER_COMMAND)) {
			await this.run(
				"scene-doc:delete",
				collection,
				batch.map((id) => ({ id })),
			);
		}
	}

	dispose(): void {
		this.unsubscribePlay?.();
		this.unsubscribePlay = null;
		this.listeners.clear();
		(this.temp as SessionTempChannel).dispose();
	}
}

/**
 * 团内临时通道：读他人的光标 / ping / 标尺 / 拖动预览（带过期清理），
 * 写本端消息（按服务端同款频率节流，清除类消息立即发送）。
 */
class SessionTempChannel implements SceneTempChannel {
	private readonly listeners = new Set<() => void>();
	private unsubscribePlay: (() => void) | null = null;
	private pruneTimer: unknown = null;
	private readonly cursor;
	private readonly ruler;
	private readonly targets;
	private readonly dragPreviews = new Map<
		string,
		ReturnType<typeof createTrailingThrottle<MapTempClientMessage>>
	>();

	constructor(
		private readonly play: PlayStoreApi,
		private readonly deps: SessionSceneDocStoreDeps,
		private readonly sceneId: () => string | null,
	) {
		const send = (message: MapTempClientMessage) => {
			this.deps.sendTemp(message);
		};
		this.cursor = createTrailingThrottle<MapTempClientMessage>(
			1000 / MAP_CURSOR_HZ,
			send,
		);
		this.ruler = createTrailingThrottle<MapTempClientMessage>(
			1000 / MAP_DRAG_PREVIEW_HZ,
			send,
		);
		this.targets = createTrailingThrottle<MapTempClientMessage>(
			1000 / MAP_TARGETS_HZ,
			send,
		);
	}

	getState(): SceneTempState {
		return this.play.getState().mapTemp;
	}

	subscribe(listener: () => void): () => void {
		this.listeners.add(listener);
		if (!this.unsubscribePlay) {
			this.unsubscribePlay = this.play.subscribe((state, previous) => {
				if (state.mapTemp !== previous.mapTemp) {
					for (const notify of [...this.listeners]) {
						notify();
					}
				}
			});
			this.pruneTimer = this.deps.setInterval(
				() => this.play.getState().pruneMapTemp(this.deps.now()),
				TEMP_PRUNE_INTERVAL_MS,
			);
		}
		return () => {
			this.listeners.delete(listener);
			if (this.listeners.size === 0) {
				this.stopWatching();
			}
		};
	}

	private stopWatching(): void {
		this.unsubscribePlay?.();
		this.unsubscribePlay = null;
		if (this.pruneTimer !== null) {
			this.deps.clearInterval(this.pruneTimer);
			this.pruneTimer = null;
		}
	}

	sendCursor(position: MapPoint | null): void {
		const sceneId = this.sceneId();
		if (!sceneId) {
			return;
		}
		const message: MapTempClientMessage = { type: "map:cursor", sceneId, position };
		if (position === null) {
			this.cursor.flush(message);
		} else {
			this.cursor.push(message);
		}
	}

	sendPing(position: MapPoint, style: PingStyle = "ping"): void {
		const sceneId = this.sceneId();
		if (sceneId) {
			this.deps.sendTemp({ type: "map:ping", sceneId, position, style });
		}
	}

	sendRuler(
		waypoints: readonly MapPoint[],
		options: { gmOnly?: boolean } = {},
	): void {
		const sceneId = this.sceneId();
		if (!sceneId) {
			return;
		}
		const message: MapTempClientMessage = {
			type: "map:ruler",
			sceneId,
			waypoints: [...waypoints],
			...(options.gmOnly ? { gmOnly: true } : {}),
		};
		if (waypoints.length === 0) {
			this.ruler.flush(message);
		} else {
			this.ruler.push(message);
		}
	}

	sendDragPreview(
		tokenId: string,
		position: MapPoint | null,
		options: { gmOnly?: boolean } = {},
	): void {
		const sceneId = this.sceneId();
		if (!sceneId) {
			return;
		}
		const message: MapTempClientMessage = {
			type: "map:drag-preview",
			sceneId,
			tokenId,
			position,
			...(options.gmOnly ? { gmOnly: true } : {}),
		};
		let throttle = this.dragPreviews.get(tokenId);
		if (!throttle) {
			throttle = createTrailingThrottle<MapTempClientMessage>(
				1000 / MAP_DRAG_PREVIEW_HZ,
				(value) => {
					this.deps.sendTemp(value);
				},
			);
			this.dragPreviews.set(tokenId, throttle);
		}
		if (position === null) {
			throttle.flush(message);
			this.dragPreviews.delete(tokenId);
		} else {
			throttle.push(message);
		}
	}

	sendTargets(tokenIds: readonly string[]): void {
		const sceneId = this.sceneId();
		if (!sceneId) {
			return;
		}
		const deduped = [...new Set(tokenIds)].slice(0, MAX_SHARED_TARGETS);
		const message: MapTempClientMessage = {
			type: "map:targets",
			sceneId,
			tokenIds: deduped,
		};
		if (deduped.length === 0) {
			this.targets.flush(message);
		} else {
			this.targets.push(message);
		}
	}

	dispose(): void {
		this.stopWatching();
		this.listeners.clear();
		this.cursor.cancel();
		this.ruler.cancel();
		this.targets.cancel();
		for (const throttle of this.dragPreviews.values()) {
			throttle.cancel();
		}
		this.dragPreviews.clear();
	}
}
