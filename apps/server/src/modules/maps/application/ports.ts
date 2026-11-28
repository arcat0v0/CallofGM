import type {
	MapConfig,
	SceneDocCollection,
	SceneDocsSnapshot,
} from "@cogm/shared";
import type { DbClient } from "@/platform/db/client";
import type { HandoutAudiences } from "./note-audience";

/** 场景引用：团内实例或模组模板 */
export type SceneRef =
	| { kind: "session"; id: string }
	| { kind: "module"; id: string };

export interface StoredSceneDoc {
	id: string;
	sort: number;
	hidden: boolean;
	createdBy: string | null;
	createdAt: number;
	updatedAt: number;
	/** 集合专属字段（不含 id / sort / hidden / createdBy） */
	data: Record<string, unknown>;
}

export interface ModuleSceneRecord {
	id: string;
	moduleId: string;
	name: string;
	bgAssetId: string | null;
	kind: "stage" | "map";
	mapJson: string | null;
	deletedAt: number | null;
}

export interface SessionSceneRecord {
	id: string;
	sessionId: string;
	moduleSceneId: string | null;
	name: string;
	mapJson: string;
	sortOrder: number;
}

export interface LibraryNpcRecord {
	id: string;
	ownerId: string;
	ownerKind: string;
	name: string;
	background: string;
	kind: string;
	ruleId: string;
	sheetJson: string;
	sheetVersion: number;
	profileVersion: number;
	prototypeTokenJson: string | null;
}

export interface SessionCharacterRecord {
	sheetJson: string;
	characterId: string;
	kind: string;
	tokenInstance: boolean;
	name: string;
	prototypeTokenJson: string | null;
}

export interface TokenInstanceInput {
	id: string;
	sessionCharacterRowId: string;
	sessionId: string;
	source: LibraryNpcRecord;
	ownerId: string;
	stateJson: string;
	now: number;
}

/** 绑定到命令事务的地图仓储 */
export interface MapsRepository {
	hasRegionTrigger(sessionId: string, key: string): Promise<boolean>;
	findModuleScene(sceneId: string): Promise<ModuleSceneRecord | null>;
	findSessionScene(
		sessionId: string,
		sceneId: string,
	): Promise<SessionSceneRecord | null>;
	findSessionSceneByModuleScene(
		sessionId: string,
		moduleSceneId: string,
	): Promise<SessionSceneRecord | null>;
	listSessionScenes(sessionId: string): Promise<SessionSceneRecord[]>;
	insertSessionScene(
		record: SessionSceneRecord & { createdAt: number },
	): Promise<void>;
	updateSessionScene(
		id: string,
		updates: { name?: string; mapJson?: string; updatedAt: number },
	): Promise<void>;
	setCurrentScene(
		sessionId: string,
		current: { sceneId: string | null; sessionSceneId: string | null },
	): Promise<void>;

	listDocs(ref: SceneRef, collection: SceneDocCollection): Promise<StoredSceneDoc[]>;
	listAllDocs(
		ref: SceneRef,
	): Promise<Record<SceneDocCollection, StoredSceneDoc[]>>;
	findDocs(
		ref: SceneRef,
		collection: SceneDocCollection,
		ids: readonly string[],
	): Promise<StoredSceneDoc[]>;
	insertDocs(
		ref: SceneRef,
		collection: SceneDocCollection,
		docs: StoredSceneDoc[],
	): Promise<void>;
	updateDocs(
		ref: SceneRef,
		collection: SceneDocCollection,
		docs: StoredSceneDoc[],
	): Promise<void>;
	softDeleteDocs(
		ref: SceneRef,
		collection: SceneDocCollection,
		ids: readonly string[],
		now: number,
	): Promise<void>;
	maxSort(ref: SceneRef, collection: SceneDocCollection): Promise<number>;

	/** 本团各情报的发放范围（决定关联情报的地图笔记对谁可见） */
	listHandoutAudiences(sessionId: string): Promise<HandoutAudiences>;

	findLibraryNpc(
		ownerId: string,
		characterId: string,
	): Promise<LibraryNpcRecord | null>;
	findSessionCharacter(
		sessionId: string,
		characterId: string,
	): Promise<SessionCharacterRecord | null>;
	createTokenInstance(input: TokenInstanceInput): Promise<void>;
	softDeleteTokenInstances(
		sessionId: string,
		characterIds: readonly string[],
		now: number,
	): Promise<string[]>;
	/** 重新计算引用关系：被未删除、非关联 token 引用的实例保留，其余移除 */
	findSessionRuleState(sessionId: string): Promise<string | null>;
	updateRuleState(sessionId: string, ruleStateJson: string | null): Promise<void>;
}

export type MapsRepositoryFactory = (tx: DbClient) => MapsRepository;

export interface SceneDocsLoader {
	(sessionSceneId: string, isGm: boolean): Promise<SceneDocsSnapshot>;
}

export type { MapConfig };
