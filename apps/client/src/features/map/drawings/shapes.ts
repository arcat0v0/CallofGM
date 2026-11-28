/**
 * 绘图形状几何（纯函数）：由拖动起止点生成 rect / ellipse 的点列、文字包围盒、
 * 命中测试与「最上层命中」。数据约定与 `DrawingData` 一致：
 * rect / ellipse 为 `[x1, y1, x2, y2]`（对角两点），freehand / polygon 为顶点序列，text 为 `[x, y]`（左上角）。
 */
import type { MapPoint, SceneDoc } from "@cogm/shared";
import type { Rect } from "../engine/view";
import {
	distanceToPolyline,
	inflate,
	pointInPolygon,
	pointsBounds,
	rectContains,
	toPoints,
} from "../geometry";

export type DrawingDoc = SceneDoc<"drawings">;

/** 可选的绘图形状（`select` 不是形状：点选已有绘图以便删除） */
export const DRAWING_SHAPES = [
	"freehand",
	"rect",
	"ellipse",
	"polygon",
	"text",
] as const;
export type DrawingShape = (typeof DRAWING_SHAPES)[number];

export interface CornerOptions {
	/** 约束为正方形 / 正圆 */
	equal?: boolean;
	/** 起点作为中心向外扩展 */
	fromCenter?: boolean;
}

/** 拖动起止点 → 规整的 `[x1, y1, x2, y2]`（x1 ≤ x2，y1 ≤ y2） */
export function cornerPoints(
	start: MapPoint,
	end: MapPoint,
	options: CornerOptions = {},
): [number, number, number, number] {
	let dx = end.x - start.x;
	let dy = end.y - start.y;
	if (options.equal) {
		const side = Math.max(Math.abs(dx), Math.abs(dy));
		dx = Math.sign(dx || 1) * side;
		dy = Math.sign(dy || 1) * side;
	}
	if (options.fromCenter) {
		return [
			Math.min(start.x - Math.abs(dx), start.x + Math.abs(dx)),
			Math.min(start.y - Math.abs(dy), start.y + Math.abs(dy)),
			Math.max(start.x - Math.abs(dx), start.x + Math.abs(dx)),
			Math.max(start.y - Math.abs(dy), start.y + Math.abs(dy)),
		];
	}
	return [
		Math.min(start.x, start.x + dx),
		Math.min(start.y, start.y + dy),
		Math.max(start.x, start.x + dx),
		Math.max(start.y, start.y + dy),
	];
}

/** 椭圆外轮廓折线（用于命中测试与预览），顶点数按需取 */
export function ellipseOutline(bounds: Rect, segments = 48): number[] {
	const cx = bounds.x + bounds.width / 2;
	const cy = bounds.y + bounds.height / 2;
	const rx = bounds.width / 2;
	const ry = bounds.height / 2;
	const flat: number[] = [];
	for (let index = 0; index < segments; index += 1) {
		const angle = (index / segments) * Math.PI * 2;
		flat.push(cx + Math.cos(angle) * rx, cy + Math.sin(angle) * ry);
	}
	return flat;
}

const CJK = /[⺀-鿿豈-﫿＀-￯]/;

/** 文字显示尺寸的估算（全角按 1em，其余按 0.58em）：只用于命中与选中框，不影响排版 */
export function estimateTextSize(
	text: string,
	fontSize: number,
): { width: number; height: number } {
	const lines = text.split("\n");
	let widest = 0;
	for (const line of lines) {
		let width = 0;
		for (const char of line) {
			width += CJK.test(char) ? fontSize : fontSize * 0.58;
		}
		widest = Math.max(widest, width);
	}
	return { width: widest, height: lines.length * fontSize * 1.25 };
}

export function textBounds(doc: Pick<DrawingDoc, "points" | "text" | "fontSize">): Rect {
	const size = estimateTextSize(doc.text ?? "", doc.fontSize);
	return {
		x: doc.points[0] ?? 0,
		y: doc.points[1] ?? 0,
		width: size.width,
		height: size.height,
	};
}

/** 绘图的轴对齐包围盒（含笔宽的一半） */
export function drawingBounds(doc: DrawingDoc): Rect {
	if (doc.type === "text") {
		return textBounds(doc);
	}
	const base =
		doc.type === "rect" || doc.type === "ellipse"
			? pointsBounds(doc.points.slice(0, 4))
			: pointsBounds(doc.points);
	return inflate(base, doc.stroke.width / 2);
}

function cornerBounds(points: readonly number[]): Rect {
	const [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = points;
	return {
		x: Math.min(x1, x2),
		y: Math.min(y1, y2),
		width: Math.abs(x2 - x1),
		height: Math.abs(y2 - y1),
	};
}

/**
 * 命中测试：填充形状按内部命中，描边形状按边线附近（`tolerance` 为场景像素）命中，
 * 免得一个大的空心矩形把整片区域都变成「点不到别的东西」。
 */
export function hitTestDrawing(
	doc: DrawingDoc,
	point: MapPoint,
	tolerance: number,
): boolean {
	const reach = tolerance + doc.stroke.width / 2;
	const filled = doc.fill !== null && doc.fill.alpha > 0;
	switch (doc.type) {
		case "text":
			return rectContains(inflate(textBounds(doc), tolerance), point);
		case "freehand":
			return distanceToPolyline(point, doc.points) <= reach;
		case "polygon":
			return (
				(filled && pointInPolygon(point, doc.points)) ||
				distanceToPolyline(point, doc.points, true) <= reach
			);
		case "rect": {
			const bounds = cornerBounds(doc.points);
			if (filled && rectContains(bounds, point)) {
				return true;
			}
			const outline = [
				bounds.x,
				bounds.y,
				bounds.x + bounds.width,
				bounds.y,
				bounds.x + bounds.width,
				bounds.y + bounds.height,
				bounds.x,
				bounds.y + bounds.height,
			];
			return distanceToPolyline(point, outline, true) <= reach;
		}
		case "ellipse": {
			const outline = ellipseOutline(cornerBounds(doc.points));
			return (
				(filled && pointInPolygon(point, outline)) ||
				distanceToPolyline(point, outline, true) <= reach
			);
		}
	}
}

/** 点中的最上层绘图（文档顺序靠后者在上） */
export function pickTopDrawing(
	docs: readonly DrawingDoc[],
	point: MapPoint,
	tolerance: number,
): DrawingDoc | undefined {
	for (let index = docs.length - 1; index >= 0; index -= 1) {
		const doc = docs[index] as DrawingDoc;
		if (hitTestDrawing(doc, point, tolerance)) {
			return doc;
		}
	}
	return undefined;
}

/** 起止点太近（等于误触）的矩形 / 椭圆不创建 */
export function isDegenerateCorner(
	points: readonly number[],
	minSize: number,
): boolean {
	const bounds = cornerBounds(points);
	return bounds.width < minSize && bounds.height < minSize;
}

/** 多边形顶点是否足以成形（至少 3 个互不重合的点） */
export function isValidPolygonPoints(flat: readonly number[], minArea = 1): boolean {
	const points = toPoints(flat);
	if (points.length < 3) {
		return false;
	}
	let area = 0;
	for (let index = 0; index < points.length; index += 1) {
		const a = points[index] as MapPoint;
		const b = points[(index + 1) % points.length] as MapPoint;
		area += a.x * b.y - b.x * a.y;
	}
	return Math.abs(area) / 2 >= minArea;
}

/** 点击落点离首个顶点足够近时视为闭合多边形（`radius` 为场景像素） */
export function isClosingClick(
	vertices: readonly number[],
	point: MapPoint,
	radius: number,
): boolean {
	if (vertices.length < 6) {
		return false;
	}
	return (
		Math.hypot(point.x - (vertices[0] ?? 0), point.y - (vertices[1] ?? 0)) <= radius
	);
}
