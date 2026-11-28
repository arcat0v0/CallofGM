/**
 * 标尺广播（纯逻辑，时钟可注入）。
 *
 * 在 `SceneTempChannel.sendRuler`（已按 15Hz 节流，清除立即发送）之上补三件事：
 * - 去重：路径没变就不重复发（指针原地抖动、吸附后落在同一格时不产生流量）；
 * - 保活：接收端对标尺有 15 秒过期兜底（发送方掉线时清理），按住不动超过这个时间的标尺
 *   需要定期重发，否则会在别人屏幕上消失；
 * - 清除只发一次：没发过任何内容时不发清除；公开标尺改成「仅 GM 可见」时先发一次公开清除，
 *   否则玩家屏幕上会留着旧的公开路径直到过期。
 */
import type { MapPoint } from "@cogm/shared";

export interface BroadcastClock {
	setTimeout(fn: () => void, ms: number): unknown;
	clearTimeout(handle: unknown): void;
}

const DEFAULT_CLOCK: BroadcastClock = {
	setTimeout: (fn, ms) => setTimeout(fn, ms),
	clearTimeout: (handle) => clearTimeout(handle as number),
};

/** 重发间隔：远小于接收端的 15 秒过期 */
export const RULER_KEEPALIVE_MS = 5_000;

export type RulerSend = (
	path: readonly MapPoint[],
	options: { gmOnly: boolean },
) => void;

interface Sent {
	path: readonly MapPoint[];
	gmOnly: boolean;
}

function samePath(a: readonly MapPoint[], b: readonly MapPoint[]): boolean {
	return (
		a.length === b.length &&
		a.every((point, index) => {
			const other = b[index] as MapPoint;
			return point.x === other.x && point.y === other.y;
		})
	);
}

export class RulerBroadcaster {
	private last: Sent | null = null;
	private timer: unknown = null;

	constructor(
		private readonly send: RulerSend,
		private readonly clock: BroadcastClock = DEFAULT_CLOCK,
		private readonly keepaliveMs: number = RULER_KEEPALIVE_MS,
	) {}

	/** 发布当前路径；空路径等同于清除 */
	publish(path: readonly MapPoint[], gmOnly: boolean): void {
		if (path.length === 0) {
			this.clear();
			return;
		}
		const previous = this.last;
		if (
			previous &&
			previous.gmOnly === gmOnly &&
			samePath(previous.path, path)
		) {
			return;
		}
		if (previous && !previous.gmOnly && gmOnly) {
			// 公开 → 仅 GM：先让其他人那边的旧路径消失
			this.send([], { gmOnly: false });
		}
		this.transmit({ path: [...path], gmOnly });
	}

	/** 清除：发过内容才会发一次空路径，并停止保活 */
	clear(): void {
		this.stopTimer();
		const previous = this.last;
		this.last = null;
		if (previous) {
			this.send([], { gmOnly: previous.gmOnly });
		}
	}

	dispose(): void {
		this.stopTimer();
		this.last = null;
	}

	private transmit(sent: Sent): void {
		this.last = sent;
		this.send(sent.path, { gmOnly: sent.gmOnly });
		this.stopTimer();
		this.timer = this.clock.setTimeout(() => {
			this.timer = null;
			const again = this.last;
			if (again) {
				this.transmit(again);
			}
		}, this.keepaliveMs);
	}

	private stopTimer(): void {
		if (this.timer !== null) {
			this.clock.clearTimeout(this.timer);
			this.timer = null;
		}
	}
}
