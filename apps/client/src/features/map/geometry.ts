/**
 * 绘图、贴图、迷雾共用的平面几何（纯函数，不依赖 Pixi）。
 * 多边形与折线一律用扁平坐标数组 `[x0, y0, x1, y1, ...]`，与文档数据一致。
 */
import type { MapPoint } from "@cogm/shared";
import type { Rect } from "./engine/view";

export function distance(a: MapPoint, b: MapPoint): number {
	return Math.hypot(a.x - b.x, a.y - b.y);
}

/** 扁平坐标 → 点列表（忽略末尾多出的一个数） */
export function toPoints(flat: readonly number[]): MapPoint[] {
	const points: MapPoint[] = [];
	for (let index = 0; index + 1 < flat.length; index += 2) {
		points.push({ x: flat[index] ?? 0, y: flat[index + 1] ?? 0 });
	}
	return points;
}

export function toFlat(points: readonly MapPoint[]): number[] {
	const flat: number[] = [];
	for (const point of points) {
		flat.push(point.x, point.y);
	}
	return flat;
}

/** 点到线段的最短距离 */
export function distanceToSegment(
	point: MapPoint,
	a: MapPoint,
	b: MapPoint,
): number {
	const dx = b.x - a.x;
	const dy = b.y - a.y;
	const lengthSquared = dx * dx + dy * dy;
	if (lengthSquared === 0) {
		return distance(point, a);
	}
	const t = Math.max(
		0,
		Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared),
	);
	return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
}

/** 点到折线（`closed` 时含首尾连线）的最短距离 */
export function distanceToPolyline(
	point: MapPoint,
	flat: readonly number[],
	closed = false,
): number {
	const points = toPoints(flat);
	if (points.length === 0) {
		return Number.POSITIVE_INFINITY;
	}
	if (points.length === 1) {
		return distance(point, points[0] as MapPoint);
	}
	let best = Number.POSITIVE_INFINITY;
	const count = closed ? points.length : points.length - 1;
	for (let index = 0; index < count; index += 1) {
		const a = points[index] as MapPoint;
		const b = points[(index + 1) % points.length] as MapPoint;
		best = Math.min(best, distanceToSegment(point, a, b));
	}
	return best;
}

/** 射线法：点是否在多边形内（边界上的点结果不确定，调用方不依赖它） */
export function pointInPolygon(point: MapPoint, flat: readonly number[]): boolean {
	const points = toPoints(flat);
	let inside = false;
	for (
		let index = 0, previous = points.length - 1;
		index < points.length;
		previous = index, index += 1
	) {
		const a = points[index] as MapPoint;
		const b = points[previous] as MapPoint;
		if (
			a.y > point.y !== b.y > point.y &&
			point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x
		) {
			inside = !inside;
		}
	}
	return inside;
}

/** 有向面积的绝对值（鞋带公式） */
export function polygonArea(flat: readonly number[]): number {
	const points = toPoints(flat);
	let sum = 0;
	for (let index = 0; index < points.length; index += 1) {
		const a = points[index] as MapPoint;
		const b = points[(index + 1) % points.length] as MapPoint;
		sum += a.x * b.y - b.x * a.y;
	}
	return Math.abs(sum) / 2;
}

export function pointsBounds(flat: readonly number[]): Rect {
	const points = toPoints(flat);
	if (points.length === 0) {
		return { x: 0, y: 0, width: 0, height: 0 };
	}
	let minX = Number.POSITIVE_INFINITY;
	let minY = Number.POSITIVE_INFINITY;
	let maxX = Number.NEGATIVE_INFINITY;
	let maxY = Number.NEGATIVE_INFINITY;
	for (const point of points) {
		minX = Math.min(minX, point.x);
		minY = Math.min(minY, point.y);
		maxX = Math.max(maxX, point.x);
		maxY = Math.max(maxY, point.y);
	}
	return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export function rectContains(rect: Rect, point: MapPoint): boolean {
	return (
		point.x >= rect.x &&
		point.x <= rect.x + rect.width &&
		point.y >= rect.y &&
		point.y <= rect.y + rect.height
	);
}

export function inflate(rect: Rect, amount: number): Rect {
	return {
		x: rect.x - amount,
		y: rect.y - amount,
		width: rect.width + amount * 2,
		height: rect.height + amount * 2,
	};
}

/** 围绕 `origin` 顺时针旋转 `degrees`（屏幕坐标系，y 向下） */
export function rotateAround(
	point: MapPoint,
	origin: MapPoint,
	degrees: number,
): MapPoint {
	const radians = (degrees * Math.PI) / 180;
	const cos = Math.cos(radians);
	const sin = Math.sin(radians);
	const dx = point.x - origin.x;
	const dy = point.y - origin.y;
	return {
		x: origin.x + dx * cos - dy * sin,
		y: origin.y + dx * sin + dy * cos,
	};
}

/** 把角度归一到 [0, 360) */
export function normalizeDegrees(degrees: number): number {
	return ((degrees % 360) + 360) % 360;
}

export function clamp(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, value));
}
