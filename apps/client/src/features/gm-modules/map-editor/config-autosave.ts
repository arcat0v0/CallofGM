/**
 * 地图配置（网格等）的自动保存：编辑时本地先生效，停手片刻后合并成一次保存；
 * 保存串行进行（前一次未完成时后到的修改排在后面），离开页面时 `flush` 立即落盘。
 * 不依赖 React，可单测。
 */
import type { MapConfig } from "@cogm/shared";

export type SaveStatus = "idle" | "dirty" | "saving" | "error";

interface Clock {
	setTimeout(fn: () => void, ms: number): unknown;
	clearTimeout(handle: unknown): void;
}

const SYSTEM_CLOCK: Clock = {
	setTimeout: (fn, ms) => setTimeout(fn, ms),
	clearTimeout: (handle) => clearTimeout(handle as number),
};

export class ConfigAutosaver {
	private pending: MapConfig | null = null;
	private timer: unknown = null;
	private inflight: Promise<void> = Promise.resolve();
	private current: SaveStatus = "idle";
	private readonly listeners = new Set<() => void>();

	constructor(
		private readonly save: (config: MapConfig) => Promise<void>,
		private readonly options: {
			delayMs?: number;
			clock?: Clock;
			onError?: (error: unknown) => void;
		} = {},
	) {}

	get status(): SaveStatus {
		return this.current;
	}

	subscribe = (listener: () => void): (() => void) => {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	};

	private setStatus(status: SaveStatus): void {
		if (this.current !== status) {
			this.current = status;
			for (const listener of [...this.listeners]) {
				listener();
			}
		}
	}

	private get clock(): Clock {
		return this.options.clock ?? SYSTEM_CLOCK;
	}

	/** 登记一份待保存的配置（只保留最后一份），并重新计时 */
	schedule(config: MapConfig): void {
		this.pending = config;
		this.setStatus("dirty");
		if (this.timer !== null) {
			this.clock.clearTimeout(this.timer);
		}
		this.timer = this.clock.setTimeout(() => {
			this.timer = null;
			void this.run();
		}, this.options.delayMs ?? 600);
	}

	/** 立即保存待保存的配置，并等待所有进行中的保存结束 */
	async flush(): Promise<void> {
		if (this.timer !== null) {
			this.clock.clearTimeout(this.timer);
			this.timer = null;
		}
		await this.run();
	}

	/** 丢弃尚未保存的修改（不影响已发出的保存） */
	cancel(): void {
		if (this.timer !== null) {
			this.clock.clearTimeout(this.timer);
			this.timer = null;
		}
		this.pending = null;
		if (this.current === "dirty") {
			this.setStatus("idle");
		}
	}

	private run(): Promise<void> {
		this.inflight = this.inflight.then(async () => {
			const config = this.pending;
			if (!config) {
				return;
			}
			this.pending = null;
			this.setStatus("saving");
			try {
				await this.save(config);
				this.setStatus(this.pending ? "dirty" : "idle");
			} catch (error) {
				this.setStatus(this.pending ? "dirty" : "error");
				this.options.onError?.(error);
			}
		});
		return this.inflight;
	}
}
