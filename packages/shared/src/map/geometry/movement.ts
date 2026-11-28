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
