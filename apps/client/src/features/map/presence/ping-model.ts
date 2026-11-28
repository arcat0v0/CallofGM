/**
 * ping 与光标共享的纯逻辑：发送限频、样式选择、动画进度、过期与拉视角判定。
 * 临时状态本身（他人的 ping / 光标及其 TTL 清理）在 `store/map-state.ts`，渲染在 `presence-renderer.ts`。
 */
import { holderColor, type MapPoint } from "@cogm/shared";
import type { PingStyle, TempCursor, TempPing } from "../store/map-state";

/** 与服务端 `MIN_INTERVAL_MS["map:ping"]` 对齐：更快的连点被服务端丢弃，客户端不必发 */
export const PING_MIN_INTERVAL_MS = 400;

/** 一次 ping 动画的总时长（毫秒），早于临时状态的 TTL（4s），之后只是等待被清理 */
export const PING_ANIMATION_MS: Record<PingStyle, number> = {
	ping: 1800,
	alert: 2600,
	pull: 2200,
};

/** 光标超过该时间没有更新就不再显示（略短于 TTL，避免残影） */
export const CURSOR_STALE_MS = 4_000;

/** 同时显示的光标上限 */
export const MAX_VISIBLE_CURSORS = 24;

/** 光标名字最多显示的字符数 */
export const CURSOR_NAME_MAX = 14;

/** 客户端发送 ping 的限频器：最小间隔内的连点只算第一次 */
export class PingLimiter {
	private lastAt = Number.NEGATIVE_INFINITY;

	constructor(private readonly minIntervalMs = PING_MIN_INTERVAL_MS) {}

	tryFire(now: number): boolean {
		if (now - this.lastAt < this.minIntervalMs) {
			return false;
		}
		this.lastAt = now;
		return true;
	}

	reset(): void {
		this.lastAt = Number.NEGATIVE_INFINITY;
	}
}

export interface PingModifiers {
	shiftKey: boolean;
}

/**
 * 触发 ping 时用哪种样式：
 * - 面板里选的样式作为基准（「拉视角」只有 GM 能用，玩家选了也退回普通 ping）；
 * - 按住 Shift：GM 拉视角，玩家发强调 ping。
 */
export function resolvePingStyle(
	selected: PingStyle,
	modifiers: PingModifiers,
	isGm: boolean,
): PingStyle {
	if (modifiers.shiftKey) {
		return isGm ? "pull" : "alert";
	}
	return selected === "pull" && !isGm ? "ping" : selected;
}

/** 本席位在临时通道里的 holderKey（与服务端 ws-handler 的构造一致），用来给自己的 ping 上色 */
export function ownHolderKey(
	viewer: {
		isGm: boolean;
		holderKind: "user" | "anonymous" | null;
		holderId: string | null;
	},
	accountUserId: string | null,
): string | null {
	if (viewer.isGm) {
		return accountUserId ? `gm:${accountUserId}` : null;
	}
	if (!viewer.holderId) {
		return null;
	}
	return viewer.holderKind === "user"
		? `user:${viewer.holderId}`
		: `player:${viewer.holderId}`;
}

/** 自己的 ping 颜色：与别人看到的同源；未知席位退回 `fallback`（调用方传主题色） */
export function ownPingColor(
	key: string | null,
	fallback: string,
): string {
	return key ? holderColor(key) : fallback;
}

/** 动画进度 0..1；已播完（或时钟回拨）返回 null */
export function pingProgress(
	ping: Pick<TempPing, "createdAt" | "style">,
	now: number,
): number | null {
	const elapsed = now - ping.createdAt;
	const duration = PING_ANIMATION_MS[ping.style];
	if (elapsed < 0 || elapsed >= duration) {
		return null;
	}
	return elapsed / duration;
}

/** 仍在播放动画的 ping */
export function activePings(pings: readonly TempPing[], now: number): TempPing[] {
	return pings.filter((ping) => pingProgress(ping, now) !== null);
}

/**
 * 这条 ping 是否要拉动本机视角：必须来自 GM 且样式为 `pull`，每条只拉一次，
 * 且过了动画时长的旧 ping（如重连后重放）不再生效。
 */
export function shouldPull(
	ping: TempPing,
	handled: ReadonlySet<string>,
	now: number,
): boolean {
	return (
		ping.style === "pull" &&
		ping.isGm &&
		!handled.has(ping.id) &&
		pingProgress(ping, now) !== null
	);
}

/** 光标列表：剔除过期项、按名字稳定排序并限制数量 */
export function visibleCursors(
	cursors: Readonly<Record<string, TempCursor>>,
	now: number,
	selfKey: string | null = null,
): TempCursor[] {
	return Object.values(cursors)
		.filter(
			(cursor) =>
				cursor.holderKey !== selfKey && now - cursor.updatedAt <= CURSOR_STALE_MS,
		)
		.sort((a, b) => a.holderKey.localeCompare(b.holderKey))
		.slice(0, MAX_VISIBLE_CURSORS);
}

export function cursorLabel(name: string): string {
	const trimmed = name.trim();
	const chars = [...trimmed];
	return chars.length > CURSOR_NAME_MAX
		? `${chars.slice(0, CURSOR_NAME_MAX - 1).join("")}…`
		: trimmed;
}

/**
 * 光标上报：把指针位置交给临时通道（后者按 10Hz 节流并保证终点不丢）。
 * 这里只做三件事——团设置关闭时一律不发；位置没动（取整后）不重复发；离开画布发一次 `null`。
 */
export class CursorReporter {
	private last: MapPoint | null | undefined;

	constructor(
		private readonly send: (position: MapPoint | null) => void,
		private readonly enabled: () => boolean,
	) {}

	update(position: MapPoint | null): void {
		if (!this.enabled()) {
			// 关闭期间不发；重新打开后第一次移动要补发
			this.last = undefined;
			return;
		}
		if (position === null) {
			if (this.last !== null && this.last !== undefined) {
				this.last = null;
				this.send(null);
			}
			return;
		}
		const rounded = { x: Math.round(position.x), y: Math.round(position.y) };
		if (
			this.last &&
			this.last.x === rounded.x &&
			this.last.y === rounded.y
		) {
			return;
		}
		this.last = rounded;
		this.send(rounded);
	}

	/** 离开地图 / 销毁时通知他人撤掉自己的光标 */
	leave(): void {
		if (this.last) {
			this.last = null;
			this.send(null);
		}
	}
}
