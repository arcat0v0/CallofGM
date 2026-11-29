/**
 * 渲染器与选择工具共享的 token 交互状态：本机正在拖动 / 等待服务端确认的位置覆盖。
 * 覆盖让 token 在拖动中跟手，并在松手后停在落点，直到服务端事件把文档更新到同一位置
 * （或命令失败 / 超时）才放手，避免「弹回原位再跳到新位置」的闪动。
 */
import type { MapPoint } from "@cogm/shared";

export type PositionOverrides = ReadonlyMap<string, MapPoint>;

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

export class TokenInteraction {
	private readonly overrides = new Map<string, MapPoint>();
	private readonly timers = new Map<string, unknown>();
	private readonly listeners = new Set<(ids: readonly string[]) => void>();

	constructor(private readonly clock: OverrideClock = SYSTEM_CLOCK) {}

	get(id: string): MapPoint | undefined {
		return this.overrides.get(id);
	}

	has(id: string): boolean {
		return this.overrides.has(id);
	}

	/** 设置一批覆盖位置（拖动中每次移动调用） */
	set(positions: ReadonlyMap<string, MapPoint>): void {
		for (const [id, position] of positions) {
			this.cancelTimer(id);
			this.overrides.set(id, { x: position.x, y: position.y });
		}
		this.emit([...positions.keys()]);
	}

	/** 立即放手（拖动取消、命令失败） */
	clear(ids: readonly string[]): void {
		const cleared: string[] = [];
		for (const id of ids) {
			this.cancelTimer(id);
			if (this.overrides.delete(id)) {
				cleared.push(id);
			}
		}
		if (cleared.length > 0) {
			this.emit(cleared);
		}
	}

	/** 命令已发出：位置再保持一小段时间等服务端事件到达，超时自动放手 */
	settle(ids: readonly string[], delayMs = OVERRIDE_SETTLE_MS): void {
		for (const id of ids) {
			if (!this.overrides.has(id)) {
				continue;
			}
			this.cancelTimer(id);
			this.timers.set(
				id,
				this.clock.setTimeout(() => {
					this.timers.delete(id);
					this.clear([id]);
				}, delayMs),
			);
		}
	}

	/** 渲染器见到文档已到达覆盖位置时调用 */
	resolveIfReached(id: string, position: MapPoint): boolean {
		const override = this.overrides.get(id);
		if (
			override &&
			Math.abs(override.x - position.x) < 0.5 &&
			Math.abs(override.y - position.y) < 0.5
		) {
			this.clear([id]);
			return true;
		}
		return false;
	}

	/** 订阅覆盖变化（参数为受影响的 token id） */
	subscribe(listener: (ids: readonly string[]) => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	private emit(ids: readonly string[]): void {
		for (const listener of [...this.listeners]) {
			listener(ids);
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
		this.overrides.clear();
		this.listeners.clear();
	}
}
