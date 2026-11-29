import { daggerheart } from "@cogm/shared";
import { t } from "@/i18n";
import {
	DaggerheartCheckCard,
	buildDaggerheartAnimation,
	formatDaggerheartCheck,
	formatDaggerheartEvent,
} from "./check-view";
import { DaggerheartCheckPanel, DaggerheartDiceTray } from "./checks";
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
	DaggerheartSessionSheet,
	DaggerheartSheetViewer,
	DaggerheartStateView,
	parseSheet,
	summaryMetrics,
	traitLabel,
} from "./views";
import {
	DaggerheartSpotlightControls,
	spotlightPlayerLabel,
} from "./spotlight";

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

import { DaggerheartCreationEditor } from "./creation";

export const daggerheartComponent: RuleComponent = {
	senses: daggerheart.senses,
	regionActions: [{ id: "mark-stress", label: "标记 1 点压力" }],
	metadata: { ...daggerheart.metadata, automationLevels: daggerheart.automationLevels },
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
		[
			"hpMarked",
			"stressMarked",
			"hope",
			"armorSlotsUsed",
			"conditions",
			"deathStatus",
		].map((value) => ({
			value,
			label: stateFieldLabel(value),
		})),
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
	diceTray: DaggerheartDiceTray,
	checkPanel: DaggerheartCheckPanel,
	stateEditor: DaggerheartStateView,
	turnTrackerControls: DaggerheartSpotlightControls,
	playerTurnTrackerLabel: spotlightPlayerLabel,
	parseDiceCommand: daggerheart.parseDiceCommand,
	formatCheckRequest: ({ skillKey }) => t(`daggerheart.roll.${skillKey}`),
	formatCheckEvent: formatDaggerheartCheck,
	buildCheckDiceAnimation: buildDaggerheartAnimation,
	renderCheckCardExtra: DaggerheartCheckCard,
	formatRuleEvent: formatDaggerheartEvent,
};
