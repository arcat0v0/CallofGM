import type { MeasurementPolicy } from "../../map/types";

/** CoC 7e 测量策略：精确欧氏距离，单位米；无距离档位；模板按格心覆盖 */
export const coc7eMeasurementPolicy: MeasurementPolicy = {
	diagonals: "exact",
	selectableDiagonals: ["exact", "equidistant"],
	defaultUnits: "m",
	defaultDistance: 1,
	templateCoverage: "center",
	movementCost: ({ distance, terrainMultiplier }) => distance * terrainMultiplier,
};

