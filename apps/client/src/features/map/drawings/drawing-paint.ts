import type { Graphics } from "pixi.js";
import { hexToNumber } from "../scene-tools/color-utils";
import type { DrawingDoc } from "./shapes";

/** 绘制所需的最小数据：文档与拖动中的草稿共用 */
export type DrawingPaint = Pick<DrawingDoc, "type" | "points" | "stroke" | "fill">;

/**
 * 把一个绘图画到 `Graphics` 上（不含文字：文字用 `Text` 对象）。
 * 手绘笔迹用中点二次曲线平滑，圆头圆角；其余形状按几何直接画。
 */
export function paintDrawing(g: Graphics, drawing: DrawingPaint): void {
	g.clear();
	const { points, stroke, fill } = drawing;
	const strokeStyle = {
		width: Math.max(0, stroke.width),
		color: hexToNumber(stroke.color),
		alpha: stroke.alpha,
		cap: "round" as const,
		join: "round" as const,
	};
	const fillStyle = fill
		? { color: hexToNumber(fill.color), alpha: fill.alpha }
		: null;

	switch (drawing.type) {
		case "freehand": {
			if (points.length < 4) {
				return;
			}
			g.moveTo(points[0] as number, points[1] as number);
			for (let index = 2; index + 3 < points.length; index += 2) {
				const midX = ((points[index] as number) + (points[index + 2] as number)) / 2;
				const midY =
					((points[index + 1] as number) + (points[index + 3] as number)) / 2;
				g.quadraticCurveTo(points[index] as number, points[index + 1] as number, midX, midY);
			}
			g.lineTo(
				points[points.length - 2] as number,
				points[points.length - 1] as number,
			);
			if (strokeStyle.width > 0) {
				g.stroke(strokeStyle);
			}
			return;
		}
		case "rect": {
			const [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = points;
			g.rect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
			break;
		}
		case "ellipse": {
			const [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = points;
			g.ellipse((x1 + x2) / 2, (y1 + y2) / 2, Math.abs(x2 - x1) / 2, Math.abs(y2 - y1) / 2);
			break;
		}
		case "polygon": {
			if (points.length < 6) {
				// 绘制中的开放折线
				g.poly([...points], false);
				if (strokeStyle.width > 0) {
					g.stroke(strokeStyle);
				}
				return;
			}
			g.poly([...points], true);
			break;
		}
		case "text":
			return;
	}
	if (fillStyle) {
		g.fill(fillStyle);
	}
	if (strokeStyle.width > 0) {
		g.stroke(strokeStyle);
	}
}
