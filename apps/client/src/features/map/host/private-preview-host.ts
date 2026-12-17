/**
 * GM 独立只读预览其他地图的专用宿主与文档存储：
 * - 不写入 play store，不覆盖 activeMapSession，不发 WS / 临时通道 / 探索 / 音频；
 * - 权限保持 `isGm: true`（可切换楼层、看隐藏文档与半透明手动迷雾，且不启用玩家视野遮罩与探索持久化），
 *   但所有写权限为 false，所有写方法直接拒绝。
 */
import {
	MapConfig,
	type SceneDoc,
	type SceneDocCollection,
	SceneDocsSnapshot,
	SessionMapPreviewResponse,
} from "@cogm/shared";
import { api } from "@/lib/api";
import {
	docsFromSnapshot,
	type SceneDocsByCollection,
} from "../store/map-state";
import type {
	SceneDocCreateInput,
	SceneDocPatch,
	SceneDocPermissions,
	SceneDocStore,
	SceneDocStoreChange,
	SceneTempChannel,
} from "../store/scene-doc-store";
import type { TokenCharacterSource } from "../tokens/character-source";
import {
	createModuleSceneToolsDeps,
	createPreviewMapHost,
} from "./module-host";
import type { MapEnvironment } from "./types";

type PreviewRequest = <T>(path: string, init?: RequestInit) => Promise<T>;

const READ_ONLY_PREVIEW_ERROR = "Read-only map preview cannot be modified";

const READ_ONLY_GM_PERMISSIONS: SceneDocPermissions = {
	isGm: true,
	canCreate: () => false,
	canUpdate: () => false,
	canDelete: () => false,
	ownsToken: () => false,
};

export interface ReadOnlyPreviewDocStoreOptions {
	sceneId: string;
	name: string;
	config: MapConfig;
	docs: SceneDocsSnapshot["docs"];
}

/**
 * 纯内存只读文档存储：仅承载单次 GM 预览的快照数据。
 * `kind` 为 `"module"`、`temp` 为 `null`，从接口层阻断环境音与临时通道。
 */
export class ReadOnlyPreviewDocStore implements SceneDocStore {
	readonly kind = "module" as const;
	readonly temp: SceneTempChannel | null = null;
	readonly permissions: SceneDocPermissions = READ_ONLY_GM_PERMISSIONS;
	private readonly sceneId: string;
	private readonly sceneName: string;
	private readonly config: MapConfig;
	private readonly docs: SceneDocsByCollection;
	private readonly listeners = new Set<(change: SceneDocStoreChange) => void>();

	constructor(options: ReadOnlyPreviewDocStoreOptions) {
		this.sceneId = options.sceneId;
		this.sceneName = options.name;
		this.config = options.config;
		this.docs = docsFromSnapshot(options.docs);
	}

	getSceneId(): string | null {
		return this.sceneId;
	}

	getSceneName(): string | null {
		return this.sceneName;
	}

	getMapConfig(): MapConfig | null {
		return this.config;
	}

	getDocs<C extends SceneDocCollection>(collection: C): readonly SceneDoc<C>[] {
		return this.docs[collection];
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

	async create<C extends SceneDocCollection>(
		_collection: C,
		_docs: readonly SceneDocCreateInput<C>[],
	): Promise<string[]> {
		throw new Error(READ_ONLY_PREVIEW_ERROR);
	}

	async update<C extends SceneDocCollection>(
		_collection: C,
		_patches: readonly SceneDocPatch<C>[],
	): Promise<void> {
		throw new Error(READ_ONLY_PREVIEW_ERROR);
	}

	async remove(
		_collection: SceneDocCollection,
		_ids: readonly string[],
	): Promise<void> {
		throw new Error(READ_ONLY_PREVIEW_ERROR);
	}

	async toggleDoor(): Promise<void> {
		throw new Error(READ_ONLY_PREVIEW_ERROR);
	}

	dispose(): void {
		this.listeners.clear();
	}
}

export type PrivateMapPreviewTarget =
	| {
			kind: "session-map";
			sessionId: string;
			sessionSceneId: string;
	  }
	| {
			kind: "module-map";
			sceneId: string;
			name: string;
			map: MapConfig | null;
	  };

export interface PrivateMapPreviewData {
	sceneId: string;
	name: string;
	config: MapConfig;
	docs: SceneDocsSnapshot["docs"];
	sourceKind: "session-map" | "module-map";
}

function normalizeMapConfig(config: MapConfig | null | undefined): MapConfig {
	const parsed = MapConfig.safeParse(config ?? {});
	return parsed.success ? parsed.data : MapConfig.parse({});
}

/**
 * 每次打开按需向服务端拉取只读快照，不使用跨团或跨会话缓存。
 */
export async function loadPrivateMapPreview(
	target: PrivateMapPreviewTarget,
	options: {
		signal?: AbortSignal;
		request?: PreviewRequest;
	} = {},
): Promise<PrivateMapPreviewData> {
	const request = options.request ?? api;
	const init: RequestInit = {
		cache: "no-store",
		...(options.signal ? { signal: options.signal } : {}),
	};

	if (target.kind === "session-map") {
		const raw = await request<unknown>(
			`/gm/sessions/${encodeURIComponent(target.sessionId)}/scenes/${encodeURIComponent(target.sessionSceneId)}/preview`,
			init,
		);
		const parsed = SessionMapPreviewResponse.parse(raw);
		if (
			parsed.sessionId !== target.sessionId ||
			parsed.sceneId !== target.sessionSceneId
		) {
			throw new Error("Preview response does not match requested session map");
		}
		return {
			sceneId: parsed.sceneId,
			name: parsed.name,
			config: parsed.map,
			docs: parsed.docs,
			sourceKind: "session-map",
		};
	}

	const raw = await request<unknown>(
		`/gm/scenes/${encodeURIComponent(target.sceneId)}/docs`,
		init,
	);
	const parsed = SceneDocsSnapshot.parse(raw);
	if (parsed.sceneId !== target.sceneId) {
		throw new Error("Preview response does not match requested module map");
	}
	return {
		sceneId: parsed.sceneId,
		name: target.name,
		config: normalizeMapConfig(target.map),
		docs: parsed.docs,
		sourceKind: "module-map",
	};
}

export function createPrivatePreviewEnvironment(options: {
	data: PrivateMapPreviewData;
	ruleId: string | null;
	characters?: TokenCharacterSource | null;
}): MapEnvironment {
	return {
		createStore: () =>
			new ReadOnlyPreviewDocStore({
				sceneId: options.data.sceneId,
				name: options.data.name,
				config: options.data.config,
				docs: options.data.docs,
			}),
		host: createPreviewMapHost(options.ruleId),
		characters: options.characters ?? null,
		sceneTools: createModuleSceneToolsDeps(),
		exploration: undefined,
	};
}
