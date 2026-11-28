/**
 * 把工具设置 + 几何点列组装成 `scene-doc:create` 的绘图输入（纯函数）。
 */
import type { SceneDocCreateInput } from "../store/scene-doc-store";
import type { DrawingSettings } from "../scene-tools/settings";
import type { DrawingShape } from "./shapes";

export interface DrawingStyle {
	stroke: { color: string; width: number; alpha: number };
	fill: { color: string; alpha: number } | null;
}

/** 设置里未选色（`null`）时使用的主题色，由调用方从 `engine.colors` 解析成 #rrggbb */
export interface DrawingDefaultColors {
	stroke: string;
	fill: string;
}

export function styleFromSettings(
	settings: Pick<
		DrawingSettings,
		| "strokeColor"
		| "strokeWidth"
		| "strokeAlpha"
		| "fillEnabled"
		| "fillColor"
		| "fillAlpha"
	>,
	defaults: DrawingDefaultColors,
): DrawingStyle {
	return {
		stroke: {
			color: settings.strokeColor ?? defaults.stroke,
			width: settings.strokeWidth,
			alpha: settings.strokeAlpha,
		},
		fill: settings.fillEnabled
			? { color: settings.fillColor ?? defaults.fill, alpha: settings.fillAlpha }
			: null,
	};
}

export function buildDrawingInput(
	type: DrawingShape,
	points: readonly number[],
	style: DrawingStyle,
	extras: { text?: string; fontSize?: number; hidden?: boolean } = {},
): SceneDocCreateInput<"drawings"> {
	const input: SceneDocCreateInput<"drawings"> = {
		type,
		points: [...points],
		// 手绘笔迹是开放折线、文字没有区域，填充没有意义
		fill: type === "freehand" || type === "text" ? null : style.fill,
		stroke: style.stroke,
	};
	if (type === "text") {
		input.text = extras.text ?? "";
		input.fontSize = extras.fontSize ?? 48;
	}
	if (extras.hidden) {
		input.hidden = true;
	}
	return input;
}
