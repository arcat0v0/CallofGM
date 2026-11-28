/**
 * 模组编辑器与向导预览的地图宿主：没有团内人物与已发放情报，
 * 情报选项来自正在编辑的模组目录，地图配置经场景 REST 保存。
 */
import type { CatalogHandoutDto, MapConfig, SceneDto } from "@cogm/shared";
import { api, fetchAllPages } from "@/lib/api";
import type { SceneToolsDeps } from "../scene-tools";
import type { ModuleSceneDocStore } from "../store/module-scene-doc-store";
import type { SceneDocStore } from "../store/scene-doc-store";
import {
	EMPTY_LIST,
	type ExternalList,
	type MapConfigAdapter,
	type MapEnvironment,
	type MapHost,
} from "./types";

type Request = <T>(path: string, init?: RequestInit) => Promise<T>;

const NO_HANDOUTS: readonly CatalogHandoutDto[] = [];

/** 模组情报目录：加载一次，之后手动 `load()` 刷新；`get()` 在数据不变时返回同一个引用 */
export class ModuleHandoutList implements ExternalList<CatalogHandoutDto> {
	private items: readonly CatalogHandoutDto[] = NO_HANDOUTS;
	private readonly listeners = new Set<() => void>();

	constructor(
		private readonly moduleId: string,
		private readonly fetchPages: <T>(path: string) => Promise<T[]> = fetchAllPages,
	) {}

	get = (): readonly CatalogHandoutDto[] => this.items;

	subscribe = (listener: () => void): (() => void) => {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	};

	async load(): Promise<void> {
		this.items = await this.fetchPages<CatalogHandoutDto>(
			`/gm/modules/${encodeURIComponent(this.moduleId)}/handouts`,
		);
		for (const listener of [...this.listeners]) {
			listener();
		}
	}
}

/** 模组里改地图配置：PATCH 场景，成功后用服务端规范化的结果刷新存储（引擎随之重配） */
export function createModuleConfigAdapter(
	sceneId: string,
	moduleStore: Pick<ModuleSceneDocStore, "setMapConfig">,
	request: Request = api,
): MapConfigAdapter {
	return {
		async save(_store: SceneDocStore, config: MapConfig): Promise<void> {
			const scene = await request<SceneDto>(
				`/gm/modules/scenes/${encodeURIComponent(sceneId)}`,
				{ method: "PATCH", body: JSON.stringify({ map: config }) },
			);
			moduleStore.setMapConfig(scene.map ?? config);
		},
	};
}

export function createModuleMapHost(options: {
	moduleId: string;
	ruleId: string;
	sceneId: string;
	store: ModuleSceneDocStore;
	handouts: ExternalList<CatalogHandoutDto>;
	request?: Request;
}): MapHost {
	return {
		kind: "module",
		getRuleId: () => options.ruleId,
		characters: EMPTY_LIST,
		tokens: { sessionCharacters: null, moduleId: options.moduleId },
		handouts: { catalog: options.handouts, granted: EMPTY_LIST },
		config: createModuleConfigAdapter(
			options.sceneId,
			options.store,
			options.request,
		),
	};
}

/** 模组里没有团设置 / 席位：不共享光标，笔记查看者恒为 GM */
export function createModuleSceneToolsDeps(): SceneToolsDeps {
	const viewer = { isGm: true, grantedHandoutIds: new Set<string>() };
	return {
		shareCursors: () => false,
		ownHolderKey: () => null,
		noteViewer: { get: () => viewer, subscribe: () => () => {} },
	};
}

export function createModuleEnvironment(options: {
	store: SceneDocStore;
	host: MapHost;
	extensions?: MapEnvironment["extensions"];
}): MapEnvironment {
	return {
		createStore: () => options.store,
		host: options.host,
		characters: null,
		sceneTools: createModuleSceneToolsDeps(),
		...(options.extensions ? { extensions: options.extensions } : {}),
	};
}
