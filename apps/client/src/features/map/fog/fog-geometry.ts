/**
 * 手动迷雾的几何生成（纯函数）：矩形、画笔笔划与多边形都落成 `FogRevealData.polygon`
 * （绝对坐标扁平顶点，最多 2000 个坐标即 1000 个顶点）。
 *
 * 画笔笔划拆成「每段一个胶囊」：每个胶囊是凸多边形，渲染时没有自交问题；
 * 多个胶囊按顺序作为同一模式（揭开 / 遮蔽）的连续操作，效果等于笔划的并集。
 */
import type { MapPoint } from "@cogm/shared";
import { simplifyPolyline } from "../drawings/freehand";
import {
	polygonArea,
	pointsBounds,
	toFlat,
	toPoints,
} from "../geometry";
import type { Rect } from "../engine/view";

/** `FogRevealData.polygon` 的坐标个数上限与下限（与 shared schema 一致） */
export const MAX_FOG_POLYGON_COORDS = 2000;
export const MIN_FOG_POLYGON_COORDS = 6;

/** 一个画笔笔划最多拆成多少个胶囊（防止一笔产生成百上千条文档） */
export const MAX_BRUSH_SEGMENTS = 60;

export function rectPolygon(a: MapPoint, b: MapPoint): number[] {
	const left = Math.min(a.x, b.x);
	const right = Math.max(a.x, b.x);
	const top = Math.min(a.y, b.y);
	const bottom = Math.max(a.y, b.y);
	return [left, top, right, top, right, bottom, left, bottom];
}

export function rectToPolygon(rect: Rect): number[] {
	return rectPolygon(
		{ x: rect.x, y: rect.y },
		{ x: rect.x + rect.width, y: rect.y + rect.height },
	);
}

/** 圆（正多边形近似），`sides` 至少 8 */
export function circlePolygon(
	center: MapPoint,
	radius: number,
	sides = 24,
): number[] {
	const count = Math.max(8, sides);
	const flat: number[] = [];
	for (let index = 0; index < count; index += 1) {
		const angle = (index / count) * Math.PI * 2;
		flat.push(
			center.x + Math.cos(angle) * radius,
			center.y + Math.sin(angle) * radius,
		);
	}
	return flat;
}

/** 两端为半圆的胶囊（线段 `a→b` 加宽 `radius`），凸多边形 */
export function capsulePolygon(
	a: MapPoint,
	b: MapPoint,
	radius: number,
	arcSteps = 8,
): number[] {
	const angle = Math.atan2(b.y - a.y, b.x - a.x);
	const flat: number[] = [];
	// 终点半圆：从 angle-90° 转到 angle+90°
	for (let step = 0; step <= arcSteps; step += 1) {
		const t = angle - Math.PI / 2 + (step / arcSteps) * Math.PI;
		flat.push(b.x + Math.cos(t) * radius, b.y + Math.sin(t) * radius);
	}
	// 起点半圆：从 angle+90° 转到 angle+270°
	for (let step = 0; step <= arcSteps; step += 1) {
		const t = angle + Math.PI / 2 + (step / arcSteps) * Math.PI;
		flat.push(a.x + Math.cos(t) * radius, a.y + Math.sin(t) * radius);
	}
	return flat;
}

/**
 * 画笔笔划 → 一组多边形。路径先按 `radius` 的一部分简化，段数过多时放大容差直到不超过
 * `MAX_BRUSH_SEGMENTS`；只有一个点（点按）时是一个圆。
 */
export function brushToPolygons(
	path: readonly number[],
	radius: number,
	maxSegments = MAX_BRUSH_SEGMENTS,
): number[][] {
	const points = toPoints(path);
	if (points.length === 0 || radius <= 0) {
		return [];
	}
	if (points.length === 1) {
		return [circlePolygon(points[0] as MapPoint, radius)];
	}
	let tolerance = radius * 0.3;
	let simplified = simplifyPolyline(path, tolerance);
	for (
		let round = 0;
		simplified.length / 2 - 1 > maxSegments && round < 24;
		round += 1
	) {
		tolerance *= 1.5;
		simplified = simplifyPolyline(path, tolerance);
	}
	const vertices = toPoints(simplified);
	if (vertices.length === 1) {
		return [circlePolygon(vertices[0] as MapPoint, radius)];
	}
	const polygons: number[][] = [];
	for (let index = 0; index + 1 < vertices.length; index += 1) {
		polygons.push(
			capsulePolygon(vertices[index] as MapPoint, vertices[index + 1] as MapPoint, radius),
		);
	}
	return polygons;
}

/** 多边形是否可以提交（≥3 个顶点、面积足够、没超出 schema 上限） */
export function isValidFogPolygon(flat: readonly number[], minArea = 4): boolean {
	return (
		flat.length >= MIN_FOG_POLYGON_COORDS &&
		flat.length <= MAX_FOG_POLYGON_COORDS &&
		flat.length % 2 === 0 &&
		flat.every(Number.isFinite) &&
		polygonArea(flat) >= minArea
	);
}

/** 整个画布一块「揭开」多边形（「全部揭开」用） */
export function revealAllPolygon(canvas: Rect): number[] {
	return rectToPolygon(canvas);
}

/** 多边形工具的顶点：去掉与上一个点几乎重合的点（连续点击同一处） */
export function appendVertex(
	flat: readonly number[],
	point: MapPoint,
	minDistance: number,
): number[] {
	const length = flat.length;
	if (
		length >= 2 &&
		Math.hypot(point.x - (flat[length - 2] ?? 0), point.y - (flat[length - 1] ?? 0)) <
			minDistance
	) {
		return [...flat];
	}
	return [...flat, point.x, point.y];
}

/** 画笔笔划的直径（格数）→ 半径（场景像素） */
export function brushRadiusPx(brushCells: number, gridSize: number): number {
	return Math.max(2, (brushCells * gridSize) / 2);
}

export function polygonBounds(flat: readonly number[]): Rect {
	return pointsBounds(flat);
}

export { toFlat };
