import { SCENE_DOC_COLLECTIONS, TokenData, type SceneDocCollection } from "@cogm/shared";
import { and, asc, eq, inArray, isNull, max, sql } from "drizzle-orm";
import type { DbClient } from "@/platform/db/client";
import {
	characters,
	handoutGrantRecipients,
	handoutGrants,
	sceneDocTables,
	scenes,
	sessionCharacters,
	sessionHistoryEvents,
	sessionScenes,
	sessions,
} from "@/platform/db/schema";
import type { HandoutAudience, HandoutAudiences } from "../application/note-audience";
import type {
	LibraryNpcRecord,
	MapsRepository,
	ModuleSceneRecord,
	SceneRef,
	SessionCharacterRecord,
	SessionSceneRecord,
	StoredSceneDoc,
	TokenInstanceInput,
} from "../application/ports";

type DocTable = (typeof sceneDocTables)[SceneDocCollection];
type DocRow = DocTable["$inferSelect"];

function refCondition(table: DocTable, ref: SceneRef) {
	return and(
		ref.kind === "session"
			? eq(table.sessionSceneId, ref.id)
			: eq(table.moduleSceneId, ref.id),
		isNull(table.deletedAt),
	);
}

const TokenVisionFields = TokenData.pick({ sight: true, detectionModes: true, light: true });

export function toStoredDoc(row: DocRow, collection: SceneDocCollection): StoredSceneDoc {
	const data = JSON.parse(row.dataJson) as Record<string, unknown>;
	// P2 存量 token 缺少视野字段：读出时补齐，兼容读取、模板复制及局部更新。
	if (collection === "tokens") {
		const perception = TokenVisionFields.safeParse(data);
		if (perception.success) Object.assign(data, perception.data);
	}
	return {
		id: row.id,
		sort: row.sort,
		hidden: row.hidden === 1,
		createdBy: row.createdBy ?? null,
		createdAt: row.createdAt,
		updatedAt: row.updatedAt,
		data,
	};
}

function sessionSceneRecord(
	row: typeof sessionScenes.$inferSelect,
): SessionSceneRecord {
	return {
		id: row.id,
		sessionId: row.sessionId,
		moduleSceneId: row.moduleSceneId ?? null,
		name: row.name,
		mapJson: row.mapJson,
		sortOrder: row.sortOrder,
	};
}

/** 读取某场景全部集合文档；按 sort 与创建时间稳定排序 */
export async function loadAllDocs(
	db: DbClient,
	ref: SceneRef,
): Promise<Record<SceneDocCollection, StoredSceneDoc[]>> {
	const result = {} as Record<SceneDocCollection, StoredSceneDoc[]>;
	for (const collection of SCENE_DOC_COLLECTIONS) {
		const table = sceneDocTables[collection];
		const rows = await db
			.select()
			.from(table)
			.where(refCondition(table, ref))
			.orderBy(asc(table.sort), asc(table.createdAt), asc(table.id));
		result[collection] = rows.map((row) => toStoredDoc(row, collection));
	}
	return result;
}

/** 本团各情报的发放范围：公开发放，或秘密发放的接收人物 */
export async function loadHandoutAudiences(
	db: DbClient,
	sessionId: string,
): Promise<HandoutAudiences> {
	const grants = await db
		.select({
			id: handoutGrants.id,
			handoutId: handoutGrants.handoutId,
			isPublic: handoutGrants.isPublic,
		})
		.from(handoutGrants)
		.where(eq(handoutGrants.sessionId, sessionId));
	if (grants.length === 0) {
		return new Map();
	}
	const recipients = await db
		.select({
			grantId: handoutGrantRecipients.grantId,
			characterId: handoutGrantRecipients.characterId,
		})
		.from(handoutGrantRecipients)
		.innerJoin(
			handoutGrants,
			eq(handoutGrantRecipients.grantId, handoutGrants.id),
		)
		.where(eq(handoutGrants.sessionId, sessionId));
	const byGrant = new Map<string, string[]>();
	for (const row of recipients) {
		const list = byGrant.get(row.grantId) ?? [];
		list.push(row.characterId);
		byGrant.set(row.grantId, list);
	}
	const result = new Map<string, { isPublic: boolean; characterIds: Set<string> }>();
	for (const grant of grants) {
		const entry = result.get(grant.handoutId) ?? {
			isPublic: false,
			characterIds: new Set<string>(),
		};
		if (grant.isPublic === 1) {
			entry.isPublic = true;
		}
		for (const characterId of byGrant.get(grant.id) ?? []) {
			entry.characterIds.add(characterId);
		}
		result.set(grant.handoutId, entry);
	}
	return result as ReadonlyMap<string, HandoutAudience>;
}

export class DrizzleMapsRepository implements MapsRepository {
	constructor(private readonly tx: DbClient) {}

	async hasRegionTrigger(sessionId: string, key: string): Promise<boolean> {
		const [row] = await this.tx.select({ id: sessionHistoryEvents.id }).from(sessionHistoryEvents)
			.where(and(eq(sessionHistoryEvents.sessionId, sessionId), eq(sessionHistoryEvents.type, "region:triggered"),
				isNull(sessionHistoryEvents.archivedAt), sql`json_extract(${sessionHistoryEvents.payloadJson}, '$.key') = ${key}`)).limit(1);
		return !!row;
	}

	async findModuleScene(sceneId: string): Promise<ModuleSceneRecord | null> {
		const [scene] = await this.tx
			.select({
				id: scenes.id,
				moduleId: scenes.moduleId,
				name: scenes.name,
				bgAssetId: scenes.bgAssetId,
				kind: scenes.kind,
				mapJson: scenes.mapJson,
				deletedAt: scenes.deletedAt,
			})
			.from(scenes)
			.where(eq(scenes.id, sceneId));
		if (!scene) {
			return null;
		}
		return {
			...scene,
			bgAssetId: scene.bgAssetId ?? null,
			kind: scene.kind === "map" ? "map" : "stage",
			mapJson: scene.mapJson ?? null,
			deletedAt: scene.deletedAt ?? null,
		};
	}

	async findSessionScene(sessionId: string, sceneId: string) {
		const [row] = await this.tx
			.select()
			.from(sessionScenes)
			.where(
				and(
					eq(sessionScenes.id, sceneId),
					eq(sessionScenes.sessionId, sessionId),
					isNull(sessionScenes.deletedAt),
				),
			);
		return row ? sessionSceneRecord(row) : null;
	}

	async findSessionSceneByModuleScene(sessionId: string, moduleSceneId: string) {
		const [row] = await this.tx
			.select()
			.from(sessionScenes)
			.where(
				and(
					eq(sessionScenes.sessionId, sessionId),
					eq(sessionScenes.moduleSceneId, moduleSceneId),
					isNull(sessionScenes.deletedAt),
				),
			);
		return row ? sessionSceneRecord(row) : null;
	}

	async listSessionScenes(sessionId: string) {
		const rows = await this.tx
			.select()
			.from(sessionScenes)
			.where(
				and(
					eq(sessionScenes.sessionId, sessionId),
					isNull(sessionScenes.deletedAt),
				),
			)
			.orderBy(asc(sessionScenes.sortOrder), asc(sessionScenes.createdAt));
		return rows.map(sessionSceneRecord);
	}

	async insertSessionScene(
		record: SessionSceneRecord & { createdAt: number },
	): Promise<void> {
		await this.tx.insert(sessionScenes).values({
			id: record.id,
			sessionId: record.sessionId,
			moduleSceneId: record.moduleSceneId,
			name: record.name,
			mapJson: record.mapJson,
			sortOrder: record.sortOrder,
			createdAt: record.createdAt,
			updatedAt: record.createdAt,
		});
	}

	async updateSessionScene(
		id: string,
		updates: { name?: string; mapJson?: string; updatedAt: number },
	): Promise<void> {
		await this.tx
			.update(sessionScenes)
			.set(updates)
			.where(eq(sessionScenes.id, id));
	}

	async setCurrentScene(
		sessionId: string,
		current: { sceneId: string | null; sessionSceneId: string | null },
	): Promise<void> {
		await this.tx
			.update(sessions)
			.set({
				currentSceneId: current.sceneId,
				currentSessionSceneId: current.sessionSceneId,
			})
			.where(eq(sessions.id, sessionId));
	}

	async listDocs(ref: SceneRef, collection: SceneDocCollection) {
		const table = sceneDocTables[collection];
		const rows = await this.tx
			.select()
			.from(table)
			.where(refCondition(table, ref))
			.orderBy(asc(table.sort), asc(table.createdAt), asc(table.id));
		return rows.map((row) => toStoredDoc(row, collection));
	}

	listAllDocs(ref: SceneRef) {
		return loadAllDocs(this.tx, ref);
	}

	listHandoutAudiences(sessionId: string) {
		return loadHandoutAudiences(this.tx, sessionId);
	}

	async findDocs(
		ref: SceneRef,
		collection: SceneDocCollection,
		ids: readonly string[],
	) {
		if (ids.length === 0) {
			return [];
		}
		const table = sceneDocTables[collection];
		const rows = await this.tx
			.select()
			.from(table)
			.where(and(refCondition(table, ref), inArray(table.id, [...ids])));
		return rows.map((row) => toStoredDoc(row, collection));
	}

	async insertDocs(
		ref: SceneRef,
		collection: SceneDocCollection,
		docs: StoredSceneDoc[],
	): Promise<void> {
		if (docs.length === 0) {
			return;
		}
		const table = sceneDocTables[collection];
		await this.tx.insert(table).values(
			docs.map((doc) => ({
				id: doc.id,
				sessionSceneId: ref.kind === "session" ? ref.id : null,
				moduleSceneId: ref.kind === "module" ? ref.id : null,
				dataJson: JSON.stringify(doc.data),
				sort: doc.sort,
				hidden: doc.hidden ? 1 : 0,
				createdBy: doc.createdBy,
				createdAt: doc.createdAt,
				updatedAt: doc.updatedAt,
			})),
		);
	}

	async updateDocs(
		ref: SceneRef,
		collection: SceneDocCollection,
		docs: StoredSceneDoc[],
	): Promise<void> {
		const table = sceneDocTables[collection];
		for (const doc of docs) {
			await this.tx
				.update(table)
				.set({
					dataJson: JSON.stringify(doc.data),
					sort: doc.sort,
					hidden: doc.hidden ? 1 : 0,
					updatedAt: doc.updatedAt,
				})
				.where(and(refCondition(table, ref), eq(table.id, doc.id)));
		}
	}

	async softDeleteDocs(
		ref: SceneRef,
		collection: SceneDocCollection,
		ids: readonly string[],
		now: number,
	): Promise<void> {
		if (ids.length === 0) {
			return;
		}
		const table = sceneDocTables[collection];
		await this.tx
			.update(table)
			.set({ deletedAt: now, updatedAt: now })
			.where(and(refCondition(table, ref), inArray(table.id, [...ids])));
	}

	async maxSort(ref: SceneRef, collection: SceneDocCollection) {
		const table = sceneDocTables[collection];
		const [row] = await this.tx
			.select({ value: max(table.sort) })
			.from(table)
			.where(refCondition(table, ref));
		return row?.value ?? 0;
	}

	async findLibraryNpc(
		ownerId: string,
		characterId: string,
	): Promise<LibraryNpcRecord | null> {
		const [row] = await this.tx
			.select()
			.from(characters)
			.where(
				and(
					eq(characters.id, characterId),
					eq(characters.ownerId, ownerId),
					isNull(characters.deletedAt),
				),
			);
		if (!row) {
			return null;
		}
		return {
			id: row.id,
			ownerId: row.ownerId,
			ownerKind: row.ownerKind,
			name: row.name,
			background: row.background,
			kind: row.kind,
			ruleId: row.ruleId,
			sheetJson: row.sheetJson,
			sheetVersion: row.sheetVersion,
			profileVersion: row.profileVersion,
			prototypeTokenJson: row.prototypeTokenJson ?? null,
		};
	}

	async findSessionCharacter(
		sessionId: string,
		characterId: string,
	): Promise<SessionCharacterRecord | null> {
		const [row] = await this.tx
			.select({
				characterId: sessionCharacters.characterId,
				kind: sessionCharacters.kind,
				tokenInstance: sessionCharacters.tokenInstance,
				sheetJson: sessionCharacters.sheetJson,
				name: sessionCharacters.name,
				prototypeTokenJson: characters.prototypeTokenJson,
			})
			.from(sessionCharacters)
			.leftJoin(characters, eq(characters.id, sessionCharacters.characterId))
			.where(
				and(
					eq(sessionCharacters.sessionId, sessionId),
					eq(sessionCharacters.characterId, characterId),
					isNull(sessionCharacters.deletedAt),
				),
			);
		return row ? { ...row, tokenInstance: row.tokenInstance === 1 } : null;
	}

	async createTokenInstance(input: TokenInstanceInput): Promise<void> {
		const { source } = input;
		await this.tx.insert(characters).values({
			id: input.id,
			ownerId: input.ownerId,
			ownerKind: source.ownerKind,
			name: source.name,
			background: source.background,
			kind: "npc",
			ruleId: source.ruleId,
			sheetJson: source.sheetJson,
			sheetVersion: source.sheetVersion,
			profileVersion: source.profileVersion,
			version: 1,
			originType: "token-instance",
			originRefId: source.id,
			prototypeTokenJson: source.prototypeTokenJson,
			createdAt: input.now,
			updatedAt: input.now,
		});
		await this.tx.insert(sessionCharacters).values({
			id: input.sessionCharacterRowId,
			sessionId: input.sessionId,
			characterId: input.id,
			kind: "npc",
			name: source.name,
			background: source.background,
			ruleId: source.ruleId,
			sheetJson: source.sheetJson,
			baseSheetVersion: source.sheetVersion,
			baseProfileVersion: source.profileVersion,
			currentExpressionKey: null,
			stateJson: input.stateJson,
			tokenInstance: 1,
			createdAt: input.now,
		});
	}

	async softDeleteTokenInstances(
		sessionId: string,
		characterIds: readonly string[],
		now: number,
	): Promise<string[]> {
		if (characterIds.length === 0) {
			return [];
		}
		const rows = await this.tx
			.update(sessionCharacters)
			.set({ deletedAt: now })
			.where(
				and(
					eq(sessionCharacters.sessionId, sessionId),
					inArray(sessionCharacters.characterId, [...characterIds]),
					eq(sessionCharacters.tokenInstance, 1),
					isNull(sessionCharacters.deletedAt),
				),
			)
			.returning({ characterId: sessionCharacters.characterId });
		return rows.map((row) => row.characterId);
	}

	async findSessionRuleState(sessionId: string): Promise<string | null> {
		const [row] = await this.tx
			.select({ ruleStateJson: sessions.ruleStateJson })
			.from(sessions)
			.where(eq(sessions.id, sessionId));
		return row?.ruleStateJson ?? null;
	}

	async updateRuleState(
		sessionId: string,
		ruleStateJson: string | null,
	): Promise<void> {
		await this.tx
			.update(sessions)
			.set({ ruleStateJson })
			.where(eq(sessions.id, sessionId));
	}
}
