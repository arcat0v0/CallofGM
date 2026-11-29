/**
 * 测量模板的参数、默认值与取值范围（纯函数）。
 * 取值范围与 `TemplateData`（`@cogm/shared`）的 zod 约束一致，面板与工具只在这里夹取一次。
 */
import {
	DEFAULT_CONE_ANGLE,
	type MapGrid,
	TEMPLATE_SHAPES,
	type TemplateGeometry,
	type TemplateShape,
} from "@cogm/shared";
import type { MapColorName, MapColorResolver } from "../engine/colors";

export { TEMPLATE_SHAPES };
export type { TemplateShape };

/** 可编辑的模板参数（与 `templates` 文档字段同名） */
export interface TemplateParams {
	shape: TemplateShape;
	/** 场景距离：圆半径 / 锥与线的长度 / 矩形对角线 */
	distance: number;
	/** 锥的张角（度） */
	angle: number;
	/** 朝向（度，0 指向右，顺时针） */
	direction: number;
	/** 线的宽度（场景距离） */
	width: number;
	/** `#rrggbb` */
	color: string;
}

export const TEMPLATE_LIMITS = {
	distance: { min: 0.1, max: 100_000 },
	angle: { min: 1, max: 360 },
	width: { min: 0.1, max: 10_000 },
} as const;

/** 默认长度：三格 */
export const DEFAULT_TEMPLATE_CELLS = 3;

export function defaultTemplateDistance(grid: MapGrid): number {
	return grid.distance * DEFAULT_TEMPLATE_CELLS;
}

/** 线的默认宽度：一格 */
export function defaultTemplateWidth(grid: MapGrid): number {
	return grid.distance;
}

export const DEFAULT_TEMPLATE_ANGLE = DEFAULT_CONE_ANGLE;

/** 面板里的颜色预设（语义色阶，实际 `#rrggbb` 在使用时从当前主题解析） */
export const TEMPLATE_COLOR_PRESETS = [
	"toneWarning",
	"toneDanger",
	"toneSuccess",
	"toneInfo",
	"toneAccent",
	"toneTertiary",
] as const satisfies readonly MapColorName[];
export type TemplateColorPreset = (typeof TEMPLATE_COLOR_PRESETS)[number];

/** 默认颜色预设 */
export const DEFAULT_TEMPLATE_COLOR_PRESET: TemplateColorPreset = "toneWarning";

/** `0xRRGGBB` → `#rrggbb` */
export function colorToHex(color: number): string {
	return `#${(color & 0xffffff).toString(16).padStart(6, "0")}`;
}

/** 颜色预设在当前主题下的 `#rrggbb`（模板文档里存的是十六进制色值） */
export function presetHex(
	colors: Pick<MapColorResolver, "get">,
	preset: TemplateColorPreset,
): string {
	return colorToHex(colors.get(preset).color);
}

export function clampNumber(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, value));
}

/** 规范化 / 夹取一组参数，保证提交时满足协议约束 */
export function clampTemplateParams(params: TemplateParams): TemplateParams {
	return {
		...params,
		distance: clampNumber(
			params.distance,
			TEMPLATE_LIMITS.distance.min,
			TEMPLATE_LIMITS.distance.max,
		),
		angle: clampNumber(
			params.angle,
			TEMPLATE_LIMITS.angle.min,
			TEMPLATE_LIMITS.angle.max,
		),
		width: clampNumber(
			params.width,
			TEMPLATE_LIMITS.width.min,
			TEMPLATE_LIMITS.width.max,
		),
		direction: ((params.direction % 360) + 360) % 360,
	};
}

/** 参数 → 几何（圆无张角 / 宽度，锥无宽度，线无张角，多余字段不进几何） */
export function paramsToGeometry(
	params: TemplateParams,
	origin: { x: number; y: number },
): TemplateGeometry {
	const geometry: TemplateGeometry = {
		shape: params.shape,
		x: origin.x,
		y: origin.y,
		distance: params.distance,
		direction: params.direction,
	};
	if (params.shape === "cone") {
		geometry.angle = params.angle;
	}
	if (params.shape === "ray") {
		geometry.width = params.width;
	}
	return geometry;
}

/** 各形状是否使用某个参数（面板据此显示字段） */
export function usesAngle(shape: TemplateShape): boolean {
	return shape === "cone";
}

export function usesWidth(shape: TemplateShape): boolean {
	return shape === "ray";
}

/** 圆没有朝向 */
export function usesDirection(shape: TemplateShape): boolean {
	return shape !== "circle";
}
