/**
 * 网格线几何（纯函数）。全部几何来自 `@cogm/shared` 的网格类（`getOffset` / `getTopLeft` /
 * `getVertices`），这里不重复实现六角数学，只负责把格子拼成可画的折线。
 */
import {
	createGrid,
	type MapConfig,
	type MapGrid,
	type MapPoint,
} from "@cogm/shared";
import { inflateRect, type Rect } from "../view";

export type Polyline = MapPoint[];

export function gridFromConfig(grid: MapConfig["grid"]): MapGrid {
	return createGrid({
		type: grid.type,
		size: grid.size,
		distance: grid.distance,
		units: grid.units,
		offsetX: grid.offsetX,
		offsetY: grid.offsetY,
	});
}

/** 区域内大约有多少格（用于判断网格是否过密、需要只画可见区域） */
export function estimateCellCount(grid: MapGrid, region: Rect): number {
	if (grid.isGridless) {
		return 0;
	}
	const cellArea = grid.isHex
		? (Math.sqrt(3) / 2) * grid.size * grid.size
		: grid.size * grid.size;
	return Math.ceil((region.width * region.height) / cellArea);
}

function offsetRange(grid: MapGrid, region: Rect) {
	const corners = [
		{ x: region.x, y: region.y },
		{ x: region.x + region.width, y: region.y },
		{ x: region.x, y: region.y + region.height },
		{ x: region.x + region.width, y: region.y + region.height },
	].map((corner) => grid.getOffset(corner));
	return {
		iMin: Math.min(...corners.map((c) => c.i)),
		iMax: Math.max(...corners.map((c) => c.i)),
		jMin: Math.min(...corners.map((c) => c.j)),
		jMax: Math.max(...corners.map((c) => c.j)),
	};
}

function squarePolylines(grid: MapGrid, region: Rect): Polyline[] {
	const { iMin, iMax, jMin, jMax } = offsetRange(grid, region);
	const lines: Polyline[] = [];
	const top = region.y;
	const bottom = region.y + region.height;
	const left = region.x;
	const right = region.x + region.width;
	for (let j = jMin; j <= jMax + 1; j += 1) {
		const x = grid.getTopLeft({ i: 0, j }).x;
		if (x >= left && x <= right) {
			lines.push([
				{ x, y: top },
				{ x, y: bottom },
			]);
		}
	}
	for (let i = iMin; i <= iMax + 1; i += 1) {
		const y = grid.getTopLeft({ i, j: 0 }).y;
		if (y >= top && y <= bottom) {
			lines.push([
				{ x: left, y },
				{ x: right, y },
			]);
		}
	}
	return lines;
}

const EPS = 1e-6;

/**
 * 六角格「归属」的三条边（下半部的边：法向朝下，或水平朝左）。相邻两格共享的边恰好
 * 只被其中一格归属，因此遍历所有格子就能无重复地画出整张网格。
 * 把连续的归属边合成一条折线（四个点）。
 */
function ownedHexPolyline(vertices: MapPoint[], center: MapPoint): Polyline | null {
	const count = vertices.length;
	const owned = vertices.map((vertex, k) => {
		const next = vertices[(k + 1) % count] as MapPoint;
		const mx = (vertex.x + next.x) / 2 - center.x;
		const my = (vertex.y + next.y) / 2 - center.y;
		return my > EPS || (Math.abs(my) <= EPS && mx < 0);
	});
	let start = -1;
	for (let k = 0; k < count; k += 1) {
		if (owned[k] && !owned[(k + count - 1) % count]) {
			start = k;
			break;
		}
	}
	if (start < 0) {
		return null;
	}
	const line: Polyline = [vertices[start] as MapPoint];
	for (let step = 0; step < count && owned[(start + step) % count]; step += 1) {
		line.push(vertices[(start + step + 1) % count] as MapPoint);
	}
	return line;
}

function hexPolylines(grid: MapGrid, region: Rect): Polyline[] {
	const { iMin, iMax, jMin, jMax } = offsetRange(grid, region);
	const reach = inflateRect(region, grid.size);
	const lines: Polyline[] = [];
	for (let i = iMin - 1; i <= iMax + 1; i += 1) {
		for (let j = jMin - 1; j <= jMax + 1; j += 1) {
			const offset = { i, j };
			const center = grid.getCenter(offset);
			if (
				center.x < reach.x ||
				center.x > reach.x + reach.width ||
				center.y < reach.y ||
				center.y > reach.y + reach.height
			) {
				continue;
			}
			const line = ownedHexPolyline(grid.getVertices(offset), center);
			if (line) {
				lines.push(line);
			}
		}
	}
	return lines;
}

/** 区域内的全部网格折线；无网格返回空 */
export function computeGridPolylines(grid: MapGrid, region: Rect): Polyline[] {
	if (grid.isGridless || region.width <= 0 || region.height <= 0) {
		return [];
	}
	return grid.isHex ? hexPolylines(grid, region) : squarePolylines(grid, region);
}
