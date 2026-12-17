import { describe, expect, test } from "bun:test";
import {
	createGrid,
	dnd5e,
	dnd5r,
	MapGridConfig,
	measureTokenDistance,
	measureTokenToPointDistance,
	testPointToTokenOcclusion,
	testTokenOcclusion,
	testTokenToPointOcclusion,
	WallData,
} from "../src";

const wall = (
	c: [number, number, number, number],
	overrides: Partial<WallData> = {},
): WallData => WallData.parse({ c, ...overrides });

describe("map spatial distance & occlusion geometry", () => {
	test("measures square grid distances with custom grid size, distance, diagonals, and Large tokens", () => {
		const grid = createGrid(
			MapGridConfig.parse({ type: "square", size: 100, distance: 5, units: "ft" }),
		);
		const archer = { x: 0, y: 0, width: 1, height: 1 };
		const adjacent = { x: 100, y: 0, width: 1, height: 1 };
		const diagonal = { x: 300, y: 200, width: 1, height: 1 };
		const largeAdjacent = { x: 100, y: 0, width: 2, height: 2 };

		expect(measureTokenDistance(grid, archer, adjacent, dnd5r.dnd5rMeasurementPolicy)).toBe(5);
		// Adjacent 2x2 Large creature must be 5 ft away (closest cell), not 10 ft center-to-center
		expect(measureTokenDistance(grid, archer, largeAdjacent, dnd5r.dnd5rMeasurementPolicy)).toBe(5);
		// (3, 2) equidistant = max(3, 2) * 5 = 15 ft
		expect(measureTokenDistance(grid, archer, diagonal, dnd5r.dnd5rMeasurementPolicy)).toBe(15);
		// (3, 2) alternating-1-2-1 = (2 diagonals: 1+2=3, + 1 straight) * 5 = 20 ft
		expect(
			measureTokenDistance(grid, archer, diagonal, dnd5e.dnd5eMeasurementPolicy, "alternating-1-2-1"),
		).toBe(20);
		// (3, 2) exact = hypot(3, 2) * 5
		expect(
			measureTokenDistance(grid, archer, diagonal, dnd5r.dnd5rMeasurementPolicy, "exact"),
		).toBeCloseTo(Math.hypot(3, 2) * 5, 5);

		// Custom metric grid: 70px per cell, 1.5 m per cell
		const metricGrid = createGrid(
			MapGridConfig.parse({ type: "square", size: 70, distance: 1.5, units: "m" }),
		);
		expect(
			measureTokenDistance(
				metricGrid,
				{ x: 0, y: 0, width: 1, height: 1 },
				{ x: 280, y: 0, width: 1, height: 1 },
				dnd5r.dnd5rMeasurementPolicy,
			),
		).toBeCloseTo(6, 5);
	});

	test("combines same-level elevation difference and supports gridless Large footprints", () => {
		const square = createGrid(
			MapGridConfig.parse({ type: "square", size: 100, distance: 5, units: "ft" }),
		);
		const ground = { x: 0, y: 0, width: 1, height: 1, elevation: 0 };
		const flying = { x: 200, y: 0, width: 1, height: 1, elevation: 30 };
		// Horizontal 10 ft, vertical 30 ft -> Chebyshev 30 ft, exact hypot(10, 30)
		expect(measureTokenDistance(square, ground, flying, dnd5r.dnd5rMeasurementPolicy)).toBe(30);
		expect(
			measureTokenDistance(square, ground, flying, dnd5r.dnd5rMeasurementPolicy, "exact"),
		).toBeCloseTo(Math.hypot(10, 30), 5);

		const gridless = createGrid(
			MapGridConfig.parse({ type: "gridless", size: 100, distance: 5, units: "ft" }),
		);
		// 1x1 at (0,0) center (50,50) and 2x2 touching at x=100 center (200,100)
		// Horizontal centers: 150px = 7.5 ft, minus Large excess radius 2.5 ft = 5 ft
		expect(
			measureTokenDistance(
				gridless,
				{ x: 0, y: 50, width: 1, height: 1 },
				{ x: 100, y: 0, width: 2, height: 2 },
				dnd5r.dnd5rMeasurementPolicy,
			),
		).toBeCloseTo(5, 5);
	});

	test("distinguishes open space, partial cover, and explicit complete occlusion (total cover)", () => {
		const attacker = { x: 100, y: 200, width: 1, height: 1 };
		const target = { x: 700, y: 200, width: 1, height: 1 };

		// No walls -> none
		expect(testTokenOcclusion(attacker, target, 100, [])).toEqual({
			blockedCorners: 0,
			centerBlocked: false,
			fullyBlocked: false,
		});

		// Full solid wall at x=500 from y=0..600 -> explicitly completely occluded
		const fullWall = wall([500, 0, 500, 600]);
		expect(testTokenOcclusion(attacker, target, 100, [fullWall])).toEqual({
			blockedCorners: 4,
			centerBlocked: true,
			fullyBlocked: true,
		});

		// Sight-only wall (move: "none") does NOT grant physical cover
		const curtain = wall([500, 0, 500, 600], { move: "none", sight: "normal" });
		expect(testTokenOcclusion(attacker, target, 100, [curtain])).toEqual({
			blockedCorners: 0,
			centerBlocked: false,
			fullyBlocked: false,
		});

		// Open door does NOT block; closed door and locked secret door DO block
		const openDoor = wall([500, 0, 500, 600], { door: "door", ds: "open" });
		const closedDoor = wall([500, 0, 500, 600], { door: "door", ds: "closed" });
		const lockedSecret = wall([500, 0, 500, 600], { door: "secret", ds: "locked" });
		expect(testTokenOcclusion(attacker, target, 100, [openDoor]).fullyBlocked).toBe(false);
		expect(testTokenOcclusion(attacker, target, 100, [closedDoor]).fullyBlocked).toBe(true);
		expect(testTokenOcclusion(attacker, target, 100, [lockedSecret]).fullyBlocked).toBe(true);

		// One-way wall: blocks from left side (x < 500 for downward segment) but not from right
		const oneWay = wall([500, 0, 500, 600], { direction: "left" });
		// Looking from (500,0)->(500,600), screen y-down: left side has x > 500 (cross < 0)
		expect(testTokenOcclusion(target, attacker, 100, [oneWay]).fullyBlocked).toBe(true);
		expect(testTokenOcclusion(attacker, target, 100, [oneWay]).fullyBlocked).toBe(false);

		// Partial wall covering top half (y=0..250): 2 target corners blocked -> half cover, NOT total
		const halfWall = wall([500, 0, 500, 250]);
		const partial = testTokenOcclusion(attacker, target, 100, [halfWall]);
		expect(partial.fullyBlocked).toBe(false);
		expect(partial.blockedCorners).toBe(2);

		// Wall leaving only 1 target corner exposed -> 3 corners blocked (three-quarters), NOT total cover
		const threeQuartersWall = wall([650, 0, 650, 280]);
		const threeQuarters = testTokenOcclusion(
			{ x: 100, y: 100, width: 1, height: 1 },
			target,
			100,
			[threeQuartersWall],
		);
		expect(threeQuarters.fullyBlocked).toBe(false);
		expect(threeQuarters.blockedCorners).toBe(3);

		// Ultra-narrow center slit (y=249.9..250.1): all 4 corners blocked, center clear -> NOT total cover!
		const narrowSlit = testTokenOcclusion(attacker, target, 100, [
			wall([500, 0, 500, 249.9]),
			wall([500, 250.1, 500, 600]),
		]);
		expect(narrowSlit.fullyBlocked).toBe(false);
		expect(narrowSlit.blockedCorners).toBe(4);
		expect(narrowSlit.centerBlocked).toBe(false);

		// Wall sitting on attacker's own back edge (x=100, y=200..300) does NOT cause false self-occlusion
		const ownEdgeWall = wall([100, 200, 100, 300]);
		expect(testTokenOcclusion(attacker, target, 100, [ownEdgeWall])).toEqual({
			blockedCorners: 0,
			centerBlocked: false,
			fullyBlocked: false,
		});
	});

	test("supports token-to-point and point-to-token distance & occlusion for templates", () => {
		const grid = createGrid(
			MapGridConfig.parse({ type: "square", size: 100, distance: 5, units: "ft" }),
		);
		const caster = { x: 0, y: 0, width: 1, height: 1 };
		const point = { x: 450, y: 50 };
		expect(
			measureTokenToPointDistance(grid, caster, point, dnd5r.dnd5rMeasurementPolicy),
		).toBe(20);

		const solidWall = wall([250, -100, 250, 300]);
		expect(testTokenToPointOcclusion(caster, point, 100, [solidWall]).fullyBlocked).toBe(true);
		expect(testTokenToPointOcclusion(caster, point, 100, []).fullyBlocked).toBe(false);

		const target = { x: 500, y: 0, width: 1, height: 1 };
		const coverWall = wall([480, -50, 480, 60]);
		const fromTemplate = testPointToTokenOcclusion(point, target, 100, [coverWall]);
		expect(fromTemplate.fullyBlocked).toBe(false);
		expect(fromTemplate.blockedCorners).toBeGreaterThanOrEqual(1);
	});
});
