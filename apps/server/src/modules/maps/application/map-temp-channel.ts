import {
	holderColor,
	MAP_CURSOR_HZ,
	MAP_DRAG_PREVIEW_HZ,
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

export interface TempChannelSettings {
	shareCursors(sessionId: string): Promise<boolean>;
}

const MIN_INTERVAL_MS: Record<MapTempClientMessage["type"], number> = {
	"map:cursor": 1000 / MAP_CURSOR_HZ,
	"map:ping": 400,
	"map:ruler": 1000 / MAP_DRAG_PREVIEW_HZ,
	"map:drag-preview": 1000 / MAP_DRAG_PREVIEW_HZ,
};

// 颜色由席位稳定散列得出（实现在 @cogm/shared，客户端同源），让同一玩家在所有客户端颜色一致
export { holderColor };

/**
 * 地图临时通道（光标、ping、标尺、拖动预览）。
 * 不分配 eventId、不进事件日志、不补发，不回显给发送者。
 * 限频在服务端兜底（客户端另有节流），超限的消息直接丢弃。
 */
export class MapTempChannel {
	private lastSent = new Map<string, number>();

	constructor(
		private readonly transport: TempChannelTransport,
		private readonly settings: TempChannelSettings,
		private readonly nowMs: () => number = Date.now,
	) {}

	forgetConnection(connectionId: string): void {
		for (const key of this.lastSent.keys()) {
			if (key.startsWith(`${connectionId}:`)) {
				this.lastSent.delete(key);
			}
		}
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
			(message.type === "map:drag-preview" && message.position === null);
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
		const payload: MapTempServerPayload = {
			from: {
				holderKey: connection.holderKey,
				name: connection.displayName,
				isGm: connection.isGm,
				color: holderColor(connection.holderKey),
			},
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
