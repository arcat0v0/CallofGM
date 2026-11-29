/**
 * ping 与光标的输入侧（不依赖 Pixi，可单测）：
 * - 触屏 / 手写笔长按空白处（引擎 `long-press`）与桌面 Alt+点击（引擎 `alt-click`）发出 ping，
 *   限频后经临时通道发送，并在本地立即显示自己的 ping（服务端不回显给发送者）；
 * - 指针位置上报为共享光标（团设置关闭时不发）。
 * - 他人 GM 的「拉视角」ping 由渲染器接收后平移本机视图（见 `presence-renderer.ts`）。
 */
import type { MapPoint } from "@cogm/shared";
import type { MapEngineEvents } from "../engine/map-engine";
import type { PingSettings } from "../scene-tools/settings";
import type {
	PingStyle,
	SceneTempState,
	TempPing,
} from "../store/map-state";
import {
	CursorReporter,
	ownPingColor,
	PingLimiter,
	resolvePingStyle,
} from "./ping-model";

/** 本机 ping 的本地回显列表（服务端不回显，所以发送者自己要立即看到） */
export class PingHub {
	private pings: TempPing[] = [];
	private readonly listeners = new Set<() => void>();

	add(ping: TempPing): void {
		this.pings = [...this.pings, ping].slice(-8);
		for (const listener of [...this.listeners]) {
			listener();
		}
	}

	list(): readonly TempPing[] {
		return this.pings;
	}

	/** 清掉已过期的回显 */
	prune(isAlive: (ping: TempPing) => boolean): void {
		const next = this.pings.filter(isAlive);
		if (next.length !== this.pings.length) {
			this.pings = next;
		}
	}

	subscribe(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}
}

export interface PresenceControllerDeps {
	events: {
		on<K extends keyof MapEngineEvents>(
			event: K,
			listener: (payload: MapEngineEvents[K]) => void,
		): () => void;
	};
	/** 没有实时通道（模组编辑器）时为 null：ping 与光标都不可用 */
	temp: {
		sendPing(position: MapPoint, style?: PingStyle): void;
		sendCursor(position: MapPoint | null): void;
		getState(): SceneTempState;
	} | null;
	isGm: () => boolean;
	settings: PingSettings;
	hub: PingHub;
	/** 本席位的 holderKey（用来给自己的 ping 上色）；未知为 null */
	ownHolderKey: () => string | null;
	/** 席位颜色未知时的回退颜色（CSS 颜色值，如 `var(--color-map-selection)`） */
	fallbackColor: string;
	shareCursors: () => boolean;
	now?: () => number;
}

export class PresenceController {
	private readonly limiter = new PingLimiter();
	private readonly reporter: CursorReporter;
	private readonly offs: Array<() => void> = [];

	constructor(private readonly deps: PresenceControllerDeps) {
		this.reporter = new CursorReporter(
			(position) => deps.temp?.sendCursor(position),
			() => deps.temp !== null && deps.shareCursors(),
		);
	}

	start(): void {
		const { events } = this.deps;
		this.offs.push(
			events.on("long-press", ({ world, pointerType }) => {
				// 鼠标按住不动不算 ping（桌面用 Alt+点击）
				if (pointerType !== "mouse") {
					this.fire(world, { shiftKey: false });
				}
			}),
			events.on("alt-click", ({ world, shiftKey }) =>
				this.fire(world, { shiftKey }),
			),
			events.on("pointer", ({ world }) => this.reporter.update(world)),
		);
	}

	private now(): number {
		return (this.deps.now ?? Date.now)();
	}

	/** 发出 ping；返回是否真的发出（被限频 / 无通道时为 false） */
	fire(world: MapPoint, modifiers: { shiftKey: boolean }): boolean {
		const { temp, settings, hub } = this.deps;
		if (!temp) {
			return false;
		}
		const now = this.now();
		if (!this.limiter.tryFire(now)) {
			return false;
		}
		const isGm = this.deps.isGm();
		const style = resolvePingStyle(settings.style, modifiers, isGm);
		temp.sendPing(world, style);
		const key = this.deps.ownHolderKey();
		hub.add({
			holderKey: key ?? "self",
			name: "",
			color: ownPingColor(key, this.deps.fallbackColor),
			isGm,
			id: `local:${now}`,
			position: world,
			style,
			createdAt: now,
		});
		return true;
	}

	dispose(): void {
		this.reporter.leave();
		for (const off of this.offs.splice(0)) {
			off();
		}
	}
}
