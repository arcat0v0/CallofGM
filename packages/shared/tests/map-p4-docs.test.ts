import { expect, test } from "bun:test";
import {
	AmbientSoundDoc,
	LightDoc,
	MapConfig,
	RegionBehavior,
	RegionData,
	SceneDocsSnapshot,
	TokenData,
} from "../src";

test("P2 map, token and snapshot inputs retain their values and gain P4 defaults", () => {
	const map = MapConfig.parse({
		grid: { distance: 2, units: "m" },
		canvas: { width: 2000, height: 3000 },
		fog: { enabled: true },
		globalLight: true,
	});
	expect(map).toMatchObject({
		grid: { distance: 2, units: "m" },
		canvas: { width: 2000, height: 3000 },
		fog: { enabled: true },
		tokenVision: false,
		fogExploration: false,
		globalLight: { enabled: true, threshold: 1 },
		darkness: 0,
		fogColors: { explored: "#1c1b1f", unexplored: "#000000" },
	});
	expect(TokenData.parse({ x: 12, y: 25, name: "守卫", locked: true })).toMatchObject({
		x: 12, y: 25, name: "守卫", locked: true,
		sight: {
			enabled: false, range: 0, angle: 360, visionMode: "basic",
			brightness: 0, saturation: 0, contrast: 0,
		},
		detectionModes: [],
	});
	expect(TokenData.parse({
		x: 0, y: 0,
		sight: { enabled: true, range: 60 },
		detectionModes: [{ id: "hearing", range: 30 }],
	})).toMatchObject({
		sight: { enabled: true, range: 60, angle: 360 },
		detectionModes: [{ id: "hearing", range: 30, enabled: true }],
	});
	expect(SceneDocsSnapshot.parse({
		sceneId: "p2",
		docs: { tokens: [], tiles: [], drawings: [], templates: [], notes: [], fogReveals: [] },
	}).docs).toMatchObject({ walls: [], lights: [], regions: [], ambientSounds: [] });
});

test("light and ambient sound validate ranges and use the common hidden field", () => {
	expect(LightDoc.parse({ id: "light", x: 20, y: 40, luminosity: -0.4, hidden: true })).toMatchObject({
		luminosity: -0.4, bright: 0, dim: 0, hidden: true, walls: true,
		darkness: { min: 0, max: 1 }, animation: { type: "none", speed: 5, intensity: 5 },
	});
	expect(LightDoc.safeParse({ id: "light", x: 20, y: 40, darkness: { min: 0.7, max: 0.2 } }).success).toBe(false);
	expect(AmbientSoundDoc.parse({ id: "sound", x: 1, y: 2, assetId: "rain", radius: 15 })).toMatchObject({
		assetId: "rain", radius: 15, hidden: false, volume: 0.5, easing: true, walls: true,
	});
	expect(AmbientSoundDoc.safeParse({ id: "sound", x: 1, y: 2, assetId: "rain", radius: -1 }).success).toBe(false);
});

test("region documents parse the geometry types and validate trigger actions", () => {
	expect(RegionData.parse({
		shapes: [
			{ type: "rect", x: 0, y: 0, width: 2, height: 3 },
			{ type: "ellipse", x: 0, y: 0, radiusX: 2, radiusY: 3 },
			{ type: "polygon", points: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }] },
		],
		behaviors: [
			{ type: "difficultTerrain", multiplier: 2 },
			{ type: "suppressWeather" },
		],
	}).elevation).toEqual({ min: null, max: null });
	const actions = [
		{ type: "ruleAction", actionId: "save", params: { difficulty: 10 } },
		{ type: "damage", amount: 8 },
		{ type: "status", statusId: "stunned" },
		{ type: "teleport", x: 10, y: 12 },
		{ type: "switchScene", sceneId: "scene" },
		{ type: "showNote", noteId: "note" },
	];
	for (const action of actions) {
		expect(RegionBehavior.safeParse({
			type: "trigger", events: ["enter", "leave", "turnStart", "turnEnd"], action,
		}).success).toBe(true);
	}
	expect(RegionBehavior.safeParse({
		type: "trigger", events: ["enter"], action: { type: "damage", amount: -1 },
	}).success).toBe(false);
});
