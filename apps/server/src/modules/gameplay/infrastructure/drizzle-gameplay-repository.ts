import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import type { DbClient } from "@/platform/db/client";
import {
	characters,
	checkRequests,
	diceScriptScopes,
	contentEntries,
	contentPacks,
	sessionCharacters,
	sessionHistoryEvents,
	sessions,
} from "@/platform/db/schema";
import type { GameplayRepository } from "../application/ports";

export class DrizzleGameplayRepository implements GameplayRepository {
	constructor(private readonly db: DbClient) {}

	async readDiceScriptScope(sessionId: string, actorKey: string) {
		const row = await this.db.select({ scope: diceScriptScopes.scopeJson })
			.from(diceScriptScopes)
			.where(and(eq(diceScriptScopes.sessionId, sessionId), eq(diceScriptScopes.actorKey, actorKey)))
			.get();
		return row?.scope ?? null;
	}

	async writeDiceScriptScope(sessionId: string, actorKey: string, scopeJson: string) {
		await this.db.insert(diceScriptScopes).values({ sessionId, actorKey, scopeJson })
			.onConflictDoUpdate({
				target: [diceScriptScopes.sessionId, diceScriptScopes.actorKey],
				set: { scopeJson },
			});
	}

	findSceneActivationEventId(sessionId: string) {
		return this.db.select({ id: sessionHistoryEvents.eventId }).from(sessionHistoryEvents)
			.where(and(eq(sessionHistoryEvents.sessionId, sessionId), eq(sessionHistoryEvents.type, "scene:changed"),
				isNull(sessionHistoryEvents.archivedAt))).orderBy(desc(sessionHistoryEvents.eventId)).limit(1).get()?.id;
	}

	async listPlayerCharacterIds(sessionId: string) {
		const rows = await this.db.select({ id: sessionCharacters.characterId }).from(sessionCharacters)
			.where(and(eq(sessionCharacters.sessionId, sessionId), eq(sessionCharacters.kind, "pc"),
				eq(sessionCharacters.tokenInstance, 0), isNull(sessionCharacters.deletedAt)))
			.orderBy(sessionCharacters.characterId);
		return rows.map(({ id }) => id);
	}

	async findContentEntry(ruleId: string, packId: string, entryId: string, type: string) {
		const [row] = await this.db.select({ data: contentEntries.dataJson })
			.from(contentEntries)
			.innerJoin(contentPacks, eq(contentPacks.id, contentEntries.packId))
			.where(and(eq(contentEntries.packId, packId), eq(contentEntries.entryId, entryId),
				eq(contentEntries.type, type), eq(contentPacks.ruleId, ruleId), eq(contentPacks.enabled, 1)));
		return row ? JSON.parse(row.data) : null;
	}

	async findCharacter(characterId: string) {
		const rows = await this.db
			.select()
			.from(characters)
			.where(eq(characters.id, characterId));
		return rows[0] ?? null;
	}

	async listSessionCharacterIds(sessionId: string) {
		const rows = await this.db.select({ id: sessionCharacters.characterId }).from(sessionCharacters)
			.where(and(eq(sessionCharacters.sessionId, sessionId), isNull(sessionCharacters.deletedAt)))
			.orderBy(sessionCharacters.characterId);
		return rows.map(({ id }) => id);
	}

	async findSessionCharacter(sessionId: string, characterId: string) {
		const rows = await this.db
			.select({
				kind: sessionCharacters.kind,
				name: sessionCharacters.name,
				stateJson: sessionCharacters.stateJson,
				sheetJson: sessionCharacters.sheetJson,
				publicStateFieldsJson: sessionCharacters.publicStateFieldsJson,
			})
			.from(sessionCharacters)
			.where(
				and(
					eq(sessionCharacters.sessionId, sessionId),
					eq(sessionCharacters.characterId, characterId),
					isNull(sessionCharacters.deletedAt),
				),
			);
		return rows[0] ?? null;
	}

	async updateAutomationWindows(sessionId: string, automationWindowsJson: string): Promise<void> {
		await this.db.update(sessions).set({ automationWindowsJson }).where(eq(sessions.id, sessionId));
	}

	async updateSessionRuleState(
		sessionId: string,
		ruleStateJson: string | null,
	): Promise<void> {
		await this.db
			.update(sessions)
			.set({ ruleStateJson })
			.where(eq(sessions.id, sessionId));
	}

	async updateSessionCharacterState(
		sessionId: string,
		characterId: string,
		stateJson: string,
	): Promise<void> {
		await this.db
			.update(sessionCharacters)
			.set({ stateJson })
			.where(
				and(
					eq(sessionCharacters.sessionId, sessionId),
					eq(sessionCharacters.characterId, characterId),
				),
			);
	}

	async insertCheckRequest(
		row: typeof checkRequests.$inferInsert,
	): Promise<void> {
		await this.db.insert(checkRequests).values(row);
	}

	async findCheckRequest(id: string) {
		const rows = await this.db
			.select()
			.from(checkRequests)
			.where(eq(checkRequests.id, id));
		return rows[0] ?? null;
	}

	/** compare-and-set：仅当请求仍为 pending 时置为 resolved，保证只能响应一次 */
	async resolveCheckRequestIfPending(
		id: string,
		resolvedCheckResultJson: string,
	): Promise<boolean> {
		const updated = await this.db
			.update(checkRequests)
			.set({ status: "resolved", resolvedCheckResultJson })
			.where(and(eq(checkRequests.id, id), eq(checkRequests.status, "pending")))
			.returning({ id: checkRequests.id });
		return updated.length > 0;
	}

	async findRecentCheckEvents(sessionId: string, limit: number) {
		return this.db
			.select({
				eventId: sessionHistoryEvents.eventId,
				type: sessionHistoryEvents.type,
				payloadJson: sessionHistoryEvents.payloadJson,
				occurredAt: sessionHistoryEvents.occurredAt,
			})
			.from(sessionHistoryEvents)
			.where(
				and(
					eq(sessionHistoryEvents.sessionId, sessionId),
					inArray(sessionHistoryEvents.type, [
						"check:resolved",
						"check:amended",
					]),
					isNull(sessionHistoryEvents.archivedAt),
				),
			)
			.orderBy(desc(sessionHistoryEvents.eventId))
			.limit(limit);
	}
}
