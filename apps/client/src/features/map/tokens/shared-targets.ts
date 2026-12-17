/**
 * 可配置的队友目标共享（纯逻辑，不依赖 Pixi / React）：
 * - 默认关闭（`shareOwn = false`），仅 GM 与 PC 席位可开启并同步本机公开目标，关闭时立即发送空列表清空；
 * - 接收侧可通过 `showRemote` 随时显示或隐藏队友目标标记；
 * - 客户端在服务端权威过滤之外，继续按可见图层、当前楼层、手动迷雾、棋子视野与隐藏状态二次过滤；
 * - 绝不修改本机目标集合（`engine.getTargets()`）与规则判定逻辑。
 */
import { MAX_SHARED_TARGETS } from "@cogm/shared";
import type { MapEngine, MapEngineEvents } from "../engine/map-engine";
import { Observable } from "../scene-tools/settings";
import {
	MAP_TEMP_TTL_MS,
	type TempSharedTargets,
} from "../store/map-state";
import type {
	SceneDocPermissions,
	SceneDocStore,
	SceneTempChannel,
} from "../store/scene-doc-store";
import { canUseTargetTool } from "./target-tool";
import type { TokenDoc } from "./token-geometry";
import { visibleTokens } from "./visible-tokens";

/** 开启共享且持有目标时的保活间隔（毫秒），小于接收端 TTL 以便中途加入者或重连后恢复 */
export const SHARED_TARGETS_HEARTBEAT_MS = 15_000;

/** 仅 GM 与 PC 席位允许主动共享目标（OB 不可发送） */
export function canShareTargets(
	permissions: Pick<SceneDocPermissions, "isGm" | "canCreate">,
): boolean {
	return canUseTargetTool(permissions);
}

/** 目标共享的本机配置：共享开关默认关闭；接收方显示开关默认开启并可随时关闭 */
export class SharedTargetSettings extends Observable {
	private sharing = false;
	private showingRemote = true;

	constructor(private readonly readOwnHolderKey: () => string | null = () => null) {
		super();
	}

	ownHolderKey(): string | null {
		return this.readOwnHolderKey();
	}

	get shareOwn(): boolean {
		return this.sharing;
	}

	setShareOwn(enabled: boolean): void {
		if (this.sharing === enabled) {
			return;
		}
		this.sharing = enabled;
		this.changed();
	}

	get showRemote(): boolean {
		return this.showingRemote;
	}

	setShowRemote(enabled: boolean): void {
		if (this.showingRemote === enabled) {
			return;
		}
		this.showingRemote = enabled;
		this.changed();
	}
}

export interface RemoteTargetPeer {
	holderKey: string;
	name: string;
	color: string;
	isGm: boolean;
}

export interface VisibleTokenRemoteTargets {
	tokenId: string;
	token: TokenDoc;
	peers: RemoteTargetPeer[];
}

/**
 * 快速判断临时状态中是否存在至少一条非本机且未过期的共享目标记录，
 * 供渲染器与面板在无人共享时跳过 `visibleTokens` 遍历。
 */
export function hasRemoteSharedTargets(
	sharedTargets: Readonly<Record<string, TempSharedTargets>> | undefined,
	ownHolderKey: string | null,
	now = Date.now(),
): boolean {
	if (!sharedTargets) {
		return false;
	}
	for (const entry of Object.values(sharedTargets)) {
		if (
			(ownHolderKey === null || entry.holderKey !== ownHolderKey) &&
			entry.tokenIds.length > 0 &&
			now - entry.updatedAt <= MAP_TEMP_TTL_MS.sharedTargets
		) {
			return true;
		}
	}
	return false;
}

/**
 * 仅在 `temp.sharedTargets` 引用真正变化时触发回调，
 * 避免他人光标移动、ping、标尺或拖动预览频繁触发共享目标重绘与 React 重渲染。
 */
export function subscribeSharedTargetsTemp(
	temp: Pick<SceneTempChannel, "getState" | "subscribe">,
	onChanged: () => void,
): () => void {
	let lastSharedTargets = temp.getState().sharedTargets;
	return temp.subscribe(() => {
		const nextSharedTargets = temp.getState().sharedTargets;
		if (nextSharedTargets === lastSharedTargets) {
			return;
		}
		lastSharedTargets = nextSharedTargets;
		onChanged();
	});
}

/**
 * 解析当前本机可见的队友目标标记：
 * - 关闭显示（`showRemote === false`）时直接返回空；
 * - 排除自己的 `holderKey` 与过期记录；
 * - 仅保留 `visibleTokenList` 中存在且非隐藏的棋子（已涵盖图层、楼层、迷雾、视野、隐身过滤）。
 */
export function resolveVisibleSharedTargets(input: {
	showRemote: boolean;
	ownHolderKey: string | null;
	sharedTargets: Readonly<Record<string, TempSharedTargets>> | undefined;
	visibleTokenList: readonly TokenDoc[];
	now?: number;
}): VisibleTokenRemoteTargets[] {
	if (!input.showRemote || !input.sharedTargets) {
		return [];
	}
	const now = input.now ?? Date.now();
	const tokenById = new Map<string, TokenDoc>();
	for (const token of input.visibleTokenList) {
		if (!token.hidden) {
			tokenById.set(token.id, token);
		}
	}
	if (tokenById.size === 0) {
		return [];
	}
	const peersByToken = new Map<string, RemoteTargetPeer[]>();
	const entries = Object.values(input.sharedTargets).sort((a, b) =>
		a.holderKey.localeCompare(b.holderKey),
	);
	for (const entry of entries) {
		if (
			(input.ownHolderKey !== null &&
				entry.holderKey === input.ownHolderKey) ||
			now - entry.updatedAt > MAP_TEMP_TTL_MS.sharedTargets
		) {
			continue;
		}
		const peer: RemoteTargetPeer = {
			holderKey: entry.holderKey,
			name: entry.name,
			color: entry.color,
			isGm: entry.isGm,
		};
		const seen = new Set<string>();
		for (const tokenId of entry.tokenIds) {
			if (seen.has(tokenId) || !tokenById.has(tokenId)) {
				continue;
			}
			seen.add(tokenId);
			const list = peersByToken.get(tokenId);
			if (list) {
				list.push(peer);
			} else {
				peersByToken.set(tokenId, [peer]);
			}
		}
	}
	const result: VisibleTokenRemoteTargets[] = [];
	for (const [tokenId, peers] of peersByToken) {
		const token = tokenById.get(tokenId);
		if (token && peers.length > 0) {
			result.push({ tokenId, token, peers });
		}
	}
	return result;
}

/** 汇总当前至少有一个可见共享目标的队友列表（供紧凑状态栏展示） */
export function listVisibleSharedTargetPeers(
	grouped: readonly VisibleTokenRemoteTargets[],
): RemoteTargetPeer[] {
	const seen = new Map<string, RemoteTargetPeer>();
	for (const item of grouped) {
		for (const peer of item.peers) {
			if (!seen.has(peer.holderKey)) {
				seen.set(peer.holderKey, peer);
			}
		}
	}
	return [...seen.values()];
}

export type SharedTargetControllerEngine = Pick<
	MapEngine,
	| "config"
	| "getHiddenLayers"
	| "getVisibleVision"
	| "isTokenConcealed"
	| "canSeeWorld"
	| "getTargets"
> & {
	events: {
		on<K extends keyof MapEngineEvents>(
			event: K,
			listener: (payload: MapEngineEvents[K]) => void,
		): () => void;
	};
};

export type SharedTargetControllerStore = Pick<
	SceneDocStore,
	"kind" | "temp" | "permissions" | "getSceneId" | "getDocs" | "subscribe"
> &
	Partial<Pick<SceneDocStore, "getLevelId">>;

export interface SharedTargetControllerDeps {
	engine: SharedTargetControllerEngine;
	store: SharedTargetControllerStore;
	settings: SharedTargetSettings;
	heartbeatMs?: number;
	setInterval?: (fn: () => void, ms: number) => unknown;
	clearInterval?: (handle: unknown) => void;
}

/**
 * 本机目标共享同步控制器：
 * - 仅在团内实时临时通道（`store.kind === "session" && store.temp !== null`）工作；
 * - 开启时发送过滤后的公开目标，变化时即时同步，定时保活；
 * - 关闭、权限撤回（变为 OB）或销毁时立即发送空数组清空；
 * - 切场时清理本地共享发布标记，防止跨场泄漏。
 */
export class SharedTargetController {
	private readonly offs: Array<() => void> = [];
	private heartbeat: unknown = null;
	private lastSentKey = "";
	private lastSentNonEmpty = false;
	private previousShareOwn = false;

	constructor(private readonly deps: SharedTargetControllerDeps) {}

	start(): void {
		const { engine, store, settings } = this.deps;
		if (store.kind !== "session" || !store.temp) {
			return;
		}
		this.previousShareOwn = settings.shareOwn;
		if (settings.shareOwn && !canShareTargets(store.permissions)) {
			settings.setShareOwn(false);
			this.previousShareOwn = false;
		}

		this.offs.push(
			settings.subscribe(() => this.onSettingsChanged()),
			engine.events.on("targets", () => this.syncIfSharing()),
			engine.events.on("vision", () => this.syncIfSharing()),
			engine.events.on("layers", () => this.syncIfSharing()),
			store.subscribe((change) => {
				if (change.type === "access") {
					if (!canShareTargets(store.permissions)) {
						this.revokeSharing();
					}
					return;
				}
				if (change.type === "reset") {
					this.stopHeartbeat();
					if (change.levelChanged && this.lastSentNonEmpty) {
						this.flushClear();
					} else {
						this.lastSentNonEmpty = false;
						this.lastSentKey = "";
					}
					return;
				}
				if (
					change.type === "docs" &&
					(change.collection === "tokens" ||
						change.collection === "fogReveals")
				) {
					this.syncIfSharing();
				}
			}),
		);

		if (settings.shareOwn && canShareTargets(store.permissions)) {
			this.syncIfSharing(true);
		}
	}

	private outboundIds(): string[] {
		const { engine, store, settings } = this.deps;
		if (
			!settings.shareOwn ||
			!canShareTargets(store.permissions) ||
			!store.temp
		) {
			return [];
		}
		const visible = new Set(
			visibleTokens(engine, store)
				.filter((token) => !token.hidden)
				.map((token) => token.id),
		);
		const ids: string[] = [];
		const seen = new Set<string>();
		for (const id of engine.getTargets()) {
			if (!seen.has(id) && visible.has(id)) {
				seen.add(id);
				ids.push(id);
				if (ids.length >= MAX_SHARED_TARGETS) {
					break;
				}
			}
		}
		return ids;
	}

	private onSettingsChanged(): void {
		const { settings, store } = this.deps;
		const nextShare = settings.shareOwn;
		if (nextShare === this.previousShareOwn) {
			return;
		}
		if (nextShare && !canShareTargets(store.permissions)) {
			this.previousShareOwn = false;
			settings.setShareOwn(false);
			return;
		}
		this.previousShareOwn = nextShare;
		if (nextShare) {
			this.syncIfSharing(true);
		} else {
			this.flushClear();
		}
	}

	private syncIfSharing(force = false): void {
		const { store, settings } = this.deps;
		if (!settings.shareOwn || !canShareTargets(store.permissions)) {
			return;
		}
		const ids = this.outboundIds();
		const key = ids.join(",");
		if (ids.length > 0) {
			if (force || key !== this.lastSentKey) {
				store.temp?.sendTargets?.(ids);
				this.lastSentKey = key;
				this.lastSentNonEmpty = true;
			}
			this.ensureHeartbeat();
			return;
		}
		this.stopHeartbeat();
		if (this.lastSentNonEmpty) {
			this.flushClear();
		}
	}

	private revokeSharing(): void {
		const { settings } = this.deps;
		this.stopHeartbeat();
		if (this.lastSentNonEmpty) {
			this.flushClear();
		}
		this.previousShareOwn = false;
		if (settings.shareOwn) {
			settings.setShareOwn(false);
		}
	}

	private flushClear(): void {
		this.stopHeartbeat();
		this.lastSentNonEmpty = false;
		this.lastSentKey = "";
		if (this.deps.store.getSceneId()) {
			this.deps.store.temp?.sendTargets?.([]);
		}
	}

	private ensureHeartbeat(): void {
		if (this.heartbeat !== null) {
			return;
		}
		const schedule =
			this.deps.setInterval ?? ((fn, ms) => setInterval(fn, ms));
		const interval = this.deps.heartbeatMs ?? SHARED_TARGETS_HEARTBEAT_MS;
		this.heartbeat = schedule(() => {
			const ids = this.outboundIds();
			if (ids.length === 0) {
				this.stopHeartbeat();
				if (this.lastSentNonEmpty) {
					this.flushClear();
				}
				return;
			}
			this.deps.store.temp?.sendTargets?.(ids);
			this.lastSentKey = ids.join(",");
			this.lastSentNonEmpty = true;
		}, interval);
	}

	private stopHeartbeat(): void {
		if (this.heartbeat === null) {
			return;
		}
		const clear =
			this.deps.clearInterval ?? ((handle) => clearInterval(handle as number));
		clear(this.heartbeat);
		this.heartbeat = null;
	}

	dispose(): void {
		const shouldClear = this.lastSentNonEmpty;
		this.stopHeartbeat();
		for (const off of this.offs.splice(0)) {
			off();
		}
		if (shouldClear) {
			this.flushClear();
		}
	}
}
