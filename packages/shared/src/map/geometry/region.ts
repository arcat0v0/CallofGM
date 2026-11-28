import type { MapPoint } from "../types";
import { circleRoots, cross, EPSILON, pointAt, segmentOverlap } from "./segment";

export type RegionShape =
	| { type: "rect"; x: number; y: number; width: number; height: number }
	| { type: "ellipse"; x: number; y: number; radiusX: number; radiusY: number }
	| { type: "polygon"; points: readonly MapPoint[] };

export interface RegionTransition {
	type: "enter" | "leave";
	point: MapPoint;
	t: number;
}

function valid(shape: RegionShape): boolean {
	switch (shape.type) {
		case "rect": return shape.width > 0 && shape.height > 0;
		case "ellipse": return shape.radiusX > 0 && shape.radiusY > 0;
		case "polygon": return shape.points.length >= 3;
	}
}

function ellipsePoint(shape: Extract<RegionShape, { type: "ellipse" }>, point: MapPoint): MapPoint {
	return { x: (point.x - shape.x) / shape.radiusX, y: (point.y - shape.y) / shape.radiusY };
}

function vertices(shape: Exclude<RegionShape, { type: "ellipse" }>): readonly MapPoint[] {
	if (shape.type === "polygon") return shape.points;
	const { x, y, width, height } = shape;
	return [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }];
}

function contains(shape: RegionShape, point: MapPoint, includeBoundary: boolean): boolean {
	if (!valid(shape)) return false;
	if (shape.type === "ellipse") {
		const p = ellipsePoint(shape, point);
		const distance = p.x * p.x + p.y * p.y;
		return includeBoundary ? distance <= 1 + EPSILON : distance < 1 - EPSILON;
	}
	if (shape.type === "rect") {
		const { x, y, width, height } = shape;
		return includeBoundary
			? point.x >= x && point.x <= x + width && point.y >= y && point.y <= y + height
			: point.x > x && point.x < x + width && point.y > y && point.y < y + height;
	}

	const points = shape.points;
	let inside = false;
	for (let i = 0; i < points.length; i++) {
		const a = points[i]!;
		const b = points[(i + 1) % points.length]!;
		const dx = b.x - a.x;
		const dy = b.y - a.y;
		const px = point.x - a.x;
		const py = point.y - a.y;
		if (point.x >= Math.min(a.x, b.x) && point.x <= Math.max(a.x, b.x)
			&& point.y >= Math.min(a.y, b.y) && point.y <= Math.max(a.y, b.y)
			&& Math.abs(cross(dx, dy, px, py)) <= EPSILON * Math.hypot(dx, dy)) return includeBoundary;
		if ((a.y > point.y) !== (b.y > point.y) && px < dx * py / dy) inside = !inside;
	}
	return inside;
}

/** 矩形使用左上角，椭圆使用中心。多边形使用奇偶填充规则。 */
export function regionContainsPoint(shape: RegionShape, point: MapPoint): boolean {
	return contains(shape, point, true);
}

/** 仅在内外状态切换时触发。沿边或相切不触发，端点处的边界按区域外处理。 */
export function segmentRegionTransitions(from: MapPoint, to: MapPoint, shape: RegionShape): RegionTransition[] {
	if ((from.x === to.x && from.y === to.y) || !valid(shape)) return [];
	const breaks = [0, 1];
	if (shape.type === "ellipse") {
		const roots = circleRoots(ellipsePoint(shape, from), ellipsePoint(shape, to), 1);
		for (const t of roots ?? []) {
			if (t > 0 && t < 1) breaks.push(t);
		}
	} else {
		const points = vertices(shape);
		for (let i = 0; i < points.length; i++) {
			const hit = segmentOverlap(from, to, points[i]!, points[(i + 1) % points.length]!);
			if (hit) breaks.push(...hit);
		}
	}
	breaks.sort((a, b) => a - b);

	const transitions: RegionTransition[] = [];
	let inside = contains(shape, from, false);
	function update(t: number, nextInside: boolean): void {
		if (inside === nextInside) return;
		transitions.push({ type: nextInside ? "enter" : "leave", point: pointAt(from, to, t), t });
		inside = nextInside;
	}
	let start = 0;
	for (const end of breaks) {
		if (end - start <= EPSILON) continue;
		update(start, contains(shape, pointAt(from, to, (start + end) / 2), false));
		start = end;
	}
	update(1, contains(shape, to, false));
	return transitions;
}
