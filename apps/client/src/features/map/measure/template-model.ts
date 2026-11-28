/**
 * 模板的渲染模型与覆盖计算（纯函数）：轮廓、被覆盖的格、被覆盖的 token。
 * 覆盖判定调用 `@cogm/shared` 的 `coveredCells` / `tokenCovered`，格心还是接触由规则的
 * `MeasurementPolicy.templateCoverage` 决定，这里不写任何规则判定。
 */
import {
	coveredCells,
	type MapPoint,
	type TemplateGeometry,
	templatePolygon,
	tokenCovered,
} from "@cogm/shared";
import { formatDistance } from "./ruler-labels";
import type { MeasureContext } from "./measure-context";
import { templateTip } from "./template-geometry";
import type { Rect } from "../engine/view";

/** 高亮格数上限：更大的模板只画轮廓（避免卡顿） */
export const MAX_HIGHLIGHT_CELLS = 1500;
/** 覆盖扫描允许的包围盒格数上限：超过则不逐格计算 */
export const MAX_SCAN_CELLS = 40_000;

export interface TemplateRenderModel {
	/** 形状轮廓（闭合多边形顶点） */
	outline: MapPoint[];
	/** 被覆盖的格（每格的顶点），无网格或过大时为空 */
	cells: MapPoint[][];
	/** 因过大而没有逐格高亮 */
	truncated: boolean;
}

function boundingCellEstimate(outline: readonly MapPoint[], size: number): number {
	let minX = Number.POSITIVE_INFINITY;
	let minY = Number.POSITIVE_INFINITY;
	let maxX = Number.NEGATIVE_INFINITY;
	let maxY = Number.NEGATIVE_INFINITY;
	for (const point of outline) {
		minX = Math.min(minX, point.x);
		minY = Math.min(minY, point.y);
		maxX = Math.max(maxX, point.x);
		maxY = Math.max(maxY, point.y);
	}
	return ((maxX - minX) / size + 3) * ((maxY - minY) / size + 3);
}

export function buildTemplateModel(
	ctx: MeasureContext,
	geometry: TemplateGeometry,
): TemplateRenderModel {
	const { grid, policy } = ctx;
	const outline = templatePolygon(grid, geometry);
	if (grid.isGridless) {
		return { outline, cells: [], truncated: false };
	}
	if (boundingCellEstimate(outline, grid.size) > MAX_SCAN_CELLS) {
		return { outline, cells: [], truncated: true };
	}
	const covered = coveredCells(grid, geometry, policy);
	if (covered.length > MAX_HIGHLIGHT_CELLS) {
		return { outline, cells: [], truncated: true };
	}
	return {
		outline,
		cells: covered.map((offset) => grid.getVertices(offset)),
		truncated: false,
	};
}

/** 参与覆盖判定的 token 字段（`TokenDoc` 的子集） */
export interface TemplateTokenLike {
	id: string;
	x: number;
	y: number;
	width: number;
	height: number;
}

/** 被模板覆盖的 token（保持输入顺序） */
export function coveredTokens<T extends TemplateTokenLike>(
	ctx: MeasureContext,
	geometry: TemplateGeometry,
	tokens: readonly T[],
): T[] {
	return tokens.filter((token) =>
		tokenCovered(ctx.grid, geometry, token, ctx.policy),
	);
}

export interface TemplatePreviewModel extends TemplateRenderModel {
	geometry: TemplateGeometry;
	/** 被覆盖的 token 的包围盒（场景坐标） */
	covered: Array<{ id: string; bounds: Rect }>;
	/** 长度标签（带单位） */
	label: string;
	/** 旋转 / 拉伸把手（触屏）；没有则为 null */
	handle: MapPoint | null;
}

export function buildTemplatePreview(
	ctx: MeasureContext,
	geometry: TemplateGeometry,
	tokens: readonly TemplateTokenLike[],
	options: { handle: boolean },
): TemplatePreviewModel {
	const size = ctx.grid.size;
	return {
		...buildTemplateModel(ctx, geometry),
		geometry,
		covered: coveredTokens(ctx, geometry, tokens).map((token) => ({
			id: token.id,
			bounds: {
				x: token.x,
				y: token.y,
				width: token.width * size,
				height: token.height * size,
			},
		})),
		label: formatDistance(geometry.distance, ctx.units),
		handle: options.handle ? templateTip(ctx.grid, geometry) : null,
	};
}
