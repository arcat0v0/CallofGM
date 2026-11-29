/**
 * 图层栈与图层渲染器注册表。
 *
 * 图层自下而上固定为：background → grid → tilesBelow → drawings → templates → tokens
 * → tilesOverhead → lighting → weather → vision → fog → notes → controls。后续任务（token、标尺、模板、绘图、贴图、
 * 笔记、迷雾、ping 与光标）各自实现 `MapLayerRenderer` 并经 `engine.registerRenderer`
 * 挂到对应图层，不改动引擎本体。
 *
 * 本文件不依赖 Pixi 运行时（仅类型引用），顺序与注册逻辑可单测。
 */
import type { MapConfig } from "@cogm/shared";
import type { Container } from "pixi.js";
import type { DisposableBag } from "./emitter";
import type { MapEngine } from "./map-engine";
import type { QualityProfile } from "./quality";
import type { SceneDocStore } from "../store/scene-doc-store";
import type { ViewState } from "./view";

export const MAP_LAYER_ORDER = [
	"background",
	"grid",
	"tilesBelow",
	"drawings",
	"templates",
	"tokens",
	"tilesOverhead",
	"lighting",
	"weather",
	"vision",
	"fog",
	"notes",
	"controls",
] as const;
export type MapLayerId = (typeof MAP_LAYER_ORDER)[number];

export function layerIndex(id: MapLayerId): number {
	return MAP_LAYER_ORDER.indexOf(id);
}

export function compareLayerIds(a: MapLayerId, b: MapLayerId): number {
	return layerIndex(a) - layerIndex(b);
}

/** 渲染器挂载时拿到的上下文 */
export interface MapRenderContext {
	readonly engine: MapEngine;
	readonly store: SceneDocStore;
	/** 本渲染器所在图层的容器（场景坐标系） */
	readonly layer: Container;
	/** 登记需要在销毁时回收的资源（订阅、定时器、纹理） */
	readonly bag: DisposableBag;
}

/**
 * 图层渲染器：只负责把数据画到所属图层。数据变化通过 `ctx.store.subscribe` 自行订阅
 * （订阅函数交给 `ctx.bag.add` 以便销毁时回收），引擎只转发配置、视图与画质变化。
 */
export interface MapLayerRenderer {
	mount(ctx: MapRenderContext): void | Promise<void>;
	/** 地图配置变化（网格、底图、画布尺寸等）；`previous` 为 null 表示首次 */
	onConfigChanged?(config: MapConfig, previous: MapConfig | null): void;
	/** 视图变化（平移/缩放/尺寸），按帧合并 */
	onViewChanged?(view: MapViewInfo): void;
	destroy(): void;
}

export interface MapViewInfo {
	view: ViewState;
	/** 可见的场景矩形 */
	visible: { x: number; y: number; width: number; height: number };
	screen: { width: number; height: number };
	/** 渲染分辨率（设备像素比，已按画质档封顶） */
	resolution: number;
	quality: QualityProfile;
}

export interface MapLayerRendererRegistration {
	/** 全局唯一，重复注册同 id 抛错 */
	id: string;
	layer: MapLayerId;
	create(): MapLayerRenderer;
}

/** 注册表：按「图层顺序，再按注册先后」稳定排序 */
export class LayerRendererRegistry {
	private readonly entries: Array<{
		seq: number;
		registration: MapLayerRendererRegistration;
	}> = [];
	private seq = 0;

	register(registration: MapLayerRendererRegistration): () => void {
		if (this.entries.some((entry) => entry.registration.id === registration.id)) {
			throw new Error(`Map layer renderer already registered: ${registration.id}`);
		}
		const entry = { seq: this.seq++, registration };
		this.entries.push(entry);
		return () => {
			const index = this.entries.indexOf(entry);
			if (index >= 0) {
				this.entries.splice(index, 1);
			}
		};
	}

	has(id: string): boolean {
		return this.entries.some((entry) => entry.registration.id === id);
	}

	list(): MapLayerRendererRegistration[] {
		return [...this.entries]
			.sort(
				(a, b) =>
					compareLayerIds(a.registration.layer, b.registration.layer) ||
					a.seq - b.seq,
			)
			.map((entry) => entry.registration);
	}

	forLayer(layer: MapLayerId): MapLayerRendererRegistration[] {
		return this.list().filter((registration) => registration.layer === layer);
	}
}
