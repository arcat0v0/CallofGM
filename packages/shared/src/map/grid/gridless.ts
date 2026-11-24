import type { DiagonalRule, GridGeometry, GridOffset, MapPoint } from "../types";
import { MapGrid } from "./base";

/** 无网格：距离按像素换算；`size` 仍表示「一个距离单位块」的像素数以便标尺换算 */
export class GridlessGrid extends MapGrid {
	constructor(geometry: GridGeometry) {
		super({ ...geometry, type: "gridless" });
	}

	getOffset(point: MapPoint): GridOffset {
		return { i: Math.round(point.y), j: Math.round(point.x) };
	}

	getTopLeft(offset: GridOffset): MapPoint {
		return { x: offset.j, y: offset.i };
	}

	getCenter(offset: GridOffset): MapPoint {
		return { x: offset.j, y: offset.i };
	}

	getVertices(offset: GridOffset): MapPoint[] {
		return [this.getCenter(offset)];
	}

	getNeighbors(offset: GridOffset): GridOffset[] {
		return [
			{ i: offset.i - 1, j: offset.j },
			{ i: offset.i + 1, j: offset.j },
			{ i: offset.i, j: offset.j - 1 },
			{ i: offset.i, j: offset.j + 1 },
		];
	}

	cellDistance(a: GridOffset, b: GridOffset): number {
		return Math.hypot(a.i - b.i, a.j - b.j) / this.size;
	}

	protected segmentCells(a: MapPoint, b: MapPoint, _rule: DiagonalRule) {
		return { cells: Math.hypot(b.x - a.x, b.y - a.y) / this.size, diagonals: 0 };
	}
}
