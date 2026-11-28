import { expect, test } from "bun:test";
import {
	MapConfig, SCENE_DOC_DATA, TokenData, WallData, WallQuadtree,
	docsOnLevel, levelOfDoc, mapConfigForLevel, testMovement,
} from "../src";

const upper = { id: "upper", name: "上层", bottom: 10, top: 20 };

test("legacy map and document defaults stay on the ground", () => {
	const config = MapConfig.parse({});
	expect(config.levels).toEqual([]);
	expect(config.showLowerLevels).toBe(false);
	expect(levelOfDoc(config, TokenData.parse({ x: 0, y: 0 }))).toBeNull();
	for (const schema of Object.values(SCENE_DOC_DATA)) {
		expect(schema.shape.levelId.parse(undefined)).toBeUndefined();
		expect(schema.shape.levelId.parse(null)).toBeNull();
		expect(schema.shape.levelId.parse("upper")).toBe("upper");
	}
});

test("levels retain order and validate IDs and elevations", () => {
	const background = { assetId: "map-upper", kind: "video", width: 1280, height: 720 };
	const config = MapConfig.parse({ levels: [upper, { ...upper, id: "roof", background }] });
	expect(config.levels.map(({ id }) => id)).toEqual(["upper", "roof"]);
	expect(mapConfigForLevel(config, "roof").background).toEqual(background);
	expect(MapConfig.safeParse({ levels: [upper, upper] }).success).toBe(false);
	expect(MapConfig.safeParse({ levels: [{ ...upper, bottom: 20 }] }).success).toBe(false);
});

test("wall geometry on another level does not block movement", () => {
	const wall = WallData.parse({ levelId: "upper", c: [50, 0, 50, 100] });
	const from = { x: 30, y: 30 };
	const to = { x: 70, y: 30 };
	expect(testMovement(from, to, new WallQuadtree(docsOnLevel([wall], null)))).toBeFalsy();
	expect(testMovement(from, to, new WallQuadtree(docsOnLevel([wall], "upper")))).toBeTruthy();
});
