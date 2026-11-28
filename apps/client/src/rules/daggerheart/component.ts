import { daggerheart } from "@cogm/shared";
import { t } from "@/i18n";
import { stampOutcome } from "../check-outcome";
import type { RuleComponent } from "../types";
import {
	daggerheartStatusEffects,
	daggerheartTokenBars,
	parseState,
	stateBars,
	stateFieldLabel,
	statusLabelsOfState,
} from "./token";
import {
	attributeEntries,
	DaggerheartCreationEditor,
	DaggerheartSessionSheet,
	DaggerheartSheetViewer,
	DaggerheartStateView,
	parseSheet,
	PendingRolls,
	SpotlightSummary,
	summaryMetrics,
	traitLabel,
} from "./views";

function attributePair(key: string) {
	const trait = daggerheart.Trait.safeParse(key.replace(/^traits\./, ""));
	if (!trait.success) return null;
	const label = traitLabel(trait.data);
	return { key, label, abbr: label };
}

function stateLines(state: unknown) {
	return stateBars(state).map(
		({ label, current, max }) => `${label} ${current}/${max}`,
	);
}

export const daggerheartComponent: RuleComponent = {
	metadata: daggerheart.metadata,
	shortName: daggerheart.metadata.name,
	createEmptySheet: daggerheart.createBlankSheet,
	creationEditor: DaggerheartCreationEditor,
	sheetViewer: DaggerheartSheetViewer,
	backgroundSource: "profile",
	parseSheet,
	parseSheetJson(json) {
		try {
			return parseSheet(JSON.parse(json));
		} catch {
			return null;
		}
	},
	skillLabel: (key) => attributePair(key)?.label ?? key,
	attributeEntries,
	attributePair,
	attributeLabel: (key) => attributePair(key)?.label ?? null,
	skillEntries: () => [],
	summaryMetrics,
	sheetOverview: (sheet) =>
		summaryMetrics(sheet).filter(
			({ key }) => key === "level" || key === "tier",
		),
	stateSummary: (state) => stateLines(state).join(" · ") || null,
	statusLabelsOfState,
	stateBars,
	publicStateOptions: () =>
		["hpMarked", "stressMarked", "hope", "armorSlotsUsed", "conditions"].map(
			(value) => ({
				value,
				label: stateFieldLabel(value),
			}),
		),
	measurementPolicy: daggerheart.daggerheartMeasurementPolicy,
	tokenBars: daggerheartTokenBars,
	statusEffects: daggerheartStatusEffects,
	stateFieldLabel,
	stateHealthScore(value) {
		const state = parseState(value);
		return state?.hpSlots ? (100 * (state.hpMarked ?? 0)) / state.hpSlots : 0;
	},
	gmStateSummaryLines: (state) => [
		...stateLines(state),
		...statusLabelsOfState(state),
	],
	sessionSheet: DaggerheartSessionSheet,
	diceTray: PendingRolls,
	checkPanel: PendingRolls,
	stateEditor: DaggerheartStateView,
	turnTrackerControls: SpotlightSummary,
	formatCheckRequest: ({ skillKey }) =>
		attributePair(skillKey)?.label ?? skillKey,
	formatCheckEvent: ({ skillKey, characterId, result }) => {
		const skill = attributePair(skillKey)?.label ?? skillKey;
		const roleLabel = t("chat.role.check");
		const success = typeof result.success === "boolean" ? result.success : null;
		const outcomeKey = typeof result.outcome === "string" ? result.outcome : "";
		const roll = typeof result.roll === "number" ? result.roll : 0;
		const target =
			typeof result.targetValue === "number" ? result.targetValue : 0;
		const label =
			success === null
				? roleLabel
				: t(success ? "message.outcome.success" : "message.outcome.failure");
		return {
			roleLabel,
			summaryText: skill,
			check: {
				skill,
				skillKey,
				characterId,
				roll,
				target,
				difficulty: "",
				outcomeKey,
				outcome: stampOutcome(outcomeKey, success),
				label,
			},
		};
	},
	buildCheckDiceAnimation: () => null,
	formatRuleEvent: () => null,
};
