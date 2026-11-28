/**
 * 测量上下文（纯函数）：把场景网格配置与规则的 `MeasurementPolicy` 合成一次测量所需的全部输入。
 * 通用代码只经 `MeasurementPolicy` 取距离规则 / 单位 / 档位，不认识任何具体规则。
 */
import {
	type DiagonalRule,
	type MapConfig,
	type RegionData,
	type MapGrid,
	type MeasurementPolicy,
	NEUTRAL_MEASUREMENT_POLICY,
} from "@cogm/shared";
import { gridFromConfig } from "../engine/renderers/grid-lines";

export interface MeasureContext {
	grid: MapGrid;
	regions?: readonly RegionData[];
	policy: MeasurementPolicy;
	/** 实际使用的对角线规则：场景改选且规则允许则取场景值，否则取规则推荐值 */
	diagonals: DiagonalRule;
	/** 显示用单位：场景网格的单位，场景未设置时退回规则默认单位 */
	units: string;
	rangeProfile?: string;
}

export function resolveDiagonals(
	config: Pick<MapConfig, "measurement">,
	policy: MeasurementPolicy,
): DiagonalRule {
	const chosen = config.measurement.diagonals;
	return chosen !== undefined && policy.selectableDiagonals.includes(chosen)
		? chosen
		: policy.diagonals;
}

export function createMeasureContext(
	config: MapConfig,
	policy: MeasurementPolicy | null,
	regions?: readonly RegionData[],
): MeasureContext {
	const effective = policy ?? NEUTRAL_MEASUREMENT_POLICY;
	return {
		grid: gridFromConfig(config.grid),
		policy: effective,
		regions,
		diagonals: resolveDiagonals(config, effective),
		units: config.grid.units || effective.defaultUnits,
		rangeProfile: config.measurement.rangeProfile,
	};
}
