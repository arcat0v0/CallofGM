import { describe, expect, test } from "bun:test";
import {
	dialogueDisplayMs,
	DIALOGUE_MAX_MS,
	DIALOGUE_MIN_MS,
	shouldShowMapPortraits,
} from "../src/features/map/layout/map-dialogue";
import {
	gmViewport,
	isFramedMap,
	selectMapLayoutMode,
	toolbarVariantFor,
} from "../src/features/map/layout/map-layout";

describe("地图模式的版面选择", () => {
	test("舞台场景在任何视口下都保持舞台版面", () => {
		for (const viewport of ["desktop", "landscape", "portrait"] as const) {
			expect(selectMapLayoutMode({ isMapScene: false, viewport })).toBe("stage");
		}
	});

	test("地图场景：桌面与手机横屏是侧栏版面，手机竖屏是紧凑版面", () => {
		expect(selectMapLayoutMode({ isMapScene: true, viewport: "desktop" })).toBe(
			"map-sidebar",
		);
		expect(selectMapLayoutMode({ isMapScene: true, viewport: "landscape" })).toBe(
			"map-sidebar",
		);
		expect(selectMapLayoutMode({ isMapScene: true, viewport: "portrait" })).toBe(
			"map-compact",
		);
	});

	test("工具栏形态跟随版面：侧栏版面是竖条，紧凑版面是底部抽屉", () => {
		expect(toolbarVariantFor("map-sidebar")).toBe("rail");
		expect(toolbarVariantFor("map-compact")).toBe("drawer");
	});

	test("只有侧栏版面把地图作为圆角卡片嵌在主区域里", () => {
		expect(isFramedMap("map-sidebar")).toBe(true);
		expect(isFramedMap("map-compact")).toBe(false);
		expect(isFramedMap("stage")).toBe(false);
	});

	test("GM 控制台只有桌面（lg 以上）与单列两档", () => {
		expect(gmViewport(true)).toBe("desktop");
		expect(gmViewport(false)).toBe("portrait");
		expect(
			selectMapLayoutMode({ isMapScene: true, viewport: gmViewport(true) }),
		).toBe("map-sidebar");
		expect(
			selectMapLayoutMode({ isMapScene: true, viewport: gmViewport(false) }),
		).toBe("map-compact");
	});
});

describe("浮动对话框与立绘", () => {
	test("显示时长随字数增长，并夹在最短与最长之间", () => {
		expect(dialogueDisplayMs("")).toBe(DIALOGUE_MIN_MS);
		expect(dialogueDisplayMs("你好")).toBeGreaterThan(DIALOGUE_MIN_MS);
		expect(dialogueDisplayMs("长".repeat(60))).toBeGreaterThan(
			dialogueDisplayMs("短".repeat(6)),
		);
		expect(dialogueDisplayMs("字".repeat(5000))).toBe(DIALOGUE_MAX_MS);
	});

	test("按字符而不是 UTF-16 码元计数（emoji 算一个）", () => {
		expect(dialogueDisplayMs("😀😀😀")).toBe(dialogueDisplayMs("abc"));
	});

	test("地图模式的立绘默认隐藏，由团设置打开", () => {
		expect(shouldShowMapPortraits({ showMapPortraits: false })).toBe(false);
		expect(shouldShowMapPortraits({ showMapPortraits: true })).toBe(true);
	});
});
