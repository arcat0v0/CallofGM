/**
 * 屋顶淡出判定（纯逻辑）。
 *
 * - overhead 屋顶在可见的己方 token 中心落在其范围内时淡出到 `occlusionAlpha`。
 * - GM 不按 token 淡出，而是用开关在「完整」与「半透明」之间切换（半透明时可以透过屋顶摆放内部物件）。
 * - 其余贴图按自身 `alpha` 显示。
 */
import type { MapPoint, SceneDoc } from "@cogm/shared";
import type { RoofViewMode } from "../scene-tools/settings";
import { pointInTile, type TileDoc } from "./tile-geometry";

type TokenLike = Pick<SceneDoc<"tokens">, "x" | "y" | "width" | "height" | "id">;

/** token 中心（场景坐标）；占格数乘以格子像素尺寸 */
export function tokenCenter(token: TokenLike, gridSize: number): MapPoint {
	return {
		x: token.x + (token.width * gridSize) / 2,
		y: token.y + (token.height * gridSize) / 2,
	};
}

/** 当前用户拥有的 token 的中心 */
export function ownedTokenCenters(
	tokens: readonly TokenLike[],
	owns: (token: TokenLike) => boolean,
	gridSize: number,
): MapPoint[] {
	return tokens.filter(owns).map((token) => tokenCenter(token, gridSize));
}

export function isRoofTile(tile: Pick<TileDoc, "layer" | "roof">): boolean {
	return tile.layer === "overhead" && tile.roof;
}

export interface RoofContext {
	isGm: boolean;
	/** GM 的屋顶显示开关 */
	gmView: RoofViewMode;
	/** 玩家拥有的 token 中心 */
	ownedCenters: readonly MapPoint[];
	isVisible?: (point: MapPoint) => boolean;
}

/** 一张贴图此刻应有的目标透明度（未含 GM 对隐藏贴图的额外变暗） */
export function roofTargetAlpha(tile: TileDoc, context: RoofContext): number {
	if (!isRoofTile(tile)) {
		return tile.alpha;
	}
	const faded = Math.min(tile.alpha, tile.occlusionAlpha);
	if (context.isGm) {
		return context.gmView === "semi" ? faded : tile.alpha;
	}
	return context.ownedCenters.some((center) => (context.isVisible?.(center) ?? true) && pointInTile(tile, center))
		? faded
		: tile.alpha;
}

/** 淡入淡出时长（毫秒） */
export const ROOF_FADE_MS = 300;

/** 按经过时间把透明度向目标线性逼近（满幅变化用时 `ROOF_FADE_MS`），不会越过目标 */
export function approachAlpha(
	current: number,
	target: number,
	elapsedMs: number,
	durationMs = ROOF_FADE_MS,
): number {
	if (current === target) {
		return target;
	}
	const step = durationMs <= 0 ? 1 : elapsedMs / durationMs;
	return current < target
		? Math.min(target, current + step)
		: Math.max(target, current - step);
}
