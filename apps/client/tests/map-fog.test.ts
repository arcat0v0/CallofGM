import { describe, expect, test } from "bun:test";
import { FogRevealData } from "@cogm/shared";
import {
	buildFogDrawPlan,
	effectiveFogOps,
	FOG_GM_ALPHA,
	type FogOp,
	fogAlpha,
	fogMaskScale,
	isRevealed,
} from "../src/features/map/fog/fog-compose";
import {
	appendVertex,
	brushRadiusPx,
	brushToPolygons,
	capsulePolygon,
	circlePolygon,
	isValidFogPolygon,
	MAX_BRUSH_SEGMENTS,
	MAX_FOG_POLYGON_COORDS,
	rectPolygon,
	revealAllPolygon,
} from "../src/features/map/fog/fog-geometry";
import { pointInPolygon, polygonArea, toPoints } from "../src/features/map/geometry";

const square = (x: number, y: number, size: number) =>
	rectPolygon({ x, y }, { x: x + size, y: y + size });

function op(id: string, mode: "reveal" | "hide", polygon: number[]): FogOp {
	return { id, mode, polygon };
}

describe("迷雾操作序列语义", () => {
	test("没有任何操作时全部被遮住", () => {
		expect(isRevealed([], { x: 10, y: 10 })).toBe(false);
	});

	test("揭开后可见，范围外仍被遮住", () => {
		const ops = [op("a", "reveal", square(0, 0, 100))];
		expect(isRevealed(ops, { x: 50, y: 50 })).toBe(true);
		expect(isRevealed(ops, { x: 150, y: 50 })).toBe(false);
	});

	test("后面的遮蔽覆盖前面的揭开，再揭开又恢复（顺序即语义）", () => {
		const reveal = op("a", "reveal", square(0, 0, 200));
		const hide = op("b", "hide", square(50, 50, 100));
		const again = op("c", "reveal", square(80, 80, 30));
		const inHide = { x: 60, y: 60 };
		const inAgain = { x: 90, y: 90 };
		const onlyReveal = { x: 10, y: 10 };
		expect(isRevealed([reveal, hide], inHide)).toBe(false);
		expect(isRevealed([reveal, hide], onlyReveal)).toBe(true);
		expect(isRevealed([reveal, hide, again], inAgain)).toBe(true);
		expect(isRevealed([reveal, hide, again], inHide)).toBe(false);
		// 顺序颠倒结果不同：先遮蔽后揭开 → 揭开生效
		expect(isRevealed([hide, reveal], inHide)).toBe(true);
	});

	test("开头的遮蔽没有效果，会被剔除；其余顺序不变", () => {
		const a = op("a", "hide", square(0, 0, 10));
		const b = op("b", "hide", square(0, 0, 10));
		const c = op("c", "reveal", square(0, 0, 10));
		const d = op("d", "hide", square(0, 0, 5));
		expect(effectiveFogOps([a, b, c, d]).map((o) => o.id)).toEqual(["c", "d"]);
		expect(effectiveFogOps([a, b])).toEqual([]);
		expect(effectiveFogOps([])).toEqual([]);
	});

	test("绘制计划把场景坐标换算到遮罩纹理坐标", () => {
		const ops = [
			op("skip", "hide", square(0, 0, 10)),
			op("a", "reveal", [100, 200, 300, 200, 300, 400]),
			op("b", "hide", [100, 200, 200, 200, 200, 300]),
		];
		const plan = buildFogDrawPlan(ops, { x: 100, y: 100 }, 0.5);
		expect(plan).toEqual([
			{ mode: "reveal", polygon: [0, 50, 100, 50, 100, 150] },
			{ mode: "hide", polygon: [0, 50, 50, 50, 50, 100] },
		]);
	});

	test("遮罩纹理缩放不超过上限且不放大", () => {
		expect(fogMaskScale({ width: 8000, height: 4000 }, 2048)).toBeCloseTo(0.256, 6);
		expect(fogMaskScale({ width: 1000, height: 500 }, 2048)).toBe(1);
	});

	test("玩家看到不透明遮罩，GM 看到半透明", () => {
		expect(fogAlpha(false)).toBe(1);
		expect(fogAlpha(true)).toBe(FOG_GM_ALPHA);
		expect(FOG_GM_ALPHA).toBeGreaterThan(0);
		expect(FOG_GM_ALPHA).toBeLessThan(1);
	});
});

describe("画笔与多边形生成", () => {
	test("矩形多边形顶点规整，面积正确", () => {
		const polygon = rectPolygon({ x: 50, y: 80 }, { x: 10, y: 20 });
		expect(polygon).toEqual([10, 20, 50, 20, 50, 80, 10, 80]);
		expect(polygonArea(polygon)).toBe(40 * 60);
		expect(revealAllPolygon({ x: -100, y: -50, width: 400, height: 300 })).toEqual([
			-100, -50, 300, -50, 300, 250, -100, 250,
		]);
	});

	test("点按画笔是一个圆", () => {
		const polygons = brushToPolygons([100, 100], 30);
		expect(polygons).toHaveLength(1);
		expect(pointInPolygon({ x: 100, y: 100 }, polygons[0] as number[])).toBe(true);
		expect(pointInPolygon({ x: 100, y: 140 }, polygons[0] as number[])).toBe(false);
		expect(brushToPolygons([], 30)).toEqual([]);
		expect(brushToPolygons([0, 0], 0)).toEqual([]);
	});

	test("胶囊覆盖线段及两端的圆头", () => {
		const capsule = capsulePolygon({ x: 0, y: 0 }, { x: 100, y: 0 }, 20);
		expect(pointInPolygon({ x: 50, y: 15 }, capsule)).toBe(true);
		expect(pointInPolygon({ x: -15, y: 0 }, capsule)).toBe(true);
		expect(pointInPolygon({ x: 115, y: 0 }, capsule)).toBe(true);
		expect(pointInPolygon({ x: 50, y: 25 }, capsule)).toBe(false);
		expect(pointInPolygon({ x: 130, y: 0 }, capsule)).toBe(false);
		expect(toPoints(capsule).length).toBeLessThan(MAX_FOG_POLYGON_COORDS / 2);
	});

	test("折线笔划拆成若干胶囊，并集覆盖整条路径", () => {
		const path = [0, 0, 200, 0, 200, 200];
		const polygons = brushToPolygons(path, 25);
		expect(polygons.length).toBe(2);
		const covers = (point: { x: number; y: number }) =>
			polygons.some((polygon) => pointInPolygon(point, polygon));
		expect(covers({ x: 100, y: 5 })).toBe(true);
		expect(covers({ x: 195, y: 100 })).toBe(true);
		expect(covers({ x: 100, y: 100 })).toBe(false);
	});

	test("很长的笔划段数被限制，并且每个多边形都能通过 schema", () => {
		const path: number[] = [];
		for (let index = 0; index < 600; index += 1) {
			path.push(index * 10, Math.sin(index / 5) * 200);
		}
		const polygons = brushToPolygons(path, 30);
		expect(polygons.length).toBeGreaterThan(1);
		expect(polygons.length).toBeLessThanOrEqual(MAX_BRUSH_SEGMENTS);
		for (const polygon of polygons) {
			expect(isValidFogPolygon(polygon)).toBe(true);
			expect(FogRevealData.safeParse({ mode: "reveal", polygon }).success).toBe(true);
		}
	});

	test("圆形多边形与校验", () => {
		const circle = circlePolygon({ x: 0, y: 0 }, 50, 3);
		expect(circle.length).toBe(16); // 至少 8 个顶点
		expect(polygonArea(circle)).toBeGreaterThan(7000);
		expect(isValidFogPolygon([0, 0, 10, 0])).toBe(false);
		expect(isValidFogPolygon([0, 0, 1, 0, 2, 0])).toBe(false);
		expect(isValidFogPolygon([0, 0, 100, 0, 100, 100])).toBe(true);
		expect(isValidFogPolygon([0, 0, 100, 0, 100, Number.NaN])).toBe(false);
		expect(isValidFogPolygon(new Array(2002).fill(1))).toBe(false);
	});

	test("多边形顶点追加忽略重复点击", () => {
		const first = appendVertex([], { x: 10, y: 10 }, 4);
		const duplicate = appendVertex(first, { x: 11, y: 11 }, 4);
		expect(duplicate).toEqual([10, 10]);
		expect(appendVertex(first, { x: 50, y: 10 }, 4)).toEqual([10, 10, 50, 10]);
	});

	test("画笔直径（格数）换算为半径像素", () => {
		expect(brushRadiusPx(2, 100)).toBe(100);
		expect(brushRadiusPx(0.01, 100)).toBe(2);
	});
});
