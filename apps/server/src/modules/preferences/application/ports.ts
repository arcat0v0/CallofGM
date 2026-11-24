import type { UserPreferencesDto } from "@cogm/shared";

export interface UserPreferencesRepository {
	get(userId: string): Promise<UserPreferencesDto | null>;
	set(
		userId: string,
		preferences: UserPreferencesDto,
		updatedAt: number,
	): Promise<void>;
}
