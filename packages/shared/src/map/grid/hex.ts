import type { DiagonalRule, GridGeometry, GridOffset, MapPoint } from "../types";
import { MapGrid } from "./base";

const SQRT3 = Math.sqrt(3);

interface Cube {
	q: number;
	r: number;
}

/**
 * 六角网格（四种偏移）。内部全部走轴向/cube 坐标。
 * `size` 为对边间距：行式（尖顶）为左右边间距，列式（平顶）为上下边间距。
 */
export class HexGrid extends MapGrid {
	private readonly pointy: boolean;
	private readonly shiftOdd: boolean;
	/** 外接圆半径 */
	private readonly radius: number;
	private readonly origin: MapPoint;

	constructor(geometry: GridGeometry) {
		super(geometry);
		this.pointy = geometry.type.startsWith("hex-rows");
		this.shiftOdd = geometry.type.endsWith("odd");
		this.radius = geometry.size / SQRT3;
		const w = this.pointy ? this.size : this.radius * 2;
		const h = this.pointy ? this.radius * 2 : this.size;
		// 偏移 (0,0) 格心的位置；偶数变体第 0 行/列整体错位半格
		this.origin = {
			x: this.offsetX + w / 2 + (this.pointy && !this.shiftOdd ? this.size / 2 : 0),
			y: this.offsetY + h / 2 + (!this.pointy && !this.shiftOdd ? this.size / 2 : 0),
		};
	}

	private toCube(offset: GridOffset): Cube {
		const { i, j } = offset;
		if (this.pointy) {
			const parity = i & 1;
			return {
				q: j - (this.shiftOdd ? (i - parity) / 2 : (i + parity) / 2),
				r: i,
			};
		}
		const parity = j & 1;
		return {
			q: j,
			r: i - (this.shiftOdd ? (j - parity) / 2 : (j + parity) / 2),
		};
	}

	private fromCube(cube: Cube): GridOffset {
		const { q, r } = cube;
		if (this.pointy) {
			const parity = r & 1;
			return {
				i: r,
				j: q + (this.shiftOdd ? (r - parity) / 2 : (r + parity) / 2),
			};
		}
		const parity = q & 1;
		return {
			i: r + (this.shiftOdd ? (q - parity) / 2 : (q + parity) / 2),
			j: q,
		};
	}

	private cubeToPoint(cube: Cube): MapPoint {
		const { q, r } = cube;
		const R = this.radius;
		return this.pointy
			? {
					x: this.origin.x + R * (SQRT3 * q + (SQRT3 / 2) * r),
					y: this.origin.y + R * 1.5 * r,
				}
			: {
					x: this.origin.x + R * 1.5 * q,
					y: this.origin.y + R * ((SQRT3 / 2) * q + SQRT3 * r),
				};
	}

	private pointToCube(point: MapPoint): Cube {
		const x = (point.x - this.origin.x) / this.radius;
		const y = (point.y - this.origin.y) / this.radius;
		const q = this.pointy ? (SQRT3 / 3) * x - y / 3 : (2 / 3) * x;
		const r = this.pointy ? (2 / 3) * y : (-1 / 3) * x + (SQRT3 / 3) * y;
		return roundCube(q, r);
	}

	getOffset(point: MapPoint): GridOffset {
		return this.fromCube(this.pointToCube(point));
	}

	/** 六角格直线路径：在 cube 坐标上线性插值，步数恰为格距 */
	override getDirectPath(a: MapPoint, b: MapPoint): GridOffset[] {
		const from = this.fractionalCube(a);
		const to = this.fractionalCube(b);
		const start = this.pointToCube(a);
		const end = this.pointToCube(b);
		const dq = start.q - end.q;
		const dr = start.r - end.r;
		const steps = (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
		const path: GridOffset[] = [];
		for (let step = 0; step <= steps; step += 1) {
			const t = steps === 0 ? 0 : step / steps;
			// 微小偏移避免恰好落在格边界时舍入不稳定
			path.push(
				this.fromCube(
					roundCube(
						from.q + (to.q - from.q) * t + 1e-6,
						from.r + (to.r - from.r) * t + 2e-6,
					),
				),
			);
		}
		return path;
	}

	private fractionalCube(point: MapPoint): Cube {
		const x = (point.x - this.origin.x) / this.radius;
		const y = (point.y - this.origin.y) / this.radius;
		return {
			q: this.pointy ? (SQRT3 / 3) * x - y / 3 : (2 / 3) * x,
			r: this.pointy ? (2 / 3) * y : (-1 / 3) * x + (SQRT3 / 3) * y,
		};
	}

	getCenter(offset: GridOffset): MapPoint {
		return this.cubeToPoint(this.toCube(offset));
	}

	getTopLeft(offset: GridOffset): MapPoint {
		const center = this.getCenter(offset);
		const w = this.pointy ? this.size : this.radius * 2;
		const h = this.pointy ? this.radius * 2 : this.size;
		return { x: center.x - w / 2, y: center.y - h / 2 };
	}

	getVertices(offset: GridOffset): MapPoint[] {
		const center = this.getCenter(offset);
		const vertices: MapPoint[] = [];
		for (let k = 0; k < 6; k += 1) {
			const angle = (Math.PI / 180) * (60 * k + (this.pointy ? 30 : 0));
			vertices.push({
				x: center.x + this.radius * Math.cos(angle),
				y: center.y + this.radius * Math.sin(angle),
			});
		}
		return vertices;
	}

	getNeighbors(offset: GridOffset): GridOffset[] {
		const cube = this.toCube(offset);
		const directions: Cube[] = [
			{ q: 1, r: 0 },
			{ q: 1, r: -1 },
			{ q: 0, r: -1 },
			{ q: -1, r: 0 },
			{ q: -1, r: 1 },
			{ q: 0, r: 1 },
		];
		return directions.map((d) =>
			this.fromCube({ q: cube.q + d.q, r: cube.r + d.r }),
		);
	}

	cellDistance(a: GridOffset, b: GridOffset): number {
		const ca = this.toCube(a);
		const cb = this.toCube(b);
		const dq = ca.q - cb.q;
		const dr = ca.r - cb.r;
		return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
	}

	protected segmentCells(a: MapPoint, b: MapPoint, rule: DiagonalRule) {
		if (rule === "exact") {
			return {
				cells: Math.hypot(b.x - a.x, b.y - a.y) / this.size,
				diagonals: 0,
			};
		}
		return {
			cells: this.cellDistance(this.getOffset(a), this.getOffset(b)),
			diagonals: 0,
		};
	}
}

function roundCube(q: number, r: number): Cube {
	const s = -q - r;
	let rq = Math.round(q);
	let rr = Math.round(r);
	const rs = Math.round(s);
	const dq = Math.abs(rq - q);
	const dr = Math.abs(rr - r);
	const ds = Math.abs(rs - s);
	if (dq > dr && dq > ds) {
		rq = -rr - rs;
	} else if (dr > ds) {
		rr = -rq - rs;
	}
	return { q: rq + 0, r: rr + 0 };
}
