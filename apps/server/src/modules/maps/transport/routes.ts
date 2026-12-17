import {
	MapConfig,
	SceneDocCreateCommand,
	SCENE_DOC_COLLECTIONS,
	SceneDocCollection,
	SessionMapPreviewResponse,
} from "@cogm/shared";
import { Elysia } from "elysia";
import type { Container } from "@/bootstrap/container";
import { AuthRequiredError, requireGm } from "@/modules/identity";
import { validationFailed } from "@/platform/errors/validation";
import { assertTrustedOrigin } from "@/platform/security/origin";
import { MapSceneNotFoundError } from "../domain/errors";
import { SceneDocService, parseMapConfig } from "../application/scene-doc-service";
import {
	toWireDoc,
} from "../application/scene-docs";
import { createFogExplorationRoutes } from "./fog-exploration-routes";

const ModuleSceneDocsBody = SceneDocCreateCommand.omit({ sceneId: true });

export function createMapRoutes(container: Container) {
	return new Elysia()
		.use(createModuleMapRoutes(container))
		.use(createSessionMapPreviewRoutes(container))
		.use(createFogExplorationRoutes(container));
}

/**
 * GM 独立只读查看团内地图实例：校验 GM 身份、团所有权与场景归属同一团，
 * 不切换全团场景、不复制模组模板、不写入探索或历史。
 */
function createSessionMapPreviewRoutes(container: Container) {
	return new Elysia({ prefix: "/api/v1/gm/sessions" })
		.use(container.authPlugin)
		.get("/:id/scenes/:sceneId/preview", async ({ params, actor, set }) => {
			const gm = requireGm(actor);
			set.headers["Cache-Control"] = "private, no-store";
			const session = await container.sessionsRepo.findActiveSessionById(
				params.id,
			);
			if (!session || session.ownerId !== gm.userId) {
				throw new MapSceneNotFoundError();
			}
			return container.transactionRunner.run(async (tx) => {
				const repo = container.mapsRepoFactory(tx);
				const scene = await repo.findSessionScene(session.id, params.sceneId);
				if (!scene) {
					throw new MapSceneNotFoundError();
				}
				const all = await repo.listAllDocs({
					kind: "session",
					id: scene.id,
				});
				let map: MapConfig;
				try {
					map = parseMapConfig(scene.mapJson);
				} catch {
					map = MapConfig.parse({});
				}
				return SessionMapPreviewResponse.parse({
					sessionId: session.id,
					sceneId: scene.id,
					moduleSceneId: scene.moduleSceneId,
					name: scene.name,
					map,
					docs: Object.fromEntries(
						SCENE_DOC_COLLECTIONS.map((collection) => [
							collection,
							all[collection].map(toWireDoc),
						]),
					),
				});
			});
		});
}

/**
 * 模组地图模板的文档编辑（模组编辑器 / `ModuleSceneDocStore`）。
 * 与团内共用 `SceneDocService`，GM 拥有全部集合的完整权限；模板文档不产生事件。
 */
function createModuleMapRoutes(container: Container) {
	const { catalogRepo } = container;

	const requireOwnedMapScene = async (sceneId: string, ownerId: string) => {
		const scene = await catalogRepo.findSceneById(sceneId);
		if (!scene || scene.kind !== "map") {
			throw new MapSceneNotFoundError();
		}
		const module = await catalogRepo.findModuleById(scene.moduleId);
		if (!module || module.ownerId !== ownerId) {
			throw new MapSceneNotFoundError();
		}
		return { scene, module };
	};

	const parseCollection = (value: string): SceneDocCollection => {
		const parsed = SceneDocCollection.safeParse(value);
		if (!parsed.success) {
			throw validationFailed(parsed.error);
		}
		return parsed.data;
	};

	return new Elysia({ prefix: "/api/v1/gm/scenes" })
		.use(container.authPlugin)
		.onBeforeHandle(({ actor, request }) => {
			if (!actor || actor.type !== "user" || actor.role !== "gm") {
				throw new AuthRequiredError();
			}
			if (request.method !== "GET" && request.method !== "HEAD") {
				assertTrustedOrigin(
					request,
					container.config.corsOrigins,
					container.config.trustProxy,
				);
			}
		})
		.get("/:id/docs", async ({ params, actor, set }) => {
			await requireOwnedMapScene(params.id, requireGm(actor).userId);
			set.headers["Cache-Control"] = "private, no-store";
			return container.transactionRunner.run(async (tx) => {
				const all = await container.mapsRepoFactory(tx).listAllDocs({
					kind: "module",
					id: params.id,
				});
				return {
					sceneId: params.id,
					docs: Object.fromEntries(
						SCENE_DOC_COLLECTIONS.map((collection) => [
							collection,
							all[collection].map(toWireDoc),
						]),
					),
				};
			});
		})
		.post("/:id/docs/:collection", async ({ params, body, actor }) => {
			return mutate("create", params, body, actor);
		})
		.patch("/:id/docs/:collection", async ({ params, body, actor }) => {
			return mutate("update", params, body, actor);
		})
		.delete("/:id/docs/:collection", async ({ params, body, actor }) => {
			return mutate("delete", params, body, actor);
		});

	async function mutate(
		mode: "create" | "update" | "delete",
		params: { id: string; collection: string },
		body: unknown,
		actor: Parameters<typeof requireGm>[0],
	) {
		const gm = requireGm(actor);
		const { scene, module } = await requireOwnedMapScene(params.id, gm.userId);
		const collection = parseCollection(params.collection);
		const parsed = ModuleSceneDocsBody.safeParse({ collection, ...(body as object) });
		if (!parsed.success) {
			throw validationFailed(parsed.error);
		}
		return container.transactionRunner.run(async (tx) => {
			const repo = container.mapsRepoFactory(tx);
			const service = new SceneDocService({
				repo,
				ids: container.idGenerator,
				ruleRegistry: container.ruleRegistry,
				now: container.clock.nowEpochMs(),
				ref: { kind: "module", id: params.id },
				mapConfig: parseMapConfig(scene.mapJson),
				actor: { isGm: true, userId: gm.userId, seatRole: null, characterId: null },
				policy: { allowPlayerDrawings: true },
				session: null,
				module: { ownerId: module.ownerId, ruleId: module.ruleId },
			});
			if (mode === "create") {
				const result = await service.create(collection, parsed.data.docs);
				return { docs: result.docs.map(toWireDoc) };
			}
			if (mode === "update") {
				const changes = await service.update(collection, parsed.data.docs);
				return { docs: changes.map((change) => toWireDoc(change.after)) };
			}
			const result = await service.delete(collection, parsed.data.docs);
			return { ids: result.removed.map((doc) => doc.id) };
		});
	}
}

