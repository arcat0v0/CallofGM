/**
 * 地图编辑器侧栏（两点对齐与画布留白）对 `MapConfig` 的改动（纯函数）。
 * 网格类型、尺寸、距离、颜色等由工具栏的「场景设置」面板编辑（同一个面板团内也在用），
 * 这里只处理工具栏没有的两项：按两点反推的网格尺寸 / 偏移，以及画布四周的留白比例。
 */
import { type GridPatch, applyGridPatch } from "@/features/map/toolbar/grid-config";
import { MapConfig } from "@cogm/shared";

/** 两点对齐的结果合进网格；不合法（共享 schema 拒绝）时返回 null */
export function applyAlignment(
	config: MapConfig,
	result: Required<Pick<GridPatch, "size" | "offsetX" | "offsetY">>,
): MapConfig | null {
	return applyGridPatch(config, result);
}

/** 画布留白（0–0.5）；超出范围返回 null */
export function applyPadding(config: MapConfig, padding: number): MapConfig | null {
	const parsed = MapConfig.safeParse({ ...config, padding });
	return parsed.success ? parsed.data : null;
}
