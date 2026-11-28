import { expect, test } from "bun:test";
import { AmbientSoundDoc, WallDoc, TokenData, MapConfig } from "@cogm/shared";
import { AmbientMixer } from "../src/features/map/ambient/ambient-mixer";
import { ambientAttenuation, ambientListeners, AmbientField } from "../src/features/map/ambient/ambient-model";

test("ambient sound attenuation and wall occlusion", () => {
	const scene = MapConfig.parse({ darkness: 0.5, grid: { size: 100, distance: 5 } });
	const field = new AmbientField();
	const sound = AmbientSoundDoc.parse({ id: "sound", x: 10, y: 50, radius: 10, assetId: "rain", darkness: { min: 0.3, max: 0.7 } });
	const walls = [WallDoc.parse({ id: "wall", c: [40, 0, 40, 100] })];
	const listener = [{ x: 60, y: 50 }];
	expect(ambientAttenuation(50, 100, true)).toBe(0.25);
	expect(ambientAttenuation(50, 100, false)).toBe(1);
	expect(ambientAttenuation(100, 100, false)).toBe(0);
	expect(field.gains(scene, [sound], walls, listener, false)).toEqual([]);
	expect(field.gains(scene, [{ ...sound, walls: false }], walls, listener, false)[0]?.gain).toBeGreaterThan(0);
	expect(field.gains({ ...scene, darkness: 0.2 }, [{ ...sound, walls: false }], walls, listener, true)).toEqual([]);
	expect(field.gains(scene, [{ ...sound, hidden: true, walls: false }], walls, listener, false)).toEqual([]);
	expect(field.gains(scene, [], walls, listener, true)).toEqual([]);
});

test("selected owned token overrides the nearest-owned union and GM falls back to the camera", () => {
	const tokens = [0, 200].map((x) => ({ ...TokenData.parse({ x, y: 0 }), id: String(x), sort: 0, hidden: false, createdBy: null }));
	const center = { x: 1000, y: 500 };
	const owns = (token: { id: string }) => token.id === "0";
	expect(ambientListeners(tokens, ["200"], owns, false, center, 100)).toEqual([{ x: 50, y: 50 }]);
	expect(ambientListeners(tokens, ["200"], owns, true, center, 100)).toEqual([{ x: 250, y: 50 }]);
	expect(ambientListeners(tokens, [], owns, true, center, 100)).toEqual([center]);
});

test("leaving a scene unloads every voice and cancels pending fade cleanup", async () => {
	let opens = 0;
	let unloads = 0;
	const fades: number[] = [];
	const mixer = new AmbientMixer(() => {
		opens++;
		return { play() {}, volume: () => fades.at(-1) ?? 0, fade: (_from, to) => fades.push(to), unload: () => unloads++ };
	}, 1);
	const source = { id: "sound", assetId: "rain", gain: 0.6 };
	mixer.update([source], 0.5);
	mixer.update([source], 0.5);
	expect(opens).toBe(1);
	expect(fades).toEqual([0.3]);
	mixer.update([], 0.5);
	expect(fades).toEqual([0.3, 0]);
	mixer.clear();
	expect(unloads).toBe(1);
	await Bun.sleep(25);
	expect(unloads).toBe(1);
	mixer.update([source], 1);
	expect(opens).toBe(2);
	mixer.clear();
});
