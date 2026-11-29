/**
 * 图层开关的分组与权限（纯函数）。开关只改本机显示，不改数据；
 * 迷雾只有 GM 能关（玩家关掉迷雾就等于看穿了未探索区域）。
 */
import type { MapLayerId } from "../engine/layers";

export type LayerToggleId =
	| "grid"
	| "tiles"
	| "drawings"
	| "templates"
	| "tokens"
	| "notes"
	| "fog";

interface LayerToggleDef {
	id: LayerToggleId;
	/** 开关控制的引擎图层（贴图分在 token 上下两层） */
	layers: readonly MapLayerId[];
	gmOnly: boolean;
}

export const LAYER_TOGGLES: readonly LayerToggleDef[] = [
	{ id: "grid", layers: ["grid"], gmOnly: false },
	{ id: "tiles", layers: ["tilesBelow", "tilesOverhead"], gmOnly: false },
	{ id: "drawings", layers: ["drawings"], gmOnly: false },
	{ id: "templates", layers: ["templates"], gmOnly: false },
	{ id: "tokens", layers: ["tokens"], gmOnly: false },
	{ id: "notes", layers: ["notes"], gmOnly: false },
	{ id: "fog", layers: ["fog"], gmOnly: true },
];

export function availableLayerToggles(isGm: boolean): LayerToggleDef[] {
	return LAYER_TOGGLES.filter((toggle) => isGm || !toggle.gmOnly);
}

/** 开关是否处于「显示」：它控制的图层都没被隐藏 */
export function isLayerToggleVisible(
	toggle: Pick<LayerToggleDef, "layers">,
	hidden: ReadonlySet<MapLayerId> | readonly MapLayerId[],
): boolean {
	const set = hidden instanceof Set ? hidden : new Set(hidden);
	return toggle.layers.every((layer) => !set.has(layer));
}
