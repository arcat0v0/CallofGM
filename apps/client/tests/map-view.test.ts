import { describe, expect, test } from "bun:test";
import { defaultMapConfig, mapCanvasRect } from "@cogm/shared";
import {
	clampScale,
	clampTransform,
	clampView,
	fitScale,
	initialViewState,
	MAX_VIEW_SCALE,
	transformForView,
	viewCenter,
	visibleRect,
	zoomLimits,
} from "../src/features/map/engine/view";

const screen = { width: 800, height: 600 };

function config(overrides: Parameters<typeof defaultMapConfig>[0] = {}) {
	return defaultMapConfig({
		canvas: { width: 2000, height: 1500 },
		padding: 0.25,
		...overrides,
	});
}

describe("map view math", () => {
	test("fitScale contains the rectangle", () => {
		expect(fitScale(screen, { x: 0, y: 0, width: 1600, height: 600 })).toBe(
			0.5,
		);
		expect(fitScale(screen, { x: 0, y: 0, width: 400, height: 1200 })).toBe(
			0.5,
		);
		expect(fitScale(screen, { x: 0, y: 0, width: 0, height: 0 })).toBe(1);
	});

	test("zoom limits: min fits the padded canvas, max is fixed", () => {
		const canvas = mapCanvasRect(config());
		const limits = zoomLimits(screen, canvas);
		expect(limits.max).toBe(MAX_VIEW_SCALE);
		expect(limits.min).toBeCloseTo(fitScale(screen, canvas), 10);
		expect(clampScale(0.001, limits)).toBe(limits.min);
		expect(clampScale(99, limits)).toBe(limits.max);
		expect(clampScale(limits.min * 2, limits)).toBeCloseTo(limits.min * 2, 10);
	});

	test("zoom min never exceeds max for tiny canvases", () => {
		const limits = zoomLimits(screen, { x: 0, y: 0, width: 10, height: 10 });
		expect(limits.min).toBe(MAX_VIEW_SCALE);
		expect(limits.min).toBeLessThanOrEqual(limits.max);
	});

	test("transform <-> view round trip", () => {
		const view = { center: { x: 700, y: 400 }, scale: 1.5 };
		const t = transformForView(view, screen);
		const center = viewCenter(t, screen);
		expect(center.x).toBeCloseTo(700, 9);
		expect(center.y).toBeCloseTo(400, 9);
		const rect = visibleRect(t, screen);
		expect(rect.width).toBeCloseTo(800 / 1.5, 9);
		expect(rect.x + rect.width / 2).toBeCloseTo(700, 9);
	});

	test("clamp keeps the screen inside the canvas rectangle", () => {
		const canvas = { x: -500, y: -375, width: 3000, height: 2250 };
		// 缩放 1：视图向左上方越界，应夹到画布左上角
		const t = clampTransform({ x: 5000, y: 5000, scale: 1 }, screen, canvas);
		expect(visibleRect(t, screen).x).toBeCloseTo(-500, 9);
		expect(visibleRect(t, screen).y).toBeCloseTo(-375, 9);
		// 向右下越界，夹到画布右下角
		const far = clampTransform({ x: -99999, y: -99999, scale: 1 }, screen, canvas);
		const rect = visibleRect(far, screen);
		expect(rect.x + rect.width).toBeCloseTo(2500, 9);
		expect(rect.y + rect.height).toBeCloseTo(1875, 9);
	});

	test("clamp centers the canvas on an axis where it is smaller than the screen", () => {
		const canvas = { x: 0, y: 0, width: 400, height: 3000 };
		const t = clampTransform(
			{ x: -100, y: 0, scale: 1 },
			screen,
			canvas,
			{ min: 0.1, max: 4 },
		);
		// 宽度 400 < 800：水平居中
		expect(t.x).toBe(200);
		// 高度 3000 > 600：仍按边界夹取
		expect(t.y).toBe(0);
	});

	test("clamp limits the scale before positioning", () => {
		const canvas = mapCanvasRect(config());
		const view = clampView(
			{ center: { x: 1000, y: 750 }, scale: 100 },
			screen,
			canvas,
		);
		expect(view.scale).toBe(MAX_VIEW_SCALE);
		const tiny = clampView(
			{ center: { x: 1000, y: 750 }, scale: 0.0001 },
			screen,
			canvas,
		);
		expect(tiny.scale).toBeCloseTo(zoomLimits(screen, canvas).min, 10);
	});

	test("initial view without initialView fits the scene (not the padding)", () => {
		const cfg = config();
		const view = initialViewState(cfg, screen);
		expect(view.scale).toBeCloseTo(fitScale(screen, { x: 0, y: 0, width: 2000, height: 1500 }), 9);
		expect(view.center.x).toBeCloseTo(1000, 6);
		expect(view.center.y).toBeCloseTo(750, 6);
	});

	test("initialView is a center point and scale, clamped into the canvas", () => {
		const cfg = config({ initialView: { x: 400, y: 300, scale: 1 } });
		const view = initialViewState(cfg, screen);
		expect(view.scale).toBe(1);
		expect(view.center.x).toBeCloseTo(400, 6);
		expect(view.center.y).toBeCloseTo(300, 6);
		const outside = initialViewState(
			config({ initialView: { x: -90000, y: -90000, scale: 1 } }),
			screen,
		);
		const rect = visibleRect(transformForView(outside, screen), screen);
		const canvas = mapCanvasRect(config());
		expect(rect.x).toBeGreaterThanOrEqual(canvas.x - 1e-6);
		expect(rect.y).toBeGreaterThanOrEqual(canvas.y - 1e-6);
	});

	test("a larger map with padding allows panning into the padding but not beyond", () => {
		const cfg = config({ padding: 0.5 });
		const canvas = mapCanvasRect(cfg);
		expect(canvas).toEqual({ x: -1000, y: -750, width: 4000, height: 3000 });
		const view = clampView(
			{ center: { x: -5000, y: 750 }, scale: 1 },
			screen,
			canvas,
		);
		expect(view.center.x).toBeCloseTo(-1000 + 400, 6);
	});
});
