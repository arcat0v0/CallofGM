import { WallDoorState } from "@cogm/shared";
import { and, desc, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import type { DbClient } from "@/platform/db/client";
import {
	checkRequests,
	handoutGrantRecipients,
	handoutGrants,
	handoutReads,
	sceneTemplates,
	sceneTokens,
	sceneWalls,
	sessionCharacters,
	sessionRuntimeCheckpoints,
	sessionScenes,
	sessions,
} from "@/platform/db/schema";

export interface RuntimeSnapshotCharacter {
	characterId: string;
	kind: string;
	currentExpressionKey: string | null;
	stateJson: string;
}

export interface RuntimeSnapshotCheckRequest {
	id: string;
	characterId: string;
	skillKey: string;
	hidden: number;
	optionsJson?: string | null;
	status: string;
	resolvedCheckResultJson: string | null;
	createdAt: number;
}

export interface RuntimeSnapshotHandoutRead {
	playerId: string | null;
	userId: string | null;
	readAt: number;
}

export interface RuntimeSnapshotHandoutGrant {
	id: string;
	handoutId: string;
	isPublic: number;
	createdAt: number;
	recipients: string[];
	reads: RuntimeSnapshotHandoutRead[];
}

/** 地图文档在检查点里的存储形态（与数据库行同构，便于原样写回） */
export interface RuntimeSnapshotMapDoc {
	id: string;
	sort: number;
	hidden: number;
	createdBy: string | null;
	createdAt: number;
	updatedAt: number;
	dataJson: string;
}

/** 回滚范围：token 位置与状态、测量模板；tiles / drawings / notes / fogReveals 与地图配置不回滚 */
export interface RuntimeSnapshotMapScene {
	tokens: RuntimeSnapshotMapDoc[];
	templates: RuntimeSnapshotMapDoc[];
}

export interface RuntimeSnapshotMapSceneDelta {
	tokens: { upsert: RuntimeSnapshotMapDoc[]; remove: string[] };
	templates: { upsert: RuntimeSnapshotMapDoc[]; remove: string[] };
}

export interface RuntimeSnapshotMapsDelta {
	/** 差量所基于的上一个检查点的 eventId */
	base: number;
	/** 距离最近一份全量的差量链长度 */
	depth: number;
	scenes: Record<string, RuntimeSnapshotMapSceneDelta>;
	/** 相对基准已不存在的场景 */
	removedScenes: string[];
}

export interface RuntimeSnapshot {
	phase: string;
	currentSceneId: string | null;
	/** 当前地图实例；旧检查点缺省 */
	currentSessionSceneId?: string | null;
	/** 各地图实例的 token 与模板（全量）；超过体积阈值时改存 `mapsDelta` */
	maps?: Record<string, RuntimeSnapshotMapScene>;
	mapsDelta?: RuntimeSnapshotMapsDelta;
	/** 只捕获门的状态；墙体文档本身不参与回滚。 */
	doorStates?: { id: string; ds: WallDoorState }[];
	ruleStateJson?: string | null;
	characters: RuntimeSnapshotCharacter[];
	checkRequests: RuntimeSnapshotCheckRequest[];
	handoutGrants: RuntimeSnapshotHandoutGrant[];
}

/**
 * 迁移 0013 之前写入的检查点把难度、奖惩骰与理智损失表达式放在检定请求的顶层列；
 * 现统一收进 options。回溯恢复时把旧形态折叠进 optionsJson（已有 optionsJson 的请求保持不变）。
 */
function upgradeLegacyCheckRequest(
	raw: RuntimeSnapshotCheckRequest & Record<string, unknown>,
): RuntimeSnapshotCheckRequest {
	const {
		difficulty,
		bonusDice,
		penaltyDice,
		sanLossExpression,
		...request
	} = raw;
	if (request.optionsJson != null || typeof difficulty !== "string") {
		return request;
	}
	return {
		...request,
		optionsJson: JSON.stringify({
			difficulty,
			bonusDice: typeof bonusDice === "number" ? bonusDice : 0,
			penaltyDice: typeof penaltyDice === "number" ? penaltyDice : 0,
			...(typeof sanLossExpression === "string" ? { sanLossExpression } : {}),
		}),
	};
}

/** 解析检查点 JSON，兼容旧版检定请求形态 */
export function parseRuntimeSnapshot(json: string): RuntimeSnapshot {
	const snapshot = JSON.parse(json) as RuntimeSnapshot;
	return {
		...snapshot,
		checkRequests: (snapshot.checkRequests ?? []).map((request) =>
			upgradeLegacyCheckRequest(
				request as RuntimeSnapshotCheckRequest & Record<string, unknown>,
			),
		),
	};
}

export function initialRuntimeSnapshot(input: {
	phase: string;
	currentSceneId: string | null;
	characters: RuntimeSnapshotCharacter[];
}): RuntimeSnapshot {
	return {
		phase: input.phase,
		currentSceneId: input.currentSceneId,
		characters: input.characters,
		checkRequests: [],
		handoutGrants: [],
	};
}

function toSnapshotDoc(
	row: typeof sceneTokens.$inferSelect,
): RuntimeSnapshotMapDoc {
	return {
		id: row.id,
		sort: row.sort,
		hidden: row.hidden,
		createdBy: row.createdBy ?? null,
		createdAt: row.createdAt,
		updatedAt: row.updatedAt,
		dataJson: row.dataJson,
	};
}

async function captureMaps(
	db: DbClient,
	sessionId: string,
): Promise<Record<string, RuntimeSnapshotMapScene>> {
	const sceneRows = await db
		.select({ id: sessionScenes.id })
		.from(sessionScenes)
		.where(
			and(
				eq(sessionScenes.sessionId, sessionId),
				isNull(sessionScenes.deletedAt),
			),
		);
	const result: Record<string, RuntimeSnapshotMapScene> = {};
	if (sceneRows.length === 0) {
		return result;
	}
	const ids = sceneRows.map((row) => row.id);
	for (const { id } of sceneRows) {
		result[id] = { tokens: [], templates: [] };
	}
	const [tokenRows, templateRows] = await Promise.all([
		db
			.select()
			.from(sceneTokens)
			.where(
				and(
					inArray(sceneTokens.sessionSceneId, ids),
					isNull(sceneTokens.deletedAt),
				),
			),
		db
			.select()
			.from(sceneTemplates)
			.where(
				and(
					inArray(sceneTemplates.sessionSceneId, ids),
					isNull(sceneTemplates.deletedAt),
				),
			),
	]);
	for (const row of tokenRows) {
		result[row.sessionSceneId!]?.tokens.push(toSnapshotDoc(row));
	}
	for (const row of templateRows) {
		result[row.sessionSceneId!]?.templates.push(toSnapshotDoc(row));
	}
	return result;
}

function diffDocs(
	before: readonly RuntimeSnapshotMapDoc[],
	after: readonly RuntimeSnapshotMapDoc[],
): { upsert: RuntimeSnapshotMapDoc[]; remove: string[] } {
	const previous = new Map(before.map((doc) => [doc.id, doc]));
	const upsert: RuntimeSnapshotMapDoc[] = [];
	for (const doc of after) {
		const old = previous.get(doc.id);
		if (
			!old ||
			old.dataJson !== doc.dataJson ||
			old.sort !== doc.sort ||
			old.hidden !== doc.hidden ||
			old.updatedAt !== doc.updatedAt
		) {
			upsert.push(doc);
		}
		previous.delete(doc.id);
	}
	return { upsert, remove: [...previous.keys()] };
}

/** 全量地图状态相对上一份全量的差量 */
export function diffMaps(
	base: Record<string, RuntimeSnapshotMapScene>,
	next: Record<string, RuntimeSnapshotMapScene>,
): Pick<RuntimeSnapshotMapsDelta, "scenes" | "removedScenes"> {
	const scenes: Record<string, RuntimeSnapshotMapSceneDelta> = {};
	for (const [sceneId, scene] of Object.entries(next)) {
		const old = base[sceneId] ?? { tokens: [], templates: [] };
		const tokens = diffDocs(old.tokens, scene.tokens);
		const templates = diffDocs(old.templates, scene.templates);
		if (
			tokens.upsert.length > 0 ||
			tokens.remove.length > 0 ||
			templates.upsert.length > 0 ||
			templates.remove.length > 0
		) {
			scenes[sceneId] = { tokens, templates };
		}
	}
	return {
		scenes,
		removedScenes: Object.keys(base).filter((sceneId) => !(sceneId in next)),
	};
}

export function applyMapsDelta(
	base: Record<string, RuntimeSnapshotMapScene>,
	delta: Pick<RuntimeSnapshotMapsDelta, "scenes" | "removedScenes">,
): Record<string, RuntimeSnapshotMapScene> {
	const result: Record<string, RuntimeSnapshotMapScene> = {};
	for (const [sceneId, scene] of Object.entries(base)) {
		if (!delta.removedScenes.includes(sceneId)) {
			result[sceneId] = scene;
		}
	}
	for (const [sceneId, change] of Object.entries(delta.scenes)) {
		const old = result[sceneId] ?? { tokens: [], templates: [] };
		const merge = (
			docs: readonly RuntimeSnapshotMapDoc[],
			patch: { upsert: RuntimeSnapshotMapDoc[]; remove: string[] },
		) => {
			const byId = new Map(docs.map((doc) => [doc.id, doc]));
			for (const id of patch.remove) {
				byId.delete(id);
			}
			for (const doc of patch.upsert) {
				byId.set(doc.id, doc);
			}
			return [...byId.values()];
		};
		result[sceneId] = {
			tokens: merge(old.tokens, change.tokens),
			templates: merge(old.templates, change.templates),
		};
	}
	return result;
}

/**
 * 还原检查点里的全量地图状态；差量链沿 `base` 回溯到最近一份全量。
 * 旧检查点（无地图部分）返回 undefined。
 */
export async function resolveCheckpointMaps(
	db: DbClient,
	sessionId: string,
	snapshot: RuntimeSnapshot,
): Promise<Record<string, RuntimeSnapshotMapScene> | undefined> {
	if (snapshot.maps) {
		return snapshot.maps;
	}
	if (!snapshot.mapsDelta) {
		return undefined;
	}
	const rows = await db
		.select({ stateJson: sessionRuntimeCheckpoints.stateJson })
		.from(sessionRuntimeCheckpoints)
		.where(
			and(
				eq(sessionRuntimeCheckpoints.sessionId, sessionId),
				eq(sessionRuntimeCheckpoints.eventId, snapshot.mapsDelta.base),
			),
		);
	const baseRow = rows[0];
	const base = baseRow
		? await resolveCheckpointMaps(db, sessionId, parseRuntimeSnapshot(baseRow.stateJson))
		: undefined;
	return applyMapsDelta(base ?? {}, snapshot.mapsDelta);
}

/** 地图部分超过该体积（字符）时，检查点改存相对上一个检查点的差量 */
export const MAPS_DELTA_THRESHOLD = 6_000;
/** 差量链最长长度，超过后写一份全量，避免回放链过长 */
export const MAPS_DELTA_MAX_DEPTH = 12;

/**
 * 为写入检查点压缩地图部分：体积小则保留全量；体积大且差量明显更小时改存差量。
 */
export async function compactSnapshotMaps(
	db: DbClient,
	sessionId: string,
	eventId: number,
	snapshot: RuntimeSnapshot,
): Promise<RuntimeSnapshot> {
	const maps = snapshot.maps;
	if (!maps) {
		return snapshot;
	}
	const fullSize = JSON.stringify(maps).length;
	if (fullSize <= MAPS_DELTA_THRESHOLD) {
		return snapshot;
	}
	const previousRows = await db
		.select()
		.from(sessionRuntimeCheckpoints)
		.where(
			and(
				eq(sessionRuntimeCheckpoints.sessionId, sessionId),
				lt(sessionRuntimeCheckpoints.eventId, eventId),
			),
		)
		.orderBy(desc(sessionRuntimeCheckpoints.eventId))
		.limit(1);
	const previousRow = previousRows[0];
	if (!previousRow) {
		return snapshot;
	}
	const previous = parseRuntimeSnapshot(previousRow.stateJson);
	const depth = (previous.mapsDelta?.depth ?? 0) + 1;
	if (depth > MAPS_DELTA_MAX_DEPTH) {
		return snapshot;
	}
	const base = await resolveCheckpointMaps(db, sessionId, previous);
	if (!base) {
		return snapshot;
	}
	const delta = diffMaps(base, maps);
	if (JSON.stringify(delta).length >= fullSize / 2) {
		return snapshot;
	}
	const { maps: _full, ...rest } = snapshot;
	return {
		...rest,
		mapsDelta: { base: previousRow.eventId, depth, ...delta },
	};
}

export async function captureRuntimeSnapshot(
	db: DbClient,
	sessionId: string,
): Promise<RuntimeSnapshot> {
	const [sessionRows, characterRows, checkRows, grantRows, maps, doorRows] =
		await Promise.all([
		db
			.select({
				phase: sessions.phase,
				currentSceneId: sessions.currentSceneId,
				currentSessionSceneId: sessions.currentSessionSceneId,
				ruleStateJson: sessions.ruleStateJson,
			})
			.from(sessions)
			.where(eq(sessions.id, sessionId)),
		db
			.select()
			.from(sessionCharacters)
			.where(eq(sessionCharacters.sessionId, sessionId)),
		db
			.select()
			.from(checkRequests)
			.where(eq(checkRequests.sessionId, sessionId)),
		db
			.select()
			.from(handoutGrants)
			.where(eq(handoutGrants.sessionId, sessionId)),
		captureMaps(db, sessionId),
		db
			.select({
				id: sceneWalls.id,
				ds: sql<unknown>`json_extract(${sceneWalls.dataJson}, '$.ds')`,
			})
			.from(sessionScenes)
			.innerJoin(sceneWalls, eq(sceneWalls.sessionSceneId, sessionScenes.id))
			.where(and(
				eq(sessionScenes.sessionId, sessionId),
				isNull(sessionScenes.deletedAt),
				isNull(sceneWalls.deletedAt),
				sql`json_extract(${sceneWalls.dataJson}, '$.door') IN ('door', 'secret')`,
			)),
	]);

	const session = sessionRows[0];
	if (!session) {
		throw new Error(
			`Session not found while capturing runtime snapshot: ${sessionId}`,
		);
	}

	const grantIds = grantRows.map((grant) => grant.id);
	const [recipientRows, readRows] = grantIds.length
		? await Promise.all([
				db
					.select({
						grantId: handoutGrantRecipients.grantId,
						characterId: handoutGrantRecipients.characterId,
					})
					.from(handoutGrantRecipients)
					.where(inArray(handoutGrantRecipients.grantId, grantIds)),
				db
					.select({
						grantId: handoutReads.grantId,
						playerId: handoutReads.playerId,
						userId: handoutReads.userId,
						readAt: handoutReads.readAt,
					})
					.from(handoutReads)
					.where(inArray(handoutReads.grantId, grantIds)),
			])
		: [[], []];

	const recipientsByGrant = new Map<string, string[]>();
	for (const recipient of recipientRows) {
		const list = recipientsByGrant.get(recipient.grantId) ?? [];
		list.push(recipient.characterId);
		recipientsByGrant.set(recipient.grantId, list);
	}
	const readsByGrant = new Map<string, RuntimeSnapshotHandoutRead[]>();
	for (const read of readRows) {
		const list = readsByGrant.get(read.grantId) ?? [];
		list.push({
			playerId: read.playerId,
			userId: read.userId,
			readAt: read.readAt,
		});
		readsByGrant.set(read.grantId, list);
	}

	return {
		phase: session.phase,
		currentSceneId: session.currentSceneId ?? null,
		currentSessionSceneId: session.currentSessionSceneId ?? null,
		maps,
		doorStates: doorRows.flatMap(({ id, ds }) => {
			const state = WallDoorState.safeParse(ds);
			return state.success ? [{ id, ds: state.data }] : [];
		}),
		ruleStateJson: session.ruleStateJson,
		characters: characterRows.map((row) => ({
			characterId: row.characterId,
			kind: row.kind,
			currentExpressionKey: row.currentExpressionKey ?? null,
			stateJson: row.stateJson,
		})),
		checkRequests: checkRows.map((row) => ({
			id: row.id,
			characterId: row.characterId,
			skillKey: row.skillKey,
			hidden: row.hidden,
			optionsJson: row.optionsJson,
			status: row.status,
			resolvedCheckResultJson: row.resolvedCheckResultJson ?? null,
			createdAt: row.createdAt,
		})),
		handoutGrants: grantRows.map((row) => ({
			id: row.id,
			handoutId: row.handoutId,
			isPublic: row.isPublic,
			createdAt: row.createdAt,
			recipients: recipientsByGrant.get(row.id) ?? [],
			reads: readsByGrant.get(row.id) ?? [],
		})),
	};
}
