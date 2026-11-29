/**
 * 网格两点对齐（纯函数）：在底图上点两个已知相隔若干格的位置，反推网格尺寸与偏移。
 *
 * 约定（与 `@cogm/shared` 的网格几何一致）：
 * - 方格：两点是网格交点（格角），相隔 `cols` 列 / `rows` 行（均为非负整数，不全为 0）。
 *   横向与纵向都给出时两个估计取平均，差异过大（底图拉伸 / 倾斜）用 `skew` 提示。
 * - 六角：两点是格心，沿网格的主轴（行式沿横向、列式沿纵向）相隔若干格，格数放在
 *   `cols`（行式）/ `rows`（列式）。主轴上相邻格心距离恒为 `size`（对边间距）。
 * - 偏移取两点对网格周期的圆周平均值，把点击误差分摊到两点，而不是全部算在第一个点上。
 *
 * 不依赖 Pixi 与 React，可单测。
 */
import { createGrid, type GridType, type MapPoint } from "@cogm/shared";

export type AlignableGridType = Exclude<GridType, "gridless">;

/** 与 `MapGridConfig.size` 的取值范围一致 */
export const GRID_SIZE_RANGE = { min: 10, max: 1000 } as const;

/** 两点连线偏离六角主轴超过该角度视为选错了方向 */
const HEX_MAX_TILT_DEGREES = 15;
/** 横纵估计相差超过该比例时提示底图可能被拉伸 */
export const SKEW_WARNING_RATIO = 0.05;

const SQRT3 = Math.sqrt(3);

export interface GridAlignInput {
	type: AlignableGridType;
	a: MapPoint;
	b: MapPoint;
	/** 方格：横向相隔列数；行式六角：沿行相隔格数 */
	cols: number;
	/** 方格：纵向相隔行数；列式六角：沿列相隔格数 */
	rows: number;
}

export type GridAlignError =
	/** 两点重合（或相距不足一像素） */
	| "same-point"
	/** 格数不是正整数 / 方格横纵都为 0 */
	| "invalid-count"
	/** 六角两点连线偏离了主轴 */
	| "off-axis"
	/** 推出的格子尺寸超出允许范围（十到一千像素） */
	| "out-of-range";

export type GridAlignResult =
	| {
			ok: true;
			size: number;
			offsetX: number;
			offsetY: number;
			/** 横纵估计的相对差（0 表示一致；只有一个方向时为 0） */
			skew: number;
	  }
	| { ok: false; error: GridAlignError };

export function isHexType(type: GridType): boolean {
	return type.startsWith("hex-");
}

/** 六角是否为行式（尖顶，主轴横向） */
function isRowType(type: AlignableGridType): boolean {
	return type.startsWith("hex-rows");
}

function positiveMod(value: number, period: number): number {
	return ((value % period) + period) % period;
}

/** 取一组相位（对同一周期取模）的圆周平均，避免 0.1 与 99.9 被平均成 50 */
export function circularMeanMod(values: readonly number[], period: number): number {
	let sin = 0;
	let cos = 0;
	for (const value of values) {
		const angle = (2 * Math.PI * positiveMod(value, period)) / period;
		sin += Math.sin(angle);
		cos += Math.cos(angle);
	}
	if (Math.abs(sin) < 1e-9 && Math.abs(cos) < 1e-9) {
		return positiveMod(values[0] ?? 0, period);
	}
	return positiveMod((Math.atan2(sin, cos) * period) / (2 * Math.PI), period);
}

function isPositiveInteger(value: number): boolean {
	return Number.isInteger(value) && value > 0;
}

function round2(value: number): number {
	return Math.round(value * 100) / 100;
}

/** 方格：交点对齐 */
function alignSquare(input: GridAlignInput): GridAlignResult {
	const { a, b, cols, rows } = input;
	if (
		!Number.isInteger(cols) ||
		!Number.isInteger(rows) ||
		cols < 0 ||
		rows < 0 ||
		cols + rows === 0
	) {
		return { ok: false, error: "invalid-count" };
	}
	const dx = Math.abs(b.x - a.x);
	const dy = Math.abs(b.y - a.y);
	const estimates: number[] = [];
	if (cols > 0) {
		estimates.push(dx / cols);
	}
	if (rows > 0) {
		estimates.push(dy / rows);
	}
	const size = estimates.reduce((sum, value) => sum + value, 0) / estimates.length;
	if (!(size >= GRID_SIZE_RANGE.min && size <= GRID_SIZE_RANGE.max)) {
		return { ok: false, error: size < 1 ? "same-point" : "out-of-range" };
	}
	const skew =
		estimates.length === 2
			? Math.abs((estimates[0] as number) - (estimates[1] as number)) / size
			: 0;
	return {
		ok: true,
		size: round2(size),
		offsetX: round2(circularMeanMod([a.x, b.x], size)),
		offsetY: round2(circularMeanMod([a.y, b.y], size)),
		skew,
	};
}

/** 六角：两个格心沿主轴相隔若干格 */
function alignHex(input: GridAlignInput): GridAlignResult {
	const { type, a, b } = input;
	const rowType = isRowType(type);
	const steps = rowType ? input.cols : input.rows;
	if (!isPositiveInteger(steps)) {
		return { ok: false, error: "invalid-count" };
	}
	const dx = b.x - a.x;
	const dy = b.y - a.y;
	const distance = Math.hypot(dx, dy);
	if (distance < 1) {
		return { ok: false, error: "same-point" };
	}
	const along = rowType ? Math.abs(dx) : Math.abs(dy);
	const tilt = Math.acos(Math.min(1, along / distance)) * (180 / Math.PI);
	if (tilt > HEX_MAX_TILT_DEGREES) {
		return { ok: false, error: "off-axis" };
	}
	const size = distance / steps;
	if (!(size >= GRID_SIZE_RANGE.min && size <= GRID_SIZE_RANGE.max)) {
		return { ok: false, error: "out-of-range" };
	}
	// 让第一个点落在偏移 (0,0) 格的格心上；四种六角的差别全部被偏移吸收
	const rounded = round2(size);
	const origin = createGrid({
		type,
		size: rounded,
		distance: 1,
		units: "",
		offsetX: 0,
		offsetY: 0,
	}).getCenter({ i: 0, j: 0 });
	// 周期：沿主轴一格；垂直主轴两排（两排后奇偶排列重复）
	const crossPeriod = rounded * SQRT3;
	const periodX = rowType ? rounded : crossPeriod;
	const periodY = rowType ? crossPeriod : rounded;
	return {
		ok: true,
		size: rounded,
		offsetX: round2(circularMeanMod([a.x - origin.x, b.x - origin.x], periodX)),
		offsetY: round2(circularMeanMod([a.y - origin.y, b.y - origin.y], periodY)),
		skew: 0,
	};
}

/**
 * 由两个已知点推算网格尺寸与偏移。失败时返回错误码（由 UI 译成提示），不抛异常。
 * 无网格没有对齐的意义，调用方不应传入。
 */
export function alignGrid(input: GridAlignInput): GridAlignResult {
	if (
		!Number.isFinite(input.a.x) ||
		!Number.isFinite(input.a.y) ||
		!Number.isFinite(input.b.x) ||
		!Number.isFinite(input.b.y)
	) {
		return { ok: false, error: "same-point" };
	}
	return isHexType(input.type) ? alignHex(input) : alignSquare(input);
}

/**
 * 按当前网格尺寸为两点预填「相隔几格」：用户只需微调。
 * 方格横纵各自取整；六角只填主轴。
 */
export function suggestCellCounts(
	type: AlignableGridType,
	a: MapPoint,
	b: MapPoint,
	size: number,
): { cols: number; rows: number } {
	const safeSize = size > 0 ? size : 1;
	const cols = Math.round(Math.abs(b.x - a.x) / safeSize);
	const rows = Math.round(Math.abs(b.y - a.y) / safeSize);
	if (!isHexType(type)) {
		return cols + rows === 0 ? { cols: 1, rows: 0 } : { cols, rows };
	}
	const steps = Math.max(1, isRowType(type) ? cols : rows);
	return isRowType(type) ? { cols: steps, rows: 0 } : { cols: 0, rows: steps };
}

/** 两点对应的输入框在当前网格类型下哪些需要填写 */
export function alignCountFields(type: AlignableGridType): {
	cols: boolean;
	rows: boolean;
} {
	if (!isHexType(type)) {
		return { cols: true, rows: true };
	}
	return isRowType(type) ? { cols: true, rows: false } : { cols: false, rows: true };
}
