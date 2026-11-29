import { describe, expect, test } from "bun:test";
import { createGrid, type GridType } from "@cogm/shared";
import {
	alignCountFields,
	alignGrid,
	circularMeanMod,
	type GridAlignResult,
	suggestCellCounts,
} from "../src/features/map/align/grid-align";

type Ok = Extract<GridAlignResult, { ok: true }>;

function expectOk(result: GridAlignResult): Ok {
	if (!result.ok) {
		throw new Error(`expected success, got ${result.error}`);
	}
	return result;
}

describe("circularMeanMod", () => {
	test("averages phases across the wrap point", () => {
		expect(circularMeanMod([0.2, 99.8], 100)).toBeCloseTo(0, 1);
		expect(circularMeanMod([10, 20], 100)).toBeCloseTo(15, 5);
		expect(circularMeanMod([-5, 5], 100)).toBeCloseTo(0, 5);
	});

	test("opposite phases fall back to the first value instead of NaN", () => {
		expect(circularMeanMod([0, 50], 100)).toBeGreaterThanOrEqual(0);
	});
});

describe("square grid alignment", () => {
	test("recovers size and offset from two intersections on the same row", () => {
		// 网格：尺寸 70、偏移 (13, 21)；点在交点 (列 2, 行 3) 与 (列 9, 行 3)
		const a = { x: 13 + 2 * 70, y: 21 + 3 * 70 };
		const b = { x: 13 + 9 * 70, y: 21 + 3 * 70 };
		const result = expectOk(
			alignGrid({ type: "square", a, b, cols: 7, rows: 0 }),
		);
		expect(result.size).toBe(70);
		expect(result.offsetX).toBeCloseTo(13, 5);
		expect(result.offsetY).toBeCloseTo(21, 5);
		expect(result.skew).toBe(0);
	});

	test("averages horizontal and vertical estimates for a diagonal pair", () => {
		const a = { x: 40, y: 55 };
		const b = { x: 40 + 4 * 64, y: 55 + 3 * 64 };
		const result = expectOk(alignGrid({ type: "square", a, b, cols: 4, rows: 3 }));
		expect(result.size).toBe(64);
		expect(result.offsetX).toBeCloseTo(40 % 64, 5);
		expect(result.offsetY).toBeCloseTo(55 % 64, 5);
	});

	test("the order of the two points does not matter", () => {
		const a = { x: 100, y: 100 };
		const b = { x: 520, y: 100 };
		const forward = expectOk(alignGrid({ type: "square", a, b, cols: 6, rows: 0 }));
		const backward = expectOk(
			alignGrid({ type: "square", a: b, b: a, cols: 6, rows: 0 }),
		);
		expect(backward).toEqual(forward);
	});

	test("click error is shared between both points, not dumped on the first", () => {
		// 真实网格 100px、偏移 0；点击误差 +3 / -3
		const result = expectOk(
			alignGrid({
				type: "square",
				a: { x: 303, y: 200 },
				b: { x: 697, y: 200 },
				cols: 4,
				rows: 0,
			}),
		);
		expect(result.size).toBeCloseTo(98.5, 2);
		// 偏移是两点相位的平均，而不是第一个点的 303 % 98.5
		expect(result.offsetX).toBeCloseTo(circularMeanMod([303, 697], 98.5), 1);
	});

	test("flags a stretched background when the axes disagree", () => {
		const result = expectOk(
			alignGrid({
				type: "square",
				a: { x: 0, y: 0 },
				b: { x: 500, y: 600 },
				cols: 5,
				rows: 5,
			}),
		);
		expect(result.size).toBe(110);
		expect(result.skew).toBeGreaterThan(0.05);
	});

	test("reports unusable input instead of throwing", () => {
		const base = { type: "square" as const, a: { x: 0, y: 0 }, b: { x: 300, y: 0 } };
		expect(alignGrid({ ...base, cols: 0, rows: 0 })).toEqual({
			ok: false,
			error: "invalid-count",
		});
		expect(alignGrid({ ...base, cols: 1.5, rows: 0 })).toEqual({
			ok: false,
			error: "invalid-count",
		});
		expect(alignGrid({ ...base, cols: -2, rows: 0 })).toEqual({
			ok: false,
			error: "invalid-count",
		});
		expect(alignGrid({ ...base, b: base.a, cols: 3, rows: 0 })).toEqual({
			ok: false,
			error: "same-point",
		});
		// 3 像素一格、3000 像素一格都超出范围
		expect(alignGrid({ ...base, cols: 100, rows: 0 })).toEqual({
			ok: false,
			error: "out-of-range",
		});
		expect(alignGrid({ ...base, b: { x: 3000, y: 0 }, cols: 1, rows: 0 })).toEqual({
			ok: false,
			error: "out-of-range",
		});
		expect(
			alignGrid({ ...base, a: { x: Number.NaN, y: 0 }, cols: 1, rows: 0 }),
		).toEqual({ ok: false, error: "same-point" });
	});
});

describe("hex grid alignment", () => {
	const HEX_TYPES: GridType[] = [
		"hex-rows-odd",
		"hex-rows-even",
		"hex-cols-odd",
		"hex-cols-even",
	];

	for (const type of HEX_TYPES) {
		test(`${type}: recovers a grid that reproduces the picked centers`, () => {
			const rowType = type.startsWith("hex-rows");
			const truth = createGrid({
				type,
				size: 72,
				distance: 5,
				units: "ft",
				offsetX: 31,
				offsetY: 17,
			});
			// 沿主轴相隔 6 格：行式取同一行（i 相同），列式取同一列（j 相同）
			const from = { i: 4, j: 3 };
			const to = rowType ? { i: 4, j: 9 } : { i: 10, j: 3 };
			const a = truth.getCenter(from);
			const b = truth.getCenter(to);

			const result = expectOk(
				alignGrid({
					type: type as "hex-rows-odd",
					a,
					b,
					cols: rowType ? 6 : 0,
					rows: rowType ? 0 : 6,
				}),
			);
			expect(result.size).toBe(72);

			const fitted = createGrid({
				type,
				size: result.size,
				distance: 5,
				units: "ft",
				offsetX: result.offsetX,
				offsetY: result.offsetY,
			});
			// 反推出来的网格，两个点仍然是格心
			for (const point of [a, b]) {
				const center = fitted.getCenter(fitted.getOffset(point));
				expect(Math.hypot(center.x - point.x, center.y - point.y)).toBeLessThan(0.1);
			}
			// 偏移被规范到一个周期内
			expect(result.offsetX).toBeGreaterThanOrEqual(0);
			expect(result.offsetY).toBeGreaterThanOrEqual(0);
		});
	}

	test("rejects a pair that is not on the main axis", () => {
		const result = alignGrid({
			type: "hex-rows-odd",
			a: { x: 100, y: 100 },
			b: { x: 100, y: 500 },
			cols: 4,
			rows: 0,
		});
		expect(result).toEqual({ ok: false, error: "off-axis" });
		const cols = alignGrid({
			type: "hex-cols-odd",
			a: { x: 100, y: 100 },
			b: { x: 500, y: 100 },
			cols: 0,
			rows: 4,
		});
		expect(cols).toEqual({ ok: false, error: "off-axis" });
	});

	test("tolerates a slightly tilted pick and uses the straight-line distance", () => {
		const result = expectOk(
			alignGrid({
				type: "hex-rows-odd",
				a: { x: 100, y: 100 },
				b: { x: 460, y: 112 },
				cols: 5,
				rows: 0,
			}),
		);
		expect(result.size).toBeCloseTo(Math.hypot(360, 12) / 5, 1);
	});

	test("needs a positive step count along the main axis", () => {
		expect(
			alignGrid({
				type: "hex-rows-odd",
				a: { x: 0, y: 0 },
				b: { x: 300, y: 0 },
				cols: 0,
				rows: 5,
			}),
		).toEqual({ ok: false, error: "invalid-count" });
	});
});

describe("count suggestions", () => {
	test("rounds the picked distance to the current grid size", () => {
		expect(
			suggestCellCounts("square", { x: 0, y: 0 }, { x: 690, y: 205 }, 100),
		).toEqual({ cols: 7, rows: 2 });
		// 两点几乎重合时也给出可提交的默认值
		expect(
			suggestCellCounts("square", { x: 0, y: 0 }, { x: 3, y: 2 }, 100),
		).toEqual({ cols: 1, rows: 0 });
	});

	test("hex grids only fill the main axis", () => {
		expect(
			suggestCellCounts("hex-rows-odd", { x: 0, y: 0 }, { x: 500, y: 20 }, 100),
		).toEqual({ cols: 5, rows: 0 });
		expect(
			suggestCellCounts("hex-cols-even", { x: 0, y: 0 }, { x: 20, y: 300 }, 100),
		).toEqual({ cols: 0, rows: 3 });
	});

	test("which count fields apply depends on the grid type", () => {
		expect(alignCountFields("square")).toEqual({ cols: true, rows: true });
		expect(alignCountFields("hex-rows-even")).toEqual({ cols: true, rows: false });
		expect(alignCountFields("hex-cols-odd")).toEqual({ cols: false, rows: true });
	});
});
