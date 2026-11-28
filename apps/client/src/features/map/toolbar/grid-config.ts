/**
 * 场景网格设置的编辑逻辑（纯函数）：把表单里的补丁合进 `MapConfig.grid` 并用共享 schema 校验，
 * 由 GM 工具栏的「场景设置」面板调用，结果经 `scene-map:update` 提交。
 */
import { GRID_TYPES, type MapConfig, MapGridConfig } from "@cogm/shared";

export type GridPatch = Partial<
	Pick<
		MapGridConfig,
		"type" | "size" | "distance" | "units" | "color" | "alpha" | "offsetX" | "offsetY"
	>
>;

export const GRID_TYPE_OPTIONS = GRID_TYPES;

/** 面板里各数值字段的取值范围（与共享 schema 一致，偏移额外限制在 ±5000 的实用范围） */
export const GRID_LIMITS = {
	size: { min: 10, max: 1000 },
	distance: { min: 0.1, max: 10_000 },
	alpha: { min: 0, max: 1 },
	offset: { min: -5000, max: 5000 },
} as const;

/**
 * 把补丁合进配置；字段不合法（共享 schema 拒绝）时返回 null，调用方应保持原配置。
 * 单位去掉首尾空白；空单位允许（无量纲场景）。
 */
export function applyGridPatch(
	config: MapConfig,
	patch: GridPatch,
): MapConfig | null {
	const merged = {
		...config.grid,
		...patch,
		...(patch.units !== undefined ? { units: patch.units.trim() } : {}),
	};
	const parsed = MapGridConfig.safeParse(merged);
	if (!parsed.success) {
		return null;
	}
	return { ...config, grid: parsed.data };
}

/** 补丁是否真的改变了网格（避免提交无意义的命令） */
export function gridPatchChanges(config: MapConfig, patch: GridPatch): boolean {
	return (Object.keys(patch) as Array<keyof GridPatch>).some(
		(key) => patch[key] !== undefined && patch[key] !== config.grid[key],
	);
}
