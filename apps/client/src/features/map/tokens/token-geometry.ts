/**
 * token 几何（纯函数）：像素尺寸、中心、旋转后的命中测试、叠放顺序与框选。
 * token 文档的 `x/y` 是未旋转包围盒的左上角（场景像素），`width/height` 以格数计，
 * 旋转绕包围盒中心。
 */
import type { MapPoint, SceneDoc } from "@cogm/shared";
import type { Rect } from "../engine/view";

export type TokenDoc = SceneDoc<"tokens">;

export interface PixelSize {
	width: number;
	height: number;
}

type Placed = Pick<TokenDoc, "x" | "y" | "width" | "height">;

export function tokenPixelSize(token: Placed, gridSize: number): PixelSize {
	return { width: token.width * gridSize, height: token.height * gridSize };
}

export function tokenCenter(token: Placed, gridSize: number): MapPoint {
	const size = tokenPixelSize(token, gridSize);
	return { x: token.x + size.width / 2, y: token.y + size.height / 2 };
}

export function topLeftFromCenter(center: MapPoint, size: PixelSize): MapPoint {
	return { x: center.x - size.width / 2, y: center.y - size.height / 2 };
}

/** 未旋转包围盒 */
export function tokenBounds(token: Placed, gridSize: number): Rect {
	const size = tokenPixelSize(token, gridSize);
	return { x: token.x, y: token.y, width: size.width, height: size.height };
}

/** 叠放排序键：高度优先，其次文档顺序；与渲染 zIndex 一致，命中测试按它从上往下找 */
export function tokenOrder(token: Pick<TokenDoc, "elevation" | "sort">): number {
	return token.elevation * 10_000 + token.sort;
}

/** 点是否落在（旋转后的）token 包围盒内 */
export function hitTestToken(
	token: Placed & Pick<TokenDoc, "rotation">,
	gridSize: number,
	point: MapPoint,
): boolean {
	const center = tokenCenter(token, gridSize);
	const size = tokenPixelSize(token, gridSize);
	const radians = (-token.rotation * Math.PI) / 180;
	const dx = point.x - center.x;
	const dy = point.y - center.y;
	const cos = Math.cos(radians);
	const sin = Math.sin(radians);
	const lx = dx * cos - dy * sin;
	const ly = dx * sin + dy * cos;
	return Math.abs(lx) <= size.width / 2 && Math.abs(ly) <= size.height / 2;
}

/** 点下最上层的 token（叠放顺序靠后者优先） */
export function pickTopToken(
	tokens: readonly TokenDoc[],
	gridSize: number,
	point: MapPoint,
): TokenDoc | undefined {
	let best: TokenDoc | undefined;
	let bestOrder = Number.NEGATIVE_INFINITY;
	for (const token of tokens) {
		if (!hitTestToken(token, gridSize, point)) {
			continue;
		}
		const order = tokenOrder(token);
		if (order >= bestOrder) {
			best = token;
			bestOrder = order;
		}
	}
	return best;
}

export function normalizeRect(a: MapPoint, b: MapPoint): Rect {
	return {
		x: Math.min(a.x, b.x),
		y: Math.min(a.y, b.y),
		width: Math.abs(a.x - b.x),
		height: Math.abs(a.y - b.y),
	};
}

function intersects(a: Rect, b: Rect): boolean {
	return (
		a.x <= b.x + b.width &&
		a.x + a.width >= b.x &&
		a.y <= b.y + b.height &&
		a.y + a.height >= b.y
	);
}

/** 框选：与框相交的 token（按未旋转包围盒判断，与选中高亮一致） */
export function tokensInRect(
	tokens: readonly TokenDoc[],
	gridSize: number,
	rect: Rect,
): string[] {
	return tokens
		.filter((token) => intersects(rect, tokenBounds(token, gridSize)))
		.map((token) => token.id);
}
