/**
 * 按需渲染的调度逻辑（纯 TS，不依赖 Pixi，可单测）。
 *
 * 地图画面绝大多数时间是静止的：没有平移 / 缩放、没有动画、没有数据变化。逐帧重绘会白白烧 GPU
 * 与电量，因此引擎只在「有事发生」时渲染，其余时间让 Pixi 的 ticker 停下来（不再请求
 * `requestAnimationFrame`）。判断「有没有事」只用三种信号：
 *
 * - `invalidate()`：脏标记。任何改变了显示对象的事件（数据变化、指针输入、纹理加载完成……）调用，
 *   下一帧渲染一次。
 * - `animateFor(ms)`：在 `now + ms` 之前每帧都渲染。用于有确定时长的过渡（视口惯性的尾巴、淡入淡出）。
 * - `hold()`：持续渲染，直到调用返回的释放函数。用于时长不定的连续动画（视频底图、ping 动画循环）。
 *
 * 任何需要连续帧的渲染器 / 动画都必须经由后两者主动申请，否则画面会在静止判定后冻结。
 *
 * 调度器本身不碰 ticker：`onWake` / `onSleep` 由引擎接到 `ticker.start/stop`，每帧由 ticker
 * 回调调用一次 `frame()`，返回值表示这一帧是否需要渲染。
 */
export interface RenderSchedulerOptions {
	/** 毫秒级单调时钟（`performance.now`）；测试注入假时钟 */
	now: () => number;
	/** 从空闲被唤醒：开始逐帧驱动 */
	onWake: () => void;
	/** 没有任何待办：可以停止逐帧驱动 */
	onSleep: () => void;
}

export class RenderScheduler {
	private readonly options: RenderSchedulerOptions;
	private dirty = false;
	private animatingUntil = Number.NEGATIVE_INFINITY;
	private holds = 0;
	private awake = false;
	private disposed = false;
	private rendered = 0;

	constructor(options: RenderSchedulerOptions) {
		this.options = options;
	}

	/** 是否正在逐帧驱动（唤醒后到进入睡眠前） */
	get isAwake(): boolean {
		return this.awake;
	}

	/** 是否还有待渲染的工作（脏标记、动画窗口或持续申请） */
	get hasWork(): boolean {
		return (
			this.dirty ||
			this.holds > 0 ||
			this.options.now() < this.animatingUntil
		);
	}

	/** 已经渲染的帧数（调试 / 测试用） */
	get renderedFrames(): number {
		return this.rendered;
	}

	/** 画面内容变了：下一帧渲染一次 */
	invalidate(): void {
		if (this.disposed) {
			return;
		}
		this.dirty = true;
		this.wake();
	}

	/** 接下来 `ms` 毫秒内每帧都渲染（取与已有窗口的较晚者） */
	animateFor(ms: number): void {
		if (this.disposed) {
			return;
		}
		const until = this.options.now() + Math.max(0, ms);
		if (until > this.animatingUntil) {
			this.animatingUntil = until;
		}
		this.invalidate();
	}

	/** 申请持续渲染；返回的释放函数幂等 */
	hold(): () => void {
		if (this.disposed) {
			return () => undefined;
		}
		this.holds += 1;
		this.invalidate();
		let released = false;
		return () => {
			if (released) {
				return;
			}
			released = true;
			this.holds -= 1;
			// 释放那一刻的最后一帧也要画出来
			this.invalidate();
		};
	}

	/**
	 * 每帧由 ticker 回调调用：返回这一帧是否需要渲染。没有任何待办时进入睡眠
	 * （调用 `onSleep`），下一次 `invalidate` / `animateFor` / `hold` 会再唤醒。
	 */
	frame(): boolean {
		if (this.disposed) {
			return false;
		}
		// 无论由谁启动的 ticker，进到这里就说明在逐帧驱动
		this.awake = true;
		if (!this.hasWork) {
			this.sleep();
			return false;
		}
		this.dirty = false;
		this.rendered += 1;
		return true;
	}

	dispose(): void {
		this.disposed = true;
		this.awake = false;
		this.dirty = false;
		this.holds = 0;
	}

	private wake(): void {
		if (this.awake) {
			return;
		}
		this.awake = true;
		this.options.onWake();
	}

	private sleep(): void {
		if (!this.awake) {
			return;
		}
		this.awake = false;
		this.options.onSleep();
	}
}
