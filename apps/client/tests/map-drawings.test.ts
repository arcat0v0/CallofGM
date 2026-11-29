import { describe, expect, test } from "bun:test";
import type { SceneDoc } from "@cogm/shared";
import {
	buildDrawingInput,
	styleFromSettings,
} from "../src/features/map/drawings/drawing-input";
import {
	decimatePolyline,
	FreehandSampler,
	fitFreehand,
	MAX_DRAWING_COORDS,
	simplifyPolyline,
} from "../src/features/map/drawings/freehand";
import {
	cornerPoints,
	estimateTextSize,
	hitTestDrawing,
	isClosingClick,
	isDegenerateCorner,
	isValidPolygonPoints,
	pickTopDrawing,
} from "../src/features/map/drawings/shapes";
import { DrawingSettings } from "../src/features/map/scene-tools/settings";

type Drawing = SceneDoc<"drawings">;

function drawing(overrides: Partial<Drawing> & Pick<Drawing, "type" | "points">): Drawing {
	return {
		id: overrides.id ?? "d1",
		sort: 0,
		hidden: false,
		createdBy: "u1",
		stroke: { color: "#ffffff", width: 4, alpha: 1 },
		fill: null,
		fontSize: 48,
		...overrides,
	} as Drawing;
}

describe("freehand 简化与点数限制", () => {
	test("共线的中间点被去掉，首尾保留", () => {
		const flat = [0, 0, 10, 0.1, 20, 0, 30, -0.1, 40, 0];
		expect(simplifyPolyline(flat, 1)).toEqual([0, 0, 40, 0]);
	});

	test("明显的拐点被保留", () => {
		const flat = [0, 0, 50, 0, 50, 50];
		expect(simplifyPolyline(flat, 1)).toEqual(flat);
	});

	test("容差为 0 或点太少时原样返回", () => {
		const flat = [0, 0, 5, 5];
		expect(simplifyPolyline(flat, 3)).toEqual(flat);
		expect(simplifyPolyline([0, 0, 1, 1, 2, 2], 0)).toEqual([0, 0, 1, 1, 2, 2]);
	});

	test("超过 schema 上限时放大容差直到装得下", () => {
		// 3000 个点的锯齿，容差很小时无法简化
		const flat: number[] = [];
		for (let index = 0; index < 3000; index += 1) {
			flat.push(index * 3, index % 2 === 0 ? 0 : 5);
		}
		expect(flat.length).toBeGreaterThan(MAX_DRAWING_COORDS);
		const fitted = fitFreehand(flat, { tolerance: 0.1 });
		expect(fitted.length).toBeLessThanOrEqual(MAX_DRAWING_COORDS);
		expect(fitted.length).toBeGreaterThanOrEqual(4);
		// 首尾点不变
		expect(fitted.slice(0, 2)).toEqual([0, 0]);
		expect(fitted.slice(-2)).toEqual(flat.slice(-2));
	});

	test("自定义上限与等距抽稀兜底", () => {
		const flat: number[] = [];
		for (let index = 0; index < 100; index += 1) {
			flat.push(index, index * index);
		}
		const decimated = decimatePolyline(flat, 20);
		expect(decimated.length).toBe(20);
		expect(decimated.slice(0, 2)).toEqual([0, 0]);
		expect(decimated.slice(-2)).toEqual([99, 9801]);
		const fitted = fitFreehand(flat, { tolerance: 0, maxCoords: 40 });
		expect(fitted.length).toBeLessThanOrEqual(40);
	});

	test("采样器忽略过近的点，点按不算笔迹", () => {
		const sampler = new FreehandSampler(4);
		sampler.start({ x: 0, y: 0 });
		expect(sampler.add({ x: 1, y: 1 })).toBe(false);
		expect(sampler.isStroke).toBe(false);
		expect(sampler.add({ x: 10, y: 0 })).toBe(true);
		expect(sampler.isStroke).toBe(true);
		expect(sampler.coords).toEqual([0, 0, 10, 0]);
	});

	test("采样器在原始点数超限时压缩，内存有界", () => {
		const sampler = new FreehandSampler(1, 400);
		sampler.start({ x: 0, y: 0 });
		for (let index = 1; index < 2000; index += 1) {
			sampler.add({ x: index * 2, y: 0 });
		}
		expect(sampler.coords.length).toBeLessThanOrEqual(400);
		expect(sampler.finish(2)).toEqual([0, 0, 3998, 0]);
	});
});

describe("形状几何", () => {
	test("cornerPoints 规整对角点，支持正方形与中心扩展", () => {
		expect(cornerPoints({ x: 50, y: 40 }, { x: 10, y: 10 })).toEqual([10, 10, 50, 40]);
		expect(cornerPoints({ x: 0, y: 0 }, { x: 30, y: 10 }, { equal: true })).toEqual([0, 0, 30, 30]);
		expect(cornerPoints({ x: 0, y: 0 }, { x: -30, y: -10 }, { equal: true })).toEqual([-30, -30, 0, 0]);
		expect(cornerPoints({ x: 100, y: 100 }, { x: 120, y: 110 }, { fromCenter: true })).toEqual([80, 90, 120, 110]);
	});

	test("退化的矩形与多边形被识别", () => {
		expect(isDegenerateCorner([10, 10, 11, 11], 4)).toBe(true);
		expect(isDegenerateCorner([10, 10, 40, 11], 4)).toBe(false);
		expect(isValidPolygonPoints([0, 0, 10, 0, 20, 0])).toBe(false);
		expect(isValidPolygonPoints([0, 0, 10, 0, 10, 10])).toBe(true);
		expect(isValidPolygonPoints([0, 0, 10, 0])).toBe(false);
	});

	test("多边形闭合判定", () => {
		const vertices = [0, 0, 100, 0, 100, 100];
		expect(isClosingClick(vertices, { x: 5, y: 5 }, 12)).toBe(true);
		expect(isClosingClick(vertices, { x: 50, y: 50 }, 12)).toBe(false);
		expect(isClosingClick([0, 0, 100, 0], { x: 0, y: 0 }, 12)).toBe(false);
	});

	test("文字尺寸按全角 / 半角估算并支持换行", () => {
		const cjk = estimateTextSize("地图", 40);
		expect(cjk.width).toBe(80);
		expect(cjk.height).toBe(50);
		const ascii = estimateTextSize("ab\nabcd", 10);
		expect(ascii.width).toBeCloseTo(4 * 5.8, 5);
		expect(ascii.height).toBe(25);
	});
});

describe("绘图命中测试", () => {
	test("手绘笔迹按离线段的距离命中", () => {
		const line = drawing({ type: "freehand", points: [0, 0, 100, 0] });
		expect(hitTestDrawing(line, { x: 50, y: 3 }, 2)).toBe(true);
		expect(hitTestDrawing(line, { x: 50, y: 20 }, 2)).toBe(false);
	});

	test("空心矩形只有边线可点，填充矩形内部可点", () => {
		const hollow = drawing({ type: "rect", points: [0, 0, 200, 100] });
		expect(hitTestDrawing(hollow, { x: 100, y: 50 }, 3)).toBe(false);
		expect(hitTestDrawing(hollow, { x: 100, y: 1 }, 3)).toBe(true);
		const filled = drawing({
			type: "rect",
			points: [0, 0, 200, 100],
			fill: { color: "#ff0000", alpha: 0.3 },
		});
		expect(hitTestDrawing(filled, { x: 100, y: 50 }, 3)).toBe(true);
		expect(hitTestDrawing(filled, { x: 300, y: 50 }, 3)).toBe(false);
	});

	test("椭圆与多边形", () => {
		const ellipse = drawing({
			type: "ellipse",
			points: [0, 0, 200, 100],
			fill: { color: "#00ff00", alpha: 0.2 },
		});
		expect(hitTestDrawing(ellipse, { x: 100, y: 50 }, 2)).toBe(true);
		// 外接矩形的角不在椭圆内
		expect(hitTestDrawing(ellipse, { x: 5, y: 5 }, 2)).toBe(false);
		const polygon = drawing({
			type: "polygon",
			points: [0, 0, 100, 0, 50, 80],
			fill: { color: "#0000ff", alpha: 0.2 },
		});
		expect(hitTestDrawing(polygon, { x: 50, y: 30 }, 2)).toBe(true);
		expect(hitTestDrawing(polygon, { x: 5, y: 70 }, 2)).toBe(false);
	});

	test("文字按估算的包围盒命中", () => {
		const text = drawing({ type: "text", points: [100, 100], text: "你好", fontSize: 40 });
		expect(hitTestDrawing(text, { x: 140, y: 120 }, 2)).toBe(true);
		expect(hitTestDrawing(text, { x: 400, y: 120 }, 2)).toBe(false);
	});

	test("重叠时点中的是最上层（文档顺序靠后）", () => {
		const bottom = drawing({ id: "bottom", type: "freehand", points: [0, 0, 100, 0] });
		const top = drawing({ id: "top", type: "freehand", points: [0, 0, 100, 0] });
		expect(pickTopDrawing([bottom, top], { x: 50, y: 0 }, 2)?.id).toBe("top");
		expect(pickTopDrawing([bottom, top], { x: 50, y: 90 }, 2)).toBeUndefined();
	});
});

describe("绘图输入组装", () => {
	const defaults = { stroke: "#eeeeee", fill: "#3366ff" };

	test("设置里没选色时使用主题色，填充可关闭", () => {
		const settings = new DrawingSettings();
		const style = styleFromSettings(settings, defaults);
		expect(style.stroke).toEqual({ color: "#eeeeee", width: 4, alpha: 1 });
		expect(style.fill).toBeNull();
		settings.update({ fillEnabled: true, fillAlpha: 0.4, strokeColor: "#123456" });
		const filled = styleFromSettings(settings, defaults);
		expect(filled.stroke.color).toBe("#123456");
		expect(filled.fill).toEqual({ color: "#3366ff", alpha: 0.4 });
	});

	test("手绘与文字不带填充；文字带内容与字号；GM 隐藏标记", () => {
		const style = {
			stroke: { color: "#ffffff", width: 4, alpha: 1 },
			fill: { color: "#ff0000", alpha: 0.5 },
		};
		expect(buildDrawingInput("freehand", [0, 0, 5, 5], style).fill).toBeNull();
		expect(buildDrawingInput("rect", [0, 0, 5, 5], style).fill).toEqual(style.fill);
		const text = buildDrawingInput("text", [10, 20], style, { text: "门", fontSize: 32, hidden: true });
		expect(text).toMatchObject({ type: "text", text: "门", fontSize: 32, hidden: true, fill: null });
		expect(buildDrawingInput("rect", [0, 0, 5, 5], style).hidden).toBeUndefined();
	});
});
