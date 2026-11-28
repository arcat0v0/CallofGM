import { resolveArmorWindow } from "./automated-damage";
import {
	daggerheart,
	type RegionTriggerAction,
	type RuleActionCommand,
	type TurnTrackerView,
} from "@cogm/shared";
import { AppError } from "@/platform/errors/app-error";
import { validationFailed } from "@/platform/errors/validation";
import {
	RULE_API_VERSION,
	type RuleActionResult,
	RuleSystem,
	type PermanentFieldEditInput,
	type CheckInput,
} from "../rule-system";
import { type Character, type Runtime } from "./roll";
import {
	applyRollAction,
	prepareCheck,
	resolveDaggerheartCheck,
} from "./roll-actions";
import { applyResourceAction, isResourceAction } from "./resource-actions";
import { viewConditions } from "./resources";
import {
	applyActivity,
	effectiveCharacter,
	isActivityAction,
	spendModifierUse,
} from "./activities";
import {
	applyGmAction,
	countdownRollFromAction,
	isGmAction,
	withCountdowns,
} from "./gm-tools";
import {
	applySpotlightAction,
	finishSpotlight,
	isSpotlightAction,
	reserveCheck,
	reserveRuleAction,
} from "./spotlight";

type Sheet = daggerheart.CharacterSheet;
type State = daggerheart.SessionState;
type Viewer = { isGm: boolean };

const publicFields = {
	hpMarked: ["hpMarked", "hpSlots"],
	stressMarked: ["stressMarked", "stressSlots"],
	hope: ["hope", "maxHope"],
	armorSlotsUsed: ["armorSlotsUsed", "armorSlots"],
	conditions: ["conditions", "temporaryTags", "customConditions"],
	deathStatus: ["deathStatus"],
} as const;

function clampMarkers(state: State): State {
	return {
		...state,
		hpMarked: Math.min(state.hpMarked, state.hpSlots),
		stressMarked: Math.min(state.stressMarked, state.stressSlots),
		hope: Math.min(state.hope, state.maxHope),
		armorSlotsUsed: Math.min(state.armorSlotsUsed, state.armorSlots),
	};
}

type Spotlight = NonNullable<daggerheart.RuleState["spotlight"]>;

function filterSpotlight(
	spotlight: Spotlight | null,
	includes: (combatant: Spotlight["combatants"][number]) => boolean,
) {
	if (!spotlight) return null;
	const combatants = spotlight.combatants.filter(includes);
	const ids = new Set(combatants.map(({ id }) => id));
	return {
		...spotlight,
		combatants,
		actingIds: spotlight.actingIds.filter((id) => ids.has(id)),
	};
}

import { validateCharacterAdvancement } from "./character-advancement";
import { validateGuidedCreation, type FindCatalogEntry } from "./character-creation";

export class DaggerheartRuleSystem extends RuleSystem<Sheet, State> {
	readonly senses = daggerheart.senses;
	readonly id = daggerheart.metadata.id;
	readonly resolveAutomationWindow = resolveArmorWindow;
	readonly metadata = { ...daggerheart.metadata, automationLevels: daggerheart.automationLevels, apiVersion: RULE_API_VERSION };
	readonly characterSheetSchema = daggerheart.CharacterSheet;
	readonly sessionStateSchema = daggerheart.SessionState;
	readonly contentEntrySchemas = daggerheart.contentEntrySchemas;
	readonly measurement = daggerheart.daggerheartMeasurementPolicy;
	readonly publicStateFields = Object.keys(publicFields);

	constructor(private readonly findCatalogEntry: FindCatalogEntry = async () => null) {
		super();
	}

	validateNewCharacter(sheet: Sheet) {
		return validateGuidedCreation(sheet, this.findCatalogEntry);
	}

	validateCharacterUpdate(previous: Sheet, submitted: Sheet) {
		return validateCharacterAdvancement(previous, submitted, this.findCatalogEntry);
	}

	async validateCheckOptions(
		character: Character,
		skillKey: string,
		input: CheckInput,
		runtime: Runtime,
	) {
		await prepareCheck(character, skillKey, input, runtime);
		return input?.options ?? {};
	}

	async resolveCheck(
		character: Character,
		skillKey: string,
		input: CheckInput,
		runtime: Runtime,
	) {
		const reserved = reserveCheck(runtime, character, skillKey);
		const context = reserved ? { ...runtime, ruleState: reserved } : runtime;
		const resolved = await resolveDaggerheartCheck(
			effectiveCharacter(character, context),
			skillKey,
			input,
			context,
		);
		if (resolved.mutations[0])
			resolved.mutations[0].state = spendModifierUse(
				resolved.mutations[0].state,
				context,
			);
		return finishSpotlight(
			withCountdowns(
				resolved,
				character.kind === "pc" ? resolved.result : null,
				context,
			),
			runtime,
			reserved,
		);
	}

	regionAction(action: Extract<RegionTriggerAction, { type: "ruleAction" | "damage" | "status" }>, characterId: string | undefined): RuleActionCommand | undefined {
		if (!characterId) return undefined;
		const parsed = daggerheart.ResourceAction.safeParse(action.type === "damage"
			? { action: "apply-damage", input: { amount: Math.floor(action.amount), type: action.damageType ?? "physical" } }
			: action.type === "status"
				? { action: "condition", input: { kind: "standard", condition: action.statusId, active: action.operation === "add" } }
				: action.actionId === "mark-stress" ? { action: "mark-stress", input: { amount: 1 } } : undefined);
		return parsed.success ? { ...parsed.data, characterId } : undefined;
	}

	async applyRuleAction(
		command: RuleActionCommand,
		runtime: Runtime,
	): Promise<RuleActionResult<State>> {
		if (isActivityAction(command.action))
			return applyActivity(command, runtime);
		if (isSpotlightAction(command.action))
			return applySpotlightAction(command, runtime);
		if (isGmAction(command.action)) return applyGmAction(command, runtime);
		if (isResourceAction(command.action))
			return applyResourceAction(command, runtime);
		const reserved = await reserveRuleAction(runtime, command);
		const context = reserved ? { ...runtime, ruleState: reserved } : runtime;
		const resolved = await applyRollAction(command, context);
		return finishSpotlight(
			withCountdowns(
				resolved,
				await countdownRollFromAction(resolved, context),
				context,
			),
			runtime,
			reserved,
		);
	}

	ruleActionPolicy(command: RuleActionCommand) {
		return {
			ignorePhase: ["rest-plan", "death-move", "risk-recovery"].includes(
				command.action,
			),
		};
	}

	createEmptySheet() {
		return daggerheart.createBlankSheet();
	}

	initializeSessionState(sheet: Sheet): State {
		const custom =
			sheet.adversary && "custom" in sheet.adversary
				? sheet.adversary.custom.data
				: null;
		return clampMarkers(
			this.sessionStateSchema.parse({
				hpSlots: custom?.hp ?? sheet.hpSlots,
				stressSlots: custom?.stress ?? sheet.stressSlots,
				maxHope: sheet.maxHope,
				armorSlots: sheet.armorSlots,
				hpMarked: 0,
				stressMarked: 0,
				hope: sheet.startingHope,
				armorSlotsUsed: 0,
				conditions: [],
				temporaryTags: [],
				customConditions: [],
				domainCardStatus: Object.fromEntries(
					(["loadout", "vault"] as const).flatMap((location) =>
						sheet.domainCards[location].map((card) => [
							daggerheart.domainCardKey(card),
							{ location, cooldown: null },
						]),
					),
				),
			}),
		);
	}

	recalculateStateOnSync(state: State, sheet: Sheet): State {
		const custom =
			sheet.adversary && "custom" in sheet.adversary
				? sheet.adversary.custom.data
				: null;
		return clampMarkers({
			...state,
			hpSlots: custom?.hp ?? (sheet.adversary ? state.hpSlots : sheet.hpSlots),
			stressSlots:
				custom?.stress ??
				(sheet.adversary ? state.stressSlots : sheet.stressSlots),
			maxHope: Math.max(
				0,
				sheet.maxHope - state.deathMoves.filter((move) => move.scar).length,
			),
			armorSlots: sheet.armorSlots,
		});
	}

	projectSyncState(state: State) {
		const {
			hpMarked,
			hpSlots,
			stressMarked,
			stressSlots,
			hope,
			maxHope,
			armorSlotsUsed,
			armorSlots,
		} = state;
		return {
			hpMarked,
			hpSlots,
			stressMarked,
			stressSlots,
			hope,
			maxHope,
			armorSlotsUsed,
			armorSlots,
		};
	}

	projectPublicSheet(sheet: Sheet) {
		return { ...sheet, background: "", connections: [] };
	}

	mergeSheetPatch(base: Sheet, patch: unknown) {
		const update = patch as Partial<Sheet> | null;
		return this.characterSheetSchema.parse({
			...base,
			...update,
			traits: { ...base.traits, ...update?.traits },
		});
	}

	projectPublicSessionState(state: State, fields: readonly string[]) {
		if (fields.length === 0) return null;
		const view = this.viewSessionState(state);
		return Object.fromEntries(
			Object.entries(publicFields).flatMap(([field, keys]) =>
				fields.includes(field) ? keys.map((key) => [key, view[key]]) : [],
			),
		);
	}

	applyGmStateEdit(state: State, edit: Record<string, unknown>) {
		const parsed = daggerheart.StateEditInput.safeParse(edit);
		if (!parsed.success) throw validationFailed(parsed.error);
		return { state: clampMarkers({ ...state, ...parsed.data }), hints: [] };
	}

	viewSessionState(state: State): State {
		return { ...state, conditions: viewConditions(state) };
	}

	readPermanentFields(sheet: Sheet) {
		return Object.fromEntries(
			daggerheart.TRAITS.map((trait) => [
				`traits.${trait}`,
				sheet.traits[trait],
			]),
		);
	}

	applyPermanentFieldEdit(sheet: Sheet, edit: PermanentFieldEditInput) {
		const trait = daggerheart.TRAITS.find(
			(key) => `traits.${key}` === edit.field,
		);
		if (!trait)
			throw new AppError("VALIDATION_FAILED", "Unknown Daggerheart trait", 400);
		const updated = this.characterSheetSchema.safeParse({
			...sheet,
			traits: { ...sheet.traits, [trait]: edit.value },
		});
		if (!updated.success) throw validationFailed(updated.error);
		return updated.data;
	}

	viewRuleState(state: unknown, viewer: Viewer) {
		const parsed = daggerheart.RuleState.safeParse(state ?? {});
		if (!parsed.success) return null;
		if (viewer.isGm) return parsed.data;
		const { fear, countdowns, spotlight, actionTokens } = parsed.data;
		const publicSpotlight = filterSpotlight(spotlight, ({ hidden }) => !hidden);
		const hiddenCharacterIds = new Set(
			spotlight?.combatants
				.filter(({ hidden }) => hidden)
				.map(({ characterId }) => characterId),
		);
		return {
			...(fear.visibility === "public" ? { fear } : {}),
			spotlightPass: parsed.data.spotlightPass,
			massiveDamage: parsed.data.massiveDamage,
			shortRests: parsed.data.shortRests,
			pendingTagTeams: parsed.data.pendingTagTeams,
			countdowns: countdowns.filter(
				({ visibility }) => visibility === "public",
			),
			spotlight: publicSpotlight,
			actionTokens: {
				enabled: actionTokens.enabled,
				perRound: actionTokens.perRound,
				remaining: Object.fromEntries(
					Object.entries(actionTokens.remaining).filter(
						([id]) => !hiddenCharacterIds.has(id),
					),
				),
			},
		};
	}

	viewTurnTracker(state: unknown, viewer: Viewer): TurnTrackerView | null {
		const parsed = daggerheart.RuleState.safeParse(state);
		if (!parsed.success || !parsed.data.spotlight) return null;
		const { spotlight } = parsed.data;
		const visible = filterSpotlight(
			spotlight,
			({ hidden }) => viewer.isGm || !hidden,
		);
		return {
			mode: "spotlight",
			round: spotlight.round,
			active: true,
			combatants: (visible?.combatants ?? []).map((combatant) => ({
				...combatant,
				acting: spotlight.actingIds.includes(combatant.id),
				order: null,
				badges: [],
			})),
		};
	}

	reconcileRuleState(state: unknown, isEnrolled: (id: string) => boolean) {
		const parsed = daggerheart.RuleState.safeParse(state);
		if (!parsed.success) return state;
		const { spotlight, actionTokens } = parsed.data;
		return {
			...parsed.data,
			restPlans: Object.fromEntries(
				Object.entries(parsed.data.restPlans).filter(([id]) => isEnrolled(id)),
			),
			pendingTagTeams: Object.fromEntries(
				Object.entries(parsed.data.pendingTagTeams).filter(
					([id, pending]) => isEnrolled(id) && isEnrolled(pending.partnerId),
				),
			),
			spotlight: filterSpotlight(
				spotlight,
				({ characterId }) => characterId === null || isEnrolled(characterId),
			),
			actionTokens: {
				...actionTokens,
				remaining: Object.fromEntries(
					Object.entries(actionTokens.remaining).filter(([id]) =>
						isEnrolled(id),
					),
				),
			},
		};
	}
}
