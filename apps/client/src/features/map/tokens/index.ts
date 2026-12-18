import type { MapLayerRendererRegistration } from "../engine/layers";
import type { MapToolRegistration } from "../engine/tools";
import { PixiBoxOverlay } from "./box-overlay";
import type { TokenCharacterSource } from "./character-source";
import type { SelectableElements } from "../selection/element-picker";
import { SelectTool, SelectToolSettings } from "./select-tool";
import { SharedTargetLayerRenderer } from "./shared-target-renderer";
import { SharedTargetSettings } from "./shared-targets";
import { TargetTool } from "./target-tool";
import { TokenInteraction } from "./token-interaction";
import { TurnHighlight } from "../turn/turn-highlight";
import { TokenLayerRenderer, type TokenRendererDeps } from "./token-layer-renderer";

export interface TokenFeatureDeps {
	characters: TokenCharacterSource | null;
	getRule: TokenRendererDeps["getRule"];
	getSessionRule: TokenRendererDeps["getSessionRule"];
	elements?: SelectableElements;
	/** 本席位 holderKey（过滤自己的远程目标回显）；缺省为 null */
	ownHolderKey?: () => string | null;
}

/** token 功能的引擎注册项与它们共享的状态 */
export interface TokenFeature {
	renderer: MapLayerRendererRegistration;
	sharedTargetRenderer: MapLayerRendererRegistration;
	tool: MapToolRegistration;
	targetTool: MapToolRegistration;
	interaction: TokenInteraction;
	settings: SelectToolSettings;
	sharedTargets: SharedTargetSettings;
	/** 回合追踪器写入、token 渲染器读取的当前行动者高亮 */
	turnHighlight: TurnHighlight;
	dispose(): void;
}

/**
 * 组装 token 渲染器与选择工具。二者共享 `TokenInteraction`（拖动覆盖位置）；
 * `settings` 供 React 层切换「框选」模式。每次创建引擎调用一次，引擎销毁后 `dispose`。
 */
export function createTokenFeature(deps: TokenFeatureDeps): TokenFeature {
	const interaction = new TokenInteraction();
	const settings = new SelectToolSettings();
	const sharedTargets = new SharedTargetSettings(deps.ownHolderKey);
	const turnHighlight = new TurnHighlight();
	return {
		interaction,
		settings,
		sharedTargets,
		turnHighlight,
		renderer: {
			id: "tokens",
			layer: "tokens",
			create: () =>
				new TokenLayerRenderer({
					interaction,
					characters: deps.characters,
					getRule: deps.getRule,
					getSessionRule: deps.getSessionRule,
					turnHighlight,
				}),
		},
		sharedTargetRenderer: {
			id: "tokens:shared-targets",
			layer: "tokens",
			create: () =>
				new SharedTargetLayerRenderer({
					settings: sharedTargets,
					ownHolderKey: deps.ownHolderKey ?? (() => null),
				}),
		},
		tool: {
			mode: "select",
			create: ({ engine, store }) =>
				new SelectTool({
					engine,
					store,
					interaction,
					settings,
					overlay: new PixiBoxOverlay(engine),
					elements: deps.elements,
				}),
		},
		targetTool: {
			mode: "target",
			create: ({ engine, store }) =>
				new TargetTool({
					engine,
					store,
					settings,
					overlay: new PixiBoxOverlay(engine, "target"),
				}),
		},
		dispose: () => interaction.dispose(),
	};
}
