import {
	coc7e,
	type RegionTriggerAction,
	type RuleActionCommand,
	type RuleMetadata,
	type TurnTrackerView,
} from "@cogm/shared";
import { AppError } from "@/platform/errors/app-error";
import { validationFailed } from "@/platform/errors/validation";
import type { RandomSource } from "@/platform/ports";
import type {
	CharacterCreationCapability,
	SkillGrowthCapability,
} from "@/rules/capabilities";
import { evaluateLossExpression, parseDiceExpression } from "@/rules/dice-engine";
import {
	type CharacterSheetPreview,
	type CheckInput,
	type PermanentFieldEditInput,
	RULE_API_VERSION,
	type RuleActionPolicy,
	type RuleActionResult,
	type RuleCheckResult,
	type RuleRuntime,
	RuleSystem,
	type RuntimeCharacter,
	type SessionStateContext,
	type StateMutationResult,
	unsupportedRuleAction,
} from "@/rules/rule-system";
import type {
	LuckCapability,
	LuckRecoveryResult,
	LuckSpendResult,
	SanCheckInput,
	SanityCheckCapability,
} from "./capabilities";
import {
	applyCoc7eChaseAction,
	chaseTurnView,
	projectChaseForViewer,
	reconcileChase,
} from "./chase";
import { applyCoc7eCombatAction, projectAttacksForViewer } from "./combat";
import {
	InvalidSanLossExpressionError,
	LuckSpendAlreadyUsedError,
	LuckSpendInsufficientError,
	LuckSpendInvalidPointsError,
	LuckSpendNotAllowedError,
	LuckSpendNotLatestError,
} from "./errors";
import {
	addCombatant,
	advanceTurn,
	encounterForPlayers,
	encounterTurnView,
	removeCombatants,
	setFirearmReady,
	setHidden,
	sortCombatants,
} from "./encounter";
import { parseCoc7eCharacterSheet } from "./excel-parser";
import { mergeCoc7eSheetPatch } from "./merge-patch";
import {
	applySanCheckToState,
	applySanityAction,
	nextSanityFlowId,
	sanityNow,
	viewSanityState,
} from "./sanity";
import { applySpellAction, viewSpellState } from "./spell-casting";

/** 解析 "成功损失/失败损失"（如 1/1d6）；每段须为整数或合法骰点表达式 */
function parseSanLossExpression(expression: string): {
	successLoss: string;
	failureLoss: string;
} {
	const parts = expression.split("/");
	if (parts.length !== 2 || !parts[0] || !parts[1]) {
		throw new InvalidSanLossExpressionError();
	}
	for (const part of parts) {
		if (!/^\d+$/.test(part.trim())) {
			try {
				parseDiceExpression(part);
			} catch {
				throw new InvalidSanLossExpressionError();
			}
		}
	}
	return { successLoss: parts[0].trim(), failureLoss: parts[1].trim() };
}

function forbidden(message: string): never {
	throw new AppError("FORBIDDEN", message, 403);
}

const COC7E_PERMANENT_FIELDS = [
	"str",
	"con",
	"siz",
	"dex",
	"app",
	"int",
	"pow",
	"edu",
	"luck",
] as const;

type SkillCheckInput = coc7e.Coc7eCheckOptions & {
	characterId: string;
	skillKey: string;
	targetValue: number;
};
type Character = RuntimeCharacter<
	coc7e.Coc7eCharacterSheet,
	coc7e.CharacterSessionState
>;
type Runtime = RuleRuntime<
	coc7e.Coc7eCharacterSheet,
	coc7e.CharacterSessionState
>;

export class Coc7eRuleSystem
	extends RuleSystem<coc7e.Coc7eCharacterSheet, coc7e.CharacterSessionState>
	implements
		SanityCheckCapability<coc7e.CharacterSessionState>,
		LuckCapability<coc7e.CharacterSessionState>,
		SkillGrowthCapability<coc7e.Coc7eCharacterSheet>,
		CharacterCreationCapability
{
	readonly senses = coc7e.senses;
	readonly id = "coc7e";
	readonly metadata: RuleMetadata = {
		id: "coc7e",
		name: "克苏鲁的呼唤 第 7 版",
		version: "2.0.0",
		apiVersion: RULE_API_VERSION,
		description:
			"Call of Cthulhu 7th Edition：完整人物卡、技能专攻、衍生数值、理智检定与成长标记。",
		permanentSheetFields: [...COC7E_PERMANENT_FIELDS],
		permanentFieldRange: { min: 1, max: 99 },
	};
	readonly characterSheetSchema = coc7e.Coc7eCharacterSheet;
	readonly sessionStateSchema = coc7e.CharacterSessionState;
	readonly contentEntrySchemas = coc7e.contentEntrySchemas;
	readonly contentTranslatablePaths = coc7e.contentTranslatablePaths;
	readonly measurement = coc7e.coc7eMeasurementPolicy;
	readonly publicStateFields = coc7e.CharacterPublicStateField.options;

	createEmptySheet(): coc7e.Coc7eCharacterSheet {
		return coc7e.createEmptyCoc7eSheet({
			str: 50,
			con: 50,
			siz: 50,
			dex: 50,
			app: 50,
			int: 50,
			pow: 50,
			edu: 50,
			luck: 50,
		});
	}

	projectPublicSheet(
		sheet: coc7e.Coc7eCharacterSheet,
	): coc7e.Coc7eCharacterSheet {
		return coc7e.projectPublicCoc7eSheet(sheet);
	}

	recalculateStateOnSync(
		state: coc7e.CharacterSessionState,
		newSheet: coc7e.Coc7eCharacterSheet,
	): coc7e.CharacterSessionState {
		return coc7e.recalculateCoc7eStateOnSync(state, newSheet);
	}

	projectSyncState({ hp, maxHp, mp, maxMp, san, maxSan }: coc7e.CharacterSessionState) {
		return { hp, maxHp, mp, maxMp, san, maxSan };
	}

	mergeSheetPatch(
		base: coc7e.Coc7eCharacterSheet,
		patch: unknown,
	): coc7e.Coc7eCharacterSheet {
		return mergeCoc7eSheetPatch(base, patch);
	}

	readPermanentFields(
		sheet: coc7e.Coc7eCharacterSheet,
	): Record<string, number> {
		const result: Record<string, number> = {};
		for (const field of COC7E_PERMANENT_FIELDS) {
			result[field] = sheet.attributes[field];
		}
		return result;
	}

	readPartnerCharacterIds(sheet: coc7e.Coc7eCharacterSheet): string[] {
		const profile = sheet.backgroundProfile;
		const ids = profile.partners
			.map((partner) => partner.characterId)
			.filter((id): id is string => Boolean(id));
		if (ids.length === 0 && profile.partnerCharacterId) {
			ids.push(profile.partnerCharacterId);
		}
		return ids;
	}

	applyPermanentFieldEdit(
		sheet: coc7e.Coc7eCharacterSheet,
		edit: PermanentFieldEditInput,
	): coc7e.Coc7eCharacterSheet {
		if (!(COC7E_PERMANENT_FIELDS as readonly string[]).includes(edit.field)) {
			throw new AppError(
				"PERMANENT_FIELD_NOT_EDITABLE",
				`${edit.field} is not a permanent field of coc7e`,
				400,
			);
		}
		return this.characterSheetSchema.parse({
			...sheet,
			attributes: {
				...sheet.attributes,
				[edit.field]: Math.min(99, Math.max(1, Math.trunc(edit.value))),
			},
		});
	}

	ruleActionPolicy(command: RuleActionCommand): RuleActionPolicy {
		switch (command.action) {
			// 幸运恢复：团进行中或团后均可由 GM 发起
			case "recover-luck":
				return { allowWhenEnded: true };
			// 花费幸运不受发言阶段限制（原 check:spend-luck 语义）
			case "spend-luck":
			case "san-int-check":
			case "attack-adjust-dice":
			case "attack-reveal":
			case "attack-defend":
			case "attack-spend-luck":
			case "attack-roll-damage":
			case "attack-reload":
				return { ignorePhase: true };
			default:
				return {};
		}
	}

	regionAction(action: Extract<RegionTriggerAction, { type: "ruleAction" | "damage" | "status" }>, characterId: string | undefined): RuleActionCommand | undefined {
		if (!characterId) return undefined;
		const command = action.type === "damage"
			? { action: "region-damage", characterId, input: { amount: Math.min(99, Math.floor(action.amount)) } }
			: action.type === "status"
				? { action: "region-status", characterId, input: { status: action.statusId, active: action.operation === "add" } }
				: action.actionId === "recover-luck" ? { action: "recover-luck", characterId } : undefined;
		const parsed = coc7e.Coc7eRuleAction.safeParse(command);
		return parsed.success ? parsed.data : undefined;
	}

	async applyRuleAction(
		command: RuleActionCommand,
		runtime: Runtime,
	): Promise<RuleActionResult<coc7e.CharacterSessionState>> {
		if (!coc7e.COC7E_ACTION_NAMES.includes(command.action))
			unsupportedRuleAction();
		const parsed = coc7e.Coc7eRuleAction.safeParse(command);
		if (!parsed.success) throw validationFailed(parsed.error);
		const action = parsed.data;
		switch (action.action) {
			case "san-check":
				return this.runSanCheck(action, runtime);
			case "san-int-check":
			case "san-start-bout":
			case "san-end-bout":
			case "san-resolve-mythos":
			case "san-reset-daily":
			case "san-clear-history":
			case "san-clear-insanity": {
				const character = await this.requireCharacter(runtime, action.characterId);
				return applySanityAction(action, character, runtime);
			}
			case "spell-cast":
			case "spell-resolve":
			case "spell-dismiss":
			case "spell-revert": {
				const character = await this.requireCharacter(runtime, action.characterId);
				return applySpellAction(action, character, runtime);
			}
			case "spend-luck":
				return this.runSpendLuck(action, runtime);
			case "recover-luck":
				return this.runRecoverLuck(action, runtime);
			case "region-damage":
			case "region-status": {
				if (!runtime.isGm) forbidden("Only the GM can apply region effects");
				const character = await this.requireCharacter(runtime, action.characterId);
				const edit = action.action === "region-damage" ? { hpDelta: -action.input.amount }
					: { [action.input.active ? "addStatuses" : "removeStatuses"]: [action.input.status] };
				return { mutations: [{ characterId: character.id, ...this.applyGmStateEdit(character.state, edit) }] };
			}
			case "attack-start":
			case "attack-adjust-dice":
			case "attack-reveal":
			case "attack-defend":
			case "attack-spend-luck":
			case "attack-roll-damage":
			case "attack-apply-damage":
			case "attack-reload":
				return applyCoc7eCombatAction(action, runtime, {
					requireCharacter: (rt, id) => this.requireCharacter(rt, id),
					applyGmStateEdit: (st, edit) => this.applyGmStateEdit(st, edit),
				});
			case "chase-init":
			case "chase-start":
			case "chase-move":
			case "chase-cautious":
			case "chase-hazard-check":
			case "chase-set-location":
			case "chase-update-participant":
			case "chase-next-round":
			case "chase-restart":
			case "chase-end":
				return applyCoc7eChaseAction(action, runtime, {
					requireCharacter: (rt, id) => this.requireCharacter(rt, id),
					applyGmStateEdit: (st, edit) => this.applyGmStateEdit(st, edit),
				});
			default:
				return this.applyEncounterAction(action, runtime);
		}
	}

	/** 读取参战者的 DEX 并构造遭遇成员 */
	private async buildCombatant(
		runtime: Runtime,
		characterId: string,
		options: { firearmReady?: boolean; hidden?: boolean },
	): Promise<coc7e.Coc7eCombatant> {
		const character = await this.requireCharacter(runtime, characterId);
		return {
			characterId,
			name: character.name,
			kind: character.kind,
			dex: character.sheet.attributes.dex,
			firearmReady: options.firearmReady === true,
			hidden: options.hidden === true,
		};
	}

	/** DEX 顺序遭遇管理：仅 GM；结果写入团规则运行态并由通用层广播 */
	private async applyEncounterAction(
		action: Extract<coc7e.Coc7eRuleAction, { action: `encounter-${string}` }>,
		runtime: Runtime,
	): Promise<RuleActionResult<coc7e.CharacterSessionState>> {
		if (!runtime.isGm) forbidden("Only the GM can manage an encounter");
		const {
			encounter: currentEncounter,
			attacks,
			chase,
			extras,
		} = coc7e.readCoc7eRuleState(runtime.ruleState);
		const wrap = (nextEncounter: coc7e.Coc7eEncounterState | null) => ({
			ruleState: coc7e.composeCoc7eRuleState(
				nextEncounter,
				attacks,
				extras,
				chase,
			),
		});
		if (action.action === "encounter-start") {
			const firearms = new Set(action.input.readiedFirearmIds ?? []);
			const hidden = new Set(action.input.hiddenCharacterIds ?? []);
			const combatants: coc7e.Coc7eCombatant[] = [];
			for (const characterId of new Set(action.input.characterIds)) {
				combatants.push(
					await this.buildCombatant(runtime, characterId, {
						firearmReady: firearms.has(characterId),
						hidden: hidden.has(characterId),
					}),
				);
			}
			return wrap({
				round: 1,
				turnIndex: 0,
				combatants: sortCombatants(combatants),
			});
		}
		if (action.action === "encounter-end") return wrap(null);
		if (!currentEncounter)
			throw new AppError("VALIDATION_FAILED", "There is no active encounter", 400);
		const encounter = currentEncounter;
		const present = (characterId: string) =>
			encounter.combatants.some((item) => item.characterId === characterId);
		const invalid = (message: string): never => {
			throw new AppError("VALIDATION_FAILED", message, 400);
		};
		switch (action.action) {
			case "encounter-next":
				return wrap(advanceTurn(encounter));
			case "encounter-add": {
				if (present(action.characterId))
					invalid("The character is already in the encounter");
				const combatant = await this.buildCombatant(
					runtime,
					action.characterId,
					action.input ?? {},
				);
				return wrap(addCombatant(encounter, combatant));
			}
			case "encounter-remove": {
				if (!present(action.characterId))
					invalid("The character is not in the encounter");
				return wrap(
					removeCombatants(
						encounter,
						({ characterId }) => characterId === action.characterId,
					),
				);
			}
			case "encounter-set-firearm": {
				if (!present(action.characterId))
					invalid("The character is not in the encounter");
				return wrap(
					setFirearmReady(
						encounter,
						action.characterId,
						action.input.ready,
					),
				);
			}
			case "encounter-hide": {
				if (!present(action.characterId))
					invalid("The character is not in the encounter");
				return wrap(
					setHidden(encounter, action.characterId, action.input.hidden),
				);
			}
			default:
				return unsupportedRuleAction();
		}
	}

	reconcileRuleState(
		state: unknown,
		isEnrolled: (characterId: string) => boolean,
	) {
		const { encounter, attacks, chase, extras } = coc7e.readCoc7eRuleState(state);
		if (
			!encounter &&
			attacks.length === 0 &&
			!chase &&
			Object.keys(extras).length === 0
		) {
			return null;
		}
		const reconciled = encounter
			? removeCombatants(
					encounter,
					({ characterId }) => !isEnrolled(characterId),
				)
			: null;
		const reconciledChase = reconcileChase(chase, isEnrolled);
		if (reconciled === encounter && reconciledChase === chase) return state;
		return coc7e.composeCoc7eRuleState(
			reconciled,
			attacks,
			extras,
			reconciledChase,
		);
	}

	/** 非 GM 看到去掉隐藏参战者、隐藏追逐者/秘密障碍与未揭示暗骰攻击卡的运行态；GM 看到完整状态 */
	viewRuleState(
		state: unknown,
		viewer: { isGm: boolean; characterIds: readonly string[] },
	) {
		const { encounter, attacks, chase, extras } = coc7e.readCoc7eRuleState(state);
		if (
			!encounter &&
			attacks.length === 0 &&
			!chase &&
			Object.keys(extras).length === 0
		) {
			return null;
		}
		const nextEncounter = encounter
			? viewer.isGm
				? encounter
				: encounterForPlayers(encounter)
			: null;
		const nextAttacks = projectAttacksForViewer(attacks, viewer.isGm);
		const nextChase = projectChaseForViewer(chase, viewer.isGm);
		return coc7e.composeCoc7eRuleState(
			nextEncounter,
			nextAttacks,
			extras,
			nextChase,
		);
	}

	viewTurnTracker(
		state: unknown,
		viewer: { isGm: boolean; characterIds: readonly string[] },
	): TurnTrackerView | null {
		const { encounter, chase } = coc7e.readCoc7eRuleState(state);
		if (encounter) return encounterTurnView(encounter, viewer.isGm);
		if (chase) return chaseTurnView(chase, viewer.isGm);
		return null;
	}

	/** GM 发起理智检定：立即判定、扣 SAN。暗骰时结果与随之的状态变更都只发 GM。 */
	private async runSanCheck(
		action: Extract<coc7e.Coc7eRuleAction, { action: "san-check" }>,
		runtime: Runtime,
	): Promise<RuleActionResult<coc7e.CharacterSessionState>> {
		if (!runtime.isGm) forbidden("Only the GM can perform SAN checks");
		const hidden = action.input.hidden === true;
		const character = await this.requireCharacter(runtime, action.characterId);
		const { result, mutations } = this.resolveSanCheck(
			character,
			action.input.sanLossExpression,
			runtime,
			{ reason: action.input.reason, hidden },
		);
		return {
			hidden,
			events: [
				{
					kind: "check",
					characterId: character.id,
					skillKey: "san",
					result,
					hidden,
				},
			],
			mutations,
			replyPayload: { rolled: true, hidden },
		};
	}

	/** 玩家花费自己的幸运，修正最近一次自己的检定结果。 */
	private async runSpendLuck(
		action: Extract<coc7e.Coc7eRuleAction, { action: "spend-luck" }>,
		runtime: Runtime,
	): Promise<RuleActionResult<coc7e.CharacterSessionState>> {
		if (runtime.isGm) forbidden("The GM cannot spend a player's luck");
		const { eventId, points } = action.input;
		const character = await this.requireCharacter(runtime, action.characterId);
		if (character.kind !== "pc") {
			throw new LuckSpendNotAllowedError(
				"Only player character checks can be amended",
			);
		}

		const entries = await runtime.recentCheckEvents(200);
		const latest = entries.find(
			(entry) =>
				entry.type === "check:resolved" &&
				entry.payload.characterId === action.characterId,
		);
		if (!latest || latest.eventId !== eventId) {
			throw new LuckSpendNotLatestError();
		}
		if (latest.payload.hidden === true) {
			throw new LuckSpendNotAllowedError(
				"Hidden checks cannot be amended by players",
			);
		}
		const alreadyAmended = entries.some(
			(entry) =>
				entry.type === "check:amended" &&
				entry.payload.amendsEventId === eventId,
		);
		if (alreadyAmended) {
			throw new LuckSpendAlreadyUsedError();
		}

		if (points > this.getLuckCurrent(character.state)) {
			throw new LuckSpendInsufficientError();
		}
		const mutated = this.spendLuckOnCheck(
			character.state,
			latest.payload.result,
			points,
		);
		const amended = mutated.result;
		if (amended.luckSpent !== points || typeof amended.luckAfter !== "number") {
			throw new LuckSpendInvalidPointsError();
		}
		return {
			events: [
				{
					kind: "check",
					characterId: character.id,
					skillKey:
						typeof latest.payload.skillKey === "string"
							? latest.payload.skillKey
							: "",
					result: mutated.result,
					amendsEventId: eventId,
					hidden: false,
				},
			],
			mutations: [
				{ characterId: character.id, state: mutated.state, hints: [] },
			],
			replyPayload: {
				ok: true,
				luckSpent: amended.luckSpent,
				luckAfter: amended.luckAfter,
			},
		};
	}

	/** GM 手动发起幸运恢复检定。 */
	private async runRecoverLuck(
		action: Extract<coc7e.Coc7eRuleAction, { action: "recover-luck" }>,
		runtime: Runtime,
	): Promise<RuleActionResult<coc7e.CharacterSessionState>> {
		if (!runtime.isGm) forbidden("Only the GM can recover luck");
		const character = await this.requireCharacter(runtime, action.characterId);
		if (character.kind !== "pc") {
			throw new AppError(
				"VALIDATION_FAILED",
				"Luck recovery only applies to player characters",
				400,
			);
		}
		const recovered = this.recoverLuck(character.state, runtime.random);
		return {
			events: [
				{
					kind: "rule",
					ruleKind: coc7e.LUCK_RECOVERED_EVENT_KIND,
					characterId: character.id,
					payload: {
						characterName: character.name,
						roll: recovered.roll,
						luckBefore: recovered.before,
						luckAfter: recovered.after,
						gain: recovered.gain,
					} satisfies coc7e.LuckRecoveredPayload,
				},
			],
			mutations: [
				{ characterId: character.id, state: recovered.state, hints: [] },
			],
			replyPayload: {
				ok: true,
				roll: recovered.roll,
				gain: recovered.gain,
				luckAfter: recovered.after,
			},
		};
	}

	private async requireCharacter(
		runtime: Runtime,
		characterId: string,
	): Promise<Character> {
		const character = await runtime.findCharacter(characterId);
		if (!character)
			throw new AppError("CHARACTER_NOT_FOUND", "Character not found", 404);
		return character;
	}

	applySkillGrowthBatch(
		sheet: coc7e.Coc7eCharacterSheet,
		gains: readonly { skillKey: string; delta: number }[],
	) {
		const applied: Array<{
			skillKey: string;
			oldValue: number;
			newValue: number;
		}> = [];
		for (const { skillKey, delta } of gains) {
			if (!coc7e.coc7eSkillGrowthAllowed(skillKey, 0)) continue;
			const before = this.getSkillTargetValue(sheet, skillKey) ?? 0;
			const value = Math.min(
				999,
				Math.max(0, before + Math.max(0, Math.trunc(delta))),
			);
			const canonicalKey =
				coc7e.canonicalizeCoc7eSkillKey(skillKey) ?? skillKey;
			sheet = this.characterSheetSchema.parse({
				...sheet,
				skills: { ...sheet.skills, [canonicalKey]: value },
			});
			const after = this.getSkillTargetValue(sheet, skillKey) ?? before;
			if (after !== before)
				applied.push({ skillKey, oldValue: before, newValue: after });
		}
		return { sheet, applied };
	}

	async parseCharacterSheet(
		input: ArrayBuffer,
		options?: import("@/rules/rule-system").CharacterSheetParseOptions,
	): Promise<CharacterSheetPreview<coc7e.Coc7eCharacterSheet>> {
		return parseCoc7eCharacterSheet(input, options);
	}

	initializeSessionState(
		sheet: coc7e.Coc7eCharacterSheet,
		context?: SessionStateContext,
	): coc7e.CharacterSessionState {
		const derived = coc7e.deriveCoc7eSheetStats(sheet);
		return {
			schemaVersion: 1,
			sessionId: context?.sessionId ?? "",
			characterId: context?.characterId ?? "",
			hp: derived.maxHp,
			maxHp: derived.maxHp,
			mp: derived.maxMp,
			maxMp: derived.maxMp,
			san: derived.initialSan,
			maxSan: derived.maxSan,
			luck: sheet.attributes.luck,
			statuses: [],
			tags: [],
			growthMarks: [],
			hiddenGrowthMarks: [],
			sanity: coc7e.createInitialCoc7eSanityTracker(derived.initialSan),
		};
	}

	private readCheckInput(
		character: Character,
		skillKey: string,
		input: CheckInput,
	): SkillCheckInput {
		const options = coc7e.Coc7eCheckOptions.safeParse(input?.options ?? {});
		if (!options.success) throw validationFailed(options.error);
		const targetValue = this.getSkillTargetValue(character.sheet, skillKey);
		if (targetValue === null)
			throw new AppError(
				"SKILL_NOT_FOUND",
				"Skill or attribute not found on character sheet",
				400,
			);
		return {
			...options.data,
			targetValue,
			characterId: character.id,
			skillKey,
		};
	}

	async validateCheckOptions(
		character: Character,
		skillKey: string,
		input: CheckInput,
	): Promise<coc7e.Coc7eCheckOptions | coc7e.Coc7eSanCheckOptions> {
		if (skillKey === "san") {
			const options = this.readSanCheckOptions(input);
			parseSanLossExpression(options.sanLossExpression);
			return options;
		}
		const { difficulty, bonusDice, penaltyDice } = this.readCheckInput(
			character,
			skillKey,
			input,
		);
		return { difficulty, bonusDice, penaltyDice };
	}

	private readSanCheckOptions(input: CheckInput): coc7e.Coc7eSanCheckOptions {
		const options = coc7e.Coc7eSanCheckOptions.safeParse(input?.options ?? {});
		if (!options.success) throw validationFailed(options.error);
		return options.data;
	}

	private resolveSanCheck(
		character: Character,
		expression: string,
		runtime: Runtime,
		extra?: { reason?: string; hidden?: boolean },
	) {
		const canApplyLoss = runtime.isGm || runtime.requested;
		if (!canApplyLoss && expression !== "0/0") {
			forbidden("Only the GM can set SAN loss");
		}
		const { successLoss, failureLoss } = parseSanLossExpression(expression);
		const baseResult = this.evaluateSanCheck(
			{
				characterId: character.id,
				sanCurrent: this.getSanCurrent(character.state),
				successLoss,
				failureLoss,
			},
			runtime.random,
		);
		if (!canApplyLoss) {
			return { result: baseResult, mutations: [] };
		}
		const applied = applySanCheckToState(character.state, baseResult, {
			reason: extra?.reason,
			hidden: extra?.hidden ?? runtime.hidden,
			id: nextSanityFlowId(runtime),
			now: sanityNow(runtime),
		});
		return {
			result: applied.result,
			mutations: [{ characterId: character.id, ...applied.mutation }],
		};
	}

	async resolveCheck(
		character: Character,
		skillKey: string,
		input: CheckInput,
		runtime: Runtime,
	): Promise<RuleCheckResult<coc7e.CharacterSessionState>> {
		if (skillKey === "san") {
			const sanOptions = this.readSanCheckOptions(input);
			return this.resolveSanCheck(
				character,
				sanOptions.sanLossExpression,
				runtime,
				{ reason: sanOptions.reason, hidden: runtime.hidden },
			);
		}
		const result = this.evaluateSkillCheck(
			this.readCheckInput(character, skillKey, input),
			runtime.random,
		);
		if (!result.growthEligible) return { result };
		const state = runtime.hidden
			? this.markSkillGrowthHidden(character.state, skillKey)
			: this.markSkillGrowth(character.state, skillKey);
		return {
			result,
			mutations: [{ characterId: character.id, state, hints: [] }],
		};
	}

	evaluateSkillCheck(
		input: SkillCheckInput,
		random: RandomSource,
	): coc7e.SkillCheckResult {
		const {
			characterId,
			skillKey,
			targetValue,
			difficulty,
			bonusDice,
			penaltyDice,
		} = input;
		const unitsDigit = random.randomInt(0, 9);
		const netBonus = Math.max(0, bonusDice - penaltyDice);
		const netPenalty = Math.max(0, penaltyDice - bonusDice);
		const numTensDice = Math.max(netBonus, netPenalty) + 1;
		const tensCandidates: number[] = [];
		for (let i = 0; i < numTensDice; i++) {
			tensCandidates.push(random.randomInt(0, 9));
		}

		const rollValues = tensCandidates.map((tensDigit) => {
			if (tensDigit === 0 && unitsDigit === 0) {
				return 100;
			}
			return tensDigit * 10 + unitsDigit;
		});

		let selectedValue = rollValues[0] ?? 100;
		if (netBonus > 0) {
			selectedValue = Math.min(...rollValues);
		} else if (netPenalty > 0) {
			selectedValue = Math.max(...rollValues);
		}

		const outcome = coc7e.coc7eSkillOutcome(targetValue, selectedValue);
		const success = coc7e.coc7eSkillCheckSuccess(outcome, difficulty);

		return {
			characterId,
			skillKey,
			targetValue,
			difficulty,
			bonusDice,
			penaltyDice,
			tensCandidates,
			roll: selectedValue,
			outcome,
			success,
			growthEligible:
				coc7e.coc7eSkillGrowthAllowed(skillKey, bonusDice) &&
				(outcome === "critical" ||
					outcome === "extreme_success" ||
					outcome === "hard_success" ||
					outcome === "regular_success"),
		};
	}

	evaluateSanCheck(
		input: SanCheckInput,
		random: RandomSource,
	): coc7e.SanCheckResult {
		const { characterId, sanCurrent, successLoss, failureLoss } = input;
		const roll = random.randomInt(1, 100);
		const success = roll <= sanCurrent;
		const lossExpression = success ? successLoss : failureLoss;
		const loss = Math.max(0, evaluateLossExpression(lossExpression, random));
		const sanAfter = Math.max(0, sanCurrent - loss);

		return {
			characterId,
			sanBefore: sanCurrent,
			roll,
			success,
			lossExpression,
			loss,
			sanAfter,
		};
	}

	getSkillTargetValue(
		sheet: coc7e.Coc7eCharacterSheet,
		skillKey: string,
	): number | null {
		return coc7e.coc7eSkillTargetValue(sheet, skillKey);
	}

	getSanCurrent(state: coc7e.CharacterSessionState): number {
		return state.san;
	}

	applyGmStateEdit(
		state: coc7e.CharacterSessionState,
		edit: Record<string, unknown>,
	): StateMutationResult<coc7e.CharacterSessionState> {
		const next: coc7e.CharacterSessionState = {
			...state,
			statuses: [...state.statuses],
			tags: [...state.tags],
			growthMarks: [...state.growthMarks],
			hiddenGrowthMarks: [...state.hiddenGrowthMarks],
		};
		const hints: string[] = [];

		const parsedEdit = coc7e.Coc7eStateEditInput.safeParse(edit);
		if (!parsedEdit.success) {
			const overRange = parsedEdit.error.issues.find(
				(issue) => issue.code === "too_big",
			);
			if (!overRange) throw validationFailed(parsedEdit.error);
			const field = overRange.path.join(".") || "value";
			throw new AppError(
				"STATE_EDIT_OUT_OF_RANGE",
				`${field} must stay within the CoC 7e range (0-99)`,
				400,
				{ field },
			);
		}
		const editInput = parsedEdit.data;

		const readInt = (key: keyof typeof editInput): number | undefined => {
			const value = editInput[key];
			return typeof value === "number" && Number.isInteger(value)
				? value
				: undefined;
		};
		const readStringArray = (key: keyof typeof editInput): string[] => {
			const value = editInput[key];
			return Array.isArray(value)
				? value.filter((v): v is string => typeof v === "string")
				: [];
		};

		const maxHp = readInt("maxHp") ?? next.maxHp;
		const maxMp = readInt("maxMp") ?? next.maxMp;
		const maxSan = readInt("maxSan") ?? next.maxSan;
		next.maxHp = Math.min(99, Math.max(1, maxHp));
		next.maxMp = Math.min(99, Math.max(0, maxMp));
		next.maxSan = Math.min(99, Math.max(0, maxSan));

		const hpDelta = readInt("hpDelta") ?? 0;
		const mpDelta = readInt("mpDelta") ?? 0;
		const sanDelta = readInt("sanDelta") ?? 0;
		const luckDelta = readInt("luckDelta") ?? 0;

		const hpBefore = next.hp;
		const sanBefore = next.san;

		next.hp = this.clamp(readInt("hp") ?? next.hp + hpDelta, 0, next.maxHp);
		next.mp = this.clamp(readInt("mp") ?? next.mp + mpDelta, 0, next.maxMp);
		next.san = this.clamp(
			readInt("san") ?? next.san + sanDelta,
			0,
			next.maxSan,
		);
		next.luck = this.clamp(
			readInt("luck") ?? next.luck + luckDelta,
			0,
			99,
		);

		const hpLoss = hpBefore - next.hp;
		if (hpLoss > 0 && hpLoss * 2 >= next.maxHp) {
			hints.push(`单次伤害 ${hpLoss} 达到 HP 上限一半，考虑标记「重伤」`);
		}
		if (next.hp === 0 && hpBefore > 0) {
			hints.push("HP 归零，考虑标记「濒死」或「死亡」");
		}
		const sanLoss = sanBefore - next.san;
		if (sanLoss >= 5) {
			hints.push(`单次 SAN 损失 ${sanLoss} ≥ 5，考虑标记「临时疯狂」`);
		}

		for (const status of readStringArray("addStatuses")) {
			const parsed = coc7e.CharacterStatusFlag.safeParse(status);
			if (parsed.success && !next.statuses.includes(parsed.data)) {
				next.statuses.push(parsed.data);
			}
		}
		const removeStatuses = new Set(readStringArray("removeStatuses"));
		if (removeStatuses.size > 0) {
			next.statuses = next.statuses.filter((s) => !removeStatuses.has(s));
		}

		for (const tag of readStringArray("addTags")) {
			if (tag.trim() !== "" && !next.tags.includes(tag)) {
				next.tags.push(tag);
			}
		}
		const removeTags = new Set(readStringArray("removeTags"));
		if (removeTags.size > 0) {
			next.tags = next.tags.filter((t) => !removeTags.has(t));
		}

		const validated = this.sessionStateSchema.parse(next);
		return { state: validated, hints };
	}

	getLuckCurrent(state: coc7e.CharacterSessionState): number {
		return state.luck;
	}

	spendLuckOnCheck(
		state: coc7e.CharacterSessionState,
		checkResult: unknown,
		points: number,
	): LuckSpendResult<coc7e.CharacterSessionState> {
		const parsed = coc7e.SkillCheckResult.safeParse(checkResult);
		if (!parsed.success) {
			throw new AppError(
				"LUCK_SPEND_NOT_ALLOWED",
				"Only skill or attribute check results can be amended with luck",
				400,
			);
		}
		const result = parsed.data;
		if (
			result.skillKey === "luck" ||
			result.skillKey === "san" ||
			result.outcome === "fumble" ||
			result.pushed === true
		) {
			throw new AppError(
				"LUCK_SPEND_NOT_ALLOWED",
				"This check cannot be amended with luck",
				400,
			);
		}
		if (result.luckSpent !== undefined) {
			throw new AppError(
				"LUCK_SPEND_ALREADY_USED",
				"Luck has already been spent on this check",
				409,
			);
		}
		if (!Number.isInteger(points) || points < 1) {
			throw new AppError(
				"LUCK_SPEND_INVALID_POINTS",
				"Luck points must be a positive integer",
				400,
			);
		}
		if (points > state.luck) {
			throw new AppError(
				"LUCK_SPEND_INSUFFICIENT",
				"Not enough current luck",
				400,
				{ luckCurrent: state.luck, points },
			);
		}
		const amended = coc7e.applyLuckSpend(result, points, state.luck);
		if (!amended) {
			throw new AppError(
				"LUCK_SPEND_INVALID_POINTS",
				"Luck points do not match an available improvement tier",
				400,
			);
		}
		const next: coc7e.CharacterSessionState = {
			...state,
			luck: state.luck - points,
			growthMarks: state.growthMarks.filter(
				(skillKey) => skillKey !== result.skillKey,
			),
			hiddenGrowthMarks: state.hiddenGrowthMarks.filter(
				(skillKey) => skillKey !== result.skillKey,
			),
		};
		return {
			state: this.sessionStateSchema.parse(next),
			result: amended,
		};
	}

	parseCreationOptions(input: unknown): coc7e.Coc7eCreationOptions {
		const parsed = coc7e.Coc7eCreationOptions.safeParse(input);
		if (!parsed.success) {
			throw validationFailed(parsed.error);
		}
		return parsed.data;
	}

	rollCreation(
		options: unknown,
		random: RandomSource,
	): coc7e.Coc7eCreationRollResult {
		return coc7e.rollCoc7eCreation(
			this.parseCreationOptions(options),
			(sides) => random.randomInt(1, sides),
		);
	}

	creationChoiceCount(result: unknown): number {
		return coc7e.coc7eCreationChoiceCount(
			coc7e.Coc7eCreationRollResult.parse(result),
		);
	}

	recoverLuck(
		state: coc7e.CharacterSessionState,
		random: RandomSource,
	): LuckRecoveryResult<coc7e.CharacterSessionState> {
		const before = state.luck;
		const roll = random.randomInt(1, 100);
		const rolledGain = roll > before ? random.randomInt(1, 10) : 0;
		const after = Math.min(99, before + rolledGain);
		return {
			state: this.sessionStateSchema.parse({ ...state, luck: after }),
			roll,
			before,
			after,
			gain: after - before,
		};
	}

	applySanLoss(
		state: coc7e.CharacterSessionState,
		loss: number,
	): StateMutationResult<coc7e.CharacterSessionState> {
		const hints: string[] = [];
		const appliedLoss = Math.max(0, loss);
		const nextSan = Math.max(0, state.san - appliedLoss);
		const next: coc7e.CharacterSessionState = {
			...state,
			san: nextSan,
			...(state.sanity
				? {
						sanity: {
							...state.sanity,
							dailyLoss: Math.min(99, state.sanity.dailyLoss + appliedLoss),
						},
					}
				: {}),
		};
		if (appliedLoss >= 5) {
			hints.push(`单次 SAN 损失 ${appliedLoss} ≥ 5，考虑标记「临时疯狂」`);
		}
		const validated = this.sessionStateSchema.parse(next);
		return { state: validated, hints };
	}

	markSkillGrowth(
		state: coc7e.CharacterSessionState,
		skillKey: string,
	): coc7e.CharacterSessionState {
		if (
			!coc7e.coc7eSkillGrowthAllowed(skillKey, 0) ||
			state.growthMarks.includes(skillKey)
		) {
			return state;
		}
		return this.sessionStateSchema.parse({
			...state,
			growthMarks: [...state.growthMarks, skillKey],
		});
	}

	markSkillGrowthHidden(
		state: coc7e.CharacterSessionState,
		skillKey: string,
	): coc7e.CharacterSessionState {
		if (
			!coc7e.coc7eSkillGrowthAllowed(skillKey, 0) ||
			state.hiddenGrowthMarks.includes(skillKey)
		) {
			return state;
		}
		return this.sessionStateSchema.parse({
			...state,
			hiddenGrowthMarks: [...state.hiddenGrowthMarks, skillKey],
		});
	}

	projectPublicSessionState(
		state: coc7e.CharacterSessionState,
		fields: readonly string[],
	): unknown {
		const selected = [...new Set(fields)];
		if (selected.length === 0) {
			return null;
		}
		const invalid = selected.find(
			(field) =>
				!(
					coc7e.CharacterPublicStateField.options as readonly string[]
				).includes(field),
		);
		if (invalid !== undefined) {
			throw new AppError(
				"VALIDATION_FAILED",
				`${invalid} is not a public state field of coc7e`,
				400,
			);
		}
		const projected: Record<string, unknown> = {};
		if (selected.includes("hp")) {
			projected.hp = state.hp;
			projected.maxHp = state.maxHp;
		}
		if (selected.includes("mp")) {
			projected.mp = state.mp;
			projected.maxMp = state.maxMp;
		}
		if (selected.includes("san")) {
			projected.san = state.san;
			projected.maxSan = state.maxSan;
		}
		if (selected.includes("statuses")) {
			projected.statuses = state.statuses;
		}
		return coc7e.CharacterPublicSessionState.parse(projected);
	}

	viewSessionState(
		state: coc7e.CharacterSessionState,
		viewer: { hidden: boolean },
	): coc7e.CharacterSessionState {
		const projected = viewSpellState(viewSanityState(state, viewer), viewer);
		if (viewer.hidden) {
			return projected;
		}
		return {
			...projected,
			hiddenGrowthMarks: [],
		};
	}

	private clamp(value: number, min: number, max: number): number {
		return Math.min(max, Math.max(min, value));
	}
}
