/**
 * 视图数学（纯函数）：场景坐标系下的视口变换、缩放范围、夹取与初始视图。
 *
 * 约定：场景坐标原点在场景矩形左上角，画布矩形（场景 + 留白）可能含负坐标。
 * `ViewTransform` 为「场景坐标 → 屏幕像素」的仿射：screen = world * scale + (x, y)。
 */
import {
	type MapConfig,
	type MapPoint,
	mapCanvasRect,
	mapSceneSize,
} from "@cogm/shared";

export type { MapPoint };

export interface Rect {
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface ScreenSize {
	width: number;
	height: number;
}

export interface ViewTransform {
	x: number;
	y: number;
	scale: number;
}

/** 以场景坐标表达的视图：中心点 + 缩放 */
export interface ViewState {
	center: MapPoint;
	scale: number;
}

/** 缩放上限：一个场景像素最多放大到屏幕上的倍数 */
export const MAX_VIEW_SCALE = 4;

/** 把矩形完整放进屏幕所需的缩放（contain） */
export function fitScale(screen: ScreenSize, rect: Rect): number {
	if (rect.width <= 0 || rect.height <= 0) {
		return 1;
	}
	return Math.min(screen.width / rect.width, screen.height / rect.height);
}

/** 缩放范围：下限为整张画布恰好放进屏幕，上限为 MAX_VIEW_SCALE */
export function zoomLimits(
	screen: ScreenSize,
	canvas: Rect,
): { min: number; max: number } {
	const max = MAX_VIEW_SCALE;
	const min = Math.min(fitScale(screen, canvas), max);
	return { min, max };
}

export function clampScale(
	scale: number,
	limits: { min: number; max: number },
): number {
	return Math.min(limits.max, Math.max(limits.min, scale));
}

export function visibleRect(t: ViewTransform, screen: ScreenSize): Rect {
	return {
		x: -t.x / t.scale,
		y: -t.y / t.scale,
		width: screen.width / t.scale,
		height: screen.height / t.scale,
	};
}

export function viewCenter(t: ViewTransform, screen: ScreenSize): MapPoint {
	return {
		x: (screen.width / 2 - t.x) / t.scale,
		y: (screen.height / 2 - t.y) / t.scale,
	};
}

export function transformForView(
	view: ViewState,
	screen: ScreenSize,
): ViewTransform {
	return {
		x: screen.width / 2 - view.center.x * view.scale,
		y: screen.height / 2 - view.center.y * view.scale,
		scale: view.scale,
	};
}

/** 场景坐标 → 画布内的屏幕坐标（CSS 像素）；HUD 等 DOM 浮层据此定位 */
export function sceneToScreen(
	point: MapPoint,
	view: ViewState,
	screen: ScreenSize,
): MapPoint {
	const t = transformForView(view, screen);
	return { x: point.x * t.scale + t.x, y: point.y * t.scale + t.y };
}

/** 画布内的屏幕坐标 → 场景坐标（拖放落点、触摸点换算） */
export function screenToScene(
	point: MapPoint,
	view: ViewState,
	screen: ScreenSize,
): MapPoint {
	const t = transformForView(view, screen);
	return { x: (point.x - t.x) / t.scale, y: (point.y - t.y) / t.scale };
}

/** 单轴夹取：内容比屏幕小时居中，否则保证屏幕不越出内容 */
function clampAxis(
	offset: number,
	scale: number,
	screenLength: number,
	boundsStart: number,
	boundsLength: number,
): number {
	const contentLength = boundsLength * scale;
	if (contentLength <= screenLength) {
		return (screenLength - contentLength) / 2 - boundsStart * scale + 0;
	}
	const max = -boundsStart * scale;
	const min = screenLength - (boundsStart + boundsLength) * scale;
	return Math.min(max, Math.max(min, offset)) + 0;
}

/** 缩放夹到范围内，并把位置夹到画布矩形内（画布小于屏幕时居中） */
export function clampTransform(
	t: ViewTransform,
	screen: ScreenSize,
	canvas: Rect,
	limits = zoomLimits(screen, canvas),
): ViewTransform {
	const scale = clampScale(t.scale, limits);
	return {
		scale,
		x: clampAxis(t.x, scale, screen.width, canvas.x, canvas.width),
		y: clampAxis(t.y, scale, screen.height, canvas.y, canvas.height),
	};
}

/** 夹取后的视图（以场景坐标中心 + 缩放表达） */
export function clampView(
	view: ViewState,
	screen: ScreenSize,
	canvas: Rect,
): ViewState {
	const clamped = clampTransform(
		transformForView(view, screen),
		screen,
		canvas,
	);
	return { center: viewCenter(clamped, screen), scale: clamped.scale };
}

/**
 * 初始视图：有 `initialView` 取之（中心点 + 缩放，与 FVTT 一致），否则让场景矩形（不含留白）
 * 恰好放进屏幕。结果经过夹取。
 */
export function initialViewState(
	config: MapConfig,
	screen: ScreenSize,
): ViewState {
	const canvas = mapCanvasRect(config);
	if (config.initialView) {
		return clampView(
			{
				center: { x: config.initialView.x, y: config.initialView.y },
				scale: config.initialView.scale,
			},
			screen,
			canvas,
		);
	}
	const scene = mapSceneSize(config);
	const sceneRect: Rect = { x: 0, y: 0, ...scene };
	return clampView(
		{
			center: { x: scene.width / 2, y: scene.height / 2 },
			scale: fitScale(screen, sceneRect),
		},
		screen,
		canvas,
	);
}

export function rectsIntersect(a: Rect, b: Rect): boolean {
	return (
		a.x < b.x + b.width &&
		a.x + a.width > b.x &&
		a.y < b.y + b.height &&
		a.y + a.height > b.y
	);
}

export function inflateRect(rect: Rect, margin: number): Rect {
	return {
		x: rect.x - margin,
		y: rect.y - margin,
		width: rect.width + margin * 2,
		height: rect.height + margin * 2,
	};
}
