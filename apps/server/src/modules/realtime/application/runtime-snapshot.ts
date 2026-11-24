import { eq, inArray } from "drizzle-orm";
import type { DbClient } from "@/platform/db/client";
import {
	checkRequests,
	handoutGrantRecipients,
	handoutGrants,
	handoutReads,
	sessionCharacters,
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

export interface RuntimeSnapshot {
	phase: string;
	currentSceneId: string | null;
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

export async function captureRuntimeSnapshot(
	db: DbClient,
	sessionId: string,
): Promise<RuntimeSnapshot> {
	const [sessionRows, characterRows, checkRows, grantRows] = await Promise.all([
		db
			.select({
				phase: sessions.phase,
				currentSceneId: sessions.currentSceneId,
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
