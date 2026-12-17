import { describe, expect, test } from "bun:test";
import { defaultMapConfig, type SceneActor } from "@cogm/shared";
import { createScenePermissions } from "../src/features/map/store/scene-doc-store";
import {
	applyGridPatch,
	GRID_LIMITS,
	gridPatchChanges,
} from "../src/features/map/toolbar/grid-config";
import {
	availableLayerToggles,
	isLayerToggleVisible,
} from "../src/features/map/toolbar/layer-toggles";
import {
	fallbackMode,
	resolveToolbar,
} from "../src/features/map/toolbar/toolbar-model";

const GM: SceneActor = { isGm: true, userId: "gm", seatRole: null, characterId: null };
const PLAYER: SceneActor = { isGm: false, userId: "u1", seatRole: "pc", characterId: "pc1" };
const OB: SceneActor = { isGm: false, userId: "u2", seatRole: "ob", characterId: null };

function env(
	actor: SceneActor,
	allowPlayerDrawings = true,
	hasTempChannel = true,
	supportsTargets?: boolean,
) {
	return {
		permissions: createScenePermissions(actor, { allowPlayerDrawings }),
		hasTempChannel,
		...(supportsTargets === undefined ? {} : { supportsTargets }),
	};
}

describe("工具栏按权限给出工具与入口", () => {
	test("GM 拥有全部工具模式与全部面板入口", () => {
		const toolbar = resolveToolbar(env(GM));
		expect(toolbar.modes).toEqual([
			"select",
			"target",
			"ruler",
			"template",
			"drawing",
			"tile",
			"note",
			"fog",
			"wall",
			"light",
			"sound",
			"region",
		]);
		expect(toolbar.panels).toEqual(["layers", "scene", "place", "objects", "ping", "view"]);
		expect(resolveToolbar({ ...env(GM), preview: true }).panels).not.toContain("objects");
	});

	test("玩家只有浏览、目标、标尺、模板与（团设置允许时）绘图，没有场景设置与放置", () => {
		const toolbar = resolveToolbar(env(PLAYER));
		expect(toolbar.modes).toEqual(["select", "target", "ruler", "template", "drawing"]);
		expect(toolbar.panels).toEqual(["layers", "ping", "view"]);
	});

	test("GM 关闭玩家绘图后，玩家的工具栏里不再有绘图", () => {
		expect(resolveToolbar(env(PLAYER, false)).modes).toEqual([
			"select",
			"target",
			"ruler",
			"template",
		]);
	});

	test("观战者只能浏览与标尺，没有目标模式", () => {
		const toolbar = resolveToolbar(env(OB));
		expect(toolbar.modes).toEqual(["select", "ruler"]);
		expect(toolbar.panels).toEqual(["layers", "ping", "view"]);
	});

	test("没有实时临时通道（模组编辑器）或不支持目标的宿主没有 ping 与目标入口", () => {
		const moduleToolbar = resolveToolbar(env(GM, true, false));
		expect(moduleToolbar.panels).not.toContain("ping");
		expect(moduleToolbar.modes).not.toContain("target");
		expect(resolveToolbar(env(GM, true, true, false)).modes).not.toContain("target");
		// 能力配置不能给 OB 或不支持目标的宿主开启目标模式
		expect(resolveToolbar(env(OB), { modes: ["target", "ruler"] }).modes).toEqual([
			"select",
			"ruler",
		]);
		expect(
			resolveToolbar(env(GM, true, true, false), { modes: ["target", "ruler"] }).modes,
		).toEqual(["select", "ruler"]);
	});

	test("嵌入方的能力配置与权限取交集，浏览始终保留", () => {
		const toolbar = resolveToolbar(env(GM), {
			modes: ["ruler", "tile", "note"],
			panels: ["layers", "scene"],
			boxSelect: false,
		});
		expect(toolbar.modes).toEqual(["select", "ruler", "tile", "note"]);
		expect(toolbar.panels).toEqual(["layers", "scene"]);
		expect(toolbar.boxSelect).toBe(false);
	});

	test("能力配置不能给玩家增加权限之外的工具", () => {
		const toolbar = resolveToolbar(env(PLAYER), {
			modes: ["ruler", "fog", "tile"],
			panels: ["scene", "place", "layers"],
		});
		expect(toolbar.modes).toEqual(["select", "ruler"]);
		expect(toolbar.panels).toEqual(["layers"]);
	});

	test("当前模式不再可用时退回浏览，仍可用则不动", () => {
		const available = resolveToolbar(env(PLAYER, false)).modes;
		expect(fallbackMode("drawing", available)).toBe("select");
		expect(fallbackMode("target", available)).toBeNull();
		expect(fallbackMode("ruler", available)).toBeNull();
		expect(fallbackMode("select", available)).toBeNull();
		expect(fallbackMode("target", resolveToolbar(env(OB)).modes)).toBe("select");
	});

	test("向导 / 模组编辑器注册的额外模式（网格对齐）不被工具栏收回", () => {
		const available = resolveToolbar(env(GM)).modes;
		expect(available).not.toContain("align" as never);
		expect(fallbackMode("align", available)).toBeNull();
	});
});

describe("图层开关", () => {
	test("迷雾开关只有 GM 有", () => {
		expect(availableLayerToggles(true).map((toggle) => toggle.id)).toContain("fog");
		expect(availableLayerToggles(false).map((toggle) => toggle.id)).not.toContain(
			"fog",
		);
	});

	test("贴图开关同时控制 token 上下两层，任一层被隐藏就算已关闭", () => {
		const tiles = availableLayerToggles(true).find((toggle) => toggle.id === "tiles");
		expect(tiles?.layers).toEqual(["tilesBelow", "tilesOverhead"]);
		if (!tiles) {
			throw new Error("missing tiles toggle");
		}
		expect(isLayerToggleVisible(tiles, [])).toBe(true);
		expect(isLayerToggleVisible(tiles, ["tilesOverhead"])).toBe(false);
		expect(isLayerToggleVisible(tiles, ["grid"])).toBe(true);
	});
});

describe("场景网格设置", () => {
	const config = defaultMapConfig();

	test("补丁合进网格并保持其余配置不变", () => {
		const next = applyGridPatch(config, { type: "hex-rows-odd", size: 80, units: " m " });
		expect(next?.grid.type).toBe("hex-rows-odd");
		expect(next?.grid.size).toBe(80);
		expect(next?.grid.units).toBe("m");
		expect(next?.grid.distance).toBe(config.grid.distance);
		expect(next?.padding).toBe(config.padding);
	});

	test("超出范围或格式错误的补丁被拒绝", () => {
		expect(applyGridPatch(config, { size: GRID_LIMITS.size.min - 1 })).toBeNull();
		expect(applyGridPatch(config, { size: GRID_LIMITS.size.max + 1 })).toBeNull();
		expect(applyGridPatch(config, { distance: 0 })).toBeNull();
		expect(applyGridPatch(config, { alpha: 1.5 })).toBeNull();
		expect(applyGridPatch(config, { color: "red" })).toBeNull();
		expect(applyGridPatch(config, { units: "x".repeat(17) })).toBeNull();
	});

	test("只有真的改变了网格的补丁才需要提交", () => {
		expect(gridPatchChanges(config, { size: config.grid.size })).toBe(false);
		expect(gridPatchChanges(config, {})).toBe(false);
		expect(gridPatchChanges(config, { alpha: 0.5 })).toBe(true);
		expect(gridPatchChanges(config, { type: "gridless" })).toBe(true);
	});
});
