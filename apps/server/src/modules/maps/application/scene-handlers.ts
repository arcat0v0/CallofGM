import {
	CreateSessionMapCommand,
	MapConfig,
	SwitchSceneCommand,
	UpdateSessionMapCommand,
} from "@cogm/shared";
import { ForbiddenError } from "@/modules/identity";
import type {
	CommandHandler,
	CommandHandlerContext,
	CommandHandlerResult,
	ProducedEvent,
} from "@/modules/realtime";
import { AppError } from "@/platform/errors/app-error";
import type { RuleRegistry } from "@/rules/registry";
import { MapSceneNotFoundError } from "../domain/errors";
import type {
	MapsRepository,
	MapsRepositoryFactory,
	SessionSceneRecord,
} from "./ports";
import { instantiateModuleMap } from "./scene-copy";
import { parseMapConfig } from "./scene-doc-service";
import { buildSnapshotEvents } from "./scene-docs";

class SceneNotFoundError extends AppError {
	constructor(message = "Scene not found in this module") {
		super("SCENE_NOT_FOUND", message, 404);
	}
}

function assertGm(ctx: CommandHandlerContext, what: string): void {
	if (ctx.actor.type !== "user" || ctx.actor.role !== "gm") {
		throw new ForbiddenError(`Only the GM can ${what}`);
	}
}

async function mapChangedEvents(
	repo: MapsRepository,
	scene: SessionSceneRecord,
	bgAssetId: string | null,
): Promise<ProducedEvent[]> {
	const config = parseMapConfig(scene.mapJson);
	const docs = await repo.listAllDocs({ kind: "session", id: scene.id });
	const audiences = await repo.listHandoutAudiences(scene.sessionId);
	return [
		{
			type: "scene:changed",
			payload: {
				sceneId: scene.moduleSceneId ?? scene.id,
				name: scene.name,
				bgAssetId,
				kind: "map",
				sessionSceneId: scene.id,
				map: config,
			},
			visibility: { type: "public" },
		},
		...buildSnapshotEvents(scene.id, docs, audiences),
	];
}

function previewAssetId(config: MapConfig): string | null {
	return config.background?.kind === "image" ? config.background.assetId : null;
}

/**
 * scene:switch — 切换当前场景。舞台场景行为不变；地图场景首次切换时按模组模板
 * 复制出团内实例（copy-on-first-use），并随事件下发该实例的全量文档快照（按可见性过滤）。
 */
export class SwitchSceneHandler implements CommandHandler {
	readonly type = "scene:switch" as const;
	readonly allowedStatuses = ["preparing", "active"] as const;

	constructor(
		private readonly repoFactory: MapsRepositoryFactory,
		private readonly ruleRegistry: RuleRegistry,
	) {}

	async execute(
		ctx: CommandHandlerContext,
		payload: unknown,
	): Promise<CommandHandlerResult> {
		assertGm(ctx, "switch scenes");
		const parsed = SwitchSceneCommand.safeParse(payload);
		if (!parsed.success) {
			throw new AppError("VALIDATION_FAILED", parsed.error.message, 400);
		}
		const repo = this.repoFactory(ctx.tx);

		if (parsed.data.sessionSceneId) {
			const scene = await repo.findSessionScene(
				ctx.sessionId,
				parsed.data.sessionSceneId,
			);
			if (!scene) {
				throw new MapSceneNotFoundError();
			}
			await repo.setCurrentScene(ctx.sessionId, {
				sceneId: scene.moduleSceneId,
				sessionSceneId: scene.id,
			});
			return {
				events: await mapChangedEvents(
					repo,
					scene,
					previewAssetId(parseMapConfig(scene.mapJson)),
				),
				replyPayload: { sceneId: scene.moduleSceneId ?? scene.id },
			};
		}

		const sceneId = parsed.data.sceneId!;
		const scene = await repo.findModuleScene(sceneId);
		if (!scene || scene.moduleId !== ctx.session.moduleId) {
			throw new SceneNotFoundError();
		}

		if (scene.kind === "stage") {
			await repo.setCurrentScene(ctx.sessionId, {
				sceneId: scene.id,
				sessionSceneId: null,
			});
			return {
				events: [
					{
						type: "scene:changed",
						payload: {
							sceneId: scene.id,
							name: scene.name,
							bgAssetId: scene.bgAssetId ?? null,
							kind: "stage",
							sessionSceneId: null,
							map: null,
						},
						visibility: { type: "public" },
					},
				],
				replyPayload: { sceneId },
			};
		}

		let instance = await repo.findSessionSceneByModuleScene(
			ctx.sessionId,
			scene.id,
		);
		let charactersChanged = false;
		if (!instance) {
			const existing = await repo.listSessionScenes(ctx.sessionId);
			const copied = await instantiateModuleMap(
				{
					repo,
					ids: ctx.idGenerator,
					ruleRegistry: this.ruleRegistry,
					now: ctx.clock.nowEpochMs(),
				},
				{
					id: ctx.sessionId,
					ownerId: ctx.session.ownerId,
					ruleId: ctx.session.ruleId,
				},
				scene,
				{ sortOrder: existing.length },
			);
			instance = copied.scene;
			charactersChanged = copied.charactersChanged;
		}
		await repo.setCurrentScene(ctx.sessionId, {
			sceneId: scene.id,
			sessionSceneId: instance.id,
		});
		return {
			events: await mapChangedEvents(repo, instance, scene.bgAssetId),
			directToSession: charactersChanged
				? [{ type: "session:refresh", payload: { reason: "scene-tokens" } }]
				: undefined,
			replyPayload: { sceneId, sessionSceneId: instance.id },
		};
	}
}

/** scene-map:create — 团内新建地图（没有模组模板，只有实例） */
export class CreateSessionMapHandler implements CommandHandler {
	readonly type = "scene-map:create" as const;
	readonly allowedStatuses = ["preparing", "active"] as const;

	constructor(private readonly repoFactory: MapsRepositoryFactory) {}

	async execute(
		ctx: CommandHandlerContext,
		payload: unknown,
	): Promise<CommandHandlerResult> {
		assertGm(ctx, "create maps");
		const parsed = CreateSessionMapCommand.safeParse(payload);
		if (!parsed.success) {
			throw new AppError("VALIDATION_FAILED", parsed.error.message, 400);
		}
		const repo = this.repoFactory(ctx.tx);
		const existing = await repo.listSessionScenes(ctx.sessionId);
		const scene: SessionSceneRecord = {
			id: ctx.idGenerator.nextId(),
			sessionId: ctx.sessionId,
			moduleSceneId: null,
			name: parsed.data.name,
			mapJson: JSON.stringify(parsed.data.map ?? MapConfig.parse({})),
			sortOrder: existing.length,
		};
		await repo.insertSessionScene({
			...scene,
			createdAt: ctx.clock.nowEpochMs(),
		});
		if (!parsed.data.activate) {
			return { replyPayload: { sessionSceneId: scene.id } };
		}
		await repo.setCurrentScene(ctx.sessionId, {
			sceneId: null,
			sessionSceneId: scene.id,
		});
		return {
			events: await mapChangedEvents(
				repo,
				scene,
				previewAssetId(parseMapConfig(scene.mapJson)),
			),
			replyPayload: { sessionSceneId: scene.id },
		};
	}
}

/** scene-map:update — 修改团内地图实例的配置（网格、底图等），不回写模组 */
export class UpdateSessionMapHandler implements CommandHandler {
	readonly type = "scene-map:update" as const;
	readonly allowedStatuses = ["preparing", "active"] as const;

	constructor(private readonly repoFactory: MapsRepositoryFactory) {}

	async execute(
		ctx: CommandHandlerContext,
		payload: unknown,
	): Promise<CommandHandlerResult> {
		assertGm(ctx, "change map settings");
		const parsed = UpdateSessionMapCommand.safeParse(payload);
		if (!parsed.success) {
			throw new AppError("VALIDATION_FAILED", parsed.error.message, 400);
		}
		const repo = this.repoFactory(ctx.tx);
		const scene = await repo.findSessionScene(ctx.sessionId, parsed.data.sceneId);
		if (!scene) {
			throw new MapSceneNotFoundError();
		}
		const name = parsed.data.name ?? scene.name;
		await repo.updateSessionScene(scene.id, {
			name,
			mapJson: JSON.stringify(parsed.data.map),
			updatedAt: ctx.clock.nowEpochMs(),
		});
		return {
			events: [
				{
					type: "scene:map-updated",
					payload: { sceneId: scene.id, name, map: parsed.data.map },
					visibility: { type: "public" },
				},
			],
			replyPayload: { sceneId: scene.id },
		};
	}
}
