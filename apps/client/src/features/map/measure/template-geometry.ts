/**
 * 模板放置的几何（纯函数）：原点吸附、朝向取整、滚轮旋转、拖动定向与定长、形状与起点把手的命中。
 * 形状本身的几何（多边形、覆盖判定）在 `@cogm/shared` 的 `template.ts`，这里只负责「指针 → 参数」。
 */
import {
	distanceToPixels,
	type MapGrid,
	type MapPoint,
	type TemplateGeometry,
	templateContainsPoint,
} from "@cogm/shared";
import {
	clampNumber,
	type TemplateParams,
	TEMPLATE_LIMITS,
	paramsToGeometry,
} from "./template-params";

/** 朝向取整步长（度）：吸附开启时的拖动定向与滚轮旋转 */
export const DIRECTION_STEP = 15;
/** 按住 Shift 的滚轮旋转步长（度） */
export const FINE_DIRECTION_STEP = 1;

export function normalizeDirection(degrees: number): number {
	const wrapped = degrees % 360;
	const positive = wrapped < 0 ? wrapped + 360 : wrapped;
	// 避免 -0 与 360 的浮点残留
	return positive >= 360 - 1e-9 ? 0 : positive + 0;
}

/** 从 `origin` 指向 `point` 的角度（度，0 指向右，顺时针为正，范围 [0, 360)） */
export function directionBetween(origin: MapPoint, point: MapPoint): number {
	return normalizeDirection(
		(Math.atan2(point.y - origin.y, point.x - origin.x) * 180) / Math.PI,
	);
}

/** 朝向取整到 `step` 的整数倍 */
export function snapDirection(degrees: number, step = DIRECTION_STEP): number {
	return normalizeDirection(Math.round(degrees / step) * step);
}

/**
 * 滚轮旋转：向下滚（`delta > 0`）顺时针，向上逆时针；每个滚轮刻度转一个步长，
 * 先对齐到步长的整数倍再转，避免从非整数朝向开始永远对不齐。
 * Shift（`fine`）用 1 度步长。
 */
export function rotateDirection(
	current: number,
	delta: number,
	fine: boolean,
): number {
	if (delta === 0) {
		return normalizeDirection(current);
	}
	const step = fine ? FINE_DIRECTION_STEP : DIRECTION_STEP;
	const sign = delta > 0 ? 1 : -1;
	const aligned = current / step;
	const target = sign > 0 ? Math.floor(aligned + 1e-9) + 1 : Math.ceil(aligned - 1e-9) - 1;
	return normalizeDirection(target * step);
}

/** 模板原点吸附：格心或格顶点中较近者；无网格或关闭吸附时原样返回 */
export function snapTemplateOrigin(
	grid: MapGrid,
	point: MapPoint,
	snap: boolean,
): MapPoint {
	if (!snap || grid.isGridless) {
		return { x: point.x, y: point.y };
	}
	return grid.snap(point, "center-vertex");
}

/** 两点的场景距离（像素换算） */
export function sceneDistanceBetween(
	grid: MapGrid,
	a: MapPoint,
	b: MapPoint,
): number {
	return (Math.hypot(b.x - a.x, b.y - a.y) / grid.size) * grid.distance;
}

/** 长度取整到一个格距离的整数倍（至少一格）；关闭吸附或无网格（没有「格」可取整）时只夹取到协议范围 */
export function snapTemplateDistance(
	grid: MapGrid,
	distance: number,
	snap: boolean,
): number {
	const stepped =
		snap && !grid.isGridless
			? Math.max(1, Math.round(distance / grid.distance)) * grid.distance
			: distance;
	return clampNumber(
		stepped,
		TEMPLATE_LIMITS.distance.min,
		TEMPLATE_LIMITS.distance.max,
	);
}

/**
 * 拖动定向：以 `origin` 为原点、指针为方向与长度的端点。
 * - 圆：只定半径（朝向无意义，沿用 `base`）；
 * - 矩形：把指针（吸附时取格点）当作对角点，朝向与对角线长度由它算出，使角点恰好落在指针；
 * - 锥 / 线：朝向取整到 15 度（吸附时），长度取整到整格。
 */
export function aimTemplate(
	grid: MapGrid,
	origin: MapPoint,
	pointer: MapPoint,
	base: TemplateParams,
	snap: boolean,
): TemplateGeometry {
	const target =
		base.shape === "rect" ? snapTemplateOrigin(grid, pointer, snap) : pointer;
	if (Math.hypot(target.x - origin.x, target.y - origin.y) < 1e-6) {
		return paramsToGeometry(base, origin);
	}
	const raw = sceneDistanceBetween(grid, origin, target);
	const direction = directionBetween(origin, target);
	switch (base.shape) {
		case "circle":
			return paramsToGeometry(
				{ ...base, distance: snapTemplateDistance(grid, raw, snap) },
				origin,
			);
		case "rect":
			return paramsToGeometry(
				{
					...base,
					direction,
					distance: clampNumber(
						raw,
						TEMPLATE_LIMITS.distance.min,
						TEMPLATE_LIMITS.distance.max,
					),
				},
				origin,
			);
		default:
			return paramsToGeometry(
				{
					...base,
					direction: snap ? snapDirection(direction) : direction,
					distance: snapTemplateDistance(grid, raw, snap),
				},
				origin,
			);
	}
}

/** 形状远端的把手位置（触屏用来旋转 / 拉伸）：圆取正右方，其余沿朝向走满长度 */
export function templateTip(
	grid: MapGrid,
	geometry: TemplateGeometry,
): MapPoint {
	const length = distanceToPixels(grid, geometry.distance);
	const radians = (geometry.shape === "circle" ? 0 : (geometry.direction * Math.PI) / 180);
	return {
		x: geometry.x + length * Math.cos(radians),
		y: geometry.y + length * Math.sin(radians),
	};
}

/** 命中：距离某点不超过半径 */
export function withinRadius(a: MapPoint, b: MapPoint, radius: number): boolean {
	return Math.hypot(a.x - b.x, a.y - b.y) <= radius;
}

/**
 * 在已有模板里找起点把手被指针命中的那个（半径为世界坐标）；多个重叠时取最后创建 / 最上层者。
 */
export function pickTemplateOrigin<T extends { id: string; x: number; y: number; sort: number }>(
	templates: readonly T[],
	point: MapPoint,
	radius: number,
): T | undefined {
	let best: T | undefined;
	for (const template of templates) {
		if (
			withinRadius(template, point, radius) &&
			(!best || template.sort >= best.sort)
		) {
			best = template;
		}
	}
	return best;
}

export function pickTemplateShape<
	T extends TemplateGeometry & { id: string; sort: number },
>(
	templates: readonly T[],
	grid: MapGrid,
	point: MapPoint,
): T | undefined {
	let best: T | undefined;
	for (const template of templates) {
		if (
			templateContainsPoint(grid, template, point) &&
			(!best || template.sort >= best.sort)
		) {
			best = template;
		}
	}
	return best;
}
