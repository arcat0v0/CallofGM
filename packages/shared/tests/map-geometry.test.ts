import { describe, expect, test } from "bun:test";
import {
	regionContainsPoint,
	segmentRegionTransitions,
	testMovement,
	visibilityPolygon,
	WallData,
	WallDoc,
	WallQuadtree,
	wallThresholdToPixels,
	type MapPoint,
	type RegionShape,
	type WallSense,
} from "../src";

const origin = { x: 0, y: 0 };
const point = (x: number, y = 0): MapPoint => ({ x, y });
const wall = (c: WallData["c"], overrides: Partial<WallData> = {}) =>
	WallData.parse({ c, ...overrides });
const vertical = (x: number, overrides?: Partial<WallData>) =>
	wall([x, -5, x, 5], overrides);

function xOnPolygon(points: MapPoint[], y: number): number {
	let x = -Infinity;
	for (let i = 0; i < points.length; i++) {
		const a = points[i]!;
		const b = points[(i + 1) % points.length]!;
		if ((a.y > y) === (b.y > y)) continue;
		x = Math.max(x, a.x + (b.x - a.x) * (y - a.y) / (b.y - a.y));
	}
	return x;
}

function extent(walls: WallData[], sense: WallSense = "sight", y = 0): number {
	return xOnPolygon(visibilityPolygon(origin, walls, sense, { radius: 20 }), y);
}

describe("wall geometry", () => {
	test("wall document validates coordinates, enums and threshold", () => {
		expect(WallDoc.parse({ id: "w1", c: [1, 2, 3, 4] })).toMatchObject({
			id: "w1", direction: "both", threshold: 0, ds: "closed", move: "normal",
		});
		expect(WallData.safeParse({ c: [1, 2, 3] }).success).toBe(false);
		expect(WallData.safeParse({ c: [1, 2, Infinity, 4] }).success).toBe(false);
		expect(WallData.safeParse({ c: [1, 2, 3, 4], move: "limited" }).success).toBe(false);
		expect(WallData.safeParse({ c: [1, 2, 3, 4], threshold: -1 }).success).toBe(false);
	});

	test("quadtree includes boundaries and stores straddling walls once", () => {
		const distant = Array.from({ length: 24 }, (_, i) => vertical((i - 12) * 10));
		const straddler = wall([-120, 0, 120, 0]);
		const index = new WallQuadtree([...distant, straddler]);
		expect(index.query({ minX: 10, maxX: 11, minY: 5, maxY: 6 })).toEqual([distant[13]!]);
		expect(index.query({ minX: 11, maxX: 11, minY: 0, maxY: 0 })).toEqual([straddler]);
		expect(index.query(index.bounds!)).toHaveLength(25);
		expect(new WallQuadtree([]).query(index.bounds!)).toEqual([]);
	});

	test("crossing walls switch blocker at the intersection", () => {
		const walls = [wall([3, -4, 7, 4]), wall([7, -4, 3, 4])];
		expect(extent(walls, "sight", -2)).toBeCloseTo(4);
		expect(extent(walls, "sight", 2)).toBeCloseTo(4);
		expect(visibilityPolygon(origin, walls, "sight", { radius: 20 })
			.some((p) => Math.hypot(p.x - 5, p.y) < 1e-9)).toBe(true);
	});

	test("collinear overlapping limited walls count as one layer", () => {
		const walls = [vertical(4, { sight: "limited" }), wall([4, 6, 4, -3], { sight: "limited" })];
		expect(extent(walls)).toBeCloseTo(20);
		expect(extent([...walls, vertical(8, { sight: "limited" })])).toBeCloseTo(8);
	});

	test("normal walls sharing an endpoint have no gap", () => {
		const walls = [wall([5, -6, 5, 0]), wall([5, 0, 5, 6])];
		for (const y of [-0.1, 0, 0.1]) expect(extent(walls, "sight", y)).toBeCloseTo(5);
	});

	test("coincident endpoints on different rays switch limited layers", () => {
		const walls = [
			wall([3, -6, 3, 0], { sight: "limited" }),
			wall([3, 0, 5, 6], { sight: "limited" }),
			vertical(9, { sight: "limited" }),
		];
		for (const y of [-1, 0, 1]) expect(extent(walls, "sight", y)).toBeCloseTo(9);
	});

	test("closed and locked doors block, open doors pass", () => {
		for (const ds of ["closed", "locked", "open"] as const) {
			const door = vertical(4, { door: "secret", ds });
			expect(extent([door])).toBeCloseTo(ds === "open" ? 20 : 4);
			expect(testMovement(origin, point(10), [door])?.wall ?? null).toBe(ds === "open" ? null : door);
		}
	});

	test("closed and locked doors with move none permit movement", () => {
		for (const ds of ["closed", "locked"] as const) {
			expect(testMovement(origin, point(10), [vertical(4, { door: "door", ds, move: "none" })])).toBeNull();
		}
	});

	test("converts a proximity threshold using grid size and scene distance", () => {
		const doc = WallDoc.parse({ id: "window", c: [40, -10, 40, 10], sight: "proximity", threshold: 2 });
		const edge = wallThresholdToPixels(doc, { size: 100, distance: 5 });
		expect(edge.id).toBe("window");
		expect(edge.threshold).toBe(40);
		expect(doc.threshold).toBe(2);
		expect(xOnPolygon(visibilityPolygon(origin, [edge], "sight", { radius: 80 }), 0)).toBeCloseTo(80);
	});

	test("limited walls pass once and use the selected sense", () => {
		const front = vertical(4, { sight: "limited", sound: "none", light: "normal" });
		const back = vertical(8, { sight: "limited", sound: "normal" });
		expect(extent([front])).toBeCloseTo(20);
		expect(extent([back, front])).toBeCloseTo(8);
		expect(extent([back, front], "light")).toBeCloseTo(4);
		expect(extent([back, front], "sound")).toBeCloseTo(8);
		expect(extent([back, vertical(6), front])).toBeCloseTo(6);
	});

	test("proximity bypass uses nearest segment distance, including endpoints", () => {
		expect(extent([vertical(4, { sight: "proximity", threshold: 4 })])).toBeCloseTo(20);
		expect(extent([vertical(4, { sight: "proximity", threshold: 3.9 })])).toBeCloseTo(4);
		expect(extent([vertical(4, { sight: "proximity" })])).toBeCloseTo(4);
		const short = wall([4, 3, 4, 5], { sight: "proximity", threshold: 4.5 });
		const clipped = visibilityPolygon(origin, [short], "sight", { radius: 20, angle: 10, rotation: 45 });
		expect(clipped.slice(1).every((p) => Math.abs(p.x - 4) < 1e-9)).toBe(true);
	});

	test("one-way walls block from the specified side in screen coordinates", () => {
		for (const direction of ["left", "right", "both"] as const) {
			const edge = vertical(4, { direction });
			expect(extent([edge])).toBeCloseTo(direction === "left" ? 20 : 4);
			expect(testMovement(origin, point(8), [edge])?.wall ?? null).toBe(direction === "left" ? null : edge);
			expect(testMovement(point(8), origin, [edge])?.wall ?? null).toBe(direction === "right" ? null : edge);
			const fromRight = visibilityPolygon(point(8), [edge], "sight", { radius: 20 });
			const reach = xOnPolygon(fromRight.map((p) => point(8 - p.x, p.y)), 0);
			expect(reach).toBeCloseTo(direction === "right" ? 20 : 4);
		}
	});

	test("cone respects rotation, aperture and wraparound", () => {
		const polygon = visibilityPolygon(origin, [vertical(4)], "sight", { radius: 12, angle: 90, rotation: 360 });
		expect(polygon[0]).toEqual(origin);
		expect(polygon[1]!.x).toBeCloseTo(4);
		expect(polygon[1]!.y).toBeCloseTo(-4);
		expect(polygon.at(-1)!.y).toBeCloseTo(4);
		const down = visibilityPolygon(origin, [vertical(4)], "sight", { radius: 12, angle: 60, rotation: 90 });
		expect(down.slice(1).every((p) => p.y >= Math.abs(p.x))).toBe(true);
		expect(visibilityPolygon(origin, [], "sight", { radius: 0 })).toEqual([]);
	});

	test("radius clips walls whose endpoints are both outside", () => {
		const walls = [wall([3, -100, 3, 100]), vertical(30)];
		const polygon = visibilityPolygon(origin, new WallQuadtree(walls), "sight", { radius: 5 });
		expect(polygon.every((p) => Math.hypot(p.x, p.y) <= 5 + 1e-9)).toBe(true);
		expect(polygon.some((p) => Math.abs(p.x - 3) < 1e-9 && Math.abs(p.y - 4) < 1e-9)).toBe(true);
		expect(xOnPolygon(polygon, 0)).toBeCloseTo(3);
	});

	test("sweeps 100 wall segments with either a prebuilt index or an array", () => {
		// Bun 1.4.5 / i7-8700K, 1000 warmups + 3000 samples: p95 0.252 ms indexed,
		// 0.326 ms including index construction. Keep wall-clock limits out of this test.
		const walls = Array.from({ length: 100 }, (_, i) => {
			const x = 20 + (i % 10) * 15;
			const y = Math.floor(i / 10) * 15 - 70;
			return wall([x, y, x + 12, y + 12]);
		});
		const options = { radius: 200 };
		const indexed = visibilityPolygon(origin, new WallQuadtree(walls), "sight", options);
		expect(indexed).toEqual(visibilityPolygon(origin, walls, "sight", options));
		expect(indexed.length).toBeGreaterThan(3);
	});

	test("movement returns the first hit and excludes non-moving walls", () => {
		const blocked = vertical(7);
		const walls = [vertical(9), blocked, vertical(2, { move: "none" })];
		expect(testMovement(origin, point(10), new WallQuadtree(walls))).toEqual({ point: point(7), t: 0.7, wall: blocked });
		expect(testMovement(origin, point(6), walls)).toBeNull();
		expect(testMovement(point(7), point(8), walls)).toBeNull();
	});

	test("movement handles shared endpoints, collinear overlap and zero length", () => {
		const horizontal = wall([3, 0, 7, 0]);
		const verticalEnd = wall([3, 0, 3, 5]);
		expect(testMovement(origin, point(8), [horizontal])?.point).toEqual(point(3));
		expect(testMovement(origin, point(3), [verticalEnd])?.point).toEqual(point(3));
		expect(testMovement(point(4), point(9), [horizontal])?.t).toBe(0);
		expect(testMovement(point(7), point(9), [horizontal])).toBeNull();
		expect(testMovement(origin, origin, [horizontal])).toBeNull();
	});
});

describe("region geometry", () => {
	const rect: RegionShape = { type: "rect", x: 2, y: -2, width: 3, height: 4 };
	const ellipse: RegionShape = { type: "ellipse", x: 4, y: 0, radiusX: 2, radiusY: 1 };
	const polygon: RegionShape = {
		type: "polygon",
		points: [point(1, -2), point(7, -2), point(7, 2), point(5, 2),
			point(5, -1), point(3, -1), point(3, 2), point(1, 2)],
	};

	test("containment includes shape boundaries", () => {
		expect(regionContainsPoint(rect, point(2))).toBe(true);
		expect(regionContainsPoint(rect, origin)).toBe(false);
		expect(regionContainsPoint(ellipse, point(4, 1))).toBe(true);
		expect(regionContainsPoint(ellipse, point(6, 1))).toBe(false);
		expect(regionContainsPoint(polygon, point(1))).toBe(true);
		expect(regionContainsPoint(polygon, point(4))).toBe(false);
	});

	test("rectangle reports entry and exit in travel order", () => {
		expect(segmentRegionTransitions(origin, point(10), rect)).toEqual([
			{ type: "enter", point: point(2), t: 0.2 },
			{ type: "leave", point: point(5), t: 0.5 },
		]);
		expect(segmentRegionTransitions(point(3), point(5), rect)).toEqual([
			{ type: "leave", point: point(5), t: 1 },
		]);
		expect(segmentRegionTransitions(point(2), point(3), rect)).toEqual([
			{ type: "enter", point: point(2), t: 0 },
		]);
		expect(segmentRegionTransitions(point(0, 2), point(10, 2), rect)).toEqual([]);
	});

	test("ellipse finds crossings and ignores tangency", () => {
		expect(segmentRegionTransitions(point(8), origin, ellipse)).toEqual([
			{ type: "enter", point: point(6), t: 0.25 },
			{ type: "leave", point: point(2), t: 0.75 },
		]);
		expect(segmentRegionTransitions(point(0, 1), point(8, 1), ellipse)).toEqual([]);
	});

	test("a concave polygon can enter and leave twice on one segment", () => {
		expect(segmentRegionTransitions(origin, point(8), polygon)).toEqual([
			{ type: "enter", point: point(1), t: 0.125 },
			{ type: "leave", point: point(3), t: 0.375 },
			{ type: "enter", point: point(5), t: 0.625 },
			{ type: "leave", point: point(7), t: 0.875 },
		]);
		expect(segmentRegionTransitions(point(0, -1), point(2, -3), polygon)).toEqual([]);
	});
});
