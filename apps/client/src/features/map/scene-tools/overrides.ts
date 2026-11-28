/**
 * 本机正在拖动 / 等待服务端确认的文档覆盖值（贴图的位置尺寸、笔记的位置）。
 * 与 token 的 `TokenInteraction` 同一思路：覆盖让对象在拖动中跟手，并在松手后停在落点，
 * 直到服务端事件把文档更新到同一个值（或命令失败 / 超时）才放手，避免「弹回原位再跳到新位置」。
 */
export interface OverrideClock {
	setTimeout(fn: () => void, ms: number): unknown;
	clearTimeout(handle: unknown): void;
}

const SYSTEM_CLOCK: OverrideClock = {
	setTimeout: (fn, ms) => setTimeout(fn, ms),
	clearTimeout: (handle) => clearTimeout(handle as number),
};

/** 提交后等待服务端事件的最长时间 */
export const OVERRIDE_SETTLE_MS = 2000;

export class LocalOverrides<T> {
	private readonly values = new Map<string, T>();
	private readonly timers = new Map<string, unknown>();
	private readonly listeners = new Set<(id: string) => void>();

	constructor(
		/** 文档值是否已经「到达」覆盖值 */
		private readonly reached: (override: T, doc: T) => boolean,
		private readonly clock: OverrideClock = SYSTEM_CLOCK,
	) {}

	get(id: string): T | undefined {
		return this.values.get(id);
	}

	set(id: string, value: T): void {
		this.cancelTimer(id);
		this.values.set(id, value);
		this.emit(id);
	}

	clear(id: string): void {
		this.cancelTimer(id);
		if (this.values.delete(id)) {
			this.emit(id);
		}
	}

	/** 命令已发出：覆盖再保持一小段时间等服务端事件到达，超时自动放手 */
	settle(id: string, delayMs = OVERRIDE_SETTLE_MS): void {
		if (!this.values.has(id)) {
			return;
		}
		this.cancelTimer(id);
		this.timers.set(
			id,
			this.clock.setTimeout(() => {
				this.timers.delete(id);
				this.clear(id);
			}, delayMs),
		);
	}

	/** 渲染器见到文档更新时调用：已到达覆盖值就放手 */
	resolveIfReached(id: string, doc: T): boolean {
		const override = this.values.get(id);
		if (override !== undefined && this.reached(override, doc)) {
			this.clear(id);
			return true;
		}
		return false;
	}

	subscribe(listener: (id: string) => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	private emit(id: string): void {
		for (const listener of [...this.listeners]) {
			listener(id);
		}
	}

	private cancelTimer(id: string): void {
		const timer = this.timers.get(id);
		if (timer !== undefined) {
			this.clock.clearTimeout(timer);
			this.timers.delete(id);
		}
	}

	dispose(): void {
		for (const timer of this.timers.values()) {
			this.clock.clearTimeout(timer);
		}
		this.timers.clear();
		this.values.clear();
		this.listeners.clear();
	}
}
