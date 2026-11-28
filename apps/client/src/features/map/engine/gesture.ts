/**
 * 指针手势判定（纯逻辑）：点按与长按。
 *
 * 引擎对每次「主指针按下」登记一个手势：
 * - 按住不动超过 `longPressMs` → 触发一次长按回调（触屏上用于 token 环形菜单与空地 ping）；
 * - 移动超过 `slop` 像素、第二根手指落下或手势被取消 → 不再算点按 / 长按；
 * - 抬起时若既没移动也没触发长按，且按下时间不长 → 点按。
 */
import type { MapPoint } from "@cogm/shared";

export interface PressGestureOptions {
	/** 移动超过该屏幕像素数即视为拖动 */
	slop: number;
	longPressMs: number;
	/** 超过该时长的按压不算点按 */
	tapMaxMs: number;
}

export const DEFAULT_PRESS_OPTIONS: PressGestureOptions = {
	slop: 8,
	longPressMs: 450,
	tapMaxMs: 600,
};

export interface PressScheduler {
	setTimeout(fn: () => void, ms: number): unknown;
	clearTimeout(handle: unknown): void;
}

const DEFAULT_SCHEDULER: PressScheduler = {
	setTimeout: (fn, ms) => setTimeout(fn, ms),
	clearTimeout: (handle) => clearTimeout(handle as number),
};

interface ActivePress {
	pointerId: number;
	start: MapPoint;
	startedAt: number;
	moved: boolean;
	longPressed: boolean;
	timer: unknown;
}

export class PressGesture {
	private active: ActivePress | null = null;

	constructor(
		private readonly options: PressGestureOptions = DEFAULT_PRESS_OPTIONS,
		private readonly scheduler: PressScheduler = DEFAULT_SCHEDULER,
	) {}

	get pointerId(): number | null {
		return this.active?.pointerId ?? null;
	}

	get isLongPressed(): boolean {
		return this.active?.longPressed ?? false;
	}

	/** 登记一次按下；`onLongPress` 在长按时间到且手势仍有效时调用一次 */
	down(
		pointerId: number,
		screen: MapPoint,
		now: number,
		onLongPress: () => void,
	): void {
		this.cancel();
		const press: ActivePress = {
			pointerId,
			start: { x: screen.x, y: screen.y },
			startedAt: now,
			moved: false,
			longPressed: false,
			timer: null,
		};
		press.timer = this.scheduler.setTimeout(() => {
			press.timer = null;
			if (this.active === press && !press.moved) {
				press.longPressed = true;
				onLongPress();
			}
		}, this.options.longPressMs);
		this.active = press;
	}

	move(pointerId: number, screen: MapPoint): void {
		const press = this.active;
		if (!press || press.pointerId !== pointerId || press.moved) {
			return;
		}
		if (
			Math.hypot(screen.x - press.start.x, screen.y - press.start.y) >
			this.options.slop
		) {
			press.moved = true;
			this.clearTimer(press);
		}
	}

	/** 抬起：返回这次按压是否是一次点按；无论如何结束该手势 */
	up(pointerId: number, now: number): "tap" | "none" {
		const press = this.active;
		if (!press || press.pointerId !== pointerId) {
			return "none";
		}
		this.cancel();
		return !press.moved &&
			!press.longPressed &&
			now - press.startedAt <= this.options.tapMaxMs
			? "tap"
			: "none";
	}

	cancel(): void {
		if (this.active) {
			this.clearTimer(this.active);
			this.active = null;
		}
	}

	private clearTimer(press: ActivePress): void {
		if (press.timer !== null) {
			this.scheduler.clearTimeout(press.timer);
			press.timer = null;
		}
	}
}
