import {
	MapConfig,
	type MapPoint,
	PrototypeToken,
	mapCanvasRect,
	mapConfigForLevel,
	levelOfDoc,
	docsOnLevel,
	sceneLevelExists,
	type SceneLevelId,
	SCENE_DOC_DATA,
	type SceneActor,
	type SceneDocCollection,
	type SceneDocPolicyContext,
	TokenData,
	TokenMovePath,
	TokenSpawn,
	WallData,
	WallQuadtree,
	canCreateSceneDoc,
	dedupeMapPoints,
	firstBlockedMovement,
	playerOwnsToken,
	canDeleteSceneDoc,
	canUpdateSceneDoc,
	tokenCenter,
} from "@cogm/shared";
import type { IdGenerator } from "@/platform/ports";
import type { RuleRegistry } from "@/rules/registry";
import {
	SceneDocForbiddenError,
	SceneDocInvalidError,
	SceneDocNotFoundError,
	SceneDocOutOfBoundsError,
	TokenMovementBlockedError,
	TokenSpawnInvalidError,
} from "../domain/errors";
import type { DocChange } from "./scene-docs";
import { resolveLibraryNpc, spawnTokenInstance } from "./token-instances";
import type { MapsRepository, SceneRef, StoredSceneDoc } from "./ports";

/** 会话上下文：仅团内场景需要（怪物实例、规则状态） */
export interface SessionContext {
	id: string;
	ownerId: string;
	ruleId: string;
}

/**
 * 模组模板上下文：模板里的 token 没有团内人物，`characterId` 指向 GM 资料库里的 NPC（来源），
 * 开团首次切到该地图时由 copy-on-first-use 为它生成实例（见 `scene-copy.ts`）。
 */
export interface ModuleContext {
	ownerId: string;
	ruleId: string;
}

export interface SceneDocServiceInput {
	repo: MapsRepository;
	ids: IdGenerator;
	ruleRegistry: RuleRegistry;
	now: number;
	ref: SceneRef;
	mapConfig: MapConfig;
	actor: SceneActor;
	policy: SceneDocPolicyContext;
	session: SessionContext | null;
	/** 模组模板编辑时提供（与 `session` 互斥） */
	module?: ModuleContext | null;
}

export interface CreateResult {
	docs: StoredSceneDoc[];
	/** 为 token 生成了怪物/NPC 实例，客户端需刷新人物表 */
	charactersChanged: boolean;
}

export interface DeleteResult {
	removed: StoredSceneDoc[];
	charactersChanged: boolean;
	removedCharacterIds: string[];
}

const RESERVED_KEYS = new Set([
	"id",
	"sort",
	"hidden",
	"createdBy",
	"createdAt",
	"updatedAt",
	"spawn",
	"movePath",
]);

function dataFields(raw: Record<string, unknown>): Record<string, unknown> {
	return Object.fromEntries(
		Object.entries(raw).filter(([key]) => !RESERVED_KEYS.has(key)),
	);
}

/**
 * 场景文档的创建/修改/删除：服务端权威。WS 命令与模组编辑器 REST 共用这一条校验路径，
 * 权限矩阵来自 `@cogm/shared` 的 `permissions`（客户端同源，仅用于禁用工具）。
 */
export class SceneDocService {
	constructor(private readonly input: SceneDocServiceInput) {}

	private assertBounds(
		collection: SceneDocCollection,
		data: Record<string, unknown>,
	): void {
		if (this.input.actor.isGm || collection !== "tokens") {
			return;
		}
		const config = this.input.mapConfig;
		const rect = mapCanvasRect(mapConfigForLevel(config, (data.levelId ?? null) as SceneLevelId));
		const x = Number(data.x);
		const y = Number(data.y);
		if (
			x < rect.x ||
			y < rect.y ||
			x > rect.x + rect.width ||
			y > rect.y + rect.height
		) {
			throw new SceneDocOutOfBoundsError();
		}
	}

	private assertLevel(data: Record<string, unknown>): void {
		if (!sceneLevelExists(this.input.mapConfig, (data.levelId ?? null) as SceneLevelId)) {
			throw new SceneDocInvalidError("Unknown scene level");
		}
	}

	async create(
		collection: SceneDocCollection,
		rawDocs: Record<string, unknown>[],
	): Promise<CreateResult> {
		const { actor, policy, ref, repo, ids, now } = this.input;
		if (!canCreateSceneDoc(actor, collection, policy)) {
			throw new SceneDocForbiddenError();
		}
		let sort = await repo.maxSort(ref, collection);
		let charactersChanged = false;
		const created: StoredSceneDoc[] = [];
		for (const raw of rawDocs) {
			let fields = dataFields(raw);
			if (collection === "tokens") {
				const prepared = await this.prepareToken(raw, fields);
				fields = prepared.fields;
				charactersChanged ||= prepared.spawned;
			}
			const parsed = SCENE_DOC_DATA[collection].safeParse(fields);
			if (!parsed.success) {
				throw new SceneDocInvalidError(parsed.error.message);
			}
			const data = parsed.data as Record<string, unknown>;
			this.assertLevel(data);
			this.assertBounds(collection, data);
			if (!actor.isGm && data.levelId != null) {
				const tokens = await repo.listDocs(ref, "tokens");
				if (!tokens.some((doc) => doc.data.levelId === data.levelId && !doc.hidden &&
					playerOwnsToken(actor, TokenData.parse(doc.data)))) throw new SceneDocForbiddenError();
			}
			sort += 1;
			created.push({
				id: ids.nextId(),
				sort: actor.isGm && typeof raw.sort === "number" ? raw.sort : sort,
				hidden: actor.isGm && raw.hidden === true,
				createdBy: actor.userId,
				createdAt: now,
				updatedAt: now,
				data,
			});
		}
		await repo.insertDocs(ref, collection, created);
		return { docs: created, charactersChanged };
	}

	/**
	 * 模组模板里的 token：不生成实例，只校验并引用资料库 NPC 来源，套用其原型 token 的默认值。
	 * `spawn` 与直接给 `characterId` 等价（模板里都是「预置怪物」），始终 `linked = false`、无玩家所有者。
	 */
	private async prepareModuleToken(
		raw: Record<string, unknown>,
		fields: Record<string, unknown>,
		module: ModuleContext,
	): Promise<{ fields: Record<string, unknown>; spawned: boolean }> {
		let sourceId: string | null = null;
		if (raw.spawn !== undefined) {
			const spawn = TokenSpawn.safeParse(raw.spawn);
			if (!spawn.success) {
				throw new TokenSpawnInvalidError("Invalid token spawn source");
			}
			sourceId = spawn.data.characterId;
		} else if (typeof fields.characterId === "string") {
			sourceId = fields.characterId;
		}
		if (sourceId === null) {
			return {
				fields: { ...fields, characterId: null, linked: false, ownerUserIds: [] },
				spawned: false,
			};
		}
		const { source, prototype } = await resolveLibraryNpc(
			this.input.repo,
			module.ownerId,
			module.ruleId,
			sourceId,
		);
		return {
			fields: {
				name: source.name,
				...(prototype ?? {}),
				...this.sheetSightDefaults(
					module.ruleId, source.sheetJson, source.prototypeTokenJson,
				),
				...fields,
				characterId: source.id,
				linked: false,
				ownerUserIds: [],
			},
			spawned: false,
		};
	}

	private sheetSightDefaults(
		ruleId: string,
		sheetJson: string,
		prototypeJson: string | null,
	): Record<string, unknown> {
		const registry = this.input.ruleRegistry;
		if (!registry.has(ruleId)) return {};
		const rule = registry.get(ruleId);
		if (!rule.defaultTokenSight) return {};
		const prototype = prototypeJson ? JSON.parse(prototypeJson) : null;
		if (prototype && Object.hasOwn(prototype, "sight")) return {};
		const sheet = rule.characterSheetSchema.safeParse(JSON.parse(sheetJson));
		if (!sheet.success) return {};
		const sight = rule.defaultTokenSight(sheet.data, this.input.mapConfig.grid.units);
		return sight ? { sight } : {};
	}

	/** 为 token 套用原型、生成怪物/NPC 实例或校验关联人物 */
	private async prepareToken(
		raw: Record<string, unknown>,
		fields: Record<string, unknown>,
	): Promise<{ fields: Record<string, unknown>; spawned: boolean }> {
		const { repo, session, module, ids, now, actor, ruleRegistry } = this.input;
		if (!session && module) {
			return this.prepareModuleToken(raw, fields, module);
		}
		if (raw.spawn !== undefined) {
			if (!actor.isGm || !session) {
				throw new SceneDocForbiddenError(
					"Only the GM can place monsters in a session scene",
				);
			}
			const spawn = TokenSpawn.safeParse(raw.spawn);
			if (!spawn.success) {
				throw new TokenSpawnInvalidError("Invalid token spawn source");
			}
			const { instanceId, source, prototype } = await spawnTokenInstance(
				{ repo, ids, ruleRegistry, now },
				session,
				spawn.data.characterId,
			);
			return {
				fields: {
					name: source.name,
					...(prototype ?? {}),
					...this.sheetSightDefaults(
						session.ruleId, source.sheetJson, source.prototypeTokenJson,
					),
					...fields,
					characterId: instanceId,
					linked: false,
				},
				spawned: true,
			};
		}
		const characterId = fields.characterId;
		if (typeof characterId === "string" && session) {
			const character = await repo.findSessionCharacter(session.id, characterId);
			if (!character) {
				throw new SceneDocInvalidError("Token character is not in this session");
			}
			if (!actor.isGm) {
				throw new SceneDocForbiddenError();
			}
			const prototype = character.prototypeTokenJson
				? PrototypeToken.safeParse(JSON.parse(character.prototypeTokenJson))
				: null;
			return {
				fields: {
					name: character.name,
					...(prototype?.success
						? {
								light: prototype.data.light,
								sight: prototype.data.sight,
								detectionModes: prototype.data.detectionModes,
								movementMode: prototype.data.movementMode,
							}
						: {}),
					...this.sheetSightDefaults(
						session.ruleId, character.sheetJson, character.prototypeTokenJson,
					),
					...fields,
					linked: true,
				},
				spawned: false,
			};
		}
		return { fields, spawned: false };
	}

	async update(
		collection: SceneDocCollection,
		rawDocs: Record<string, unknown>[],
	): Promise<DocChange[]> {
		const { actor, policy, ref, repo, now } = this.input;
		const idsList = rawDocs.map((doc) => String(doc.id ?? ""));
		const existing = new Map(
			(await repo.findDocs(ref, collection, idsList)).map((doc) => [doc.id, doc]),
		);
		const changes: DocChange[] = [];
		let wallDocs: WallData[] | undefined;
		const wallsByLevel = new Map<SceneLevelId, WallQuadtree>();
		for (const raw of rawDocs) {
			const before = existing.get(String(raw.id ?? ""));
			if (!before) {
				throw new SceneDocNotFoundError();
			}
			const patch = dataFields(raw);
			const touched = Object.keys(patch);
			const hasMovePath = raw.movePath !== undefined;
			const moveFieldTouched =
				hasMovePath && !touched.includes("x") && !touched.includes("y");
			const envelopeTouched =
				(raw.hidden !== undefined && raw.hidden !== before.hidden) ||
				(raw.sort !== undefined && raw.sort !== before.sort);
			const permissionFields = [
				...touched,
				...(moveFieldTouched ? ["x"] : []),
				...(envelopeTouched ? ["hidden"] : []),
			];
			if (
				!canUpdateSceneDoc(
					actor,
					collection,
					{
						createdBy: before.createdBy,
						hidden: before.hidden,
						data: before.data as {
							characterId?: string | null;
							ownerUserIds?: readonly string[];
							locked?: boolean;
						},
					},
					permissionFields,
					policy,
				)
			) {
				throw new SceneDocForbiddenError();
			}
			let waypoints: readonly MapPoint[] = [];
			if (hasMovePath) {
				if (collection !== "tokens") {
					throw new SceneDocInvalidError("movePath is only supported for tokens");
				}
				const parsedMovePath = TokenMovePath.safeParse(raw.movePath);
				if (!parsedMovePath.success) {
					throw new SceneDocInvalidError(parsedMovePath.error.message);
				}
				waypoints = parsedMovePath.data;
			}
			const oldLevelId = (before.data.levelId ?? null) as SceneLevelId;
			const levelId = levelOfDoc(this.input.mapConfig, { levelId: oldLevelId });
			const parsed = SCENE_DOC_DATA[collection].safeParse({
				...before.data,
				...oldLevelId !== levelId && { levelId },
				...patch,
			});
			if (!parsed.success) {
				throw new SceneDocInvalidError(parsed.error.message);
			}
			const data = parsed.data as Record<string, unknown>;
			this.assertLevel(data);
			this.assertBounds(collection, data);
			let movePath: readonly MapPoint[] | undefined;
			if (collection === "tokens") {
				const beforeToken = TokenData.parse(before.data);
				const afterToken = parsed.data as TokenData;
				if (!actor.isGm) {
					for (const waypoint of waypoints) {
						this.assertBounds("tokens", {
							...data,
							x: waypoint.x,
							y: waypoint.y,
						});
					}
				}
				const moved =
					afterToken.x !== beforeToken.x ||
					afterToken.y !== beforeToken.y ||
					waypoints.length > 0;
				if (moved) {
					const topLeftPath = dedupeMapPoints([
						{ x: beforeToken.x, y: beforeToken.y },
						...waypoints,
						{ x: afterToken.x, y: afterToken.y },
					]);
					if (topLeftPath.length >= 2) {
						const gridSize = this.input.mapConfig.grid.size;
						const centerPath = topLeftPath.map((point, index) =>
							tokenCenter(
								{
									x: point.x,
									y: point.y,
									width: index === 0 ? beforeToken.width : afterToken.width,
									height: index === 0 ? beforeToken.height : afterToken.height,
								},
								gridSize,
							),
						);
						if (!actor.isGm) {
							let walls = wallsByLevel.get(levelId);
							if (!walls) {
								wallDocs ??= (await repo.listDocs(ref, "walls")).map((doc) => {
									const wall = WallData.parse(doc.data);
									return { ...wall, levelId: levelOfDoc(this.input.mapConfig, wall) };
								});
								walls = new WallQuadtree(docsOnLevel(wallDocs, levelId));
								wallsByLevel.set(levelId, walls);
							}
							if (firstBlockedMovement(centerPath, walls)) {
								throw new TokenMovementBlockedError();
							}
						}
						movePath = centerPath;
					}
				}
			}
			await this.assertTokenCharacter(collection, before, data);
			if (collection === "tokens" && this.input.module) {
				data.linked = false;
				data.ownerUserIds = [];
			}
			const after: StoredSceneDoc = {
				...before,
				data,
				hidden:
					actor.isGm && typeof raw.hidden === "boolean"
						? raw.hidden
						: before.hidden,
				sort: actor.isGm && typeof raw.sort === "number" ? raw.sort : before.sort,
				updatedAt: now,
			};
			changes.push(movePath ? { before, after, movePath } : { before, after });
		}
		await repo.updateDocs(
			ref,
			collection,
			changes.map((change) => change.after),
		);
		return changes;
	}

	private async assertTokenCharacter(
		collection: SceneDocCollection,
		before: StoredSceneDoc,
		data: Record<string, unknown>,
	): Promise<void> {
		const { session, module, repo } = this.input;
		if (
			collection !== "tokens" ||
			data.characterId === before.data.characterId ||
			typeof data.characterId !== "string"
		) {
			return;
		}
		if (!session) {
			if (module) {
				await resolveLibraryNpc(
					repo,
					module.ownerId,
					module.ruleId,
					data.characterId,
				);
			}
			return;
		}
		if (!(await repo.findSessionCharacter(session.id, data.characterId))) {
			throw new SceneDocInvalidError("Token character is not in this session");
		}
	}

	async delete(
		collection: SceneDocCollection,
		rawDocs: Record<string, unknown>[],
	): Promise<DeleteResult> {
		const { actor, policy, ref, repo, now, session } = this.input;
		const idsList = rawDocs.map((doc) => String(doc.id ?? ""));
		const existing = await repo.findDocs(ref, collection, idsList);
		if (existing.length !== new Set(idsList).size) {
			throw new SceneDocNotFoundError();
		}
		for (const doc of existing) {
			if (
				!canDeleteSceneDoc(
					actor,
					collection,
					{ createdBy: doc.createdBy, hidden: doc.hidden },
					policy,
				)
			) {
				throw new SceneDocForbiddenError();
			}
		}
		await repo.softDeleteDocs(ref, collection, idsList, now);
		let removedCharacterIds: string[] = [];
		if (collection === "tokens" && session) {
			const candidates = existing
				.filter((doc) => doc.data.linked === false)
				.map((doc) => doc.data.characterId)
				.filter((id): id is string => typeof id === "string");
			removedCharacterIds = await repo.softDeleteTokenInstances(
				session.id,
				candidates,
				now,
			);
			if (removedCharacterIds.length > 0) {
				await this.reconcileRuleState(removedCharacterIds);
			}
		}
		return {
			removed: existing,
			charactersChanged: removedCharacterIds.length > 0,
			removedCharacterIds,
		};
	}

	/** 实例被移除后，把规则运行态（如先攻顺序）中对应的参战者一并移出 */
	private async reconcileRuleState(removed: readonly string[]): Promise<void> {
		const { session, repo, ruleRegistry } = this.input;
		if (!session) {
			return;
		}
		const json = await repo.findSessionRuleState(session.id);
		if (json === null) {
			return;
		}
		const rule = ruleRegistry.get(session.ruleId);
		if (!rule.reconcileRuleState) {
			return;
		}
		const current = JSON.parse(json);
		const gone = new Set(removed);
		const next = rule.reconcileRuleState(current, (id) => !gone.has(id));
		if (next !== current) {
			await repo.updateRuleState(
				session.id,
				next === null ? null : JSON.stringify(next),
			);
		}
	}
}

export function parseMapConfig(json: string | null): MapConfig {
	if (!json) {
		return MapConfig.parse({});
	}
	const parsed = MapConfig.safeParse(JSON.parse(json));
	return parsed.success ? parsed.data : MapConfig.parse({});
}
