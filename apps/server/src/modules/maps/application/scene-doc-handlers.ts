import {
	SceneDocCreateCommand,
	SceneDocDeleteCommand,
	SceneDocUpdateCommand,
	type SceneActor,
	type SceneDocCollection,
} from "@cogm/shared";
import type {
	CommandHandler,
	CommandHandlerContext,
	CommandHandlerResult,
	ProducedEvent,
} from "@/modules/realtime";
import { AppError } from "@/platform/errors/app-error";
import type { RuleRegistry } from "@/rules/registry";
import { MapSceneNotFoundError, SceneDocForbiddenError } from "../domain/errors";
import { type HandoutAudiences, NO_HANDOUT_AUDIENCES } from "./note-audience";
import type { MapsRepositoryFactory } from "./ports";
import { SceneDocService, parseMapConfig } from "./scene-doc-service";
import {
	buildCreatedEvents,
	buildDeletedEvents,
	buildUpdatedEvents,
} from "./scene-docs";

export function sceneActorOf(ctx: CommandHandlerContext): SceneActor {
	return {
		isGm: ctx.actor.type === "user" && ctx.actor.role === "gm",
		userId: ctx.actor.type === "user" ? ctx.actor.userId : null,
		seatRole: ctx.seat?.role ?? null,
		characterId: ctx.seat?.characterId ?? null,
	};
}

type DocMode = "create" | "update" | "delete";

const COMMAND_SCHEMAS = {
	create: SceneDocCreateCommand,
	update: SceneDocUpdateCommand,
	delete: SceneDocDeleteCommand,
} as const;

/** scene-doc:create | update | delete — 批量最多 200 个文档，权限与可见性由服务端裁决 */
export class SceneDocHandler implements CommandHandler {
	readonly type: "scene-doc:create" | "scene-doc:update" | "scene-doc:delete";
	readonly allowedStatuses = ["preparing", "active"] as const;

	constructor(
		private readonly mode: DocMode,
		private readonly repoFactory: MapsRepositoryFactory,
		private readonly ruleRegistry: RuleRegistry,
	) {
		this.type = `scene-doc:${mode}`;
	}

	async execute(
		ctx: CommandHandlerContext,
		payload: unknown,
	): Promise<CommandHandlerResult> {
		const parsed = COMMAND_SCHEMAS[this.mode].safeParse(payload);
		if (!parsed.success) {
			throw new AppError("VALIDATION_FAILED", parsed.error.message, 400);
		}
		const { sceneId, collection, docs } = parsed.data;
		const actor = sceneActorOf(ctx);
		const repo = this.repoFactory(ctx.tx);
		const scene = await repo.findSessionScene(ctx.sessionId, sceneId);
		if (!scene) {
			throw new MapSceneNotFoundError();
		}
		if (!actor.isGm && ctx.session.currentSessionSceneId !== scene.id) {
			throw new SceneDocForbiddenError("This map is not the active scene");
		}
		const service = new SceneDocService({
			repo,
			ids: ctx.idGenerator,
			ruleRegistry: this.ruleRegistry,
			now: ctx.clock.nowEpochMs(),
			ref: { kind: "session", id: scene.id },
			mapConfig: parseMapConfig(scene.mapJson),
			actor,
			policy: { allowPlayerDrawings: ctx.session.allowPlayerDrawings === 1 },
			session: {
				id: ctx.sessionId,
				ownerId: ctx.session.ownerId,
				ruleId: ctx.session.ruleId,
			},
		});
		// 地图笔记的受众取决于关联情报的发放范围；其他集合不需要，省去查询
		const audiences =
			collection === "notes"
				? await repo.listHandoutAudiences(ctx.sessionId)
				: NO_HANDOUT_AUDIENCES;
		return this.run(service, scene.id, collection, docs, audiences);
	}

	private async run(
		service: SceneDocService,
		sceneId: string,
		collection: SceneDocCollection,
		docs: Record<string, unknown>[],
		audiences: HandoutAudiences,
	): Promise<CommandHandlerResult> {
		let events: ProducedEvent[];
		let charactersChanged = false;
		let ids: string[];
		if (this.mode === "create") {
			const result = await service.create(collection, docs);
			events = buildCreatedEvents(sceneId, collection, result.docs, audiences);
			charactersChanged = result.charactersChanged;
			ids = result.docs.map((doc) => doc.id);
		} else if (this.mode === "update") {
			const changes = await service.update(collection, docs);
			events = buildUpdatedEvents(sceneId, collection, changes, audiences);
			ids = changes.map((change) => change.after.id);
		} else {
			const result = await service.delete(collection, docs);
			events = buildDeletedEvents(sceneId, collection, result.removed);
			charactersChanged = result.charactersChanged;
			ids = result.removed.map((doc) => doc.id);
		}
		return {
			events,
			directToSession: charactersChanged
				? [{ type: "session:refresh", payload: { reason: "scene-tokens" } }]
				: undefined,
			replyPayload: { ids },
		};
	}
}

export function createMapCommandHandlers(
	repoFactory: MapsRepositoryFactory,
	ruleRegistry: RuleRegistry,
): CommandHandler[] {
	return [
		new SceneDocHandler("create", repoFactory, ruleRegistry),
		new SceneDocHandler("update", repoFactory, ruleRegistry),
		new SceneDocHandler("delete", repoFactory, ruleRegistry),
	];
}
