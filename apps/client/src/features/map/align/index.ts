import type { MapEngineExtensions } from "../host/types";
import { AlignMarkersRenderer } from "./align-renderer";
import { AlignState } from "./align-state";
import { AlignTool } from "./align-tool";

export interface AlignFeature {
	/** 面板读写的状态（两点坐标、模式开关） */
	state: AlignState;
	/** 交给 `MapEnvironment.extensions` 的引擎注册项 */
	extensions: MapEngineExtensions;
}

/** 网格两点对齐功能的引擎注册项与共享状态；每个向导预览创建一次 */
export function createAlignFeature(): AlignFeature {
	const state = new AlignState();
	return {
		state,
		extensions: {
			renderers: [
				{
					id: "align:markers",
					layer: "controls",
					create: () => new AlignMarkersRenderer(state),
				},
			],
			tools: [
				{
					mode: "align",
					create: ({ engine }) => new AlignTool({ engine, state }),
				},
			],
		},
	};
}

export { AlignState } from "./align-state";
