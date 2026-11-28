import type { MapPoint } from "../types";

export const EPSILON = 1e-9;

export function cross(ax: number, ay: number, bx: number, by: number): number {
	return ax * by - ay * bx;
}

export function pointAt(a: MapPoint, b: MapPoint, t: number): MapPoint {
	return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

/** 参数区间：普通交点两端相同，共线重叠返回整个交集。首段须非退化。 */
export function segmentOverlap(a: MapPoint, b: MapPoint, c: MapPoint, d: MapPoint): [number, number] | null {
	const dx = b.x - a.x;
	const dy = b.y - a.y;
	const ex = d.x - c.x;
	const ey = d.y - c.y;
	const ox = c.x - a.x;
	const oy = c.y - a.y;
	const length = Math.hypot(dx, dy);
	const denominator = cross(dx, dy, ex, ey);
	if (Math.abs(denominator) > EPSILON * length * Math.hypot(ex, ey)) {
		const t = cross(ox, oy, ex, ey) / denominator;
		const u = cross(ox, oy, dx, dy) / denominator;
		if (t < -EPSILON || t > 1 + EPSILON || u < -EPSILON || u > 1 + EPSILON) return null;
		const hit = Math.max(0, Math.min(1, t));
		return [hit, hit];
	}
	if (length === 0 || Math.abs(cross(dx, dy, ox, oy)) > EPSILON * length) return null;
	const start = (ox * dx + oy * dy) / (length * length);
	const end = start + (ex * dx + ey * dy) / (length * length);
	const lo = Math.max(0, Math.min(start, end));
	const hi = Math.min(1, Math.max(start, end));
	return lo <= hi ? [lo, hi] : null;
}

/** 直线与圆的交点参数，坐标以圆心为原点。 */
export function circleRoots(a: MapPoint, b: MapPoint, radius: number): [number, number] | null {
	const dx = b.x - a.x;
	const dy = b.y - a.y;
	const lengthSquared = dx * dx + dy * dy;
	if (lengthSquared === 0) return null;
	const center = -(a.x * dx + a.y * dy) / lengthSquared;
	const perpendicular = cross(a.x, a.y, dx, dy);
	const span = (radius * radius - perpendicular * perpendicular / lengthSquared) / lengthSquared;
	if (span < 0) return null;
	const delta = Math.sqrt(span);
	return [center - delta, center + delta];
}
