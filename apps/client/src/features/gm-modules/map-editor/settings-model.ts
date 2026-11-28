/**
 * 地图编辑器里网格设置表单与 `MapConfig` 之间的转换（纯函数）。
 * 表单只拥有网格与留白；迷雾开关、底图、初始视角等其余配置原样保留。
 */
import { MapConfig } from "@cogm/shared";
import type { GridFormValue } from "../map-wizard/grid-form";
import { validateGrid } from "../map-wizard/wizard-model";

export function formFromConfig(config: MapConfig): GridFormValue {
	const { type, size, distance, units, color, alpha, offsetX, offsetY } = config.grid;
	return {
		grid: { type, size, distance, units, color, alpha, offsetX, offsetY },
		padding: config.padding,
	};
}

/**
 * 把表单应用到配置上；表单还有非法字段（输入到一半）时返回 null，调用方不改动存储也不保存。
 */
export function applyGridForm(config: MapConfig, form: GridFormValue): MapConfig | null {
	if (Object.keys(validateGrid(form.grid, form.padding)).length > 0) {
		return null;
	}
	const parsed = MapConfig.safeParse({
		...config,
		grid: { ...config.grid, ...form.grid, units: form.grid.units.trim() },
		padding: form.padding,
	});
	return parsed.success ? parsed.data : null;
}
