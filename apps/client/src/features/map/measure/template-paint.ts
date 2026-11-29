import type { MapPoint } from "@cogm/shared";
import type { Graphics } from "pixi.js";
import type { TemplateRenderModel } from "./template-model";

export interface TemplatePaintStyle {
	/** 0xRRGGBB */
	color: number;
	/** 轮廓线宽（场景像素；调用方按缩放换算成恒定屏幕宽度） */
	strokeWidth: number;
	/** 形状整体底色透明度 */
	fillAlpha: number;
	/** 被覆盖格的高亮透明度 */
	cellAlpha: number;
	strokeAlpha: number;
}

function flat(points: readonly MapPoint[]): number[] {
	return points.flatMap((point) => [point.x, point.y]);
}

/** 把模板的形状、覆盖格与轮廓画进 `g`（已 `clear`）；放置预览与已放置的模板共用 */
export function paintTemplateShape(
	g: Graphics,
	model: TemplateRenderModel,
	style: TemplatePaintStyle,
): void {
	if (model.outline.length >= 3) {
		g.poly(flat(model.outline), true).fill({
			color: style.color,
			alpha: style.fillAlpha,
		});
	}
	for (const cell of model.cells) {
		g.poly(flat(cell), true).fill({ color: style.color, alpha: style.cellAlpha });
	}
	if (model.outline.length >= 3) {
		g.poly(flat(model.outline), true).stroke({
			width: style.strokeWidth,
			color: style.color,
			alpha: style.strokeAlpha,
			join: "round",
		});
	}
}
