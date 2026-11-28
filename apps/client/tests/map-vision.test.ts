import { expect, test } from "bun:test";
import { defaultMapConfig, FogExplorationUpload, TokenData, WallDoc, type SceneDoc } from "@cogm/shared";
import { ExplorationBitmap } from "../src/features/map/vision/exploration-bitmap";
import { ExplorationSync, type ExplorationTransport } from "../src/features/map/vision/exploration-sync";
import { TokenVisionCache, visionContains, visionPerspective } from "../src/features/map/vision/vision-model";
import { LightFieldCache } from "../src/features/map/lighting/light-model";
import { roofTargetAlpha } from "../src/features/map/tiles/roof";
import { ApiError } from "../src/lib/api";

function token(id: string, name = id): SceneDoc<"tokens"> {
	return { id, sort: 0, hidden: false, createdBy: null,
		...TokenData.parse({ x: 25, y: 25, name, sight: { enabled: true, range: 50 } }) };
}

test("cache uses geometry and configuration rather than cosmetic updates or frames", () => {
	const config = defaultMapConfig({ tokenVision: true });
	const a = token("a");
	const door = WallDoc.parse({ id: "door", c: [150, -100, 150, 250], door: "door" });
	const walls = [door];
	const cache = new TokenVisionCache();
	cache.configure(config, walls);
	const closed = cache.get(a)!;
	expect(visionContains([closed], { x: 170, y: 75 })).toBe(false);
	cache.configure(config, walls);
	expect(cache.get({ ...a, name: "renamed" })).toBe(closed);
	cache.configure(config, [{ ...door, ds: "open" }]);
	const opened = cache.get(a)!;
	expect(opened).not.toBe(closed);
	expect(visionContains([opened], { x: 170, y: 75 })).toBe(true);
	const translated = cache.get({ ...a, x: 30 });
	expect(translated).not.toBe(opened);
	expect(cache.get({ ...a, x: 30, rotation: 90 })).not.toBe(translated);
	cache.configure({ ...config, darkness: 1 }, walls);
	expect(cache.get(a)).not.toBe(closed);
});

test("selected owned token wins, unowned selection leaves the union, and GM can preview any token", () => {
	const a = token("a");
	const b = token("b");
	const c = token("c");
	const tokens = [a, b, c];
	const owns = (candidate: SceneDoc<"tokens">) => candidate.id !== "c";
	expect(visionPerspective(tokens, ["c"], owns, false, null)).toEqual([a, b]);
	expect(visionPerspective(tokens, ["c", "b", "a"], owns, false, null)).toEqual([b]);
	expect(visionPerspective(tokens, [], owns, true, null)).toBeNull();
	expect(visionPerspective(tokens, [], owns, true, "c")).toEqual([c]);
	expect(visionPerspective(tokens, [], owns, true, "deleted")).toBeNull();
});

test("global illumination ends at its threshold and zero-range sources need illumination", () => {
	const cache = new TokenVisionCache();
	const a = token("a");
	const source = { ...a, sight: { ...a.sight, range: 0 } };
	const walls: SceneDoc<"walls">[] = [];
	const lit = defaultMapConfig({ darkness: 0.49, globalLight: { enabled: true, threshold: 0.5 } });
	const lighting = new LightFieldCache();
	const point = { x: 100, y: 100 };
	cache.configure(lit, walls);
	expect(visionContains([cache.get(source)!], point, lighting.get(lit, walls, [], []))).toBe(true);
	const dark = { ...lit, darkness: 0.5 };
	cache.configure(dark, walls);
	const field = lighting.get(dark, walls, [], []);
	expect(visionContains([cache.get(source)!], point, field)).toBe(false);
	expect(visionContains([cache.get(a)!], point, field)).toBe(true);
});

test("bitmap accumulates a union and encodes the server RLE format", () => {
	const bitmap = new ExplorationBitmap(3, 2);
	const rect = (x: number, y: number) => [{ x, y }, { x: x + 8, y }, { x: x + 8, y: y + 8 }, { x, y: y + 8 }];
	const scene = { width: 24, height: 16 };
	expect(bitmap.accumulate([rect(0, 0), rect(8, 0), rect(16, 8)], scene)).toBe(true);
	expect(bitmap.accumulate([rect(0, 0)], scene)).toBe(false);
	const data = FogExplorationUpload.parse({
		width: 3, height: 2, revision: { scene: 0, user: 0 }, format: "rle-v1", runs: bitmap.encode(),
	});
	expect(data.runs).toEqual([0, 2, 3, 1]);
	expect(new ExplorationBitmap(data.width, data.height, data.runs).cells).toEqual(bitmap.cells);
});

test("sync batches uploads at ten seconds and checkpoints pending progress", async () => {
	let now = 1000;
	const sent: Array<{ runs: number[]; leaving: boolean }> = [];
	const remote: ExplorationTransport = {
		read: async () => ({ width: 25, height: 25, revision: { scene: 0, user: 0 }, bitmap: null }),
		write: async (_, data, leaving) => { sent.push({ runs: data.runs, leaving }); },
	};
	const config = defaultMapConfig({ canvas: { width: 200, height: 200 } });
	const identity = { sessionId: "test", sceneId: "rate", userId: "me" };
	const state = new ExplorationSync(config, identity, () => {}, remote, () => now);
	await Promise.resolve();
	state.bitmap.cells[0] = 1;
	state.markDirty();
	await state.flush();
	state.bitmap.cells[1] = 1;
	state.markDirty();
	now += 9999;
	await state.flush(true);
	expect(sent).toEqual([{ runs: [0, 1, 624], leaving: false }]);
	now++;
	await state.flush(true);
	expect(sent.at(-1)).toEqual({ runs: [0, 2, 623], leaving: true });
	state.dispose();
});

test("the render texture is sampled only when preparing persistence", async () => {
	let samples = 0;
	let writes = 0;
	const remote: ExplorationTransport = {
		read: async () => ({ width: 25, height: 25, revision: { scene: 0, user: 0 }, bitmap: null }),
		write: async (_, { runs }) => {
			writes++;
			expect(runs).toEqual([0, 1, 624]);
		},
	};
	const config = defaultMapConfig({ canvas: { width: 200, height: 200 } });
	const state = new ExplorationSync(
		config, { sessionId: "test", sceneId: "texture", userId: crypto.randomUUID() }, () => {}, remote, () => 1000,
		(bitmap) => { samples++; bitmap.cells[0] = 1; },
	);
	await Promise.resolve();
	state.markDirty();
	state.markDirty();
	expect(samples).toBe(0);
	await state.flush();
	expect([samples, writes]).toEqual([1, 1]);
	state.dispose();
});

test("only a visible owned center fades an overhead roof", () => {
	const tile = { id: "roof", createdBy: null, hidden: false, sort: 0, x: 0, y: 0, width: 100, height: 100,
		rotation: 0, img: "tile", z: 0, layer: "overhead", roof: true, alpha: 1, occlusionAlpha: 0.25 } as const;
	const context = { isGm: false, gmView: "full" as const, ownedCenters: [{ x: 50, y: 50 }] };
	expect(roofTargetAlpha(tile, { ...context, isVisible: () => false })).toBe(1);
	expect(roofTargetAlpha(tile, { ...context, isVisible: () => true })).toBe(0.25);
	expect(roofTargetAlpha(tile, context)).toBe(0.25);
});

test("stale writes discard local bits and reload the server revision", async () => {
	const config = defaultMapConfig({ canvas: { width: 200, height: 200 } });
	let reads = 0;
	const remote: ExplorationTransport = {
		read: async () => ({ width: 25, height: 25, revision: { scene: reads++, user: 0 }, bitmap: null }),
		write: async () => { throw new ApiError(409, "FOG_EXPLORATION_STALE", "stale"); },
	};
	const state = new ExplorationSync(config, { sessionId: "test", sceneId: "stale", userId: "me" }, () => {}, remote);
	await Promise.resolve();
	state.bitmap.cells[0] = 1;
	state.markDirty();
	await state.flush();
	expect(state.bitmap.encode()).toEqual([625]);
	expect(reads).toBe(2);
	state.dispose();
});

test("remount retains the per-map throttle and pending exploration", async () => {
	let now = 40_000;
	const writes: number[][] = [];
	const remote: ExplorationTransport = {
		read: async () => ({ width: 25, height: 25, revision: { scene: 0, user: 0 }, bitmap: null }),
		write: async (_, data) => { writes.push(data.runs); },
	};
	const config = defaultMapConfig({ canvas: { width: 200, height: 200 } });
	const identity = { sessionId: "test", sceneId: "remount", userId: crypto.randomUUID() };
	const first = new ExplorationSync(config, identity, () => {}, remote, () => now);
	await Promise.resolve();
	first.bitmap.cells[0] = 1;
	first.markDirty();
	await first.flush();
	first.bitmap.cells[1] = 1;
	first.markDirty();
	first.dispose();
	const second = new ExplorationSync(config, identity, () => {}, remote, () => now);
	await Promise.resolve();
	expect(second.bitmap.encode()).toEqual([0, 2, 623]);
	await second.flush();
	expect(writes).toEqual([[0, 1, 624]]);
	now += 10_000;
	await second.flush();
	expect(writes).toEqual([[0, 1, 624], [0, 2, 623]]);
	second.dispose();
});
