import type { WallData } from "../docs";
import type { MapPoint } from "../types";
import { cross, pointAt, segmentOverlap } from "./segment";
import { boundsBetween, WallQuadtree } from "./wall-index";

export type WallSource<W extends WallData = WallData> = readonly W[] | WallQuadtree<W>;

export interface MovementHit<W extends WallData = WallData> {
	point: MapPoint;
	wall: W;
	t: number;
}

export interface MovementPathSegment<W extends WallData = WallData> {
	index: number;
	from: MapPoint;
	to: MapPoint;
	hit: MovementHit<W> | null;
}

/** 去掉相邻的重复点 */
export function dedupeMapPoints(points: readonly MapPoint[]): MapPoint[] {
	const result: MapPoint[] = [];
	for (const point of points) {
		const last = result[result.length - 1];
		if (!last || last.x !== point.x || last.y !== point.y) {
			result.push(point);
		}
	}
	return result;
}

export function blocksFrom(wall: WallData, origin: MapPoint): boolean {
	if (wall.direction === "both") return true;
	const [ax, ay, bx, by] = wall.c;
	// 屏幕坐标 y 向下：沿第一个端点看向第二个端点，左侧叉积为负。
	const side = cross(bx - ax, by - ay, origin.x - ax, origin.y - ay);
	return wall.direction === "left" ? side < 0 : side > 0;
}

/** 含终点和共线重叠。起点接触墙后离开墙面允许移动。 */
export function testMovement<W extends WallData>(from: MapPoint, to: MapPoint, walls: WallSource<W>): MovementHit<W> | null {
	if (from.x === to.x && from.y === to.y) return null;
	const candidates = walls instanceof WallQuadtree ? walls.query(boundsBetween(from, to)) : walls;
	let closest: MovementHit<W> | null = null;
	for (const wall of candidates) {
		if (wall.move === "none" || (wall.door !== "none" && wall.ds === "open")) continue;
		const [ax, ay, bx, by] = wall.c;
		if ((ax === bx && ay === by) || !blocksFrom(wall, from)) continue;
		const hit = segmentOverlap(from, to, { x: ax, y: ay }, { x: bx, y: by });
		if (!hit || hit[1] === 0 || (closest && hit[0] >= closest.t)) continue;
		closest = { point: pointAt(from, to, hit[0]), wall, t: hit[0] };
	}
	return closest;
}

/** 逐段检查折线路径的墙体阻挡（去重后与测量段序号一一对应） */
export function testMovementPath<W extends WallData>(
	points: readonly MapPoint[],
	walls: WallSource<W>,
): MovementPathSegment<W>[] {
	const clean = dedupeMapPoints(points);
	const segments: MovementPathSegment<W>[] = [];
	for (let index = 1; index < clean.length; index += 1) {
		const from = clean[index - 1]!;
		const to = clean[index]!;
		segments.push({
			index: index - 1,
			from,
			to,
			hit: testMovement(from, to, walls),
		});
	}
	return segments;
}

/** 返回折线路径中第一个被墙阻挡的段，全部通畅返回 null */
export function firstBlockedMovement<W extends WallData>(
	points: readonly MapPoint[],
	walls: WallSource<W>,
): MovementPathSegment<W> | null {
	const clean = dedupeMapPoints(points);
	for (let index = 1; index < clean.length; index += 1) {
		const from = clean[index - 1]!;
		const to = clean[index]!;
		const hit = testMovement(from, to, walls);
		if (hit) {
			return { index: index - 1, from, to, hit };
		}
	}
	return null;
}
