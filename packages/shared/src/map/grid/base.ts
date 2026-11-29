import type {
	DiagonalRule,
	GridGeometry,
	GridOffset,
	GridType,
	MapPoint,
	MeasurementPolicy,
	MeasureResult,
	MeasureSegment,
	SnapMode,
} from "../types";
import { NEUTRAL_MEASUREMENT_POLICY } from "../types";

export abstract class MapGrid {
	readonly type: GridType;
	readonly size: number;
	readonly distance: number;
	readonly units: string;
	readonly offsetX: number;
	readonly offsetY: number;

	constructor(geometry: GridGeometry) {
		this.type = geometry.type;
		this.size = geometry.size;
		this.distance = geometry.distance;
		this.units = geometry.units;
		this.offsetX = geometry.offsetX;
		this.offsetY = geometry.offsetY;
	}

	get isHex(): boolean {
		return this.type.startsWith("hex-");
	}

	get isGridless(): boolean {
		return this.type === "gridless";
	}

	/** 点所在的格 */
	abstract getOffset(point: MapPoint): GridOffset;
	abstract getCenter(offset: GridOffset): MapPoint;
	abstract getVertices(offset: GridOffset): MapPoint[];
	abstract getNeighbors(offset: GridOffset): GridOffset[];
	/** 两格之间的步数（六角为 cube 距离，方格为切比雪夫距离） */
	abstract cellDistance(a: GridOffset, b: GridOffset): number;
	/** 左上包围盒角点，用于放置尺寸为整数格的 token */
	abstract getTopLeft(offset: GridOffset): MapPoint;

	/** 两点之间直线穿过的格（含端点格），按行进顺序 */
	getDirectPath(a: MapPoint, b: MapPoint): GridOffset[] {
		const length = Math.hypot(b.x - a.x, b.y - a.y);
		const steps = Math.max(1, Math.ceil(length / (this.size / 4)));
		const path: GridOffset[] = [];
		let last: GridOffset | null = null;
		for (let step = 0; step <= steps; step += 1) {
			const t = step / steps;
			const offset = this.getOffset({
				x: a.x + (b.x - a.x) * t,
				y: a.y + (b.y - a.y) * t,
			});
			if (!last || last.i !== offset.i || last.j !== offset.j) {
				path.push(offset);
				last = offset;
			}
		}
		return path;
	}

	snap(point: MapPoint, mode: SnapMode = "center"): MapPoint {
		if (mode === "none" || this.isGridless) {
			return { x: point.x, y: point.y };
		}
		const offset = this.getOffset(point);
		const candidates: MapPoint[] = [];
		if (mode === "center" || mode === "center-vertex") {
			candidates.push(this.getCenter(offset));
		}
		if (mode === "vertex" || mode === "center-vertex") {
			candidates.push(...this.getVertices(offset));
			// 相邻格的顶点可能更近：格内最近顶点已覆盖，邻格仅在边界附近需要
		}
		let best = candidates[0] ?? point;
		let bestDistance = Number.POSITIVE_INFINITY;
		for (const candidate of candidates) {
			const d = Math.hypot(candidate.x - point.x, candidate.y - point.y);
			if (d < bestDistance) {
				best = candidate;
				bestDistance = d;
			}
		}
		return { x: best.x, y: best.y };
	}

	/**
	 * 一段路径折算后的格数。`diagonalsBefore` 为之前已走过的对角步数，
	 * 交替计距规则跨段累计。返回本段格数与新增对角步数。
	 */
	protected abstract segmentCells(
		a: MapPoint,
		b: MapPoint,
		rule: DiagonalRule,
		diagonalsBefore: number,
	): { cells: number; diagonals: number };

	measurePath(
		waypoints: readonly MapPoint[],
		policy: Pick<MeasurementPolicy, "diagonals"> = NEUTRAL_MEASUREMENT_POLICY,
		diagonalsOverride?: DiagonalRule,
	): MeasureResult {
		const rule = diagonalsOverride ?? policy.diagonals;
		const segments: MeasureSegment[] = [];
		let cumulative = 0;
		let diagonals = 0;
		for (let index = 1; index < waypoints.length; index += 1) {
			const from = waypoints[index - 1]!;
			const to = waypoints[index]!;
			const measured = this.segmentCells(from, to, rule, diagonals);
			diagonals += measured.diagonals;
			const distance = measured.cells * this.distance;
			cumulative += distance;
			segments.push({
				from,
				to,
				cells: measured.cells,
				distance,
				cumulativeDistance: cumulative,
			});
		}
		return { segments, total: cumulative };
	}
}

/** 方格斜走计距 */
export function squareDiagonalCells(
	di: number,
	dj: number,
	rule: DiagonalRule,
	diagonalsBefore: number,
): { cells: number; diagonals: number } {
	const a = Math.abs(di);
	const b = Math.abs(dj);
	const diagonal = Math.min(a, b);
	const straight = Math.max(a, b) - diagonal;
	switch (rule) {
		case "equidistant":
			return { cells: Math.max(a, b), diagonals: diagonal };
		case "alternating-1-2-1":
		case "alternating-2-1-2": {
			// 1-2-1：第 1、3、5… 步对角计 1，第 2、4、6… 步计 2；2-1-2 反之
			const firstCost = rule === "alternating-1-2-1" ? 1 : 2;
			let cost = 0;
			for (let step = 1; step <= diagonal; step += 1) {
				const ordinal = diagonalsBefore + step;
				cost += ordinal % 2 === 1 ? firstCost : 3 - firstCost;
			}
			return { cells: straight + cost, diagonals: diagonal };
		}
		case "exact":
			return { cells: Math.hypot(a, b), diagonals: diagonal };
		case "approximate":
			return { cells: straight + diagonal * 1.5, diagonals: diagonal };
		case "rectilinear":
		case "illegal":
			return { cells: a + b, diagonals: 0 };
	}
}
