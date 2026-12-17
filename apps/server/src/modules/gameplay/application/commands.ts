import { readActivityTargets, readMapSpatial } from "./activity-targets";
import {
	AUTOMATION_RESPONSE_ACTION, AutomationWindow, AutomationWindowResponse,
	type CheckAmendedEvent,
	type CheckRequestDto,
	CreateCheckRequestCommand,
	canPlayerInitiateDiceRoll,
	type DiceSealedEvent,
	type DiceRollResult,
	EditCharacterStateCommand,
	PerformCheckCommand,
	RespondCheckRequestCommand,
	RollDiceCommand,
	RuleActionCommand,
	type RuleEvent,
	type RuleId,
	type RuleStateChangedEvent,
	type SessionPhase,
} from "@cogm/shared";
import { CharacterNotFoundError } from "@/modules/characters";
import { ForbiddenError } from "@/modules/identity";
import type {
	CommandHandler,
	CommandHandlerContext,
	CommandHandlerResult,
	ProducedEvent,
} from "@/modules/realtime";
import {
	SessionLifecycle,
	SessionPhaseForbidsActionError,
	SessionStateInvalidError,
} from "@/modules/sessions";
import type { DbClient } from "@/platform/db/client";
import { AppError } from "@/platform/errors/app-error";
import { validationFailed } from "@/platform/errors/validation";
import {
	formatExpression,
	formatRollDetail,
	parseDiceExpression,
	rollDice,
} from "@/rules/dice-engine";
import { evaluateDiceScript } from "@/platform/dice-script";
import type { RuleRegistry } from "@/rules/registry";
import {
	type CheckInput,
	type RecentCheckEvent,
	type RuleEmittedEvent,
	type RuleActionResult,
	type RuleMutation,
	type RuleRuntime,
	type RuleSystem,
	type RuntimeCharacter,
	unsupportedRuleAction,
} from "@/rules/rule-system";
import {
	CheckRequestAlreadyResolvedError,
	CheckRequestNotFoundError,
} from "../domain/errors";
import type { GameplayRepository } from "./ports";

interface LoadedCharacterContext {
	character: {
		id: string;
		name: string;
		kind: string;
		ruleId: string;
		sheetJson: string;
	};
	sessionCharacter: { name: string; kind: string; stateJson: string };
	rule: RuleSystem<unknown, unknown>;
	sheet: unknown;
	state: unknown;
}

async function loadCharacterContext(
	ctx: CommandHandlerContext,
	repo: GameplayRepository,
	characterId: string,
	ruleRegistry: RuleRegistry,
): Promise<LoadedCharacterContext> {
	const character = await repo.findCharacter(characterId);
	if (!character) {
		throw new CharacterNotFoundError();
	}
	const sessionCharacter = await repo.findSessionCharacter(
		ctx.sessionId,
		characterId,
	);
	if (!sessionCharacter) {
		throw new CharacterNotFoundError(
			"Character is not participating in this session",
		);
	}
	if (character.ruleId !== ctx.session.ruleId) throw new CharacterNotFoundError();

	const rule = ruleRegistry.get(character.ruleId as RuleId);

	let sheet: unknown;
	try {
		sheet = rule.characterSheetSchema.parse(JSON.parse(sessionCharacter.sheetJson));
	} catch {
		throw new SessionStateInvalidError(
			`Character sheet of ${character.name} failed rule schema validation`,
		);
	}

	let state: unknown;
	try {
		state = rule.sessionStateSchema.parse(
			JSON.parse(sessionCharacter.stateJson),
		);
	} catch {
		throw new SessionStateInvalidError(
			`Session state of ${character.name} failed rule schema validation`,
		);
	}

	return { character, sessionCharacter, rule, sheet, state };
}

function buildRuleRuntime(ctx: CommandHandlerContext, repo: GameplayRepository, registry: RuleRegistry, hidden = false, requested = false) {
	const cache = new Map<string, LoadedCharacterContext>();
	const runtime: RuleRuntime<unknown, unknown> = {
		isGm: ctx.actor.type === "user" && ctx.actor.role === "gm",
		requested,
		hidden,
		random: ctx.randomSource,
		sceneId: ctx.session.currentSessionSceneId ?? ctx.session.currentSceneId,
		sceneActivationId() {
			const scene = this.sceneId;
			return scene ? `${scene}:${repo.findSceneActivationEventId?.(ctx.sessionId) ?? 0}` : null;
		},
		nextId: () => ctx.idGenerator.nextId(),
		now: ctx.clock.nowEpochMs(),
		newId: () => ctx.idGenerator.nextId(),
		listCharacterIds: () => repo.listSessionCharacterIds(ctx.sessionId),
		mapTargets: (input) => readActivityTargets(ctx, input, registry.get(ctx.session.ruleId).measurement),
		mapSpatial: (input) => readMapSpatial(ctx, input, registry.get(ctx.session.ruleId).measurement),
		automationLevel: ctx.session.automationLevel,
		ruleState: ctx.session.ruleStateJson ? JSON.parse(ctx.session.ruleStateJson) : null,
		async findContentEntry(packId, entryId, type) {
			return repo.findContentEntry?.(ctx.session.ruleId, packId, entryId, type);
		},
		listPlayerCharacterIds: repo.listPlayerCharacterIds ? () => repo.listPlayerCharacterIds!(ctx.sessionId) : undefined,
		async findCharacter(id) {
			let loaded = cache.get(id);
			if (!loaded) {
				try {
					loaded = await loadCharacterContext(ctx, repo, id, registry);
				} catch (error) {
					if (error instanceof CharacterNotFoundError) return null;
					throw error;
				}
				cache.set(id, loaded);
			}
			return runtimeCharacter(loaded);
		},
		async recentCheckEvents(limit) {
			const rows = await repo.findRecentCheckEvents(ctx.sessionId, limit);
			const events: RecentCheckEvent[] = [];
			for (const row of rows) {
				try {
					const value: unknown = JSON.parse(row.payloadJson);
					if (value && typeof value === "object") {
						events.push({
							eventId: row.eventId,
							type: row.type,
							payload: value as Record<string, unknown>,
						});
					}
				} catch {
					continue;
				}
			}
			return events;
		},
	};
	return runtime;
}

function runtimeCharacter(loaded: LoadedCharacterContext): RuntimeCharacter<unknown, unknown> {
	return { id: loaded.character.id, name: loaded.sessionCharacter.name, kind: loaded.sessionCharacter.kind === "npc" ? "npc" : "pc", sheet: loaded.sheet, state: loaded.state };
}

function checkInput(input: { options?: unknown }): CheckInput {
	return input.options === undefined ? undefined : { options: input.options };
}

async function persistRuleMutations(ctx: CommandHandlerContext, repo: GameplayRepository, rule: RuleSystem<unknown, unknown>, runtime: RuleRuntime<unknown, unknown>, mutations: RuleMutation<unknown>[] | undefined, eventIsPrivate: boolean) {
	const settled = mutations?.length && rule.settleRuleMutations
		? await rule.settleRuleMutations(mutations, runtime)
		: { mutations };
	const events = await stageRuleOutputs(ctx, repo, rule, runtime, settled, eventIsPrivate);
	for (const mutation of settled.mutations ?? []) {
		const character = await runtime.findCharacter(mutation.characterId);
		if (!character) throw new CharacterNotFoundError();
		const updates = await persistStateAndBuildEvents(ctx, repo, mutation.characterId, character.kind, mutation.state, mutation.hints, rule, eventIsPrivate, ctx.session.obSeePcState === 1);
		events.push(...updates);
	}
	return events;
}

function parseNpcPublicStateFields(fieldsJson: string | undefined): string[] {
	try {
		const parsed: unknown = JSON.parse(fieldsJson ?? "[]");
		return Array.isArray(parsed)
			? parsed.filter((field): field is string => typeof field === "string")
			: [];
	} catch {
		return [];
	}
}

/** 持久化新状态并生成 state:changed（PC 全员可见 / NPC 仅 GM）与 state:hint（仅 GM） */
async function persistStateAndBuildEvents(
	ctx: CommandHandlerContext,
	repo: GameplayRepository,
	characterId: string,
	kind: string,
	newState: unknown,
	hints: string[],
	rule: RuleSystem<unknown, unknown>,
	hidden: boolean,
	obSeePcState: boolean,
): Promise<ProducedEvent[]> {
	await repo.updateSessionCharacterState(
		ctx.sessionId,
		characterId,
		JSON.stringify(newState),
	);

	const isNpc = kind === "npc";
	const publicStateFields = isNpc
		? parseNpcPublicStateFields(
				(await repo.findSessionCharacter(ctx.sessionId, characterId))
					?.publicStateFieldsJson,
			)
		: [];
	const publicState = isNpc
		? rule.projectPublicSessionState(newState, publicStateFields)
		: undefined;
	const visibility = stateVisibilityScope(hidden, kind, obSeePcState);
	const events: ProducedEvent[] = [
		{
			type: "state:changed",
			payload: {
				characterId,
				kind: kind === "npc" ? "npc" : "pc",
				state: rule.viewSessionState(newState, {
					hidden: visibility.type === "gmOnly",
				}),
				...(isNpc
					? {
							publicState,
							publicStateFields,
						}
					: {}),
			},
			visibility,
		},
	];
	if (isNpc && !hidden && publicStateFields.length > 0) {
		events.push({
			type: "state:public-changed",
			payload: {
				characterId,
				kind: "npc",
				state: publicState,
			},
			visibility: { type: "playerOnly" },
		});
	}
	if (hints.length > 0) {
		events.push({
			type: "state:hint",
			payload: { characterId, hints },
			visibility: { type: "gmOnly" },
		});
	}
	return events;
}

function checkVisibilityScope(
	hidden: boolean,
	kind: string,
): { type: "gmOnly" } | { type: "public" } {
	if (hidden || kind === "npc") {
		return { type: "gmOnly" };
	}
	return { type: "public" };
}

function sealedDiceEvent(
	activityType: DiceSealedEvent["activityType"],
): DiceSealedEvent {
	return { activityType, rollerType: "gm", hidden: true };
}

function withSealedDiceEvent(
	events: ProducedEvent[],
	activityType: DiceSealedEvent["activityType"],
	hidden: boolean,
): ProducedEvent[] {
	if (!hidden) return events;
	return [
		...events,
		{
			type: "dice:sealed",
			payload: sealedDiceEvent(activityType),
			visibility: { type: "playerOnly" },
		},
	];
}

function stateVisibilityScope(
	hidden: boolean,
	kind: string,
	obSeePcState: boolean,
): { type: "gmOnly" } | { type: "public" } | { type: "pcPlayers" } {
	if (hidden || kind === "npc") {
		return { type: "gmOnly" };
	}
	return obSeePcState ? { type: "public" } : { type: "pcPlayers" };
}

function assertPlayerCanRoll(ctx: CommandHandlerContext): void {
	if (ctx.actor.type === "user" && ctx.actor.role === "gm") {
		return;
	}
	const allowed = canPlayerInitiateDiceRoll(
		ctx.session.phase as SessionPhase,
		ctx.actor.type === "user" && ctx.actor.role === "gm" ? "gm" : "player",
		ctx.seat?.role ?? null,
	);
	if (!allowed) {
		throw new SessionPhaseForbidsActionError(
			"Current phase forbids player-initiated rolls",
		);
	}
}

function trySimpleRoll(expression: string, random: CommandHandlerContext["randomSource"]): DiceRollResult | null {
	let terms: ReturnType<typeof parseDiceExpression>;
	try {
		terms = parseDiceExpression(expression);
	} catch {
		return null;
	}
	const outcome = rollDice(terms, random);
	return {
		expression: formatExpression(terms),
		detail: formatRollDetail(terms, outcome),
		...outcome,
	};
}

export class RollDiceHandler implements CommandHandler {
	readonly type = "dice:roll" as const;

	constructor(private readonly repoFactory: (tx: DbClient) => GameplayRepository) {}

	async execute(
		ctx: CommandHandlerContext,
		payload: unknown,
	): Promise<CommandHandlerResult> {
		const parsed = RollDiceCommand.safeParse(payload);
		if (!parsed.success) {
			throw validationFailed(parsed.error);
		}
		const input = parsed.data;

		const isGm = ctx.actor.type === "user" && ctx.actor.role === "gm";
		if (!isGm && input.hidden) {
			throw new ForbiddenError("Only the GM can roll hidden dice");
		}
		assertPlayerCanRoll(ctx);

		const hidden = isGm && input.hidden === true;
		const simpleRoll = trySimpleRoll(input.expression, ctx.randomSource);
		const repo = this.repoFactory(ctx.tx);
		const actorKey = ctx.actor.type === "user" ? `user:${ctx.actor.userId}` : `player:${ctx.actor.playerId}`;
		const scope = simpleRoll ? null : await repo.readDiceScriptScope(ctx.sessionId, actorKey);
		// Ordinary rolls use the injected RNG to retain their exact physical dice history.
		const evaluation = await evaluateDiceScript(
			simpleRoll?.expression ?? input.expression,
			scope,
			simpleRoll?.rolls.map((value) => value - 1),
		);
		const updateScope = !simpleRoll && evaluation.scope !== (scope ?? "{}")
			? (tx: DbClient) => this.repoFactory(tx).writeDiceScriptScope(ctx.sessionId, actorKey, evaluation.scope)
			: undefined;
		const total = evaluation.value.number ?? null;
		const result: DiceRollResult = simpleRoll && simpleRoll.total === total ? simpleRoll : {
			expression: input.expression,
			total,
			value: evaluation.value,
			detail: evaluation.detail,
			rolls: [],
		};

		const event: ProducedEvent = {
			type: "dice:rolled",
			payload: {
				rollerType: isGm ? "gm" : "player",
				rollerId: ctx.actor.type === "player" ? ctx.actor.playerId : null,
				characterId: ctx.seat?.characterId ?? null,
				characterName: null,
				hidden,
				result: { ...result, comment: input.comment },
			},
			visibility: hidden ? { type: "gmOnly" } : { type: "public" },
		};

		return {
			events: withSealedDiceEvent([event], "dice:rolled", hidden),
			replyPayload: { rolled: true, total: result.total, value: result.value, hidden },
			finalizeAfterStaged: updateScope,
		};
	}
}

export class PerformCheckHandler implements CommandHandler {
	readonly type = "check:perform" as const;

	constructor(
		private readonly ruleRegistry: RuleRegistry,
		private readonly repoFactory: (tx: DbClient) => GameplayRepository,
	) {}

	async execute(
		ctx: CommandHandlerContext,
		payload: unknown,
	): Promise<CommandHandlerResult> {
		const parsed = PerformCheckCommand.safeParse(payload);
		if (!parsed.success) {
			throw validationFailed(parsed.error);
		}
		const input = parsed.data;

		const isGm = ctx.actor.type === "user" && ctx.actor.role === "gm";
		if (!isGm) {
			if (input.hidden) {
				throw new ForbiddenError("Only the GM can roll hidden checks");
			}
			if (ctx.seat?.characterId !== input.characterId) {
				throw new ForbiddenError(
					"Players can only check with their claimed character",
				);
			}
			assertPlayerCanRoll(ctx);
		}
		const hidden = isGm && input.hidden === true;

		const repo = this.repoFactory(ctx.tx);
		const loaded = await loadCharacterContext(ctx, repo, input.characterId, this.ruleRegistry);
		const { sessionCharacter, rule } = loaded;
		const runtime = buildRuleRuntime(ctx, repo, this.ruleRegistry, hidden);
		const { result, ...update } = await rule.resolveCheck(
			runtimeCharacter(loaded),
			input.skillKey,
			checkInput(input),
			runtime,
		);

		const events: ProducedEvent[] = withSealedDiceEvent(
			[
				{
					type: "check:resolved",
					payload: {
						ruleId: rule.id,
						requestId: null,
						characterId: input.characterId,
						characterName: sessionCharacter.name,
						skillKey: input.skillKey,
						hidden,
						result,
					},
					visibility: checkVisibilityScope(hidden, sessionCharacter.kind),
				},
			],
			"check:resolved",
			hidden,
		);

		events.push(...await stageRuleOutputs(ctx, repo, rule, runtime, update, hidden));
		events.push(...await persistRuleMutations(ctx, repo, rule, runtime, update.mutations, hidden));
		await persistRuleState(ctx, repo, rule, update.ruleState, events);

		return { events, ...automationTimeouts(ctx, update), replyPayload: { rolled: true, hidden } };
	}
}

async function stageCheckRequest(
	ctx: CommandHandlerContext,
	repo: GameplayRepository,
	request: { id: string; characterId: string; skillKey: string; hidden?: boolean; options?: unknown },
	gmOnly: boolean,
): Promise<ProducedEvent> {
	const { id, characterId, skillKey, options } = request;
	const hidden = request.hidden === true;
	const now = ctx.clock.nowEpochMs();
	await repo.insertCheckRequest({ id, characterId, skillKey, hidden: hidden ? 1 : 0, sessionId: ctx.sessionId,
		optionsJson: options === undefined ? null : JSON.stringify(options), status: "pending",
		resolvedCheckResultJson: null, createdAt: now });
	const dto: CheckRequestDto = { id, sessionId: ctx.sessionId, characterId, skillKey, hidden,
		...(options === undefined ? {} : { options }), status: "pending", createdAt: now };
	return { type: "check:requested", payload: { request: dto },
		visibility: gmOnly ? { type: "gmOnly" } : { type: "selectedPcIds", pcIds: [characterId] } };
}

export class CreateCheckRequestHandler implements CommandHandler {
	readonly type = "check:request" as const;

	constructor(
		private readonly ruleRegistry: RuleRegistry,
		private readonly repoFactory: (tx: DbClient) => GameplayRepository,
	) {}

	async execute(
		ctx: CommandHandlerContext,
		payload: unknown,
	): Promise<CommandHandlerResult> {
		if (ctx.actor.type !== "user" || ctx.actor.role !== "gm") {
			throw new ForbiddenError("Only the GM can create check requests");
		}
		const parsed = CreateCheckRequestCommand.safeParse(payload);
		if (!parsed.success) {
			throw validationFailed(parsed.error);
		}
		const input = parsed.data;
		const repo = this.repoFactory(ctx.tx);
		const loaded = await loadCharacterContext(
			ctx,
			repo,
			input.characterId,
			this.ruleRegistry,
		);
		const { sessionCharacter, rule } = loaded;

		if (sessionCharacter.kind !== "pc") {
			throw new AppError(
				"VALIDATION_FAILED",
				"Check requests can only target PC characters",
				400,
			);
		}
		const runtime = buildRuleRuntime(
			ctx,
			repo,
			this.ruleRegistry,
			input.hidden === true,
			true,
		);
		const options = await rule.validateCheckOptions(
			runtimeCharacter(loaded),
			input.skillKey,
			checkInput(input),
			runtime,
		);

		const requestId = ctx.idGenerator.nextId();
		return {
			events: [await stageCheckRequest(ctx, repo, { id: requestId, characterId: input.characterId,
				skillKey: input.skillKey, hidden: input.hidden === true, options }, false)],
			replyPayload: { requestId },
		};

	}
}

export class RespondCheckRequestHandler implements CommandHandler {
	readonly type = "check:respond" as const;

	constructor(
		private readonly ruleRegistry: RuleRegistry,
		private readonly repoFactory: (tx: DbClient) => GameplayRepository,
	) {}

	async execute(
		ctx: CommandHandlerContext,
		payload: unknown,
	): Promise<CommandHandlerResult> {
		const parsed = RespondCheckRequestCommand.safeParse(payload);
		if (!parsed.success) {
			throw validationFailed(parsed.error);
		}
		const repo = this.repoFactory(ctx.tx);

		const request = await repo.findCheckRequest(parsed.data.requestId);
		if (!request || request.sessionId !== ctx.sessionId) {
			throw new CheckRequestNotFoundError();
		}
		if (request.status !== "pending") {
			throw new CheckRequestAlreadyResolvedError();
		}

		const isGm = ctx.actor.type === "user" && ctx.actor.role === "gm";
		if (!isGm && ctx.seat?.characterId !== request.characterId) {
			throw new ForbiddenError(
				"Only the targeted player can respond to this request",
			);
		}

		const loaded = await loadCharacterContext(
			ctx,
			repo,
			request.characterId,
			this.ruleRegistry,
		);
		const { sessionCharacter, rule } = loaded;
		const hidden = request.hidden === 1;
		const runtime = buildRuleRuntime(
			ctx,
			repo,
			this.ruleRegistry,
			hidden,
			true,
		);
		const input: CheckInput = request.optionsJson
			? { options: JSON.parse(request.optionsJson) }
			: undefined;
		runtime.resolvingRequestId = request.id;
		const { result, ...update } = await rule.resolveCheck(
			runtimeCharacter(loaded),
			request.skillKey,
			input,
			runtime,
		);

		const resultJson = JSON.stringify(result);
		const casOk = await repo.resolveCheckRequestIfPending(
			request.id,
			resultJson,
		);
		if (!casOk) {
			throw new CheckRequestAlreadyResolvedError();
		}

		const events: ProducedEvent[] = withSealedDiceEvent(
			[
				{
					type: "check:resolved",
					payload: {
						ruleId: rule.id,
						requestId: request.id,
						characterId: request.characterId,
						characterName: sessionCharacter.name,
						skillKey: request.skillKey,
						hidden,
						result,
					},
					visibility: checkVisibilityScope(hidden, sessionCharacter.kind),
				},
			],
			"check:resolved",
			hidden,
		);

		events.push(...await stageRuleOutputs(ctx, repo, rule, runtime, update, hidden));
		events.push(...await persistRuleMutations(ctx, repo, rule, runtime, update.mutations, hidden));
		await persistRuleState(ctx, repo, rule, update.ruleState, events);

		return {
			events,
			...automationTimeouts(ctx, update),
			replyPayload: { requestId: request.id, rolled: true, hidden },
		};
	}
}

export class EditCharacterStateHandler implements CommandHandler {
	readonly type = "state:edit" as const;

	constructor(
		private readonly ruleRegistry: RuleRegistry,
		private readonly repoFactory: (tx: DbClient) => GameplayRepository,
	) {}

	async execute(
		ctx: CommandHandlerContext,
		payload: unknown,
	): Promise<CommandHandlerResult> {
		if (ctx.actor.type !== "user" || ctx.actor.role !== "gm") {
			throw new ForbiddenError("Only the GM can edit character state");
		}
		const parsed = EditCharacterStateCommand.safeParse(payload);
		if (!parsed.success) {
			throw validationFailed(parsed.error);
		}
		const input = parsed.data;

		const repo = this.repoFactory(ctx.tx);
		const { rule, state } = await loadCharacterContext(
			ctx,
			repo,
			input.characterId,
			this.ruleRegistry,
		);

		const mutated = rule.applyGmStateEdit(state, input.edit) as {
			state: unknown;
			hints: string[];
		};

		const runtime = buildRuleRuntime(ctx, repo, this.ruleRegistry);
		const events = await persistRuleMutations(ctx, repo, rule, runtime,
			[{ characterId: input.characterId, ...mutated }], false);

		return { events, replyPayload: { ok: true } };
	}
}

/**
 * 规则运行态变更事件。规则声明了视图投影（viewRuleState / viewTurnTracker）时按受众拆成
 * GM 完整版与玩家过滤版（隐藏的参战者等绝不下发），否则沿用单条公开事件。
 */
function ruleStateChangedEvents(
	rule: RuleSystem<unknown, unknown>,
	state: unknown,
): ProducedEvent[] {
	const gmViewer = { isGm: true, characterIds: [] as string[] };
	const playerViewer = { isGm: false, characterIds: [] as string[] };
	const turnTrackerFor = (viewer: typeof gmViewer) =>
		state === null ? null : (rule.viewTurnTracker?.(state, viewer) ?? null);
	if (!rule.viewRuleState && !rule.viewTurnTracker) {
		return [
			{
				type: "rule:state-changed",
				payload: { ruleId: rule.id, state } satisfies RuleStateChangedEvent,
				visibility: { type: "public" },
			},
		];
	}
	return [
		{
			type: "rule:state-changed",
			payload: {
				ruleId: rule.id,
				state,
				turnTracker: turnTrackerFor(gmViewer),
			} satisfies RuleStateChangedEvent,
			visibility: { type: "gmOnly" },
		},
		{
			type: "rule:state-changed",
			payload: {
				ruleId: rule.id,
				state:
					state === null
						? null
						: rule.viewRuleState
							? rule.viewRuleState(state, playerViewer)
							: state,
				turnTracker: turnTrackerFor(playerViewer),
			} satisfies RuleStateChangedEvent,
			visibility: { type: "playerOnly" },
		},
	];
}

/**
 * 规则动作入口：通用层核验席位/阶段并持久化，动作本身由团所属 RuleSystem 校验和执行。
 * allowWhenEnded 由具体动作经 `RuleSystem.ruleActionPolicy` 声明，故处理器自身放行结团后的
 * 命令并在 execute 内部按策略拒绝。
 */
async function persistRuleState(ctx: CommandHandlerContext, repo: GameplayRepository, rule: RuleSystem<unknown, unknown>, state: unknown, events: ProducedEvent[]) {
	if (state === undefined) return;
	await repo.updateSessionRuleState(ctx.sessionId, state === null ? null : JSON.stringify(state));
	events.push(...ruleStateChangedEvents(rule, state));
}

class RuleActionHandler implements CommandHandler {
	readonly type = "rule:action" as const;
	readonly allowWhenEnded = true;

	constructor(private readonly registry: RuleRegistry, private readonly repoFactory: (tx: DbClient) => GameplayRepository) {}

	async execute(ctx: CommandHandlerContext, payload: unknown): Promise<CommandHandlerResult> {
		const parsed = RuleActionCommand.safeParse(payload);
		if (!parsed.success) throw validationFailed(parsed.error);
		const rule = this.registry.get(ctx.session.ruleId);
		if (!rule.applyRuleAction) unsupportedRuleAction();
		const policy = rule.ruleActionPolicy?.(parsed.data) ?? {};
		if (!policy.allowWhenEnded && new SessionLifecycle(ctx.session).isEnded()) {
			throw new SessionStateInvalidError("Session has ended");
		}
		const repo = this.repoFactory(ctx.tx);
		const runtime = buildRuleRuntime(ctx, repo, this.registry);
		if (!runtime.isGm && (!parsed.data.characterId || ctx.seat?.role !== "pc" || ctx.seat.characterId !== parsed.data.characterId)) throw new ForbiddenError("Players can only act with their claimed character");
		const responding = parsed.data.action === AUTOMATION_RESPONSE_ACTION;
		if (!responding && !policy.ignorePhase) assertPlayerCanRoll(ctx);
		let update: RuleActionResult<unknown>;
		if (responding) {
			const input = AutomationWindowResponse.safeParse(parsed.data.input);
			if (!input.success) throw validationFailed(input.error);
			const pending = loadAutomationWindows(ctx);
			const window = pending.find((entry) => entry.id === input.data.id && entry.characterId === parsed.data.characterId);
			if (!window || !rule.resolveAutomationWindow) {
				if (ctx.connectionId === "automation") return {};
				throw new AppError("AUTOMATION_WINDOW_CLOSED", "The reaction window has closed", 409);
			}
			const expired = (runtime.now ?? 0) >= window.expiresAt;
			const accept = input.data.accept && !expired && ctx.connectionId !== "automation";
			update = await rule.resolveAutomationWindow(window, accept, runtime);
			await repo.updateAutomationWindows?.(ctx.sessionId, JSON.stringify(pending.filter(({ id }) => id !== window.id)));
			update.events = [...update.events ?? [], {
				kind: "rule", ruleKind: "automation-window-closed", characterId: window.characterId,
				payload: { id: window.id },
			}];
		} else update = await rule.applyRuleAction(parsed.data, runtime);
		const hidden = update.hidden === true;
		const events = await stageRuleOutputs(ctx, repo, rule, runtime, update, hidden);
		events.push(...(await persistRuleMutations(ctx, repo, rule, runtime, update.mutations, hidden)));
		await persistRuleState(ctx, repo, rule, update.ruleState, events);
		return { events, ...automationTimeouts(ctx, update), replyPayload: update.replyPayload ?? { ok: true } };
	}
}

function loadAutomationWindows(ctx: CommandHandlerContext) {
	return AutomationWindow.array().parse(JSON.parse(ctx.session.automationWindowsJson ?? "[]"));
}

function automationTimeouts(ctx: CommandHandlerContext, update: RuleActionResult<unknown>) {
	return update.automationWindows?.length ? {
		automationTimeouts: update.automationWindows.map(({ id, characterId, label, expiresAt }) => ({ id, characterId, label, expiresAt })),
		automationOwnerId: ctx.session.ownerId,
	} : {};
}

async function stageRuleOutputs(
	ctx: CommandHandlerContext,
	repo: GameplayRepository,
	rule: RuleSystem<unknown, unknown>,
	runtime: RuleRuntime<unknown, unknown>,
	update: RuleActionResult<unknown>,
	hidden: boolean,
) {
	const events: ProducedEvent[] = [];
	if (update.automationWindows?.length) {
		const windows = loadAutomationWindows(ctx);
		if (windows.length + update.automationWindows.length > 200)
			throw new AppError("AUTOMATION_LIMIT", "Too many pending reactions", 409);
		if (!repo.updateAutomationWindows) unsupportedRuleAction();
		await repo.updateAutomationWindows(ctx.sessionId, JSON.stringify([...windows, ...update.automationWindows]));
		for (const { id, label, characterId, expiresAt } of update.automationWindows) {
			const target = await runtime.findCharacter(characterId);
			events.push({
				type: "rule:event", payload: { ruleId: rule.id, kind: "automation-window", characterId,
					payload: { id, label, characterId, expiresAt } },
				visibility: target?.kind === "pc" && !hidden
					? { type: "selectedPcIds", pcIds: [characterId] } : { type: "gmOnly" },
			});
		}
	}
	for (const request of update.checkRequests ?? []) {
		const target = await runtime.findCharacter(request.characterId);
		if (!target) throw new CharacterNotFoundError();
		const options = await rule.validateCheckOptions(target, request.skillKey,
			request.options === undefined ? undefined : { options: request.options },
			{ ...runtime, requested: true });
		events.push(await stageCheckRequest(ctx, repo, { ...request, hidden: request.hidden || hidden, options }, target.kind === "npc"));
	}
	for (const emitted of update.events ?? []) {
		events.push(...(await buildRuleEvents(rule, runtime, emitted, hidden)));
	}
	return events;
}

/** 把规则描述的事件映射为带统一可见范围的 check:* / rule:event，暗骰追加封存提示 */
async function buildRuleEvents(
	rule: RuleSystem<unknown, unknown>,
	runtime: RuleRuntime<unknown, unknown>,
	emitted: RuleEmittedEvent,
	forceHidden = false,
): Promise<ProducedEvent[]> {
	const hidden = forceHidden || emitted.hidden === true;
	const character = emitted.characterId
		? await runtime.findCharacter(emitted.characterId)
		: null;
	const visibility = checkVisibilityScope(hidden, character?.kind ?? "pc");
	if (emitted.kind === "rule") {
		return [
			{
				type: "rule:event",
				payload: {
					ruleId: rule.id,
					kind: emitted.ruleKind,
					...(emitted.characterId ? { characterId: emitted.characterId } : {}),
					payload: emitted.payload,
				} satisfies RuleEvent,
				visibility,
			},
		];
	}
	if (emitted.amendsEventId !== undefined) {
		const amended: CheckAmendedEvent = {
			ruleId: rule.id,
			amendsEventId: emitted.amendsEventId,
			characterId: emitted.characterId,
			characterName: character?.name ?? null,
			skillKey: emitted.skillKey,
			hidden,
			result: emitted.result,
		};
		return [{ type: "check:amended", payload: amended, visibility }];
	}
	return withSealedDiceEvent(
		[
			{
				type: "check:resolved",
				payload: {
					ruleId: rule.id,
					requestId: null,
					characterId: emitted.characterId,
					characterName: character?.name ?? null,
					skillKey: emitted.skillKey,
					hidden,
					result: emitted.result,
				},
				visibility,
			},
		],
		"check:resolved",
		hidden,
	);
}

export function createGameplayCommandHandlers(
	ruleRegistry: RuleRegistry,
	repoFactory: (tx: DbClient) => GameplayRepository,
): CommandHandler[] {
	return [
		new RollDiceHandler(repoFactory),
		new PerformCheckHandler(ruleRegistry, repoFactory),
		new CreateCheckRequestHandler(ruleRegistry, repoFactory),
		new RespondCheckRequestHandler(ruleRegistry, repoFactory),
		new EditCharacterStateHandler(ruleRegistry, repoFactory),
		new RuleActionHandler(ruleRegistry, repoFactory),
	];
}
