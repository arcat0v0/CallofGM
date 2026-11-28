/** 极小的强类型事件发射器：引擎 → React 的单向通道，也供引擎内部模块使用。 */
export class TypedEmitter<Events extends object> {
	private readonly listeners = new Map<
		keyof Events,
		Set<(payload: never) => void>
	>();

	/** 每次 `emit` 前调用（引擎据此在任何事件之后安排重绘）；不参与派发 */
	tap: ((event: keyof Events) => void) | null = null;

	on<K extends keyof Events>(
		event: K,
		listener: (payload: Events[K]) => void,
	): () => void {
		let set = this.listeners.get(event);
		if (!set) {
			set = new Set();
			this.listeners.set(event, set);
		}
		set.add(listener as (payload: never) => void);
		return () => this.off(event, listener);
	}

	off<K extends keyof Events>(
		event: K,
		listener: (payload: Events[K]) => void,
	): void {
		this.listeners.get(event)?.delete(listener as (payload: never) => void);
	}

	emit<K extends keyof Events>(event: K, payload: Events[K]): void {
		this.tap?.(event);
		const set = this.listeners.get(event);
		if (!set) {
			return;
		}
		// 复制后遍历：监听器内部取消订阅不影响本轮派发
		for (const listener of [...set]) {
			(listener as (payload: Events[K]) => void)(payload);
		}
	}

	listenerCount(event?: keyof Events): number {
		if (event !== undefined) {
			return this.listeners.get(event)?.size ?? 0;
		}
		let total = 0;
		for (const set of this.listeners.values()) {
			total += set.size;
		}
		return total;
	}

	clear(): void {
		this.listeners.clear();
	}
}

/** 一组需要在销毁时统一回收的清理函数 */
export class DisposableBag {
	private readonly disposers: Array<() => void> = [];
	private disposed = false;

	add(dispose: () => void): void {
		if (this.disposed) {
			dispose();
			return;
		}
		this.disposers.push(dispose);
	}

	get isDisposed(): boolean {
		return this.disposed;
	}

	dispose(): void {
		if (this.disposed) {
			return;
		}
		this.disposed = true;
		// 后注册先回收
		for (const dispose of this.disposers.splice(0).reverse()) {
			try {
				dispose();
			} catch {
				// 清理阶段不让单个失败阻断其余回收
			}
		}
	}
}
