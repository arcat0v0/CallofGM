import { describe, expect, test } from "bun:test";
import { GRID_TYPES, MapConfig } from "@cogm/shared";
import {
	computeGridPolylines,
	estimateCellCount,
	gridFromConfig,
	type Polyline,
} from "../src/features/map/engine/renderers/grid-lines";

function gridOf(
	type: (typeof GRID_TYPES)[number],
	overrides: Partial<MapConfig["grid"]> = {},
) {
	return gridFromConfig(
		MapConfig.parse({ grid: { type, size: 100, ...overrides } }).grid,
	);
}

function edgeKey(a: { x: number; y: number }, b: { x: number; y: number }) {
	const p = (n: number) => n.toFixed(2);
	const [first, second] = [
		`${p(a.x)},${p(a.y)}`,
		`${p(b.x)},${p(b.y)}`,
	].sort() as [string, string];
	return `${first}|${second}`;
}

function edgesOf(lines: Polyline[]): string[] {
	const edges: string[] = [];
	for (const line of lines) {
		for (let index = 1; index < line.length; index += 1) {
			edges.push(edgeKey(line[index - 1]!, line[index]!));
		}
	}
	return edges;
}

describe("grid line geometry", () => {
	test("square grid draws one full-length line per cell boundary", () => {
		const lines = computeGridPolylines(gridOf("square"), {
			x: 0,
			y: 0,
			width: 500,
			height: 300,
		});
		const vertical = lines.filter((line) => line[0]!.x === line[1]!.x);
		const horizontal = lines.filter((line) => line[0]!.y === line[1]!.y);
		expect(vertical).toHaveLength(6);
		expect(horizontal).toHaveLength(4);
		expect(vertical[0]).toEqual([
			{ x: 0, y: 0 },
			{ x: 0, y: 300 },
		]);
		expect(horizontal.at(-1)).toEqual([
			{ x: 0, y: 300 },
			{ x: 500, y: 300 },
		]);
	});

	test("square grid honours the offset", () => {
		const lines = computeGridPolylines(
			gridOf("square", { offsetX: 30, offsetY: 20 }),
			{ x: 0, y: 0, width: 500, height: 300 },
		);
		const xs = lines
			.filter((line) => line[0]!.x === line[1]!.x)
			.map((line) => line[0]!.x);
		const ys = lines
			.filter((line) => line[0]!.y === line[1]!.y)
			.map((line) => line[0]!.y);
		expect(xs).toEqual([30, 130, 230, 330, 430]);
		expect(ys).toEqual([20, 120, 220]);
	});

	test("square grid covers negative coordinates (padding)", () => {
		const xs = computeGridPolylines(gridOf("square"), {
			x: -250,
			y: -250,
			width: 500,
			height: 500,
		})
			.filter((line) => line[0]!.x === line[1]!.x)
			.map((line) => line[0]!.x);
		expect(xs).toEqual([-200, -100, 0, 100, 200]);
	});

	test("gridless produces nothing", () => {
		expect(
			computeGridPolylines(gridOf("gridless"), {
				x: 0,
				y: 0,
				width: 500,
				height: 500,
			}),
		).toEqual([]);
		expect(estimateCellCount(gridOf("gridless"), { x: 0, y: 0, width: 9, height: 9 })).toBe(0);
	});

	for (const type of GRID_TYPES.filter((t) => t.startsWith("hex-"))) {
		test(`${type}: every edge appears exactly once and interior cells are closed`, () => {
			const grid = gridOf(type);
			const region = { x: 0, y: 0, width: 1200, height: 1000 };
			const lines = computeGridPolylines(grid, region);
			expect(lines.length).toBeGreaterThan(0);
			for (const line of lines) {
				expect(line).toHaveLength(4);
			}
			const edges = edgesOf(lines);
			expect(new Set(edges).size).toBe(edges.length);

			// 区域中部的格子：六条边都在边集合里
			const center = grid.getOffset({ x: 600, y: 500 });
			const vertices = grid.getVertices(center);
			const present = new Set(edges);
			for (let k = 0; k < 6; k += 1) {
				expect(
					present.has(edgeKey(vertices[k]!, vertices[(k + 1) % 6]!)),
				).toBe(true);
			}
		});
	}

	test("hex edge count tracks roughly three edges per cell", () => {
		const grid = gridOf("hex-rows-odd");
		const region = { x: 0, y: 0, width: 2000, height: 2000 };
		const cells = estimateCellCount(grid, region);
		const edges = edgesOf(computeGridPolylines(grid, region)).length;
		expect(edges).toBeGreaterThan(cells * 2.5);
		expect(edges).toBeLessThan(cells * 4);
	});

	test("estimateCellCount scales with area and cell size", () => {
		const region = { x: 0, y: 0, width: 1000, height: 1000 };
		expect(estimateCellCount(gridOf("square"), region)).toBe(100);
		expect(estimateCellCount(gridOf("square", { size: 50 }), region)).toBe(400);
		// 六角格面积 = (√3/2)·size²
		expect(estimateCellCount(gridOf("hex-cols-odd"), region)).toBeCloseTo(116, -1);
	});
});
