/**
 * 地图的「宿主适配器」：把面板与画布里原本直接读写团内 play store 的部分抽成接口，
 * 团内（`session-host.ts`）与模组编辑器（`module-host.ts`）各提供一份实现。
 *
 * - 放置 token 面板、笔记面板、迷雾面板、token HUD 只依赖 `MapHost`，不知道自己在团内还是模组里；
 * - `MapEnvironment` 是 `MapCanvas` 创建引擎所需的全部外部输入（数据存储、规则、人物状态……）。
 *
 * 本文件只有类型与极小的纯工具，不依赖 React / Pixi。
 */
import type {
	CatalogHandoutDto,
	GrantedHandoutDto,
	MapConfig,
	SnapshotCharacter,
} from "@cogm/shared";
import type { MapLayerRendererRegistration } from "../engine/layers";
import type { MapToolRegistration } from "../engine/tools";
import type { SceneToolsDeps } from "../scene-tools";
import type { SceneDocStore } from "../store/scene-doc-store";
import type { TokenCharacterSource } from "../tokens/character-source";
import type { ExplorationBinding } from "../vision/exploration-sync";

/** 可订阅的只读列表（`useSyncExternalStore` 友好：`get()` 在内容不变时返回同一个引用） */
export interface ExternalList<T> {
	get(): readonly T[];
	subscribe(listener: () => void): () => void;
}

const EMPTY: readonly never[] = [];

/** 永远为空的列表（模组里没有团内人物与已发放情报） */
export const EMPTY_LIST: ExternalList<never> = {
	get: () => EMPTY,
	subscribe: () => () => {},
};

/** 放置 token 面板的数据来源 */
export interface TokenSourceAdapter {
	/** 团内人物（可作为关联 token 放置）；模组里没有团内人物，为 null */
	sessionCharacters: ExternalList<SnapshotCharacter> | null;
	/** 模组 id：有值时 NPC 列表把该模组已关联的 NPC 置顶 */
	moduleId: string | null;
}

/** 笔记面板与笔记查看器的情报来源 */
export interface HandoutAdapter {
	/** 可关联的情报：团内是本模组目录，模组编辑器是正在编辑的模组 */
	catalog: ExternalList<CatalogHandoutDto>;
	/** 当前席位已获授的情报（模组里恒为空，GM 直接预览目录） */
	granted: ExternalList<GrantedHandoutDto>;
}

/** 地图配置的持久化：团内走 `scene-map:update` 命令，模组走场景 REST */
export interface MapConfigAdapter {
	save(store: SceneDocStore, config: MapConfig): Promise<void>;
}

export interface MapHost {
	readonly kind: "session" | "module" | "preview";
	/** 本场景所属规则（token 默认资源条 / 状态图标 / 测量策略）；未知为 null */
	getRuleId(): string | null;
	/** token HUD 与资源条读取的人物状态来源 */
	characters: ExternalList<SnapshotCharacter>;
	tokens: TokenSourceAdapter;
	handouts: HandoutAdapter;
	config: MapConfigAdapter;
}

/** 额外挂到引擎上的渲染器与工具（如向导的网格对齐工具） */
export interface MapEngineExtensions {
	renderers?: readonly MapLayerRendererRegistration[];
	tools?: readonly MapToolRegistration[];
}

/** `MapCanvas` 创建引擎所需的外部输入；同一个对象在画布存活期间必须保持稳定 */
export interface MapEnvironment {
	/** 创建（或取回）数据存储；画布销毁时调用其 `dispose` */
	createStore(): Promise<SceneDocStore> | SceneDocStore;
	host: MapHost;
	/** token 渲染器读取人物状态；没有团内人物为 null */
	characters: TokenCharacterSource | null;
	sceneTools: SceneToolsDeps;
	exploration?: ExplorationBinding;
	extensions?: MapEngineExtensions;
}

/** 把一个 selector 包装成可订阅列表（play store 这类带 `subscribe(state, previous)` 的 store） */
export function selectorList<S, T>(
	store: {
		getState(): S;
		subscribe(listener: (state: S, previous: S) => void): () => void;
	},
	select: (state: S) => readonly T[],
): ExternalList<T> {
	return {
		get: () => select(store.getState()),
		subscribe: (listener) =>
			store.subscribe((state, previous) => {
				if (select(state) !== select(previous)) {
					listener();
				}
			}),
	};
}
