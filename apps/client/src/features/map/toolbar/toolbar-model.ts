/**
 * 地图工具栏的内容判定（纯函数）：按权限矩阵与「能力配置」算出要显示哪些工具模式与面板入口。
 *
 * 权限只决定入口是否可用，最终裁决永远在服务端；能力配置由嵌入方（团内、模组编辑器）声明，
 * 例如模组编辑器没有 ping 与「放置 token」，可以关掉对应入口。
 */
import type { MapConfig } from "@cogm/shared";
import {
	isExtraToolMode,
	type MapToolbarMode,
	type MapToolMode,
} from "../engine/tools";
import { canPlaceTemplate } from "../measure/template-permissions";
import { availableSceneTools } from "../scene-tools/tool-access";
import type { SceneDocPermissions } from "../store/scene-doc-store";
import type { LayerToggleId } from "./layer-toggles";

/** 不切换引擎模式、打开一个侧面板的入口 */
export type ToolbarPanelId = "layers" | "scene" | "place" | "ping" | "view";

/** 工具栏里模式按钮的固定顺序 */
export const TOOLBAR_MODE_ORDER: readonly MapToolbarMode[] = [
	"select",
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
];

export const TOOLBAR_PANEL_ORDER: readonly ToolbarPanelId[] = [
	"layers",
	"scene",
	"place",
	"ping",
	"view",
];

/** 嵌入方声明的能力：缺省字段表示「按权限给出全部」 */
export interface MapToolbarCapabilities {
	/** 工具模式白名单（再与权限取交集）；选择模式始终存在 */
	modes?: readonly MapToolbarMode[];
	/** 面板入口白名单（再与权限 / 环境取交集） */
	panels?: readonly ToolbarPanelId[];
	/** 显示触屏用的「框选」开关（默认显示） */
	boxSelect?: boolean;
	/** 图层开关里要隐藏的项（如模组编辑器没有迷雾预览） */
	hiddenLayerToggles?: readonly LayerToggleId[];
	/**
	 * 保存地图配置（网格 / 迷雾开关等）：团内缺省走 `scene-map:update`；
	 * 模组编辑器传入自己的 REST 实现。
	 */
	saveConfig?: (config: MapConfig) => Promise<void>;
}

/** 解析所需的环境：权限与是否有实时临时通道（ping） */
export interface ToolbarEnvironment {
	permissions: Pick<SceneDocPermissions, "isGm" | "canCreate">;
	hasTempChannel: boolean;
}

export interface ResolvedToolbar {
	modes: MapToolbarMode[];
	panels: ToolbarPanelId[];
	boxSelect: boolean;
}

function modeAllowed(
	mode: MapToolbarMode,
	permissions: ToolbarEnvironment["permissions"],
): boolean {
	switch (mode) {
		case "select":
		case "ruler":
			return true;
		case "template":
			return canPlaceTemplate(permissions);
		default:
			return (availableSceneTools(permissions) as readonly MapToolMode[]).includes(
				mode,
			);
	}
}

function panelAllowed(
	panel: ToolbarPanelId,
	env: ToolbarEnvironment,
): boolean {
	switch (panel) {
		case "scene":
		case "place":
			return env.permissions.isGm;
		case "ping":
			return env.hasTempChannel;
		default:
			return true;
	}
}

export function resolveToolbar(
	env: ToolbarEnvironment,
	capabilities: MapToolbarCapabilities = {},
): ResolvedToolbar {
	const modes = TOOLBAR_MODE_ORDER.filter(
		(mode) =>
			modeAllowed(mode, env.permissions) &&
			(mode === "select" ||
				capabilities.modes === undefined ||
				capabilities.modes.includes(mode)),
	);
	const panels = TOOLBAR_PANEL_ORDER.filter(
		(panel) =>
			panelAllowed(panel, env) &&
			(capabilities.panels === undefined || capabilities.panels.includes(panel)),
	);
	return { modes, panels, boxSelect: capabilities.boxSelect ?? true };
}

/** 当前引擎模式不在可用模式里（权限被收回）时应退回的模式；仍可用则返回 null */
export function fallbackMode(
	current: MapToolMode,
	available: readonly MapToolbarMode[],
): MapToolbarMode | null {
	// 额外模式（如模组向导 / 编辑器的网格对齐）由注册它的界面管理，工具栏不收回
	if (isExtraToolMode(current)) {
		return null;
	}
	return available.includes(current as MapToolbarMode) ? null : "select";
}
