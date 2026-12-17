import { z } from "zod";
import { DIAGONAL_RULES, GRID_TYPES } from "./types";

const HexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, "color must be #rrggbb");
const Coordinate = z.number().finite().min(-1_000_000).max(1_000_000);

export const MapGridType = z.enum(GRID_TYPES);
export const MapDiagonalRule = z.enum(DIAGONAL_RULES);

export const MapGridConfig = z.object({
	type: MapGridType.default("square"),
	/** 一格的像素尺寸；六角为对边间距 */
	size: z.number().finite().min(10).max(1000).default(100),
	/** 一格代表的场景距离 */
	distance: z.number().finite().positive().max(10_000).default(5),
	units: z.string().trim().max(16).default("ft"),
	color: HexColor.default("#000000"),
	alpha: z.number().min(0).max(1).default(0.35),
	offsetX: Coordinate.default(0),
	offsetY: Coordinate.default(0),
});
export type MapGridConfig = z.infer<typeof MapGridConfig>;

export const MapMediaLayer = z.object({
	assetId: z.string().min(1).max(64),
	kind: z.enum(["image", "video"]).default("image"),
	width: z.number().int().min(1).max(32_768),
	height: z.number().int().min(1).max(32_768),
	tint: HexColor.optional(),
});
export type MapMediaLayer = z.infer<typeof MapMediaLayer>;

export const MapInitialView = z.object({
	x: Coordinate,
	y: Coordinate,
	scale: z.number().finite().min(0.05).max(10),
});
export type MapInitialView = z.infer<typeof MapInitialView>;

/** 手动迷雾（P2）：启用后整张场景默认被遮住，由 `fogReveals` 序列逐步揭开 / 遮蔽 */
export const MapFogConfig = z.object({
	enabled: z.boolean().default(false),
});
export type MapFogConfig = z.infer<typeof MapFogConfig>;

export const MapGlobalLight = z.object({
	enabled: z.boolean().default(false),
	threshold: z.number().min(0).max(1).default(1),
});
export type MapGlobalLight = z.infer<typeof MapGlobalLight>;

export const MapFogColors = z.object({
	explored: HexColor.default("#1c1b1f"),
	unexplored: HexColor.default("#000000"),
});
export type MapFogColors = z.infer<typeof MapFogColors>;
export const MapWeatherType = z.enum([
	"none", "rain", "snow", "fog", "leaves", "fireflies", "ash",
]);
export const MapWeatherConfig = z.object({
	type: MapWeatherType.default("none"),
	intensity: z.number().min(0).max(1).default(0.5),
	/** 屏幕坐标，0° 向右，顺时针增加 */
	windDirection: z.number().min(0).max(360).default(0),
	windSpeed: z.number().min(0).max(1).default(0),
});
export type MapWeatherConfig = z.infer<typeof MapWeatherConfig>;

export const MapLevelId = z.string().min(1).max(64);
export const MapDocumentLevelId = MapLevelId.nullable().optional();

export const MapLevel = z.object({
	id: MapLevelId,
	name: z.string().trim().min(1).max(80),
	bottom: z.number().min(-10_000).max(10_000),
	top: z.number().min(-10_000).max(10_000),
	background: MapMediaLayer.nullable().optional(),
	/** 本层独立初始视角；`null` 表示显式自适应（不继承旧地图全局 initialView），`undefined` 兼容回退到全局 initialView */
	initialView: MapInitialView.nullable().optional(),
}).refine(({ bottom, top }) => bottom < top, { path: ["top"], message: "Invalid elevation range" });
export type MapLevel = z.infer<typeof MapLevel>;

/** 没有底图时的画布像素尺寸 */
export const DEFAULT_MAP_CANVAS = { width: 4000, height: 3000 } as const;

/** 地图配置（`scenes.map_json` 与 `session_scenes.map_json`）。 */
export const MapConfig = z.object({
	grid: MapGridConfig.default(() => MapGridConfig.parse({})),
	background: MapMediaLayer.nullable().default(null),
	foreground: MapMediaLayer.nullable().default(null),
	/** 无底图时的画布尺寸 */
	canvas: z
		.object({
			width: z.number().int().min(200).max(32_768),
			height: z.number().int().min(200).max(32_768),
		})
		.default({ ...DEFAULT_MAP_CANVAS }),
	/** 画布四周留白占场景尺寸的比例 */
	padding: z.number().min(0).max(0.5).default(0.25),
	initialView: MapInitialView.optional(),
	/** 基底（地面）独立初始视角；`null` 表示基底显式自适应且不改动旧地图全局 `initialView` 回退 */
	baseInitialView: MapInitialView.nullable().optional(),
	backgroundColor: HexColor.default("#1c1b1f"),
	measurement: z.object({
		diagonals: MapDiagonalRule.optional(),
		rangeProfile: z.string().min(1).max(64).optional(),
	}).default({}),
	/** 手动迷雾开关；旧配置没有该字段时视为关闭 */
	fog: MapFogConfig.default(() => MapFogConfig.parse({})),
	tokenVision: z.boolean().default(false),
	fogExploration: z.boolean().default(false),
	/** P2 预留的布尔值仍作为全局光照开关读取。 */
	globalLight: z.preprocess(
		(value) => typeof value === "boolean" ? { enabled: value } : value,
		MapGlobalLight.prefault({}),
	),
	darkness: z.number().min(0).max(1).default(0),
	fogColors: MapFogColors.prefault({}),
	levels: z.array(MapLevel).max(32).refine(
		(levels) => new Set(levels.map(({ id }) => id)).size === levels.length,
		"Duplicate level ID",
	).default([]),
	showLowerLevels: z.boolean().default(false),
	weather: MapWeatherConfig.default(() => MapWeatherConfig.parse({})),
});
export type MapConfig = z.infer<typeof MapConfig>;

export function defaultMapConfig(overrides: Partial<MapConfig> = {}): MapConfig {
	return MapConfig.parse(overrides);
}

/** 场景矩形（不含留白）的像素尺寸 */
export function mapSceneSize(config: MapConfig): { width: number; height: number } {
	return config.background
		? { width: config.background.width, height: config.background.height }
		: { ...config.canvas };
}

/** 含留白的画布矩形（场景矩形与留白，坐标系原点在场景矩形左上角） */
export function mapCanvasRect(config: MapConfig): {
	x: number;
	y: number;
	width: number;
	height: number;
} {
	const { width, height } = mapSceneSize(config);
	const padX = Math.round(width * config.padding);
	const padY = Math.round(height * config.padding);
	return { x: -padX, y: -padY, width: width + padX * 2, height: height + padY * 2 };
}
