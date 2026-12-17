import {
	holderColor,
	MAP_CURSOR_HZ,
	MAP_DRAG_PREVIEW_HZ,
	MAP_TARGETS_HZ,
	MapTempClientMessage,
	type MapTempServerPayload,
} from "@cogm/shared";

/** 向团内转发的最小连接视图 */
export interface TempChannelConnection {
	connectionId: string;
	sessionId: string;
	holderKey: string;
	displayName: string;
	isGm: boolean;
	seatRole: "pc" | "ob" | null;
}

export interface TempChannelTransport {
	/** 发给除 exceptConnectionId 外的团内连接；gmOnly 时只发 GM */
	broadcast(
		sessionId: string,
		exceptConnectionId: string,
		message: { type: string; payload: unknown },
		options: { gmOnly: boolean },
	): void;
}

export interface TargetShareAuthorization {
	/** 发送者是否有权在真实团与当前活动地图中共享目标 */
	allowed: boolean;
	/** 经服务端过滤后、属于当前活动地图且非隐藏的合法 tokenIds（去重保序） */
	publicTokenIds: string[];
}

export interface TempChannelSettings {
	shareCursors(sessionId: string): Promise<boolean>;
	/**
	 * 服务端权威校验目标共享：核验真实团、当前活动地图、实时有效席位（归属 GM 或未释放且未被踢的 PC），
	 * 并仅保留当前活动地图中现存且 `hidden === 0` 的 tokenId，杜绝跨场与隐藏 ID 猜测。
	 */
	authorizeSharedTargets?(input: {
		sessionId: string;
		sceneId: string;
		connection: TempChannelConnection;
		tokenIds: readonly string[];
	}): Promise<TargetShareAuthorization>;
}

const MIN_INTERVAL_MS: Record<MapTempClientMessage["type"], number> = {
	"map:cursor": 1000 / MAP_CURSOR_HZ,
	"map:ping": 400,
	"map:ruler": 1000 / MAP_DRAG_PREVIEW_HZ,
	"map:drag-preview": 1000 / MAP_DRAG_PREVIEW_HZ,
	"map:targets": 1000 / MAP_TARGETS_HZ,
};

// 颜色由席位稳定散列得出（实现在 @cogm/shared，客户端同源），让同一玩家在所有客户端颜色一致
export { holderColor };

/**
 * 地图临时通道（光标、ping、标尺、拖动预览）。
 * 不分配 eventId、不进事件日志、不补发，不回显给发送者。
 * 限频在服务端兜底（客户端另有节流），超限的消息直接丢弃。
 */
interface ActiveSharedTargets {
	sessionId: string;
	sceneId: string;
	from: MapTempServerPayload["from"];
}

export class MapTempChannel {
	private lastSent = new Map<string, number>();
	private activeTargets = new Map<string, ActiveSharedTargets>();
	private targetRequestSeq = new Map<string, number>();

	constructor(
		private readonly transport: TempChannelTransport,
		private readonly settings: TempChannelSettings,
		private readonly nowMs: () => number = Date.now,
	) {}

	private clearActiveTargets(connectionId: string): void {
		const active = this.activeTargets.get(connectionId);
		if (!active) {
			return;
		}
		this.activeTargets.delete(connectionId);
		for (const other of this.activeTargets.values()) {
			if (
				other.sessionId === active.sessionId &&
				other.from.holderKey === active.from.holderKey
			) {
				return;
			}
		}
		const payload: MapTempServerPayload = {
			from: active.from,
			message: {
				type: "map:targets",
				sceneId: active.sceneId,
				tokenIds: [],
			},
		};
		this.transport.broadcast(
			active.sessionId,
			connectionId,
			{ type: "map:targets", payload },
			{ gmOnly: false },
		);
	}

	forgetConnection(connectionId: string): void {
		for (const key of this.lastSent.keys()) {
			if (key.startsWith(`${connectionId}:`)) {
				this.lastSent.delete(key);
			}
		}
		this.targetRequestSeq.delete(connectionId);
		this.clearActiveTargets(connectionId);
	}

	async handle(
		connection: TempChannelConnection,
		raw: unknown,
	): Promise<boolean> {
		const parsed = MapTempClientMessage.safeParse(raw);
		if (!parsed.success) {
			return false;
		}
		const message = parsed.data;
		// 「拉视角」会强行移动所有人的画面，只有 GM 可以发
		if (
			!connection.isGm &&
			message.type === "map:ping" &&
			message.style === "pull"
		) {
			return false;
		}
		// OB 只能 ping 与共享光标；标尺与拖动预览属于有权移动 token 的席位
		if (
			!connection.isGm &&
			connection.seatRole !== "pc" &&
			message.type !== "map:ping" &&
			message.type !== "map:cursor"
		) {
			return false;
		}
		const key = `${connection.connectionId}:${message.type}`;
		const now = this.nowMs();
		const last = this.lastSent.get(key) ?? 0;
		const clearing =
			(message.type === "map:ruler" && message.waypoints.length === 0) ||
			(message.type === "map:cursor" && message.position === null) ||
			(message.type === "map:drag-preview" && message.position === null) ||
			(message.type === "map:targets" && message.tokenIds.length === 0);
		if (!clearing && now - last < MIN_INTERVAL_MS[message.type]) {
			return false;
		}
		this.lastSent.set(key, now);
		if (
			message.type === "map:cursor" &&
			!(await this.settings.shareCursors(connection.sessionId))
		) {
			return false;
		}
		const from: MapTempServerPayload["from"] = {
			holderKey: connection.holderKey,
			name: connection.displayName,
			isGm: connection.isGm,
			color: holderColor(connection.holderKey),
		};
		if (message.type === "map:targets") {
			if (!this.settings.authorizeSharedTargets) {
				return false;
			}
			const seq = (this.targetRequestSeq.get(connection.connectionId) ?? 0) + 1;
			this.targetRequestSeq.set(connection.connectionId, seq);
			const auth = await this.settings.authorizeSharedTargets({
				sessionId: connection.sessionId,
				sceneId: message.sceneId,
				connection,
				tokenIds: message.tokenIds,
			});
			// 授权等待期间若收到更新的 map:targets（含关闭清空）或连接已断开，丢弃过时结果，防止幽灵标记复活。
			if (this.targetRequestSeq.get(connection.connectionId) !== seq) {
				return false;
			}
			if (!auth.allowed) {
				this.clearActiveTargets(connection.connectionId);
				return false;
			}
			const publicTokenIds = auth.publicTokenIds;
			const hadActive = this.activeTargets.has(connection.connectionId);
			// 提交了非空目标但全部为隐藏或不存在 ID：若此前无共享记录，静默丢弃避免形成 ID 探测预言机。
			if (
				message.tokenIds.length > 0 &&
				publicTokenIds.length === 0 &&
				!hadActive
			) {
				return false;
			}
			if (publicTokenIds.length > 0) {
				this.activeTargets.set(connection.connectionId, {
					sessionId: connection.sessionId,
					sceneId: message.sceneId,
					from,
				});
			} else {
				this.activeTargets.delete(connection.connectionId);
			}
			const payload: MapTempServerPayload = {
				from,
				message: {
					type: "map:targets",
					sceneId: message.sceneId,
					tokenIds: publicTokenIds,
				},
			};
			this.transport.broadcast(
				connection.sessionId,
				connection.connectionId,
				{ type: "map:targets", payload },
				{ gmOnly: false },
			);
			return true;
		}
		const payload: MapTempServerPayload = {
			from,
			message,
		};
		// GM 自己的隐藏对象拖动/标尺不泄露：GM 客户端把 gmOnly 标记写在消息里
		const gmOnly =
			connection.isGm &&
			(message.type === "map:drag-preview" || message.type === "map:ruler") &&
			message.gmOnly === true;
		this.transport.broadcast(
			connection.sessionId,
			connection.connectionId,
			{ type: message.type, payload },
			{ gmOnly },
		);
		return true;
	}
}
