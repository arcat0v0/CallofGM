import { describe, expect, test } from "bun:test";
import {
	dedupeMapPoints,
	firstBlockedMovement,
	MAX_TOKEN_MOVE_WAYPOINTS,
	RegionDoc,
	regionMovementPathTransitions,
	testMovementPath,
	TokenMovePath,
	WallData,
	WallQuadtree,
} from "../src";

const p = (x: number, y: number) => ({ x, y });

describe("TokenMovePath schema", () => {
	test("accepts empty and valid waypoint arrays up to the limit", () => {
		expect(TokenMovePath.parse([])).toEqual([]);
		const maxWaypoints = Array.from(
			{ length: MAX_TOKEN_MOVE_WAYPOINTS },
			(_, index) => p(index * 10, index * 10),
		);
		expect(TokenMovePath.parse(maxWaypoints)).toHaveLength(
			MAX_TOKEN_MOVE_WAYPOINTS,
		);
	});

	test("rejects excess waypoints and malformed coordinates", () => {
		const tooMany = Array.from(
			{ length: MAX_TOKEN_MOVE_WAYPOINTS + 1 },
			(_, index) => p(index, index),
		);
		expect(TokenMovePath.safeParse(tooMany).success).toBe(false);
		expect(TokenMovePath.safeParse(null).success).toBe(false);
		expect(TokenMovePath.safeParse("bad").success).toBe(false);
		expect(TokenMovePath.safeParse([{ x: Number.NaN, y: 0 }]).success).toBe(
			false,
		);
		expect(
			TokenMovePath.safeParse([{ x: Number.POSITIVE_INFINITY, y: 0 }]).success,
		).toBe(false);
		expect(TokenMovePath.safeParse([{ x: 2_000_000, y: 0 }]).success).toBe(
			false,
		);
	});
});

describe("multi-segment movement collision", () => {
	const wall = WallData.parse({ c: [200, 50, 200, 250] });
	const openDoor = WallData.parse({
		c: [400, 50, 400, 250],
		door: "door",
		ds: "open",
	});
	const oneWay = WallData.parse({
		c: [200, 300, 200, 450],
		direction: "left",
	});
	const walls = new WallQuadtree([wall, openDoor, oneWay]);

	test("dedupeMapPoints removes consecutive duplicates while preserving loops", () => {
		expect(
			dedupeMapPoints([p(0, 0), p(0, 0), p(100, 0), p(100, 0), p(0, 0)]),
		).toEqual([p(0, 0), p(100, 0), p(0, 0)]);
	});

	test("detouring around a wall passes every segment while straight line blocks", () => {
		const blocked = firstBlockedMovement([p(150, 150), p(350, 150)], walls);
		expect(blocked?.index).toBe(0);
		expect(blocked?.hit?.point).toEqual(p(200, 150));

		const detour = [p(150, 150), p(150, 280), p(350, 280), p(350, 150)];
		expect(firstBlockedMovement(detour, walls)).toBeNull();
		expect(testMovementPath(detour, walls).every((seg) => seg.hit === null)).toBe(
			true,
		);
	});

	test("reports per-segment blocking with hit points and respects open doors and one-way walls", () => {
		// seg 0 clear, seg 1 hits vertical wall at x=200, seg 2 passes through open door at x=400
		const segments = testMovementPath(
			[p(150, 100), p(150, 150), p(350, 150), p(450, 150)],
			walls,
		);
		expect(segments).toHaveLength(3);
		expect(segments[0]!.hit).toBeNull();
		expect(segments[1]!.hit?.point).toEqual(p(200, 150));
		expect(segments[2]!.hit).toBeNull();

		// One-way wall c=[200,300,200,450] with direction="left":
		// vector is downward (0, +150), so side < 0 is to the RIGHT (x > 200).
		// Moving left->right (150 -> 250) is allowed, right->left (250 -> 150) is blocked.
		const loop = testMovementPath(
			[p(150, 350), p(250, 350), p(150, 350)],
			walls,
		);
		expect(loop[0]!.hit).toBeNull();
		expect(loop[1]!.hit?.point).toEqual(p(200, 350));
	});
});

describe("regionMovementPathTransitions", () => {
	const regionA = RegionDoc.parse({
		id: "reg-a",
		sort: 1,
		shapes: [{ type: "rect", x: 150, y: 50, width: 100, height: 100 }],
	});
	const regionB = RegionDoc.parse({
		id: "reg-b",
		sort: 2,
		shapes: [{ type: "rect", x: 300, y: 200, width: 100, height: 100 }],
	});

	test("produces enter and leave transitions in chronological multi-segment order", () => {
		const path = [p(100, 100), p(200, 100), p(200, 250), p(350, 250)];
		const hits = regionMovementPathTransitions([regionA, regionB], path, 0);
		expect(
			hits.map((hit) => ({
				id: hit.region.id,
				type: hit.type,
				segmentIndex: hit.segmentIndex,
			})),
		).toEqual([
			{ id: "reg-a", type: "enter", segmentIndex: 0 },
			{ id: "reg-a", type: "leave", segmentIndex: 1 },
			{ id: "reg-b", type: "enter", segmentIndex: 2 },
		]);
	});

	test("handles loop paths and boundary waypoints cleanly", () => {
		const loop = [p(100, 100), p(200, 100), p(100, 100)];
		expect(
			regionMovementPathTransitions([regionA], loop, 0).map((hit) => [
				hit.type,
				hit.segmentIndex,
			]),
		).toEqual([
			["enter", 0],
			["leave", 1],
		]);

		// Waypoint exactly on left boundary x=150
		const onEdge = [p(100, 100), p(150, 100), p(200, 100)];
		expect(
			regionMovementPathTransitions([regionA], onEdge, 0).map((hit) => [
				hit.type,
				hit.segmentIndex,
			]),
		).toEqual([["enter", 1]]);
	});
});
