import type { DiagonalRule, GridGeometry, GridOffset, MapPoint } from "../types";
import { MapGrid, squareDiagonalCells } from "./base";

export class SquareGrid extends MapGrid {
	constructor(geometry: GridGeometry) {
		super({ ...geometry, type: "square" });
	}

	getOffset(point: MapPoint): GridOffset {
		return {
			i: Math.floor((point.y - this.offsetY) / this.size),
			j: Math.floor((point.x - this.offsetX) / this.size),
		};
	}

	getTopLeft(offset: GridOffset): MapPoint {
		return {
			x: this.offsetX + offset.j * this.size,
			y: this.offsetY + offset.i * this.size,
		};
	}

	getCenter(offset: GridOffset): MapPoint {
		const topLeft = this.getTopLeft(offset);
		return { x: topLeft.x + this.size / 2, y: topLeft.y + this.size / 2 };
	}

	getVertices(offset: GridOffset): MapPoint[] {
		const { x, y } = this.getTopLeft(offset);
		const s = this.size;
		return [
			{ x, y },
			{ x: x + s, y },
			{ x: x + s, y: y + s },
			{ x, y: y + s },
		];
	}

	getNeighbors(offset: GridOffset): GridOffset[] {
		const neighbors: GridOffset[] = [];
		for (let di = -1; di <= 1; di += 1) {
			for (let dj = -1; dj <= 1; dj += 1) {
				if (di !== 0 || dj !== 0) {
					neighbors.push({ i: offset.i + di, j: offset.j + dj });
				}
			}
		}
		return neighbors;
	}

	cellDistance(a: GridOffset, b: GridOffset): number {
		return Math.max(Math.abs(a.i - b.i), Math.abs(a.j - b.j));
	}

	protected segmentCells(
		a: MapPoint,
		b: MapPoint,
		rule: DiagonalRule,
		diagonalsBefore: number,
	) {
		const from = this.getOffset(a);
		const to = this.getOffset(b);
		return squareDiagonalCells(to.i - from.i, to.j - from.j, rule, diagonalsBefore);
	}
}
