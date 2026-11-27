import type { MapLayerRendererRegistration } from "../engine/layers";
import type { MapToolRegistration } from "../engine/tools";
import { PixiBoxOverlay } from "./box-overlay";
import type { TokenCharacterSource } from "./character-source";
import { SelectTool, SelectToolSettings } from "./select-tool";
import { TokenInteraction } from "./token-interaction";
import { TokenLayerRenderer, type TokenRendererDeps } from "./token-layer-renderer";

export interface TokenFeatureDeps {
	characters: TokenCharacterSource | null;
	getRule: TokenRendererDeps["getRule"];
	getSessionRule: TokenRendererDeps["getSessionRule"];
}

/** token 功能的引擎注册项与它们共享的状态 */
export interface TokenFeature {
	renderer: MapLayerRendererRegistration;
	tool: MapToolRegistration;
	interaction: TokenInteraction;
	settings: SelectToolSettings;
	dispose(): void;
}

/**
 * 组装 token 渲染器与选择工具。二者共享 `TokenInteraction`（拖动覆盖位置）；
 * `settings` 供 React 层切换「框选」模式。每次创建引擎调用一次，引擎销毁后 `dispose`。
 */
export function createTokenFeature(deps: TokenFeatureDeps): TokenFeature {
	const interaction = new TokenInteraction();
	const settings = new SelectToolSettings();
	return {
		interaction,
		settings,
		renderer: {
			id: "tokens",
			layer: "tokens",
			create: () =>
				new TokenLayerRenderer({
					interaction,
					characters: deps.characters,
					getRule: deps.getRule,
					getSessionRule: deps.getSessionRule,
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
				}),
		},
		dispose: () => interaction.dispose(),
	};
}
