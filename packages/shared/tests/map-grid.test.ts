import { describe, expect, test } from "bun:test";
import {
	coc7e,
	coveredCells,
	createGrid,
	dnd5r,
	GRID_TYPES,
	type GridGeometry,
	type GridType,
	NEUTRAL_MEASUREMENT_POLICY,
	templateContainsPoint,
	tokenCovered,
} from "../src";

function geometry(type: GridType, overrides: Partial<GridGeometry> = {}): GridGeometry {
	return {
		type,
		size: 100,
		distance: 5,
		units: "ft",
		offsetX: 0,
		offsetY: 0,
		...overrides,
	};
}

const HEX_TYPES = GRID_TYPES.filter((type) => type.startsWith("hex-"));

describe("hex grids", () => {
	for (const type of HEX_TYPES) {
		describe(type, () => {
			const grid = createGrid(geometry(type, { offsetX: 37, offsetY: 11 }));

			test("offset round-trips through center", () => {
				for (let i = -4; i <= 4; i += 1) {
					for (let j = -4; j <= 4; j += 1) {
						const center = grid.getCenter({ i, j });
						expect(grid.getOffset(center)).toEqual({ i, j });
					}
				}
			});

			test("neighbors are six distinct cells at distance 1 and symmetric", () => {
				const origin = { i: 3, j: -2 };
				const neighbors = grid.getNeighbors(origin);
				expect(neighbors).toHaveLength(6);
				expect(new Set(neighbors.map((n) => `${n.i},${n.j}`)).size).toBe(6);
				for (const neighbor of neighbors) {
					expect(grid.cellDistance(origin, neighbor)).toBe(1);
					const back = grid.getNeighbors(neighbor);
					expect(back).toContainEqual(origin);
					// 相邻格心距离恒为 size（对边间距）
					const a = grid.getCenter(origin);
					const b = grid.getCenter(neighbor);
					expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeCloseTo(100, 5);
				}
			});

			test("vertices are equidistant from the center", () => {
				const center = grid.getCenter({ i: 1, j: 1 });
				const vertices = grid.getVertices({ i: 1, j: 1 });
				expect(vertices).toHaveLength(6);
				for (const v of vertices) {
					expect(Math.hypot(v.x - center.x, v.y - center.y)).toBeCloseTo(
						100 / Math.sqrt(3),
						5,
					);
				}
			});

			test("direct path walks adjacent cells", () => {
				const from = grid.getCenter({ i: 0, j: 0 });
				const to = grid.getCenter({ i: 3, j: 5 });
				const path = grid.getDirectPath(from, to);
				expect(path[0]).toEqual({ i: 0, j: 0 });
				expect(path[path.length - 1]).toEqual({ i: 3, j: 5 });
				for (let k = 1; k < path.length; k += 1) {
					expect(grid.cellDistance(path[k - 1]!, path[k]!)).toBe(1);
				}
				expect(path.length - 1).toBe(
					grid.cellDistance({ i: 0, j: 0 }, { i: 3, j: 5 }),
				);
			});

			test("measures straight hex distance regardless of diagonal rule", () => {
				const a = grid.getCenter({ i: 0, j: 0 });
				const b = grid.getCenter({ i: 2, j: 3 });
				const cells = grid.cellDistance({ i: 0, j: 0 }, { i: 2, j: 3 });
				for (const rule of ["equidistant", "alternating-1-2-1"] as const) {
					expect(
						grid.measurePath([a, b], { diagonals: rule }).total,
					).toBeCloseTo(cells * 5, 6);
				}
			});

			test("snaps to the nearest center", () => {
				const center = grid.getCenter({ i: 2, j: 2 });
				expect(
					grid.snap({ x: center.x + 6, y: center.y - 4 }, "center"),
				).toEqual(center);
			});
		});
	}

	test("rows-odd shifts odd rows right, rows-even shifts even rows right", () => {
		const odd = createGrid(geometry("hex-rows-odd"));
		const even = createGrid(geometry("hex-rows-even"));
		expect(odd.getCenter({ i: 1, j: 0 }).x - odd.getCenter({ i: 0, j: 0 }).x).toBeCloseTo(50);
		expect(even.getCenter({ i: 0, j: 0 }).x - even.getCenter({ i: 1, j: 0 }).x).toBeCloseTo(50);
	});

	test("cols-odd shifts odd columns down", () => {
		const odd = createGrid(geometry("hex-cols-odd"));
		expect(odd.getCenter({ i: 0, j: 1 }).y - odd.getCenter({ i: 0, j: 0 }).y).toBeCloseTo(50);
	});
});

describe("square grid", () => {
	const grid = createGrid(geometry("square"));

	test("offset, center and vertices", () => {
		expect(grid.getOffset({ x: 250, y: 349 })).toEqual({ i: 3, j: 2 });
		expect(grid.getCenter({ i: 3, j: 2 })).toEqual({ x: 250, y: 350 });
		expect(grid.getVertices({ i: 0, j: 0 })).toHaveLength(4);
		expect(grid.getNeighbors({ i: 0, j: 0 })).toHaveLength(8);
	});

	test("honors the grid offset", () => {
		const shifted = createGrid(geometry("square", { offsetX: 30, offsetY: 40 }));
		expect(shifted.getCenter({ i: 0, j: 0 })).toEqual({ x: 80, y: 90 });
		expect(shifted.getOffset({ x: 31, y: 41 })).toEqual({ i: 0, j: 0 });
	});

	test("snaps to centers and vertices", () => {
		expect(grid.snap({ x: 130, y: 60 }, "center")).toEqual({ x: 150, y: 50 });
		expect(grid.snap({ x: 130, y: 60 }, "vertex")).toEqual({ x: 100, y: 100 });
		expect(grid.snap({ x: 130, y: 60 }, "none")).toEqual({ x: 130, y: 60 });
		expect(grid.snap({ x: 98, y: 3 }, "center-vertex")).toEqual({ x: 100, y: 0 });
	});

	test("direct path covers the straight line", () => {
		const path = grid.getDirectPath({ x: 50, y: 50 }, { x: 450, y: 50 });
		expect(path.map((cell) => cell.j)).toEqual([0, 1, 2, 3, 4]);
	});
});

describe("diagonal rules (square)", () => {
	const grid = createGrid(geometry("square"));
	const c = (i: number, j: number) => grid.getCenter({ i, j });
	const total = (di: number, dj: number, rule: Parameters<typeof grid.measurePath>[2]) =>
		grid.measurePath([c(0, 0), c(di, dj)], { diagonals: "exact" }, rule).total;

	test("equidistant counts every step as one", () => {
		expect(total(3, 3, "equidistant")).toBe(15);
		expect(total(2, 5, "equidistant")).toBe(25);
	});

	test("alternating 1-2-1 and 2-1-2", () => {
		expect(total(1, 1, "alternating-1-2-1")).toBe(5);
		expect(total(2, 2, "alternating-1-2-1")).toBe(15);
		expect(total(3, 3, "alternating-1-2-1")).toBe(20);
		expect(total(1, 1, "alternating-2-1-2")).toBe(10);
		expect(total(2, 2, "alternating-2-1-2")).toBe(15);
		expect(total(4, 1, "alternating-1-2-1")).toBe(5 * (3 + 1));
	});

	test("alternation carries across waypoints", () => {
		const result = grid.measurePath(
			[c(0, 0), c(1, 1), c(2, 2)],
			{ diagonals: "alternating-1-2-1" },
		);
		expect(result.segments.map((s) => s.distance)).toEqual([5, 10]);
		expect(result.total).toBe(15);
	});

	test("exact, approximate, rectilinear, illegal", () => {
		expect(total(3, 4, "exact")).toBeCloseTo(25);
		expect(total(2, 2, "approximate")).toBe(15);
		expect(total(2, 3, "approximate")).toBe(5 * (1 + 2 * 1.5));
		expect(total(2, 3, "rectilinear")).toBe(25);
		expect(total(2, 3, "illegal")).toBe(25);
	});

	test("cumulative distances grow per segment", () => {
		const result = grid.measurePath([c(0, 0), c(0, 2), c(3, 2)], {
			diagonals: "equidistant",
		});
		expect(result.segments.map((s) => s.cumulativeDistance)).toEqual([10, 25]);
		expect(result.total).toBe(25);
	});
});

describe("gridless", () => {
	test("measures pixel distance in scene units", () => {
		const grid = createGrid(geometry("gridless", { size: 50, distance: 1, units: "m" }));
		expect(
			grid.measurePath([{ x: 0, y: 0 }, { x: 300, y: 400 }], NEUTRAL_MEASUREMENT_POLICY).total,
		).toBeCloseTo(10);
		expect(grid.snap({ x: 13.5, y: 7 }, "center")).toEqual({ x: 13.5, y: 7 });
	});
});

describe("rule measurement policies", () => {
	test("coc7e is exact in metres", () => {
		expect(coc7e.coc7eMeasurementPolicy.diagonals).toBe("exact");
		expect(coc7e.coc7eMeasurementPolicy.defaultUnits).toBe("m");
	});

	test("dnd5r is equidistant at 5 ft and allows the 1-2-1 variant", () => {
		expect(dnd5r.dnd5rMeasurementPolicy.diagonals).toBe("equidistant");
		expect(dnd5r.dnd5rMeasurementPolicy.defaultDistance).toBe(5);
		expect(dnd5r.dnd5rMeasurementPolicy.selectableDiagonals).toContain("alternating-1-2-1");
	});
});

describe("template coverage", () => {
	const grid = createGrid(geometry("square"));
	const center = { policy: { templateCoverage: "center" as const } };

	test("circle covers cells whose centers are inside, boundary inclusive", () => {
		const cells = coveredCells(
			grid,
			{ shape: "circle", x: 500, y: 500, distance: 10, direction: 0 },
			center.policy,
		);
		// 半径 10 尺 = 2 格 = 200px，圆心位于格顶点；格心距为 sqrt((50+100k)^2+...)
		const set = new Set(cells.map((c) => `${c.i},${c.j}`));
		expect(set.has("4,4")).toBe(true);
		expect(set.has("2,2")).toBe(false); // 格心距 sqrt(2)*250 > 200
		expect(cells.length).toBe(
			cells.filter((cell) => {
				const p = grid.getCenter(cell);
				return Math.hypot(p.x - 500, p.y - 500) <= 200 + 1e-6;
			}).length,
		);
	});

	test("boundary points are inside", () => {
		const t = { shape: "circle" as const, x: 0, y: 0, distance: 5, direction: 0 };
		expect(templateContainsPoint(grid, t, { x: 100, y: 0 })).toBe(true);
		expect(templateContainsPoint(grid, t, { x: 100.5, y: 0 })).toBe(false);
	});

	test("cone covers the arc around its direction", () => {
		const cone = { shape: "cone" as const, x: 0, y: 0, distance: 15, angle: 90, direction: 0 };
		expect(templateContainsPoint(grid, cone, { x: 200, y: 0 })).toBe(true);
		expect(templateContainsPoint(grid, cone, { x: 200, y: 190 })).toBe(true);
		expect(templateContainsPoint(grid, cone, { x: 200, y: 210 })).toBe(false);
		expect(templateContainsPoint(grid, cone, { x: -50, y: 0 })).toBe(false);
		expect(templateContainsPoint(grid, cone, { x: 400, y: 0 })).toBe(false);
		// 朝向 350° 与 10° 的环绕比较
		const wrap = { ...cone, direction: 350 };
		expect(templateContainsPoint(grid, wrap, { x: 100, y: 20 })).toBe(true);
	});

	test("ray is a rectangle of length and width", () => {
		const ray = { shape: "ray" as const, x: 0, y: 0, distance: 30, width: 5, direction: 0 };
		expect(templateContainsPoint(grid, ray, { x: 590, y: 49 })).toBe(true);
		expect(templateContainsPoint(grid, ray, { x: 590, y: 51 })).toBe(false);
		expect(templateContainsPoint(grid, ray, { x: -1, y: 0 })).toBe(false);
		const cells = coveredCells(grid, ray, center.policy);
		// 5 尺宽、30 尺长的线，起点在格顶点：覆盖 6 格 × 上下各 1 行的一半 => 行 -1 与 0
		expect(cells.filter((c) => c.i === 0 || c.i === -1).length).toBe(12);
	});

	test("rect spans origin to the diagonal endpoint", () => {
		const rect = { shape: "rect" as const, x: 100, y: 100, distance: 10 * Math.SQRT2, direction: 45 };
		expect(templateContainsPoint(grid, rect, { x: 250, y: 250 })).toBe(true);
		expect(templateContainsPoint(grid, rect, { x: 350, y: 250 })).toBe(false);
	});

	test("touch coverage includes cells with only a vertex inside", () => {
		const t = { shape: "circle" as const, x: 0, y: 0, distance: 5, direction: 0 };
		const centerCells = coveredCells(grid, t, { templateCoverage: "center" });
		const touchCells = coveredCells(grid, t, { templateCoverage: "touch" });
		expect(touchCells.length).toBeGreaterThan(centerCells.length);
	});

	test("gridless scenes have no covered cells but tokens can be tested", () => {
		const gridless = createGrid(geometry("gridless", { size: 50, distance: 1 }));
		const t = { shape: "circle" as const, x: 0, y: 0, distance: 2, direction: 0 };
		expect(coveredCells(gridless, t, center.policy)).toEqual([]);
		expect(tokenCovered(gridless, t, { x: 50, y: -25, width: 1, height: 1 }, center.policy)).toBe(true);
		expect(tokenCovered(gridless, t, { x: 400, y: 0, width: 1, height: 1 }, center.policy)).toBe(false);
	});

	test("token coverage is by token center on square grids", () => {
		const t = { shape: "circle" as const, x: 250, y: 250, distance: 5, direction: 0 };
		expect(tokenCovered(grid, t, { x: 200, y: 200, width: 1, height: 1 }, center.policy)).toBe(true);
		expect(tokenCovered(grid, t, { x: 600, y: 200, width: 1, height: 1 }, center.policy)).toBe(false);
	});
});
