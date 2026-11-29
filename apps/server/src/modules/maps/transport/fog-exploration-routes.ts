import {
	FOG_EXPLORATION_MAX_RUNS,
	FogExplorationResetQuery,
	type FogExplorationResetMessage,
	FogExplorationUpload,
	MapLevelId,
} from "@cogm/shared";
import { Elysia } from "elysia";
import type { Container } from "@/bootstrap/container";
import { type ActorContext, AuthRequiredError, ForbiddenError, requireGm } from "@/modules/identity";
import { AppError } from "@/platform/errors/app-error";
import { validationFailed } from "@/platform/errors/validation";
import { assertTrustedOrigin } from "@/platform/security/origin";
import { DrizzleFogExploration } from "../infrastructure/drizzle-fog-exploration";

function requireExplorationAccount(actor: ActorContext | null) {
	if (actor?.type !== "user") throw new AuthRequiredError();
	if (actor.role === "admin") throw new ForbiddenError();
	return { userId: actor.userId, role: actor.role };
}

export function createFogExplorationRoutes(container: Container) {
	const route = "/api/v1/sessions/:id/scenes/:sceneId/fog-exploration";
	const exploration = new DrizzleFogExploration(container.db);
	const assertOrigin = (request: Request) =>
		assertTrustedOrigin(request, container.config.corsOrigins, container.config.trustProxy);

	function levelFromQuery(query: Record<string, unknown>) {
		const level = MapLevelId.optional().safeParse(query.levelId);
		if (!level.success) throw validationFailed(level.error);
		return level.data;
	}

	return new Elysia()
		.use(container.authPlugin)
		.get(route, ({ actor, params: { id, sceneId }, query, set }) => {
			set.headers["Cache-Control"] = "private, no-store";
			return exploration.read({ sessionId: id, sceneId, levelId: levelFromQuery(query) }, requireExplorationAccount(actor));
		})
		.put(route, ({ actor, params: { id, sceneId }, query, request, body, set }) => {
			assertOrigin(request);
			const account = requireExplorationAccount(actor);
			const runs = (body as { runs?: unknown } | null)?.runs;
			if (Array.isArray(runs) && runs.length > FOG_EXPLORATION_MAX_RUNS) {
				throw new AppError("PAYLOAD_TOO_LARGE", "Exploration bitmap is too large", 413);
			}
			const parsed = FogExplorationUpload.safeParse(body);
			if (!parsed.success) throw validationFailed(parsed.error);
			exploration.write(
				{ sessionId: id, sceneId, levelId: levelFromQuery(query) }, account, parsed.data, container.clock.nowEpochMs(),
			);
			set.status = 204;
		}, {
			parse: (_, contentType) => {
				// 阻止这个 JSON 端点落入大文件上传的 multipart / 二进制解析。
				if (contentType !== "application/json") throw validationFailed();
			},
		})
		.delete(route, ({ actor, params: { id, sceneId }, query, request, set }) => {
			assertOrigin(request);
			const gm = requireGm(actor);
			const parsed = FogExplorationResetQuery.safeParse(query);
			if (!parsed.success) throw validationFailed(parsed.error);
			const { userId } = parsed.data;
			exploration.reset({ sessionId: id, sceneId }, gm, userId);
			const payload: FogExplorationResetMessage = { sceneId };
			const message = { type: "fog-exploration:reset", payload };
			if (userId === undefined) container.connectionRegistry.sendToSession(id, message);
			else container.connectionRegistry.sendToUser(id, userId, message);
			set.status = 204;
		});
}
