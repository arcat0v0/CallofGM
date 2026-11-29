import { UpdateUserPreferencesRequest } from "@cogm/shared";
import { Elysia } from "elysia";
import type { Container } from "@/bootstrap/container";
import { AuthRequiredError } from "@/modules/identity";
import { validationFailed } from "@/platform/errors/validation";
import { assertTrustedOrigin } from "@/platform/security/origin";
import {
	GetUserPreferencesUseCase,
	UpdateUserPreferencesUseCase,
} from "../application/use-cases";

export function createPreferencesRoutes(container: Container) {
	const { userPreferencesRepo: repo, authPlugin } = container;
	const getPreferences = new GetUserPreferencesUseCase(repo);
	const updatePreferences = new UpdateUserPreferencesUseCase(
		repo,
		container.clock,
	);
	const allowedOrigins = container.config.corsOrigins;

	return new Elysia({ prefix: "/api/v1/me/preferences" })
		.use(authPlugin)
		.onBeforeHandle(({ actor }) => {
			if (!actor || actor.type !== "user") {
				throw new AuthRequiredError();
			}
		})
		.get("/", async ({ actor }) => {
			if (!actor || actor.type !== "user") {
				throw new AuthRequiredError();
			}
			return getPreferences.execute(actor.userId);
		})
		.put("/", async ({ actor, body, request }) => {
			assertTrustedOrigin(request, allowedOrigins, container.config.trustProxy);
			if (!actor || actor.type !== "user") {
				throw new AuthRequiredError();
			}
			const parsed = UpdateUserPreferencesRequest.safeParse(body);
			if (!parsed.success) {
				throw validationFailed(parsed.error);
			}
			return updatePreferences.execute(actor.userId, parsed.data);
		});
}
