import { describe, expect, test } from "bun:test";
import { defaultMapConfig, type MapConfig } from "@cogm/shared";
import {
	ConfigAutosaver,
	type SaveStatus,
} from "../src/features/gm-modules/map-editor/config-autosave";
import {
	applyAlignment,
	applyPadding,
} from "../src/features/gm-modules/map-editor/settings-model";

/** 手动推进的时钟：`tick()` 触发所有到期定时器 */
function fakeClock() {
	let next = 1;
	const timers = new Map<number, () => void>();
	return {
		clock: {
			setTimeout(fn: () => void) {
				const id = next++;
				timers.set(id, fn);
				return id;
			},
			clearTimeout(handle: unknown) {
				timers.delete(handle as number);
			},
		},
		tick() {
			const due = [...timers.values()];
			timers.clear();
			for (const fn of due) {
				fn();
			}
		},
		pending: () => timers.size,
	};
}

const withSize = (size: number): MapConfig => {
	const base = defaultMapConfig();
	return { ...base, grid: { ...base.grid, size } };
};

describe("editor sidebar edits to the map config", () => {
	test("an alignment result replaces size and offsets and keeps the rest of the grid", () => {
		const config = defaultMapConfig({
			fog: { enabled: true },
			background: { assetId: "bg", kind: "image", width: 2000, height: 1000 },
			initialView: { x: 10, y: 20, scale: 1 },
		});
		const next = applyAlignment(
			{ ...config, grid: { ...config.grid, type: "hex-rows-odd", units: "m", distance: 1.5 } },
			{ size: 72, offsetX: 12.5, offsetY: 30 },
		);
		expect(next).not.toBeNull();
		expect(next?.grid).toMatchObject({
			type: "hex-rows-odd",
			size: 72,
			offsetX: 12.5,
			offsetY: 30,
			units: "m",
			distance: 1.5,
		});
		expect(next?.fog.enabled).toBe(true);
		expect(next?.background?.assetId).toBe("bg");
		expect(next?.initialView).toEqual({ x: 10, y: 20, scale: 1 });
	});

	test("a size the shared schema rejects changes nothing", () => {
		const config = defaultMapConfig();
		expect(applyAlignment(config, { size: 5, offsetX: 0, offsetY: 0 })).toBeNull();
		expect(applyAlignment(config, { size: 2000, offsetX: 0, offsetY: 0 })).toBeNull();
	});

	test("padding stays within 0 to 50%", () => {
		const config = defaultMapConfig({ fog: { enabled: true } });
		expect(applyPadding(config, 0.1)?.padding).toBe(0.1);
		expect(applyPadding(config, 0.1)?.fog.enabled).toBe(true);
		expect(applyPadding(config, 0.9)).toBeNull();
		expect(applyPadding(config, -0.1)).toBeNull();
	});
});

describe("ConfigAutosaver", () => {
	test("coalesces rapid edits into one save of the latest config", async () => {
		const time = fakeClock();
		const saved: number[] = [];
		const saver = new ConfigAutosaver(
			async (config) => {
				saved.push(config.grid.size);
			},
			{ clock: time.clock },
		);
		saver.schedule(withSize(60));
		saver.schedule(withSize(70));
		saver.schedule(withSize(80));
		expect(saver.status).toBe("dirty");
		expect(time.pending()).toBe(1);
		time.tick();
		await saver.flush();
		expect(saved).toEqual([80]);
		expect(saver.status).toBe("idle");
	});

	test("flush saves immediately without waiting for the timer", async () => {
		const time = fakeClock();
		const saved: number[] = [];
		const saver = new ConfigAutosaver(
			async (config) => {
				saved.push(config.grid.size);
			},
			{ clock: time.clock },
		);
		saver.schedule(withSize(90));
		await saver.flush();
		expect(saved).toEqual([90]);
		expect(time.pending()).toBe(0);
		// 没有待保存内容时 flush 什么也不做
		await saver.flush();
		expect(saved).toEqual([90]);
	});

	test("saves run one after another and an edit during a save is kept", async () => {
		const time = fakeClock();
		const log: string[] = [];
		const gate: { release: (() => void) | null } = { release: null };
		const saver = new ConfigAutosaver(
			(config) => {
				log.push(`start ${config.grid.size}`);
				return new Promise<void>((resolve) => {
					gate.release = () => {
						log.push(`end ${config.grid.size}`);
						resolve();
					};
				});
			},
			{ clock: time.clock },
		);
		const statuses: SaveStatus[] = [];
		saver.subscribe(() => statuses.push(saver.status));
		saver.schedule(withSize(60));
		time.tick();
		await Promise.resolve();
		expect(saver.status).toBe("saving");
		saver.schedule(withSize(70));
		expect(saver.status).toBe("dirty");
		gate.release?.();
		await new Promise((resolve) => setTimeout(resolve, 0));
		time.tick();
		await new Promise((resolve) => setTimeout(resolve, 0));
		gate.release?.();
		await saver.flush();
		expect(log).toEqual(["start 60", "end 60", "start 70", "end 70"]);
		expect(saver.status).toBe("idle");
	});

	test("a failed save reports the error and can be retried", async () => {
		const time = fakeClock();
		const errors: unknown[] = [];
		let fail = true;
		const saver = new ConfigAutosaver(
			async () => {
				if (fail) {
					throw new Error("offline");
				}
			},
			{ clock: time.clock, onError: (error) => errors.push(error) },
		);
		saver.schedule(withSize(100));
		await saver.flush();
		expect(saver.status).toBe("error");
		expect(errors).toHaveLength(1);
		fail = false;
		saver.schedule(withSize(100));
		await saver.flush();
		expect(saver.status).toBe("idle");
	});

	test("cancel drops pending edits", async () => {
		const time = fakeClock();
		let calls = 0;
		const saver = new ConfigAutosaver(
			async () => {
				calls += 1;
			},
			{ clock: time.clock },
		);
		saver.schedule(withSize(100));
		saver.cancel();
		expect(saver.status).toBe("idle");
		time.tick();
		await saver.flush();
		expect(calls).toBe(0);
	});
});
