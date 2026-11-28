import type { MeasurementPolicy } from "../../map/types";

/**
 * D&D 5e（2014）测量策略：每格 5 尺，对角线按「等距」（每格都算一格）；
 * 场景可改选 DMG 的 5/10/5 变体或精确距离。模板按格心覆盖。
 */
export const dnd5eMeasurementPolicy: MeasurementPolicy = {
	diagonals: "equidistant",
	selectableDiagonals: ["equidistant", "alternating-1-2-1", "exact"],
	defaultUnits: "ft",
	defaultDistance: 5,
	templateCoverage: "center",
	// 2014 困难地形每移动 1 尺额外消耗 1 尺，对应区域默认倍率 2。
	movementCost: ({ distance, terrainMultiplier }) =>
		distance * terrainMultiplier,
};
