import {
	DEFAULT_COLOR_SCHEME_PREFERENCE,
	type UserPreferencesDto,
} from "@cogm/shared";
import type { Clock } from "@/platform/ports";
import type { UserPreferencesRepository } from "./ports";

export class GetUserPreferencesUseCase {
	constructor(private readonly repo: UserPreferencesRepository) {}

	async execute(userId: string): Promise<UserPreferencesDto> {
		const stored = await this.repo.get(userId);
		return stored ?? { colorScheme: DEFAULT_COLOR_SCHEME_PREFERENCE };
	}
}

export class UpdateUserPreferencesUseCase {
	constructor(
		private readonly repo: UserPreferencesRepository,
		private readonly clock: Clock,
	) {}

	async execute(
		userId: string,
		preferences: UserPreferencesDto,
	): Promise<UserPreferencesDto> {
		await this.repo.set(userId, preferences, this.clock.nowEpochMs());
		return preferences;
	}
}
