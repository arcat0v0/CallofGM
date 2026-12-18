import type { MeasurementPolicy } from "@cogm/shared";
import type { MapLayerRendererRegistration } from "../engine/layers";
import type { MapToolRegistration } from "../engine/tools";
import type { SelectableElements } from "../selection/element-picker";
import type { SceneDocStore } from "../store/scene-doc-store";
import { RulerBroadcaster } from "./ruler-broadcaster";
import { RulerController } from "./ruler-controller";
import { RulerRenderer } from "./ruler-renderer";
import { RulerTool } from "./ruler-tool";
import { TemplateLayerRenderer } from "./template-layer-renderer";
import { DEFAULT_TEMPLATE_COLOR_PRESET, presetHex } from "./template-params";
import { PixiTemplatePreview } from "./template-preview-overlay";
import { TemplateSettings } from "./template-settings";
import { TemplateTool } from "./template-tool";

export interface MeasureFeatureDeps {
	/** 临时通道与权限所在的存储 */
	store: SceneDocStore;
	/** 当前规则的测量策略；通用代码只经它取距离规则 / 单位 / 档位 / 模板覆盖方式 */
	getPolicy: () => MeasurementPolicy | null;
	/** 模板的创建 / 修改 / 删除失败时的提示 */
	onError: (error: unknown) => void;
	elements?: SelectableElements;
}

/** React 层（面板、工具按钮）读写测量功能所需的句柄 */
export interface MeasureHandle {
	ruler: RulerController;
	templates: TemplateSettings;
	getPolicy: () => MeasurementPolicy | null;
	onError: (error: unknown) => void;
}

export interface MeasureFeature {
	handle: MeasureHandle;
	renderers: MapLayerRendererRegistration[];
	tools: MapToolRegistration[];
	dispose(): void;
}

/**
 * 组装标尺与测量模板：渲染器（`controls` 图层的标尺、`templates` 图层的模板）、
 * 工具（`ruler`、`template`，以及选择模式下的 Ctrl+拖动标尺）和它们共享的状态。
 * 每次创建引擎调用一次，引擎销毁后 `dispose`。
 */
export function createMeasureFeature(deps: MeasureFeatureDeps): MeasureFeature {
	const { store, getPolicy, onError } = deps;
	const broadcaster = store.temp
		? new RulerBroadcaster((path, options) =>
				store.temp?.sendRuler(path, options),
			)
		: null;
	const ruler = new RulerController({
		broadcaster,
		// 与服务端一致：只有 GM 与 PC 席位的标尺会被转发（创建模板的权限同一份席位判断）
		canBroadcast: () => store.permissions.canCreate("templates"),
	});
	const templates = new TemplateSettings();

	return {
		handle: { ruler, templates, getPolicy, onError },
		renderers: [
			{
				id: "templates",
				layer: "templates",
				create: () => new TemplateLayerRenderer({ settings: templates, getPolicy }),
			},
			{
				id: "rulers",
				layer: "controls",
				create: () => new RulerRenderer({ controller: ruler, getPolicy }),
			},
		],
		tools: [
			{
				mode: "ruler",
				create: ({ engine }) => new RulerTool({ engine, controller: ruler }),
				chord: {
					modifier: "ctrl",
					modes: ["select"],
					create: ({ engine }) =>
						new RulerTool({ engine, controller: ruler, transient: true }),
				},
			},
			{
				mode: "template",
				create: ({ engine, store: toolStore }) =>
					new TemplateTool({
						engine,
						store: toolStore,
						settings: templates,
						getPolicy,
						preview: new PixiTemplatePreview(engine),
						fallbackColor: () =>
							presetHex(engine.colors, DEFAULT_TEMPLATE_COLOR_PRESET),
						onError,
						wheelHost: engine.canvas.parentElement,
						elements: deps.elements,
					}),
			},
		],
		dispose: () => {
			// 离开地图时让别人屏幕上的标尺立即消失，不等过期
			ruler.clear();
			ruler.dispose();
		},
	};
}
