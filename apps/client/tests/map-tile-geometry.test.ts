import { describe, expect, test } from "bun:test";
import { createGrid, type SceneDoc } from "@cogm/shared";
import {
	approachAlpha,
	isRoofTile,
	ownedTokenCenters,
	ROOF_FADE_MS,
	roofTargetAlpha,
	tokenCenter,
} from "../src/features/map/tiles/roof";
import {
	gridAxisSnap,
	handlePosition,
	initialTileSize,
	MIN_TILE_SIZE,
	moveTile,
	pickTileHandle,
	pickTopTile,
	pointInTile,
	resizeTile,
	rotateHandlePosition,
	rotationFromPointer,
	tileBounds,
	tileCenter,
	tileCorners,
	type TileDoc,
} from "../src/features/map/tiles/tile-geometry";

function tile(overrides: Partial<TileDoc> = {}): TileDoc {
	return {
		id: "t1",
		sort: 0,
		hidden: false,
		createdBy: null,
		x: 100,
		y: 100,
		width: 200,
		height: 100,
		rotation: 0,
		img: "asset",
		z: 0,
		layer: "overhead",
		roof: true,
		occlusionAlpha: 0.2,
		alpha: 1,
		...overrides,
	};
}

function token(id: string, x: number, y: number, size = 1): SceneDoc<"tokens"> {
	return { id, x, y, width: size, height: size } as SceneDoc<"tokens">;
}

const GRID = createGrid({
	type: "square",
	size: 100,
	distance: 5,
	units: "ft",
	offsetX: 0,
	offsetY: 0,
});

describe("贴图几何", () => {
	test("未旋转贴图的中心、包围盒与命中", () => {
		const t = tile();
		expect(tileCenter(t)).toEqual({ x: 200, y: 150 });
		expect(tileBounds(t)).toEqual({ x: 100, y: 100, width: 200, height: 100 });
		expect(pointInTile(t, { x: 150, y: 120 })).toBe(true);
		expect(pointInTile(t, { x: 350, y: 120 })).toBe(false);
	});

	test("旋转 90° 后命中范围随之转向", () => {
		const t = tile({ rotation: 90 });
		// 200x100 的贴图绕中心 (200,150) 转 90°：竖向变成 100 宽 200 高
		expect(pointInTile(t, { x: 200, y: 60 })).toBe(true);
		expect(pointInTile(t, { x: 110, y: 150 })).toBe(false);
		const bounds = tileBounds(t);
		expect(bounds.width).toBeCloseTo(100, 6);
		expect(bounds.height).toBeCloseTo(200, 6);
		const corners = tileCorners(t);
		expect(corners).toHaveLength(4);
	});

	test("叠放时优先选中 overhead，其次选靠后者", () => {
		const below = tile({ id: "below", layer: "below", roof: false });
		const overhead = tile({ id: "over" });
		expect(pickTopTile([below, overhead], { x: 150, y: 120 })?.id).toBe("over");
		expect(pickTopTile([overhead, below], { x: 150, y: 120 })?.id).toBe("over");
		const other = tile({ id: "other", layer: "below", roof: false });
		expect(pickTopTile([below, other], { x: 150, y: 120 })?.id).toBe("other");
		expect(pickTopTile([below], { x: 0, y: 0 })).toBeUndefined();
	});

	test("手柄位置与命中（含旋转）", () => {
		const t = tile();
		expect(handlePosition(t, "se")).toEqual({ x: 300, y: 200 });
		expect(handlePosition(t, "n")).toEqual({ x: 200, y: 100 });
		expect(pickTileHandle(t, { x: 302, y: 199 }, 10, 40)).toBe("se");
		expect(pickTileHandle(t, { x: 200, y: 61 }, 10, 40)).toBe("rotate");
		expect(pickTileHandle(t, { x: 200, y: 150 }, 10, 40)).toBeNull();
		const rotated = tile({ rotation: 90 });
		const rotatePoint = rotateHandlePosition(rotated, 40);
		expect(rotatePoint.x).toBeCloseTo(200 + 90, 6);
		expect(rotatePoint.y).toBeCloseTo(150, 6);
		expect(pickTileHandle(rotated, rotatePoint, 8, 40)).toBe("rotate");
	});
});

describe("贴图缩放、旋转与移动", () => {
	test("拖东边：左边不动，宽度跟随指针", () => {
		const resized = resizeTile(tile(), "e", { x: 400, y: 999 });
		expect(resized).toMatchObject({ x: 100, y: 100, width: 300, height: 100 });
	});

	test("拖西北角：对角（东南）不动", () => {
		const resized = resizeTile(tile(), "nw", { x: 50, y: 40 });
		expect(resized).toMatchObject({ x: 50, y: 40, width: 250, height: 160 });
	});

	test("不会缩到小于最小尺寸，也不会翻转", () => {
		const resized = resizeTile(tile(), "e", { x: 0, y: 0 });
		expect(resized.width).toBe(MIN_TILE_SIZE);
		expect(resized.x).toBe(100);
	});

	test("角手柄可保持长宽比", () => {
		const resized = resizeTile(tile(), "se", { x: 500, y: 150 }, { keepAspect: true });
		expect(resized.width / resized.height).toBeCloseTo(2, 6);
		expect(resized.x).toBe(100);
		expect(resized.y).toBe(100);
	});

	test("旋转后的贴图沿自己的边缩放", () => {
		// 旋转 90° 后，局部「东」边朝下：把指针拉到下方应该拉长局部宽度
		const t = tile({ rotation: 90 });
		const resized = resizeTile(t, "e", { x: 200, y: 400 });
		expect(resized.rotation).toBe(90);
		expect(resized.width).toBeGreaterThan(t.width);
		expect(resized.height).toBe(100);
	});

	test("网格吸附只作用于未旋转的贴图", () => {
		const snap = gridAxisSnap(GRID);
		expect(snap).not.toBeNull();
		const resized = resizeTile(tile({ x: 100, y: 100 }), "e", { x: 372, y: 0 }, { snap });
		expect(resized.width).toBe(300);
		const rotated = resizeTile(tile({ rotation: 45 }), "e", { x: 372, y: 0 }, { snap });
		expect(rotated.rotation).toBe(45);
		expect(gridAxisSnap(null)).toBeNull();
	});

	test("旋转角度由指针方位决定，按步长吸附", () => {
		const t = tile();
		// 指针在正上方：0°
		expect(rotationFromPointer(t, { x: 200, y: 0 }, 15)).toBe(0);
		// 指针在正右方：90°
		expect(rotationFromPointer(t, { x: 500, y: 150 }, 15)).toBe(90);
		// 略偏的角度被吸附
		expect(rotationFromPointer(t, { x: 500, y: 170 }, 15)).toBe(90);
		expect(rotationFromPointer(t, { x: 200, y: 400 }, null)).toBe(180);
		// 在左方：270°
		expect(rotationFromPointer(t, { x: -100, y: 150 }, 15)).toBe(270);
	});

	test("移动后左上角吸附到网格顶点", () => {
		const moved = moveTile(tile({ x: 100, y: 100 }), { x: 47, y: 62 }, GRID);
		expect(moved).toMatchObject({ x: 100, y: 200 });
		const free = moveTile(tile({ x: 100, y: 100 }), { x: 47, y: 62 }, null);
		expect(free).toMatchObject({ x: 147, y: 162 });
	});

	test("初始尺寸保持比例并取整到整格", () => {
		const visible = { x: 0, y: 0, width: 1920, height: 1080 };
		const small = initialTileSize({ width: 256, height: 128 }, visible, 100);
		expect(small.width % 100).toBe(0);
		expect(small.width / small.height).toBeCloseTo(2, 0);
		// 大图被限制在视野的 60% 以内
		const big = initialTileSize({ width: 8000, height: 4000 }, visible, 100);
		expect(big.width).toBeLessThanOrEqual(1080 * 0.6 + 100);
		expect(big.width / big.height).toBeCloseTo(2, 0);
		// 极小的图至少一格
		expect(initialTileSize({ width: 4, height: 4 }, visible, 100).width).toBeGreaterThanOrEqual(100);
	});
});

describe("屋顶淡出判定", () => {
	const roof = tile();
	const player = { isGm: false, gmView: "full" as const };

	test("只有 overhead + roof 才算屋顶", () => {
		expect(isRoofTile(roof)).toBe(true);
		expect(isRoofTile(tile({ roof: false }))).toBe(false);
		expect(isRoofTile(tile({ layer: "below" }))).toBe(false);
	});

	test("玩家拥有的 token 中心在范围内时淡出到 occlusionAlpha", () => {
		const inside = [{ x: 150, y: 120 }];
		expect(roofTargetAlpha(roof, { ...player, ownedCenters: inside })).toBe(0.2);
		expect(roofTargetAlpha(roof, { ...player, ownedCenters: [{ x: 500, y: 500 }] })).toBe(1);
		expect(roofTargetAlpha(roof, { ...player, ownedCenters: [] })).toBe(1);
	});

	test("淡出不会比贴图自身更不透明；非屋顶不受 token 影响", () => {
		const dim = tile({ alpha: 0.1 });
		expect(roofTargetAlpha(dim, { ...player, ownedCenters: [{ x: 150, y: 120 }] })).toBe(0.1);
		const plain = tile({ roof: false, alpha: 0.7 });
		expect(roofTargetAlpha(plain, { ...player, ownedCenters: [{ x: 150, y: 120 }] })).toBe(0.7);
		const below = tile({ layer: "below", alpha: 0.9 });
		expect(roofTargetAlpha(below, { ...player, ownedCenters: [{ x: 150, y: 120 }] })).toBe(0.9);
	});

	test("旋转后的屋顶按真实范围判定", () => {
		const rotated = tile({ rotation: 90 });
		// 旋转 90° 后原矩形右端 (290,150) 已不在贴图内
		expect(roofTargetAlpha(rotated, { ...player, ownedCenters: [{ x: 290, y: 150 }] })).toBe(1);
		expect(roofTargetAlpha(rotated, { ...player, ownedCenters: [{ x: 200, y: 70 }] })).toBe(0.2);
	});

	test("GM 不按 token 淡出，只看完整 / 半透明开关", () => {
		const inside = [{ x: 150, y: 120 }];
		expect(roofTargetAlpha(roof, { isGm: true, gmView: "full", ownedCenters: inside })).toBe(1);
		expect(roofTargetAlpha(roof, { isGm: true, gmView: "semi", ownedCenters: [] })).toBe(0.2);
	});

	test("token 中心按占格数换算，只统计自己拥有的", () => {
		expect(tokenCenter(token("a", 100, 100, 2), 100)).toEqual({ x: 200, y: 200 });
		const centers = ownedTokenCenters(
			[token("mine", 0, 0), token("theirs", 500, 500)],
			(t) => t.id === "mine",
			100,
		);
		expect(centers).toEqual([{ x: 50, y: 50 }]);
	});

	test("淡入淡出线性逼近且不越过目标", () => {
		expect(approachAlpha(1, 0.2, ROOF_FADE_MS / 2)).toBeCloseTo(0.5, 6);
		expect(approachAlpha(1, 0.2, ROOF_FADE_MS * 10)).toBe(0.2);
		expect(approachAlpha(0.2, 1, ROOF_FADE_MS / 4)).toBeCloseTo(0.45, 6);
		expect(approachAlpha(0.5, 0.5, 100)).toBe(0.5);
		expect(approachAlpha(1, 0, 10, 0)).toBe(0);
	});
});
