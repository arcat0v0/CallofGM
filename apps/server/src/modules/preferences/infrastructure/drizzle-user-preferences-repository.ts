import { ColorSchemePreference, type UserPreferencesDto } from "@cogm/shared";
import { eq } from "drizzle-orm";
import type { DbClient } from "@/platform/db/client";
import { userPreferences } from "@/platform/db/schema";
import type { UserPreferencesRepository } from "../application/ports";

export class DrizzleUserPreferencesRepository
	implements UserPreferencesRepository
{
	constructor(private readonly db: DbClient) {}

	async get(userId: string): Promise<UserPreferencesDto | null> {
		const rows = await this.db
			.select({ colorScheme: userPreferences.colorScheme })
			.from(userPreferences)
			.where(eq(userPreferences.userId, userId))
			.limit(1);
		const row = rows[0];
		if (!row) {
			return null;
		}
		const colorScheme = ColorSchemePreference.safeParse(row.colorScheme);
		return colorScheme.success ? { colorScheme: colorScheme.data } : null;
	}

	async set(
		userId: string,
		preferences: UserPreferencesDto,
		updatedAt: number,
	): Promise<void> {
		await this.db
			.insert(userPreferences)
			.values({ userId, colorScheme: preferences.colorScheme, updatedAt })
			.onConflictDoUpdate({
				target: userPreferences.userId,
				set: { colorScheme: preferences.colorScheme, updatedAt },
			});
	}
}
