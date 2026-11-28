/**
 * 手绘笔迹的采样、简化与点数限制（纯逻辑）。
 *
 * 文档 schema 限制 `points` 最多 4000 个数（2000 个顶点）。指针事件的原始采样密度远高于此，
 * 因此提交前用 Ramer–Douglas–Peucker 简化，仍超限就放大容差直到装得下，最后兜底等距抽稀。
 */
import type { MapPoint } from "@cogm/shared";
import { distanceToSegment, toFlat, toPoints } from "../geometry";

/** 与 `DrawingData.points` 的上限保持一致（数组长度，即坐标个数） */
export const MAX_DRAWING_COORDS = 4000;

/** 采样阶段的内存护栏：原始点数超过它就先压缩一轮 */
export const MAX_RAW_COORDS = 16_000;

/** Ramer–Douglas–Peucker（迭代实现，避免长笔迹栈溢出）；保留首尾点 */
export function simplifyPolyline(
	flat: readonly number[],
	tolerance: number,
): number[] {
	const points = toPoints(flat);
	if (points.length <= 2 || tolerance <= 0) {
		return [...flat];
	}
	const keep = new Array<boolean>(points.length).fill(false);
	keep[0] = true;
	keep[points.length - 1] = true;
	const stack: Array<[number, number]> = [[0, points.length - 1]];
	while (stack.length > 0) {
		const [start, end] = stack.pop() as [number, number];
		let maxDistance = 0;
		let split = -1;
		const a = points[start] as MapPoint;
		const b = points[end] as MapPoint;
		for (let index = start + 1; index < end; index += 1) {
			const d = distanceToSegment(points[index] as MapPoint, a, b);
			if (d > maxDistance) {
				maxDistance = d;
				split = index;
			}
		}
		if (split !== -1 && maxDistance > tolerance) {
			keep[split] = true;
			stack.push([start, split], [split, end]);
		}
	}
	return toFlat(points.filter((_, index) => keep[index]));
}

/** 等距抽稀到不超过 `maxCoords` 个坐标（保留首尾点） */
export function decimatePolyline(
	flat: readonly number[],
	maxCoords: number,
): number[] {
	const points = toPoints(flat);
	const maxPoints = Math.max(2, Math.floor(maxCoords / 2));
	if (points.length <= maxPoints) {
		return [...flat];
	}
	const result: MapPoint[] = [];
	const step = (points.length - 1) / (maxPoints - 1);
	for (let index = 0; index < maxPoints; index += 1) {
		result.push(points[Math.round(index * step)] as MapPoint);
	}
	return toFlat(result);
}

/**
 * 把一条原始笔迹整理成可提交的点列：先按 `tolerance` 简化，超出点数上限则逐步放大容差，
 * 最终保证 `<= maxCoords` 且至少两个顶点。
 */
export function fitFreehand(
	flat: readonly number[],
	options: { tolerance: number; maxCoords?: number },
): number[] {
	const maxCoords = options.maxCoords ?? MAX_DRAWING_COORDS;
	let tolerance = Math.max(0, options.tolerance);
	let result = simplifyPolyline(flat, tolerance);
	for (let round = 0; result.length > maxCoords && round < 24; round += 1) {
		tolerance = tolerance === 0 ? 0.5 : tolerance * 1.5;
		result = simplifyPolyline(flat, tolerance);
	}
	if (result.length > maxCoords) {
		result = decimatePolyline(result, maxCoords);
	}
	return result;
}

/**
 * 笔迹采样器：忽略与上一个采样点距离不足 `minDistance` 的指针事件，
 * 原始点数过多时先做一次温和压缩，保证长时间涂抹也不会耗尽内存。
 */
export class FreehandSampler {
	private flat: number[] = [];

	constructor(
		private readonly minDistance: number,
		private readonly maxRawCoords = MAX_RAW_COORDS,
	) {}

	get coords(): readonly number[] {
		return this.flat;
	}

	get pointCount(): number {
		return this.flat.length / 2;
	}

	start(point: MapPoint): void {
		this.flat = [point.x, point.y];
	}

	/** 返回这个点是否被采纳 */
	add(point: MapPoint): boolean {
		const length = this.flat.length;
		if (length < 2) {
			this.start(point);
			return true;
		}
		const lastX = this.flat[length - 2] as number;
		const lastY = this.flat[length - 1] as number;
		if (Math.hypot(point.x - lastX, point.y - lastY) < this.minDistance) {
			return false;
		}
		this.flat.push(point.x, point.y);
		if (this.flat.length > this.maxRawCoords) {
			this.flat = simplifyPolyline(this.flat, this.minDistance);
		}
		return true;
	}

	/** 笔迹是否真的画出了线（只点了一下不算） */
	get isStroke(): boolean {
		return this.pointCount >= 2;
	}

	/** 生成最终点列；`tolerance` 通常取笔宽的一部分 */
	finish(tolerance: number): number[] {
		return fitFreehand(this.flat, { tolerance });
	}

	reset(): void {
		this.flat = [];
	}
}
