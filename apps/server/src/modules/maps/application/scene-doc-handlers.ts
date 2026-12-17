import {
	createGrid,
	DoorToggleCommand,
	docsOnLevel,
	levelOfDoc,
	measureMovementPath,
	NEUTRAL_MEASUREMENT_POLICY,
	regionMovementPathTransitions,
	resolveDiagonals,
	TokenData,
	type TokenMovementSummary,
	tokenCenter,
	type MapConfig,
	SceneDocCreateCommand,
	SceneDocDeleteCommand,
	SceneDocUpdateCommand,
	type SceneActor,
	type SceneDocCollection,
	WallData,
	type WallDoorState,
} from "@cogm/shared";
import type {
	CommandHandler,
	CommandHandlerContext,
	CommandHandlerResult,
	ProducedEvent,
} from "@/modules/realtime";
import { AppError } from "@/platform/errors/app-error";
import type { RuleRegistry } from "@/rules/registry";
import {
	DoorLockedError,
	MapSceneNotFoundError,
	SceneDocForbiddenError,
	SceneDocNotFoundError,
} from "../domain/errors";
import { type HandoutAudiences, NO_HANDOUT_AUDIENCES } from "./note-audience";
import type { MapsRepositoryFactory } from "./ports";
import { RegionTriggers, storedRegion, type RegionCommands } from "./region-triggers";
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
		private readonly commands?: RegionCommands,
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
		const mapConfig = parseMapConfig(scene.mapJson);
		const service = new SceneDocService({
			repo,
			ids: ctx.idGenerator,
			ruleRegistry: this.ruleRegistry,
			now: ctx.clock.nowEpochMs(),
			ref: { kind: "session", id: scene.id },
			mapConfig,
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
		return this.run(service, scene.id, collection, docs, audiences, ctx, repo, mapConfig, actor);
	}

	private async run(
		service: SceneDocService,
		sceneId: string,
		collection: SceneDocCollection,
		docs: Record<string, unknown>[],
		audiences: HandoutAudiences,
		ctx: CommandHandlerContext,
		repo: ReturnType<MapsRepositoryFactory>,
		mapConfig: MapConfig,
		actor: SceneActor,
	): Promise<CommandHandlerResult> {
		let events: ProducedEvent[];
		let charactersChanged = false;
		let ids: string[];
		const movements: TokenMovementSummary[] = [];
		if (this.mode === "create") {
			const result = await service.create(collection, docs);
			events = buildCreatedEvents(sceneId, collection, result.docs, audiences);
			charactersChanged = result.charactersChanged;
			ids = result.docs.map((doc) => doc.id);
		} else if (this.mode === "update") {
			const changes = await service.update(collection, docs);
			events = buildUpdatedEvents(sceneId, collection, changes, audiences);
			ids = changes.map((change) => change.after.id);
			if (collection === "tokens") {
				const moved = changes.filter(
					({ before, after, movePath }) =>
						(movePath !== undefined && movePath.length >= 2) ||
						before.data.x !== after.data.x ||
						before.data.y !== after.data.y,
				);
				if (moved.length) {
					const regions = (await repo.listDocs({ kind: "session", id: sceneId }, "regions")).map((doc) => {
						const region = storedRegion(doc);
						return { ...region, levelId: levelOfDoc(mapConfig, region) };
					});
					const rulePolicy = this.ruleRegistry.has(ctx.session.ruleId)
						? this.ruleRegistry.get(ctx.session.ruleId).measurement
						: undefined;
					const policy = rulePolicy ?? NEUTRAL_MEASUREMENT_POLICY;
					const grid = createGrid(mapConfig.grid);
					const diagonals = resolveDiagonals(mapConfig, policy);
					const units = mapConfig.grid.units || policy.defaultUnits;
					const shouldTrigger = ctx.session.currentSessionSceneId === sceneId;
					const triggers = shouldTrigger
						? new RegionTriggers(ctx, repo, sceneId, mapConfig, regions, this.commands)
						: null;
					for (const movement of moved) {
						const token = TokenData.parse(movement.after.data);
						const path =
							movement.movePath && movement.movePath.length >= 2
								? movement.movePath
								: [
										tokenCenter(TokenData.parse(movement.before.data), mapConfig.grid.size),
										tokenCenter(token, mapConfig.grid.size),
									];
						const current = movement.after;
						const floorRegions = docsOnLevel(regions, levelOfDoc(mapConfig, token));
						// 隐藏区域不得向非 GM 泄露移动成本
						const costRegions = actor.isGm
							? floorRegions
							: floorRegions.filter((region) => !region.hidden);
						const measured = measureMovementPath(grid, path, policy, costRegions, {
							diagonals,
							elevation: token.elevation,
							movementMode: token.movementMode,
						});
						movements.push({
							tokenId: movement.after.id,
							movementMode: measured.movementMode,
							distance: measured.distance,
							cost: measured.cost,
							units,
							segments: measured.segments.map((segment) => ({
								distance: segment.distance,
								cost: segment.cost,
							})),
						});
						if (triggers) {
							for (const hit of regionMovementPathTransitions(floorRegions, path, token.elevation)) {
								const fired = await triggers.fire(hit.region, hit.type, movement);
								events.push(...fired);
								if (
									movement.after !== current ||
									fired.some((event) => event.type === "scene:changed")
								) {
									break;
								}
							}
						}
					}
				}
			}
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
			replyPayload: movements.length > 0 ? { ids, movements } : { ids },
		};
	}
}

class DoorToggleHandler implements CommandHandler {
	readonly type = "door:toggle";
	readonly allowedStatuses = ["preparing", "active"] as const;
	readonly skipHistoryCheckpoint = true;

	constructor(private readonly repoFactory: MapsRepositoryFactory) {}

	async execute(ctx: CommandHandlerContext, payload: unknown): Promise<CommandHandlerResult> {
		const parsed = DoorToggleCommand.safeParse(payload);
		if (!parsed.success) {
			throw new AppError("VALIDATION_FAILED", parsed.error.message, 400);
		}
		const { sceneId, wallId, action } = parsed.data;
		const actor = sceneActorOf(ctx);
		const canToggle = actor.isGm
			? actor.userId === ctx.session.ownerId
			: actor.seatRole === "pc" && ctx.session.currentSessionSceneId === sceneId;
		if (!canToggle) {
			throw new SceneDocForbiddenError();
		}
		const repo = this.repoFactory(ctx.tx);
		if (!(await repo.findSessionScene(ctx.sessionId, sceneId))) {
			throw new MapSceneNotFoundError();
		}
		const ref = { kind: "session", id: sceneId } as const;
		const [before] = await repo.findDocs(ref, "walls", [wallId]);
		if (!before) throw new SceneDocNotFoundError();
		const wall = WallData.parse(before.data);
		if (wall.door === "none" || (!actor.isGm && (before.hidden || wall.door !== "door"))) {
			throw new SceneDocNotFoundError();
		}
		if (!actor.isGm && action !== "toggle") throw new SceneDocForbiddenError();
		if (!actor.isGm && wall.ds === "locked") throw new DoorLockedError();

		let ds: WallDoorState = wall.ds;
		switch (action) {
			case "lock":
				ds = "locked";
				break;
			case "unlock":
				if (ds === "locked") ds = "closed";
				break;
			case "toggle":
				ds = ds === "open" ? "closed" : "open";
				break;
		}
		const replyPayload = { wallId, ds };
		if (ds === wall.ds) return { replyPayload };
		const after = {
			...before,
			data: { ...before.data, ds },
			updatedAt: ctx.clock.nowEpochMs(),
		};
		await repo.updateDocs(ref, "walls", [after]);
		return {
			events: buildUpdatedEvents(sceneId, "walls", [{ before, after }]),
			replyPayload,
		};
	}
}

export function createMapCommandHandlers(
	repoFactory: MapsRepositoryFactory,
	ruleRegistry: RuleRegistry,
	commands?: RegionCommands,
): CommandHandler[] {
	return [
		new SceneDocHandler("create", repoFactory, ruleRegistry),
		new SceneDocHandler("update", repoFactory, ruleRegistry, commands),
		new SceneDocHandler("delete", repoFactory, ruleRegistry),
		new DoorToggleHandler(repoFactory),
	];
}
