import { daggerheart, type TurnTrackerView } from "@cogm/shared";
import { AppError } from "@/platform/errors/app-error";
import { validationFailed } from "@/platform/errors/validation";
import {
	RULE_API_VERSION,
	RuleSystem,
	type PermanentFieldEditInput,
	unsupportedRuleAction,
} from "../rule-system";

type Sheet = daggerheart.CharacterSheet;
type State = daggerheart.SessionState;
type Viewer = { isGm: boolean };

const publicFields = {
	hpMarked: ["hpMarked", "hpSlots"],
	stressMarked: ["stressMarked", "stressSlots"],
	hope: ["hope", "maxHope"],
	armorSlotsUsed: ["armorSlotsUsed", "armorSlots"],
	conditions: ["conditions", "temporaryTags", "customConditions"],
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

export class DaggerheartRuleSystem extends RuleSystem<Sheet, State> {
	readonly id = daggerheart.metadata.id;
	readonly metadata = { ...daggerheart.metadata, apiVersion: RULE_API_VERSION };
	readonly characterSheetSchema = daggerheart.CharacterSheet;
	readonly sessionStateSchema = daggerheart.SessionState;
	readonly contentEntrySchemas = daggerheart.contentEntrySchemas;
	readonly measurement = daggerheart.daggerheartMeasurementPolicy;
	readonly publicStateFields = Object.keys(publicFields);

	// Duality rolls will be handled by these hooks when their options and results are introduced.
	async validateCheckOptions(): Promise<never> {
		return unsupportedRuleAction();
	}

	async resolveCheck(): Promise<never> {
		return unsupportedRuleAction();
	}

	createEmptySheet() {
		return daggerheart.createBlankSheet();
	}

	initializeSessionState(sheet: Sheet): State {
		return clampMarkers(
			this.sessionStateSchema.parse({
				hpSlots: sheet.hpSlots,
				stressSlots: sheet.stressSlots,
				maxHope: sheet.maxHope,
				armorSlots: sheet.armorSlots,
				hpMarked: 0,
				stressMarked: 0,
				hope: sheet.startingHope,
				armorSlotsUsed: 0,
				conditions: [],
				temporaryTags: [],
				customConditions: [],
			}),
		);
	}

	recalculateStateOnSync(state: State, sheet: Sheet): State {
		return clampMarkers({
			...state,
			hpSlots: sheet.hpSlots,
			stressSlots: sheet.stressSlots,
			maxHope: sheet.maxHope,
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
		return Object.fromEntries(
			Object.entries(publicFields).flatMap(([field, keys]) =>
				fields.includes(field) ? keys.map((key) => [key, state[key]]) : [],
			),
		);
	}

	applyGmStateEdit(state: State, edit: Record<string, unknown>) {
		const parsed = daggerheart.StateEditInput.safeParse(edit);
		if (!parsed.success) throw validationFailed(parsed.error);
		return { state: clampMarkers({ ...state, ...parsed.data }), hints: [] };
	}

	viewSessionState(state: State): State {
		return state;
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
			countdowns: countdowns.filter(
				({ visibility }) => visibility === "public",
			),
			spotlight: publicSpotlight,
			actionTokens: {
				...actionTokens,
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
