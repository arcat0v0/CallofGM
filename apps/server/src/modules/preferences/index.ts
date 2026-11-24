export type { UserPreferencesRepository } from "./application/ports";
export {
	GetUserPreferencesUseCase,
	UpdateUserPreferencesUseCase,
} from "./application/use-cases";
export { DrizzleUserPreferencesRepository } from "./infrastructure/drizzle-user-preferences-repository";
export { createPreferencesRoutes } from "./transport/routes";
