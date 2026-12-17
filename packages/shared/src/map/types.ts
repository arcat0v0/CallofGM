/** 地图网格与测量的基础类型（纯 TS，服务端与客户端共用）。 */

export interface MapPoint {
	x: number;
	y: number;
}

/** 网格偏移坐标：`i` 为行，`j` 为列（与 FVTT 一致）。无网格时为取整像素。 */
export interface GridOffset {
	i: number;
	j: number;
}

export const GRID_TYPES = [
	"square",
	"hex-rows-odd",
	"hex-rows-even",
	"hex-cols-odd",
	"hex-cols-even",
	"gridless",
] as const;
export type GridType = (typeof GRID_TYPES)[number];

/** 对角线计距规则，取值与 FVTT v12 `CONST.GRID_DIAGONALS` 对齐。 */
export const DIAGONAL_RULES = [
	"equidistant",
	"alternating-1-2-1",
	"alternating-2-1-2",
	"exact",
	"approximate",
	"rectilinear",
	"illegal",
] as const;
export type DiagonalRule = (typeof DIAGONAL_RULES)[number];

/** 棋子移动方式：步行 / 飞行 */
export const TOKEN_MOVEMENT_MODES = ["walk", "fly"] as const;
export type TokenMovementMode = (typeof TOKEN_MOVEMENT_MODES)[number];

/** 吸附模式：`center` 格心、`vertex` 格顶点、`center-vertex` 二者中较近者、`none` 不吸附。 */
export type SnapMode = "none" | "center" | "vertex" | "center-vertex";

export interface GridGeometry {
	type: GridType;
	/** 一格的像素尺寸；六角为对边间距 */
	size: number;
	/** 一格代表的场景距离 */
	distance: number;
	units: string;
	offsetX: number;
	offsetY: number;
}

export interface MeasureSegment {
	from: MapPoint;
	to: MapPoint;
	/** 本段按计距规则折算后的格数（可为小数） */
	cells: number;
	/** 本段场景距离 */
	distance: number;
	/** 截至本段末的累计场景距离 */
	cumulativeDistance: number;
}

export interface MeasureResult {
	segments: MeasureSegment[];
	total: number;
}

/**
 * 测量策略（规则职责）。通用代码只调用本接口，不判断具体规则。
 * 具体实现位于 `rules/{ruleId}/measurement.ts`。
 */
export interface MeasurementPolicy {
	/** 规则推荐的对角线规则 */
	diagonals: DiagonalRule;
	/** 场景允许改选的对角线规则（含推荐值） */
	selectableDiagonals: readonly DiagonalRule[];
	defaultUnits: string;
	defaultDistance: number;
	/** 距离档位（如匕首之心的近/远）；无档位概念的规则不提供 */
	rangeBand?(distance: number, scene?: { gridDistance: number; rangeProfile?: string }): string | null;
	/** Optional scene-selectable distance profiles supplied by the rule. */
	rangeProfiles?: readonly { id: string; label: string }[];
	/** 模板覆盖判定：`center` 格心在形状内；`touch` 格心或任一顶点在形状内 */
	templateCoverage: "center" | "touch";
	/** 单段移动消耗（困难地形倍率与移动方式等）；缺省按距离计 */
	movementCost?(segment: {
		distance: number;
		terrainMultiplier: number;
		movementMode?: TokenMovementMode;
	}): number;
}

/** 规则未提供策略时的中性后备：精确欧氏距离，不含任何规则判定 */
export const NEUTRAL_MEASUREMENT_POLICY: MeasurementPolicy = {
	diagonals: "exact",
	selectableDiagonals: DIAGONAL_RULES,
	defaultUnits: "",
	defaultDistance: 1,
	templateCoverage: "center",
};
