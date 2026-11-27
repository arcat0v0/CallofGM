/**
 * token 吸附与方向键微移（纯函数）。网格几何全部来自 `@cogm/shared` 的 `MapGrid`
 * （`snap` / `getOffset` / `getCenter` / `getNeighbors`），六角网格不在这里重复实现。
 *
 * 吸附按「token 占几格」决定对齐到格心还是格线：奇数格（含小于一格）对格心，
 * 偶数格对格线（格顶点），这样 2×2 的大型 token 恰好压在四个格上而不是偏半格。
 */
import type { MapGrid, MapPoint } from "@cogm/shared";
import type { Rect } from "../engine/view";
import type { PixelSize } from "./token-geometry";
import { topLeftFromCenter } from "./token-geometry";

function isOddCells(sizeInCells: number): boolean {
	return Math.round(sizeInCells) % 2 === 1 || sizeInCells < 1;
}

/** 把 token 的左上角吸附到网格；无网格或关闭吸附时原样返回 */
export function snapTokenTopLeft(
	grid: MapGrid,
	topLeft: MapPoint,
	size: PixelSize,
	enabled: boolean,
): MapPoint {
	if (!enabled || grid.isGridless) {
		return { x: topLeft.x, y: topLeft.y };
	}
	const center = { x: topLeft.x + size.width / 2, y: topLeft.y + size.height / 2 };
	const oddX = isOddCells(size.width / grid.size);
	const oddY = isOddCells(size.height / grid.size);
	let snapped: MapPoint;
	if (grid.isHex) {
		// 六角格两轴相互耦合：全奇数对格心，否则对格顶点
		snapped = grid.snap(center, oddX && oddY ? "center" : "vertex");
	} else {
		const centered = grid.snap(center, "center");
		const lined = grid.snap(center, "vertex");
		snapped = { x: oddX ? centered.x : lined.x, y: oddY ? centered.y : lined.y };
	}
	return topLeftFromCenter(snapped, size);
}

/** 把左上角夹进画布矩形，保证整个 token 都在画布内（服务端对非 GM 校验左上角在画布内） */
export function clampTopLeft(
	topLeft: MapPoint,
	size: PixelSize,
	canvas: Rect,
): MapPoint {
	const maxX = Math.max(canvas.x, canvas.x + canvas.width - size.width);
	const maxY = Math.max(canvas.y, canvas.y + canvas.height - size.height);
	return {
		x: Math.min(maxX, Math.max(canvas.x, topLeft.x)),
		y: Math.min(maxY, Math.max(canvas.y, topLeft.y)),
	};
}

export type NudgeDirection = { dx: -1 | 0 | 1; dy: -1 | 0 | 1 };

export const ARROW_KEY_DIRECTIONS: Readonly<Record<string, NudgeDirection>> = {
	ArrowLeft: { dx: -1, dy: 0 },
	ArrowRight: { dx: 1, dy: 0 },
	ArrowUp: { dx: 0, dy: -1 },
	ArrowDown: { dx: 0, dy: 1 },
};

/**
 * 方向键微移一格后的左上角。方格 / 无网格平移一格；六角取方向最接近的邻格，
 * 结果落在邻格的格心（先吸附后移动，所以自由摆放的 token 也会回到格上）。
 */
export function nudgeTopLeft(
	grid: MapGrid,
	topLeft: MapPoint,
	size: PixelSize,
	direction: NudgeDirection,
): MapPoint {
	if (!grid.isHex) {
		const step = grid.size;
		return {
			x: topLeft.x + direction.dx * step,
			y: topLeft.y + direction.dy * step,
		};
	}
	const center = { x: topLeft.x + size.width / 2, y: topLeft.y + size.height / 2 };
	const offset = grid.getOffset(center);
	const here = grid.getCenter(offset);
	let best: MapPoint = here;
	let bestScore = Number.NEGATIVE_INFINITY;
	for (const neighbor of grid.getNeighbors(offset)) {
		const target = grid.getCenter(neighbor);
		const vx = target.x - here.x;
		const vy = target.y - here.y;
		const length = Math.hypot(vx, vy) || 1;
		// 与目标方向的夹角越小越好；平分时偏向右侧邻格（保证结果确定）
		const score =
			(vx * direction.dx + vy * direction.dy) / length + (vx > 0 ? 1e-6 : 0);
		if (score > bestScore) {
			bestScore = score;
			best = target;
		}
	}
	return topLeftFromCenter(best, size);
}
