import type { TokenData } from "../docs";
import type { MapGrid } from "../grid";
import {
	NEUTRAL_MEASUREMENT_POLICY,
	type DiagonalRule,
	type GridOffset,
	type MapPoint,
	type MeasurementPolicy,
} from "../types";
import { testMovement, type WallSource } from "./movement";
import { tokenCenter } from "./token";

export type TokenFootprint = Pick<TokenData, "x" | "y" | "width" | "height"> & {
	elevation?: number;
};

export interface TokenOcclusionResult {
	/** 从攻击者最优采样点出发，目标 4 个角点中被阻挡墙遮挡的数量（0..4） */
	blockedCorners: number;
	/** 从攻击者最优采样点出发，目标中心是否被阻挡墙遮挡 */
	centerBlocked: boolean;
	/** 攻击者所有采样点到目标所有采样点（4角+中心）是否全部被阻挡（明确完全遮挡） */
	fullyBlocked: boolean;
}

function occupiedCells(grid: MapGrid, token: TokenFootprint): GridOffset[] {
	if (token.width <= 1 && token.height <= 1) {
		return [grid.getOffset(tokenCenter(token, grid.size))];
	}
	const cols = Math.max(1, Math.ceil(token.width));
	const rows = Math.max(1, Math.ceil(token.height));
	const maxX = token.x + token.width * grid.size;
	const maxY = token.y + token.height * grid.size;
	const seen = new Set<string>();
	const cells: GridOffset[] = [];
	for (let cy = 0; cy < rows; cy += 1) {
		const y = token.y + (cy + 0.5) * grid.size;
		if (y > maxY) continue;
		for (let cx = 0; cx < cols; cx += 1) {
			const x = token.x + (cx + 0.5) * grid.size;
			if (x > maxX) continue;
			const offset = grid.getOffset({ x, y });
			const key = `${offset.i}:${offset.j}`;
			if (!seen.has(key)) {
				seen.add(key);
				cells.push(offset);
			}
		}
	}
	return cells.length > 0 ? cells : [grid.getOffset(tokenCenter(token, grid.size))];
}

function combineVerticalDistance(
	horizontal: number,
	dz: number,
	rule: DiagonalRule,
): number {
	if (dz <= 0) return horizontal;
	return rule === "exact" ? Math.hypot(horizontal, dz) : Math.max(horizontal, dz);
}

/**
 * 测量两个 token 在场景网格单位下的最短距离：
 * - 方格/六角网格按占用格集合取最小网格距离，支持多格大型/巨型棋子与对角线规则；
 * - 无网格地图按中心距扣除超出 1 格尺寸的半径余量；
 * - 同楼层不同高度（elevation）按对角线规则合并垂直高度差。
 */
export function measureTokenDistance(
	grid: MapGrid,
	from: TokenFootprint,
	to: TokenFootprint,
	policy: Pick<MeasurementPolicy, "diagonals"> = NEUTRAL_MEASUREMENT_POLICY,
	diagonalsOverride?: DiagonalRule,
): number {
	const rule = diagonalsOverride ?? policy.diagonals;
	const dz = Math.abs((to.elevation ?? 0) - (from.elevation ?? 0));
	if (grid.isGridless) {
		const centerDist = grid.measurePath(
			[tokenCenter(from, grid.size), tokenCenter(to, grid.size)],
			policy,
			diagonalsOverride,
		).total;
		const fromExcess = Math.max(0, (Math.min(from.width, from.height) - 1) / 2) * grid.distance;
		const toExcess = Math.max(0, (Math.min(to.width, to.height) - 1) / 2) * grid.distance;
		return combineVerticalDistance(Math.max(0, centerDist - fromExcess - toExcess), dz, rule);
	}
	const fromCells = occupiedCells(grid, from);
	const toCells = occupiedCells(grid, to);
	let minHorizontal = Number.POSITIVE_INFINITY;
	for (const a of fromCells) {
		const centerA = grid.getCenter(a);
		for (const b of toCells) {
			const dist = grid.measurePath(
				[centerA, grid.getCenter(b)],
				policy,
				diagonalsOverride,
			).total;
			if (dist < minHorizontal) {
				minHorizontal = dist;
				if (minHorizontal === 0) break;
			}
		}
		if (minHorizontal === 0) break;
	}
	return combineVerticalDistance(
		Number.isFinite(minHorizontal) ? minHorizontal : 0,
		dz,
		rule,
	);
}

/** 测量 token 到场景某一点（如法术模板原点）的最短距离（场景网格单位）。 */
export function measureTokenToPointDistance(
	grid: MapGrid,
	from: TokenFootprint,
	point: MapPoint,
	policy: Pick<MeasurementPolicy, "diagonals"> = NEUTRAL_MEASUREMENT_POLICY,
	diagonalsOverride?: DiagonalRule,
	pointElevation?: number,
): number {
	const rule = diagonalsOverride ?? policy.diagonals;
	const dz =
		pointElevation === undefined ? 0 : Math.abs(pointElevation - (from.elevation ?? 0));
	if (grid.isGridless) {
		const centerDist = grid.measurePath(
			[tokenCenter(from, grid.size), point],
			policy,
			diagonalsOverride,
		).total;
		const fromExcess = Math.max(0, (Math.min(from.width, from.height) - 1) / 2) * grid.distance;
		return combineVerticalDistance(Math.max(0, centerDist - fromExcess), dz, rule);
	}
	const fromCells = occupiedCells(grid, from);
	const targetCenter = grid.getCenter(grid.getOffset(point));
	let minHorizontal = Number.POSITIVE_INFINITY;
	for (const a of fromCells) {
		const dist = grid.measurePath(
			[grid.getCenter(a), targetCenter],
			policy,
			diagonalsOverride,
		).total;
		if (dist < minHorizontal) {
			minHorizontal = dist;
			if (minHorizontal === 0) break;
		}
	}
	return combineVerticalDistance(
		Number.isFinite(minHorizontal) ? minHorizontal : 0,
		dz,
		rule,
	);
}

function tokenSamplePoints(
	token: TokenFootprint,
	gridSize: number,
): { corners: MapPoint[]; center: MapPoint } {
	const w = token.width * gridSize;
	const h = token.height * gridSize;
	const insetX = Math.min(w * 0.05, gridSize * 0.1, w * 0.25);
	const insetY = Math.min(h * 0.05, gridSize * 0.1, h * 0.25);
	return {
		corners: [
			{ x: token.x + insetX, y: token.y + insetY },
			{ x: token.x + w - insetX, y: token.y + insetY },
			{ x: token.x + w - insetX, y: token.y + h - insetY },
			{ x: token.x + insetX, y: token.y + h - insetY },
		],
		center: { x: token.x + w / 2, y: token.y + h / 2 },
	};
}

function evaluateOcclusion(
	fromPoints: readonly MapPoint[],
	toCorners: readonly MapPoint[],
	toCenter: MapPoint,
	walls: WallSource,
): TokenOcclusionResult {
	if (Array.isArray(walls) && walls.length === 0) {
		return { blockedCorners: 0, centerBlocked: false, fullyBlocked: false };
	}
	let bestBlockedCorners = toCorners.length;
	let bestCenterBlocked = true;
	let anyClear = false;
	for (const origin of fromPoints) {
		let blockedCorners = 0;
		for (const corner of toCorners) {
			if (testMovement(origin, corner, walls) !== null) {
				blockedCorners += 1;
			} else {
				anyClear = true;
			}
		}
		const centerBlocked = testMovement(origin, toCenter, walls) !== null;
		if (!centerBlocked) {
			anyClear = true;
		}
		if (
			blockedCorners < bestBlockedCorners ||
			(blockedCorners === bestBlockedCorners && !centerBlocked && bestCenterBlocked)
		) {
			bestBlockedCorners = blockedCorners;
			bestCenterBlocked = centerBlocked;
		}
	}
	return {
		blockedCorners: bestBlockedCorners,
		centerBlocked: bestCenterBlocked,
		fullyBlocked: !anyClear,
	};
}

/**
 * 判定从来源 token 到目标 token 的阻挡墙遮挡情况：
 * - 仅将可阻挡移动/实体的墙体（`move !== "none"` 且非开启状态门）计为阻挡墙；
 * - 采样点轻微内缩以避免贴边网格墙误判；
 * - 只有当来源所有采样点到目标全部 4 角及中心的连线均被阻挡时，`fullyBlocked` 才为 true。
 */
export function testTokenOcclusion(
	from: TokenFootprint,
	to: TokenFootprint,
	gridSize: number,
	walls: WallSource,
): TokenOcclusionResult {
	const fromSample = tokenSamplePoints(from, gridSize);
	const toSample = tokenSamplePoints(to, gridSize);
	return evaluateOcclusion(
		[...fromSample.corners, fromSample.center],
		toSample.corners,
		toSample.center,
		walls,
	);
}

/** 判定从来源 token 到目标点（如法术模板原点）的阻挡墙遮挡情况。 */
export function testTokenToPointOcclusion(
	from: TokenFootprint,
	point: MapPoint,
	gridSize: number,
	walls: WallSource,
): TokenOcclusionResult {
	if (Array.isArray(walls) && walls.length === 0) {
		return { blockedCorners: 0, centerBlocked: false, fullyBlocked: false };
	}
	const fromSample = tokenSamplePoints(from, gridSize);
	const fromPoints = [...fromSample.corners, fromSample.center];
	const anyClear = fromPoints.some((origin) => testMovement(origin, point, walls) === null);
	return anyClear
		? { blockedCorners: 0, centerBlocked: false, fullyBlocked: false }
		: { blockedCorners: 4, centerBlocked: true, fullyBlocked: true };
}

/** 判定从源点（如法术模板原点）到目标 token 的阻挡墙遮挡情况。 */
export function testPointToTokenOcclusion(
	origin: MapPoint,
	to: TokenFootprint,
	gridSize: number,
	walls: WallSource,
): TokenOcclusionResult {
	const toSample = tokenSamplePoints(to, gridSize);
	return evaluateOcclusion([origin], toSample.corners, toSample.center, walls);
}
