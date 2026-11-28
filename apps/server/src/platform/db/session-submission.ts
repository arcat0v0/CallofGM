import { and, asc, eq, sql } from "drizzle-orm";
import type { DbClient } from "./client";
import { characterReviews, characters } from "./schema";

/** The first submission reserves the character across invite links and review revisions. */
export function findSessionSubmission(
	db: DbClient,
	sessionId: string,
	userId: string,
) {
	return (
		db
			.select({
				characterId: characterReviews.characterId,
				name: characters.name,
			})
			.from(characterReviews)
			.innerJoin(characters, eq(characters.id, characterReviews.characterId))
			.where(
				and(
					eq(characterReviews.scope, "session"),
					eq(characterReviews.targetId, sessionId),
					eq(characterReviews.submittedByUserId, userId),
				),
			)
			.orderBy(
				asc(characterReviews.createdAt),
				asc(sql`character_reviews.rowid`),
			)
			.limit(1)
			.get() ?? null
	);
}
