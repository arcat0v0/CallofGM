import type {
	MapConfig,
	SceneDoc,
	SceneDocCollection,
	SceneDocsSnapshot,
} from "@cogm/shared";
import { api } from "@/lib/api";
import {
	docsFromSnapshot,
	emptyMapSceneState,
	type MapSceneState,
	MAX_SCENE_DOCS_PER_COMMAND,
	removeFromState,
	upsertInState,
} from "./map-state";
import {
	chunk,
	createScenePermissions,
	diffSceneState,
	type SceneDocCreateInput,
	type SceneDocPatch,
	type SceneDocPermissions,
	type SceneDocStore,
	type SceneDocStoreChange,
	type SceneTempChannel,
} from "./scene-doc-store";

type Request = <T>(path: string, init?: RequestInit) => Promise<T>;

const GM_PERMISSIONS = createScenePermissions(
	{ isGm: true, userId: null, seatRole: null, characterId: null },
	{ allowPlayerDrawings: true },
);

interface ModuleSceneDocStoreOptions {
	/** 模组场景 id（`/api/v1/gm/scenes/:id/docs` 的 :id） */
	sceneId: string;
	name: string;
	config: MapConfig;
	/** 测试注入；默认使用全站 `api` */
	request?: Request;
}

/**
 * 模组编辑器的场景文档存储：模组地图模板的文档走 REST（`/api/v1/gm/scenes/:id/docs`），
 * 与团内共用同一份 reducer 和同一个 `SceneDocStore` 接口，因此同一个地图编辑器组件两处通用。
 * 模板文档不产生事件，所以每次写入后用接口返回值更新本地状态；没有实时临时通道。
 */
export class ModuleSceneDocStore implements SceneDocStore {
	readonly kind = "module" as const;
	readonly temp: SceneTempChannel | null = null;
	readonly permissions: SceneDocPermissions = GM_PERMISSIONS;
	private state: MapSceneState;
	private readonly listeners = new Set<(change: SceneDocStoreChange) => void>();
	private readonly request: Request;

	constructor(private readonly options: ModuleSceneDocStoreOptions) {
		this.request = options.request ?? api;
		this.state = {
			...emptyMapSceneState(),
			mapScene: {
				id: options.sceneId,
				name: options.name,
				config: options.config,
			},
		};
	}

	private get basePath(): string {
		return `/gm/scenes/${encodeURIComponent(this.options.sceneId)}/docs`;
	}

	getSceneId(): string | null {
		return this.state.mapScene?.id ?? null;
	}

	getSceneName(): string | null {
		return this.state.mapScene?.name ?? null;
	}

	getMapConfig(): MapConfig | null {
		return this.state.mapScene?.config ?? null;
	}

	getDocs<C extends SceneDocCollection>(collection: C): readonly SceneDoc<C>[] {
		return this.state.mapDocs[collection];
	}

	getDoc<C extends SceneDocCollection>(
		collection: C,
		id: string,
	): SceneDoc<C> | undefined {
		return this.getDocs(collection).find((doc) => doc.id === id);
	}

	subscribe(listener: (change: SceneDocStoreChange) => void): () => void {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	}

	private commit(next: MapSceneState): void {
		const previous = this.state;
		if (next === previous) {
			return;
		}
		this.state = next;
		for (const change of diffSceneState(previous, next)) {
			for (const listener of [...this.listeners]) {
				listener(change);
			}
		}
	}

	/** 编辑器改了网格/底图后同步给引擎（配置本身由场景接口持久化） */
	setMapConfig(config: MapConfig, name?: string): void {
		const scene = this.state.mapScene;
		if (!scene) {
			return;
		}
		this.commit({
			...this.state,
			mapScene: { ...scene, config, name: name ?? scene.name },
		});
	}

	/** 拉取该模板的全部文档 */
	async load(): Promise<void> {
		const snapshot = await this.request<SceneDocsSnapshot>(this.basePath);
		this.commit({ ...this.state, mapDocs: docsFromSnapshot(snapshot.docs) });
	}

	async create<C extends SceneDocCollection>(
		collection: C,
		docs: readonly SceneDocCreateInput<C>[],
	): Promise<string[]> {
		const ids: string[] = [];
		for (const batch of chunk(docs, MAX_SCENE_DOCS_PER_COMMAND)) {
			const reply = await this.request<{ docs: SceneDoc[] }>(
				`${this.basePath}/${collection}`,
				{ method: "POST", body: JSON.stringify({ docs: batch }) },
			);
			this.commit(upsertInState(this.state, collection, reply.docs));
			ids.push(...reply.docs.map((doc) => doc.id));
		}
		return ids;
	}

	async update<C extends SceneDocCollection>(
		collection: C,
		patches: readonly SceneDocPatch<C>[],
	): Promise<void> {
		for (const batch of chunk(patches, MAX_SCENE_DOCS_PER_COMMAND)) {
			const reply = await this.request<{ docs: SceneDoc[] }>(
				`${this.basePath}/${collection}`,
				{ method: "PATCH", body: JSON.stringify({ docs: batch }) },
			);
			this.commit(upsertInState(this.state, collection, reply.docs));
		}
	}

	async remove(
		collection: SceneDocCollection,
		ids: readonly string[],
	): Promise<void> {
		for (const batch of chunk(ids, MAX_SCENE_DOCS_PER_COMMAND)) {
			const reply = await this.request<{ ids: string[] }>(
				`${this.basePath}/${collection}`,
				{
					method: "DELETE",
					body: JSON.stringify({ docs: batch.map((id) => ({ id })) }),
				},
			);
			this.commit(removeFromState(this.state, collection, reply.ids));
		}
	}

	dispose(): void {
		this.listeners.clear();
	}
}
