import { describe, expect, test } from "bun:test";
import {
	canUpdateSceneDoc,
	coc7e,
	createGrid,
	daggerheart,
	difficultTerrainMultiplierAt,
	dnd5e,
	dnd5r,
	measureMovementPath,
	NEUTRAL_MEASUREMENT_POLICY,
	PrototypeToken,
	RegionData,
	RegionDoc,
	regionMovementCost,
	resolveDifficultTerrainMultiplier,
	TokenData,
	type SceneActor,
} from "../src";

const SQUARE_1M = createGrid({
	type: "square",
	size: 100,
	distance: 1,
	units: "m",
	offsetX: 0,
	offsetY: 0,
});

const SQUARE_5FT = createGrid({
	type: "square",
	size: 100,
	distance: 5,
	units: "ft",
	offsetX: 0,
	offsetY: 0,
});

const HEX_1M = createGrid({
	type: "hex-rows-odd",
	size: 100,
	distance: 1,
	units: "m",
	offsetX: 0,
	offsetY: 0,
});

const GRIDLESS_1M = createGrid({
	type: "gridless",
	size: 100,
	distance: 1,
	units: "m",
	offsetX: 0,
	offsetY: 0,
});

describe("movementMode schema and permissions", () => {
	test("TokenData and PrototypeToken default movementMode to walk and reject invalid values", () => {
		const token = TokenData.parse({ x: 100, y: 200 });
		expect(token.movementMode).toBe("walk");
		expect(TokenData.parse({ x: 0, y: 0, movementMode: "fly" }).movementMode).toBe("fly");
		expect(TokenData.safeParse({ x: 0, y: 0, movementMode: "blink" }).success).toBe(false);

		const proto = PrototypeToken.parse({});
		expect(proto.movementMode).toBe("walk");
		expect(PrototypeToken.parse({ movementMode: "fly" }).movementMode).toBe("fly");
	});

	test("RegionBehavior difficultTerrain supports per-mode multipliers and stays compatible with legacy regions", () => {
		const legacy = RegionData.parse({
			shapes: [{ type: "rect", x: 0, y: 0, width: 100, height: 100 }],
			behaviors: [{ type: "difficultTerrain", multiplier: 2 }],
		});
		const legacyBehavior = legacy.behaviors[0];
		expect(legacyBehavior?.type).toBe("difficultTerrain");
		if (legacyBehavior?.type === "difficultTerrain") {
			expect(resolveDifficultTerrainMultiplier(legacyBehavior, "walk")).toBe(2);
			expect(resolveDifficultTerrainMultiplier(legacyBehavior, "fly")).toBe(2);
		}

		const modeAware = RegionData.parse({
			shapes: [{ type: "rect", x: 0, y: 0, width: 100, height: 100 }],
			behaviors: [
				{
					type: "difficultTerrain",
					multiplier: 2,
					modeMultipliers: { walk: 2, fly: 1 },
				},
			],
		});
		const modeBehavior = modeAware.behaviors[0];
		if (modeBehavior?.type === "difficultTerrain") {
			expect(resolveDifficultTerrainMultiplier(modeBehavior, "walk")).toBe(2);
			expect(resolveDifficultTerrainMultiplier(modeBehavior, "fly")).toBe(1);
		}

		expect(
			RegionData.safeParse({
				shapes: [{ type: "rect", x: 0, y: 0, width: 100, height: 100 }],
				behaviors: [
					{
						type: "difficultTerrain",
						multiplier: 2,
						modeMultipliers: { walk: 0.5, fly: 1 },
					},
				],
			}).success,
		).toBe(false);
	});

	test("only GM and owning PC (on unlocked visible token) can change movementMode", () => {
		const gm: SceneActor = { isGm: true, userId: "gm-1", seatRole: null, characterId: null };
		const pc1: SceneActor = { isGm: false, userId: "u-1", seatRole: "pc", characterId: "c-1" };
		const pc2: SceneActor = { isGm: false, userId: "u-2", seatRole: "pc", characterId: "c-2" };
		const ob: SceneActor = { isGm: false, userId: "u-ob", seatRole: "ob", characterId: null };
		const policy = { allowPlayerDrawings: true };

		const pc1Token = {
			createdBy: "gm-1",
			hidden: false,
			data: { characterId: "c-1", ownerUserIds: ["u-1"], locked: false },
		};
		const lockedToken = { ...pc1Token, data: { ...pc1Token.data, locked: true } };
		const hiddenToken = { ...pc1Token, hidden: true };

		expect(canUpdateSceneDoc(gm, "tokens", lockedToken, ["movementMode"], policy)).toBe(true);
		expect(canUpdateSceneDoc(gm, "tokens", hiddenToken, ["movementMode"], policy)).toBe(true);
		expect(canUpdateSceneDoc(pc1, "tokens", pc1Token, ["movementMode"], policy)).toBe(true);
		expect(canUpdateSceneDoc(pc1, "tokens", lockedToken, ["movementMode"], policy)).toBe(false);
		expect(canUpdateSceneDoc(pc1, "tokens", hiddenToken, ["movementMode"], policy)).toBe(false);
		expect(canUpdateSceneDoc(pc2, "tokens", pc1Token, ["movementMode"], policy)).toBe(false);
		expect(canUpdateSceneDoc(ob, "tokens", pc1Token, ["movementMode"], policy)).toBe(false);
	});
});

describe("measureMovementPath difficult terrain by movementMode", () => {
	test("live-playtest scenario: 4m route across x=400..700 y=600..700 costs 7m walking (1+2+2+2) and 4m flying", () => {
		const groundDifficult = RegionDoc.parse({
			id: "mud",
			shapes: [{ type: "rect", x: 400, y: 600, width: 300, height: 100 }],
			behaviors: [
				{
					type: "difficultTerrain",
					multiplier: 2,
					modeMultipliers: { walk: 2, fly: 1 },
				},
			],
		});

		// Token top-left (800,600) -> (400,600), centers (850,650) -> (450,650)
		const walk = measureMovementPath(
			SQUARE_1M,
			[
				{ x: 850, y: 650 },
				{ x: 450, y: 650 },
			],
			coc7e.coc7eMeasurementPolicy,
			[groundDifficult],
			{ diagonals: "equidistant", movementMode: "walk" },
		);
		expect(walk.distance).toBe(4);
		expect(walk.cost).toBe(7);

		// Same route under CoC exact diagonals
		const walkExact = measureMovementPath(
			SQUARE_1M,
			[
				{ x: 850, y: 650 },
				{ x: 450, y: 650 },
			],
			coc7e.coc7eMeasurementPolicy,
			[groundDifficult],
			{ movementMode: "walk" },
		);
		expect(walkExact.distance).toBe(4);
		expect(walkExact.cost).toBe(7);

		// Reverse route flying (400,600) -> (800,600), centers (450,650) -> (850,650)
		const fly = measureMovementPath(
			SQUARE_1M,
			[
				{ x: 450, y: 650 },
				{ x: 850, y: 650 },
			],
			coc7e.coc7eMeasurementPolicy,
			[groundDifficult],
			{ diagonals: "equidistant", movementMode: "fly" },
		);
		expect(fly.distance).toBe(4);
		expect(fly.cost).toBe(4);
	});

	test("same terrain supports custom multipliers (e.g. aerial storm slows flight while ground stays normal)", () => {
		const storm = RegionDoc.parse({
			id: "storm",
			shapes: [{ type: "rect", x: 400, y: 600, width: 300, height: 100 }],
			behaviors: [
				{
					type: "difficultTerrain",
					multiplier: 1,
					modeMultipliers: { walk: 1, fly: 3 },
				},
			],
		});
		const path = [
			{ x: 850, y: 650 },
			{ x: 450, y: 650 },
		];
		const walk = measureMovementPath(
			SQUARE_1M,
			path,
			coc7e.coc7eMeasurementPolicy,
			[storm],
			{ movementMode: "walk" },
		);
		expect(walk.distance).toBe(4);
		expect(walk.cost).toBe(4);

		const fly = measureMovementPath(
			SQUARE_1M,
			path,
			coc7e.coc7eMeasurementPolicy,
			[storm],
			{ movementMode: "fly" },
		);
		expect(fly.distance).toBe(4);
		expect(fly.cost).toBe(10); // 1 + 3 + 3 + 3
	});

	test("legacy region without modeMultipliers applies multiplier to both walk and fly", () => {
		const legacy = RegionDoc.parse({
			id: "legacy",
			shapes: [{ type: "rect", x: 400, y: 600, width: 300, height: 100 }],
			behaviors: [{ type: "difficultTerrain", multiplier: 2 }],
		});
		const path = [
			{ x: 850, y: 650 },
			{ x: 450, y: 650 },
		];
		expect(
			measureMovementPath(SQUARE_1M, path, dnd5r.dnd5rMeasurementPolicy, [legacy], {
				movementMode: "walk",
			}).cost,
		).toBe(7);
		expect(
			measureMovementPath(SQUARE_1M, path, dnd5r.dnd5rMeasurementPolicy, [legacy], {
				movementMode: "fly",
			}).cost,
		).toBe(7);
	});

	test("multi-segment waypoints match single-segment cost without double-charging waypoint cell", () => {
		const mud = RegionDoc.parse({
			id: "mud",
			shapes: [{ type: "rect", x: 400, y: 600, width: 300, height: 100 }],
			behaviors: [
				{
					type: "difficultTerrain",
					multiplier: 2,
					modeMultipliers: { walk: 2, fly: 1 },
				},
			],
		});
		const multi = measureMovementPath(
			SQUARE_1M,
			[
				{ x: 850, y: 650 },
				{ x: 650, y: 650 },
				{ x: 450, y: 650 },
			],
			coc7e.coc7eMeasurementPolicy,
			[mud],
			{ movementMode: "walk" },
		);
		expect(multi.segments).toHaveLength(2);
		expect(multi.segments[0]).toMatchObject({ distance: 2, cost: 3 });
		expect(multi.segments[1]).toMatchObject({ distance: 2, cost: 4 });
		expect(multi.distance).toBe(4);
		expect(multi.cost).toBe(7);
	});

	test("overlapping regions take the highest effective multiplier per movementMode and honor elevation", () => {
		const mud = RegionDoc.parse({
			id: "mud",
			shapes: [{ type: "rect", x: 100, y: 0, width: 200, height: 100 }],
			elevation: { min: 0, max: 5 },
			behaviors: [
				{
					type: "difficultTerrain",
					multiplier: 2,
					modeMultipliers: { walk: 2, fly: 1 },
				},
			],
		});
		const deepBog = RegionDoc.parse({
			id: "bog",
			shapes: [{ type: "rect", x: 200, y: 0, width: 100, height: 100 }],
			elevation: { min: 0, max: 5 },
			behaviors: [
				{
					type: "difficultTerrain",
					multiplier: 3,
					modeMultipliers: { walk: 3, fly: 1 },
				},
			],
		});
		const wind = RegionDoc.parse({
			id: "wind",
			shapes: [{ type: "rect", x: 200, y: 0, width: 100, height: 100 }],
			elevation: { min: 0, max: 20 },
			behaviors: [
				{
					type: "difficultTerrain",
					multiplier: 1,
					modeMultipliers: { walk: 1, fly: 2 },
				},
			],
		});
		const regions = [mud, deepBog, wind];
		expect(difficultTerrainMultiplierAt(regions, { x: 250, y: 50 }, 0, "walk")).toBe(3);
		expect(difficultTerrainMultiplierAt(regions, { x: 250, y: 50 }, 0, "fly")).toBe(2);
		expect(difficultTerrainMultiplierAt(regions, { x: 250, y: 50 }, 10, "walk")).toBe(1);
		expect(difficultTerrainMultiplierAt(regions, { x: 250, y: 50 }, 10, "fly")).toBe(2);

		const path = [
			{ x: 50, y: 50 },
			{ x: 350, y: 50 },
		];
		// Entering (0,1) [mud 2], (0,2) [max(mud 2, bog 3, wind 1) = 3], (0,3) [1] => (2+3+1)*5 = 30 ft
		const walk = measureMovementPath(SQUARE_5FT, path, dnd5e.dnd5eMeasurementPolicy, regions, {
			elevation: 0,
			movementMode: "walk",
		});
		expect(walk.distance).toBe(15);
		expect(walk.cost).toBe(30);

		// Flying at elevation 0: (0,1) [1], (0,2) [wind 2], (0,3) [1] => (1+2+1)*5 = 20 ft
		const fly = measureMovementPath(SQUARE_5FT, path, dnd5e.dnd5eMeasurementPolicy, regions, {
			elevation: 0,
			movementMode: "fly",
		});
		expect(fly.distance).toBe(15);
		expect(fly.cost).toBe(20);
	});

	test("hex grid and gridless scenes compute mode-aware movement cost separately from geometric distance", () => {
		const h0 = HEX_1M.getCenter({ i: 0, j: 0 });
		const h1 = HEX_1M.getCenter({ i: 0, j: 1 });
		const h2 = HEX_1M.getCenter({ i: 0, j: 2 });
		const h3 = HEX_1M.getCenter({ i: 0, j: 3 });
		const hexRegion = RegionDoc.parse({
			id: "hex-mire",
			shapes: [
				{
					type: "rect",
					x: h1.x - 10,
					y: h1.y - 40,
					width: h2.x - h1.x + 20,
					height: 80,
				},
			],
			behaviors: [
				{
					type: "difficultTerrain",
					multiplier: 2,
					modeMultipliers: { walk: 2, fly: 1 },
				},
			],
		});
		const hexWalk = measureMovementPath(
			HEX_1M,
			[h0, h3],
			daggerheart.daggerheartMeasurementPolicy,
			[hexRegion],
			{ movementMode: "walk" },
		);
		expect(hexWalk.distance).toBe(3);
		expect(hexWalk.cost).toBe(5); // h1(2) + h2(2) + h3(1)

		const hexFly = measureMovementPath(
			HEX_1M,
			[h0, h3],
			daggerheart.daggerheartMeasurementPolicy,
			[hexRegion],
			{ movementMode: "fly" },
		);
		expect(hexFly.distance).toBe(3);
		expect(hexFly.cost).toBe(3);

		// Gridless continuous segment integration: 4m path with 2m inside difficult terrain
		const gridlessRegion = RegionDoc.parse({
			id: "gl-mire",
			shapes: [{ type: "rect", x: 100, y: 0, width: 200, height: 100 }],
			behaviors: [
				{
					type: "difficultTerrain",
					multiplier: 2,
					modeMultipliers: { walk: 2, fly: 1 },
				},
			],
		});
		const glWalk = measureMovementPath(
			GRIDLESS_1M,
			[
				{ x: 0, y: 50 },
				{ x: 400, y: 50 },
			],
			coc7e.coc7eMeasurementPolicy,
			[gridlessRegion],
			{ movementMode: "walk" },
		);
		expect(glWalk.distance).toBeCloseTo(4);
		expect(glWalk.cost).toBeCloseTo(6);

		const glFly = measureMovementPath(
			GRIDLESS_1M,
			[
				{ x: 0, y: 50 },
				{ x: 400, y: 50 },
			],
			coc7e.coc7eMeasurementPolicy,
			[gridlessRegion],
			{ movementMode: "fly" },
		);
		expect(glFly.distance).toBeCloseTo(4);
		expect(glFly.cost).toBeCloseTo(4);

		// Direct regionMovementCost respects movementMode too
		expect(
			regionMovementCost(
				coc7e.coc7eMeasurementPolicy,
				{ from: { x: 0, y: 50 }, to: { x: 400, y: 50 }, distance: 4 },
				[gridlessRegion],
				0,
				"fly",
			),
		).toBeCloseTo(4);
	});

	test("neutral policy without movementCost stays geometric", () => {
		const mud = RegionDoc.parse({
			id: "mud",
			shapes: [{ type: "rect", x: 400, y: 600, width: 300, height: 100 }],
			behaviors: [{ type: "difficultTerrain", multiplier: 3 }],
		});
		const result = measureMovementPath(
			SQUARE_1M,
			[
				{ x: 850, y: 650 },
				{ x: 450, y: 650 },
			],
			NEUTRAL_MEASUREMENT_POLICY,
			[mud],
			{ movementMode: "walk" },
		);
		expect(result.distance).toBe(4);
		expect(result.cost).toBe(4);
	});
});
