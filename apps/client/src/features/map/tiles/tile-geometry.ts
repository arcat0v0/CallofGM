/**
 * 贴图几何（纯函数）：命中、包围盒、缩放 / 旋转手柄、网格吸附与初始尺寸。
 *
 * 约定：`x, y` 为未旋转矩形的左上角，`rotation`（度，顺时针）绕矩形中心旋转，
 * 与 token 的约定一致。缩放在贴图自身的局部坐标系里算，再换回场景坐标，因此旋转后的贴图
 * 也能沿自己的边缩放。
 */
import type { MapGrid, MapPoint, SceneDoc } from "@cogm/shared";
import type { Rect } from "../engine/view";
import { normalizeDegrees, rotateAround } from "../geometry";

export type TileDoc = SceneDoc<"tiles">;

export type TileBox = Pick<TileDoc, "x" | "y" | "width" | "height" | "rotation">;

/** 贴图的最小边长（场景像素），防止缩成一个点后再也抓不到 */
export const MIN_TILE_SIZE = 16;

export function tileCenter(tile: TileBox): MapPoint {
	return { x: tile.x + tile.width / 2, y: tile.y + tile.height / 2 };
}

/** 旋转后的四个角（左上、右上、右下、左下） */
export function tileCorners(tile: TileBox): MapPoint[] {
	const center = tileCenter(tile);
	return [
		{ x: tile.x, y: tile.y },
		{ x: tile.x + tile.width, y: tile.y },
		{ x: tile.x + tile.width, y: tile.y + tile.height },
		{ x: tile.x, y: tile.y + tile.height },
	].map((corner) => rotateAround(corner, center, tile.rotation));
}

/** 旋转后的轴对齐包围盒 */
export function tileBounds(tile: TileBox): Rect {
	const corners = tileCorners(tile);
	const xs = corners.map((corner) => corner.x);
	const ys = corners.map((corner) => corner.y);
	const minX = Math.min(...xs);
	const minY = Math.min(...ys);
	return {
		x: minX,
		y: minY,
		width: Math.max(...xs) - minX,
		height: Math.max(...ys) - minY,
	};
}

/** 点是否落在（可能旋转过的）贴图内 */
export function pointInTile(tile: TileBox, point: MapPoint): boolean {
	const local = rotateAround(point, tileCenter(tile), -tile.rotation);
	return (
		local.x >= tile.x &&
		local.x <= tile.x + tile.width &&
		local.y >= tile.y &&
		local.y <= tile.y + tile.height
	);
}

/** 点中的最上层贴图（`docs` 已按叠放顺序，靠后者在上；优先 overhead） */
export function pickTopTile(
	docs: readonly TileDoc[],
	point: MapPoint,
): TileDoc | undefined {
	let best: TileDoc | undefined;
	for (const doc of docs) {
		if (!pointInTile(doc, point)) {
			continue;
		}
		if (
			best === undefined ||
			(doc.layer === "overhead") >= (best.layer === "overhead")
		) {
			best = doc;
		}
	}
	return best;
}

export const TILE_HANDLES = [
	"nw",
	"n",
	"ne",
	"e",
	"se",
	"s",
	"sw",
	"w",
] as const;
export type TileHandle = (typeof TILE_HANDLES)[number];
export type TileGrab = TileHandle | "rotate" | "move";

/** 旋转手柄距上边的距离（场景像素，屏幕缩放前由调用方换算） */
export function handleLocalPosition(
	tile: TileBox,
	handle: TileHandle,
): MapPoint {
	const left = tile.x;
	const right = tile.x + tile.width;
	const top = tile.y;
	const bottom = tile.y + tile.height;
	const midX = tile.x + tile.width / 2;
	const midY = tile.y + tile.height / 2;
	switch (handle) {
		case "nw":
			return { x: left, y: top };
		case "n":
			return { x: midX, y: top };
		case "ne":
			return { x: right, y: top };
		case "e":
			return { x: right, y: midY };
		case "se":
			return { x: right, y: bottom };
		case "s":
			return { x: midX, y: bottom };
		case "sw":
			return { x: left, y: bottom };
		case "w":
			return { x: left, y: midY };
	}
}

export function handlePosition(tile: TileBox, handle: TileHandle): MapPoint {
	return rotateAround(handleLocalPosition(tile, handle), tileCenter(tile), tile.rotation);
}

/** 旋转手柄位置：上边中点沿贴图「上」方向外推 `offset` 场景像素 */
export function rotateHandlePosition(tile: TileBox, offset: number): MapPoint {
	const center = tileCenter(tile);
	return rotateAround(
		{ x: center.x, y: tile.y - offset },
		center,
		tile.rotation,
	);
}

/** 点中哪个手柄；`radius` 为场景像素（已按当前缩放换算成约 14 个屏幕像素） */
export function pickTileHandle(
	tile: TileBox,
	point: MapPoint,
	radius: number,
	rotateOffset: number,
): TileGrab | null {
	const rotatePoint = rotateHandlePosition(tile, rotateOffset);
	if (Math.hypot(point.x - rotatePoint.x, point.y - rotatePoint.y) <= radius) {
		return "rotate";
	}
	let best: { handle: TileHandle; distance: number } | null = null;
	for (const handle of TILE_HANDLES) {
		const position = handlePosition(tile, handle);
		const distance = Math.hypot(point.x - position.x, point.y - position.y);
		if (distance <= radius && (best === null || distance < best.distance)) {
			best = { handle, distance };
		}
	}
	return best?.handle ?? null;
}

export interface ResizeOptions {
	/** 角手柄：保持长宽比 */
	keepAspect?: boolean;
	/** 吸附函数（仅对未旋转的贴图生效，作用于被拖动的边） */
	snap?: ((value: number, axis: "x" | "y") => number) | null;
}

/**
 * 拖动手柄缩放：对侧的边 / 角保持不动，被拖动的边跟随指针（在贴图局部坐标系里计算）。
 */
export function resizeTile(
	tile: TileBox,
	handle: TileHandle,
	pointer: MapPoint,
	options: ResizeOptions = {},
): TileBox {
	const center = tileCenter(tile);
	const local = rotateAround(pointer, center, -tile.rotation);
	let left = tile.x;
	let right = tile.x + tile.width;
	let top = tile.y;
	let bottom = tile.y + tile.height;
	const snap = tile.rotation % 360 === 0 ? options.snap : null;
	const px = snap ? snap(local.x, "x") : local.x;
	const py = snap ? snap(local.y, "y") : local.y;
	if (handle.includes("e")) {
		right = Math.max(left + MIN_TILE_SIZE, px);
	}
	if (handle.includes("w")) {
		left = Math.min(right - MIN_TILE_SIZE, px);
	}
	if (handle.includes("s")) {
		bottom = Math.max(top + MIN_TILE_SIZE, py);
	}
	if (handle.includes("n")) {
		top = Math.min(bottom - MIN_TILE_SIZE, py);
	}
	if (options.keepAspect && handle.length === 2) {
		const ratio = tile.width / tile.height;
		const width = right - left;
		const height = bottom - top;
		// 以变化更大的一边为准，另一边按比例跟随
		if (width / ratio > height) {
			const nextHeight = width / ratio;
			if (handle.includes("n")) {
				top = bottom - nextHeight;
			} else {
				bottom = top + nextHeight;
			}
		} else {
			const nextWidth = height * ratio;
			if (handle.includes("w")) {
				left = right - nextWidth;
			} else {
				right = left + nextWidth;
			}
		}
	}
	// 新的局部矩形 → 世界坐标：中心换回世界系，旋转不变
	const localCenter = { x: (left + right) / 2, y: (top + bottom) / 2 };
	const worldCenter = rotateAround(localCenter, center, tile.rotation);
	const width = right - left;
	const height = bottom - top;
	return {
		x: worldCenter.x - width / 2,
		y: worldCenter.y - height / 2,
		width,
		height,
		rotation: tile.rotation,
	};
}

/** 拖动旋转手柄：指针相对中心的方位角（手柄在「上」方，所以要补 90°），按 `step` 度吸附 */
export function rotationFromPointer(
	tile: TileBox,
	pointer: MapPoint,
	step: number | null,
): number {
	const center = tileCenter(tile);
	const angle =
		(Math.atan2(pointer.y - center.y, pointer.x - center.x) * 180) / Math.PI + 90;
	const normalized = normalizeDegrees(angle);
	if (step === null || step <= 0) {
		return Math.round(normalized * 10) / 10;
	}
	return normalizeDegrees(Math.round(normalized / step) * step);
}

/** 移动贴图：左上角吸附到网格顶点（无网格或关闭吸附时原样） */
export function moveTile(
	tile: TileBox,
	delta: MapPoint,
	grid: MapGrid | null,
): TileBox {
	const next = { x: tile.x + delta.x, y: tile.y + delta.y };
	const snapped = grid && !grid.isGridless ? grid.snap(next, "vertex") : next;
	return { ...tile, x: snapped.x, y: snapped.y };
}

/** 吸附函数（供 `resizeTile` 使用）：按网格顶点逐轴吸附 */
export function gridAxisSnap(
	grid: MapGrid | null,
): ((value: number, axis: "x" | "y") => number) | null {
	if (!grid || grid.isGridless || grid.isHex) {
		return null;
	}
	return (value, axis) => {
		const snapped = grid.snap(
			axis === "x" ? { x: value, y: 0 } : { x: 0, y: value },
			"vertex",
		);
		return axis === "x" ? snapped.x : snapped.y;
	};
}

/**
 * 放置新贴图时的初始尺寸：保持原图比例，原图尺寸优先，但不超过当前视野的 60%，
 * 并取整到格子的整数倍（有网格时），至少一格。
 */
export function initialTileSize(
	natural: { width: number; height: number },
	visible: Rect,
	gridSize: number,
): { width: number; height: number } {
	const naturalWidth = Math.max(1, natural.width);
	const naturalHeight = Math.max(1, natural.height);
	const limit = Math.max(gridSize, Math.min(visible.width, visible.height) * 0.6);
	const scale = Math.min(1, limit / Math.max(naturalWidth, naturalHeight));
	let width = naturalWidth * scale;
	let height = naturalHeight * scale;
	if (gridSize > 0) {
		const cells = Math.max(1, Math.round(Math.max(width, height) / gridSize));
		const factor = (cells * gridSize) / Math.max(width, height);
		width *= factor;
		height *= factor;
	}
	return {
		width: Math.max(MIN_TILE_SIZE, Math.round(width)),
		height: Math.max(MIN_TILE_SIZE, Math.round(height)),
	};
}
