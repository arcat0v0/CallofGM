import { DndCreationRollEditor, DndCreationRollReview, guideText } from "./guided-creation";
import { DndActivityEvent } from "./activity-event";
import { getDndCatalog, loadDndCatalog } from "./content-catalog";
import { dnd5r } from "@cogm/shared";
import { t } from "@/i18n";
import type { RuleComponent } from "../types";
import { DndCharacterCreationEditor } from "./character-creation-editor";
import { DndTurnTrackerControls } from "./encounter-controls";
import { DndCheckCard } from "./check-card";
import { DndDiceTray, DndGmCheckPanel } from "./check-controls";
import {
	buildCheckDiceAnimation,
	formatCheckEvent,
	formatCheckRequest,
} from "./check-view";
import {
	activityLabel,
	ABILITIES,
	abilityLabel,
	backgroundLabel,
	checkLabel,
	classLabel,
	conditionLabel,
	SKILLS,
	speciesLabel,
} from "./labels";
import { DndSessionSheet } from "./session-sheet";
import { DndSheetViewer } from "./sheet-viewer";
import { DndStateEditor } from "./state-editor";
import { dnd5rStatusEffects, dnd5rTokenBars } from "./token";

function parseSheet(value: unknown): dnd5r.CharacterSheet | null {
	const parsed = dnd5r.CharacterSheet.safeParse(value);
	return parsed.success ? parsed.data : null;
}

function parseState(value: unknown): dnd5r.SessionState | null {
	const parsed = dnd5r.SessionState.safeParse(value);
	return parsed.success ? parsed.data : null;
}
function parsePublicState(value: unknown): dnd5r.PublicSessionState | null {
	const parsed = dnd5r.PublicSessionState.safeParse(value);
	return parsed.success ? parsed.data : null;
}

function stateLabels(
	state: dnd5r.PublicSessionState,
	deathSaves?: dnd5r.SessionState["deathSaves"],
): string[] {
	return [
		...(state.conditions ?? []).map(conditionLabel),
		...(state.exhaustion
			? [t("dnd5r.state.exhaustionLevel", { level: state.exhaustion })]
			: []),
		...(deathSaves?.stable ? [t("dnd5r.state.stable")] : []),
		...(deathSaves?.dead ? [t("dnd5r.state.dead")] : []),
	];
}
const conditionWeight: Partial<
	Record<dnd5r.SessionState["conditions"][number], number>
> = { unconscious: 80, petrified: 75, incapacitated: 60 };

export const dnd5rComponent: RuleComponent = {
	senses: dnd5r.senses,
	regionActions: [{ id: "long-rest", label: "长休" }],
	prepareContent: loadDndCatalog,
	shortName: "D&D 5e（2024）",
	creationTitle: () => t("dnd5r.guide.creationTitle"),
	unfinishedCreationText: () => t("dnd5r.guide.unfinishedSteps"),
	metadata: {
		automationLevels: dnd5r.automationLevels,
		id: "dnd5r",
		name: "D&D 5e（2024）",
		version: "1.0.0",
		apiVersion: 1,
		description: "D&D 2024 (5R) SRD 5.2.1 character building and play",
		permanentSheetFields: ABILITIES.map((ability) => `abilities.${ability}`),
	},
	createEmptySheet: dnd5r.createBlankSheet,
	creationEditor: DndCharacterCreationEditor,
	capabilities: {
		characterCreation: {
			optionsEditor: DndCreationRollEditor,
			describeOptions: (options) => dnd5r.CreationRollOptions.safeParse(options).success ? guideText("rolled") : null,
			reviewSummary: DndCreationRollReview,
		},
	},
	sheetViewer: DndSheetViewer,
	backgroundSource: "profile",
	parseSheet,
	parseSheetJson: (json) => {
		try {
			return parseSheet(JSON.parse(json));
		} catch {
			return null;
		}
	},
	skillLabel: checkLabel,
	attributeEntries: (sheet) => {
		const parsed = parseSheet(sheet);
		if (!parsed) return [];
		const derived = dnd5r.deriveCharacter(parsed, getDndCatalog());
		return ABILITIES.map((ability) => ({
			key: `abilities.${ability}`,
			label: abilityLabel(ability),
			value: derived.abilities[ability],
		}));
	},
	attributeLabel: (key) =>
		dnd5r.ABILITIES.includes(key.replace("abilities.", "") as dnd5r.Ability)
			? abilityLabel(key.replace("abilities.", ""))
			: null,
	attributePair: (key) => {
		const ability = key.replace("abilities.", "");
		return dnd5r.ABILITIES.includes(ability as dnd5r.Ability)
			? { key, label: abilityLabel(ability), abbr: ability.toUpperCase() }
			: null;
	},
	skillEntries: (sheet) => {
		const parsed = parseSheet(sheet);
		if (!parsed) return [];
		const derived = dnd5r.deriveCharacter(parsed, getDndCatalog());
		return SKILLS.map((skill) => ({
			key: `skill:${skill}`,
			value: derived.skillModifiers[skill],
		}));
	},
	stateSummary: (state) => {
		const full = parseState(state);
		if (full)
			return `HP ${full.hp}/${full.maxHp}${full.tempHp ? ` +${full.tempHp}` : ""}`;
		const projected = parsePublicState(state);
		if (!projected) return null;
		const parts = [
			projected.hp !== undefined && projected.maxHp !== undefined
				? `HP ${projected.hp}/${projected.maxHp}`
				: null,
			projected.tempHp !== undefined
				? `${t("dnd5r.state.tempHp")} ${projected.tempHp}`
				: null,
		].filter((part) => part !== null);
		return parts.length > 0 ? parts.join(" · ") : null;
	},
	stateFieldLabel: (key) => t(`dnd5r.state.field.${key}`),
	statusLabelsOfState: (state) => {
		const full = parseState(state);
		const projected = full ?? parsePublicState(state);
		return projected ? stateLabels(projected, full?.deathSaves) : [];
	},
	stateBars: (state) => {
		const projected = parseState(state) ?? parsePublicState(state);
		if (!projected) return [];
		const bars = [];
		if (projected.hp !== undefined && projected.maxHp !== undefined)
			bars.push({
				key: "hp",
				label: "HP",
				current: projected.hp,
				max: projected.maxHp,
				barClassName: "bg-brand-shu",
			});
		if (projected.tempHp !== undefined)
			bars.push({
				key: "tempHp",
				label: t("dnd5r.state.tempHp"),
				current: projected.tempHp,
				max: Math.max(1, projected.tempHp),
				barClassName: "bg-brand-fuji",
			});
		return bars;
	},
	measurementPolicy: dnd5r.dnd5rMeasurementPolicy,
	tokenBars: dnd5rTokenBars,
	statusEffects: dnd5rStatusEffects,
	publicStateOptions: () => [
		{ value: "hp", label: "HP" },
		{ value: "tempHp", label: t("dnd5r.state.tempHp") },
		{ value: "conditions", label: t("dnd5r.state.conditions") },
	],
	summaryMetrics: (sheet) => {
		const parsed = parseSheet(sheet);
		if (!parsed) return [];
		const { maxHp, armorClass, speed } = dnd5r.deriveCharacter(parsed, getDndCatalog());
		return [
			{ key: "hp", label: "HP", value: `${maxHp}/${maxHp}` },
			{ key: "ac", label: "AC", value: String(armorClass) },
			{ key: "speed", label: t("dnd5r.derived.speed"), value: String(speed) },
		];
	},
	sheetOverview: (sheet) => {
		const parsed = parseSheet(sheet);
		return parsed
			? [
					{
						label: t("dnd5r.concept.class"),
						value: `${classLabel(parsed)} · ${parsed.level}`,
					},
					{ label: t("dnd5r.concept.species"), value: speciesLabel(parsed) },
					{
						label: t("dnd5r.concept.background"),
						value: backgroundLabel(parsed),
					},
				]
			: [];
	},
	stateHealthScore: (value) => {
		const state = parseState(value);
		if (!state) return 0;
		const status = state.conditions.reduce(
			(max, flag) => Math.max(max, conditionWeight[flag] ?? 10),
			state.exhaustion > 0 || state.deathSaves.stable ? 10 : 0,
		);
		const severity = state.deathSaves.dead
			? 100
			: state.hp === 0 && !state.deathSaves.stable
				? 90
				: status;
		return severity + (1 - state.hp / state.maxHp) * 40;
	},
	gmStateSummaryLines: (value) => {
		const state = parseState(value);
		if (!state) return [];
		const lines = stateLabels(state, state.deathSaves);
		lines.push(`HP ${state.hp} / ${state.maxHp}`);
		if (state.tempHp > 0)
			lines.push(`${t("dnd5r.state.tempHp")} ${state.tempHp}`);
		return lines;
	},
	sessionSheet: DndSessionSheet,
	diceTray: DndDiceTray,
	checkPanel: DndGmCheckPanel,
	stateEditor: DndStateEditor,
	formatCheckRequest,
	formatCheckEvent,
	buildCheckDiceAnimation,
	renderCheckCardExtra: DndCheckCard,
	turnTrackerControls: DndTurnTrackerControls,
	ruleEventCard: DndActivityEvent,
	formatRuleEvent: ({ kind, payload }) => {
		if (kind === "activity-used") {
			const card = dnd5r.ActivityCard.safeParse(payload).data;
			if (!card) return null;
			const row = card.entryKey ? getDndCatalog().entries.get(card.entryKey) : undefined;
			const activity = row && dnd5r.entryActivities(row).find(({ id }) => id === card.activityId)?.activity;
			return { speaker: card.actor, body: (row?.name ?? card.entry) + " · " + activityLabel(card.type, activity?.name ?? card.activity),
				groupedRequestIds: card.requests.map(({ id }) => id) };
		}
		if (payload && typeof payload === "object") {
			const { name, total, type, healing, spell, dc } = payload as Record<string, unknown>;
			if ((kind === "concentration-started" || kind === "concentration-ended" || kind === "concentration-check")
				&& typeof name === "string" && typeof spell === "string")
				return { speaker: name, body: t("dnd5r.concentration." + kind, { spell, dc: Number(dc) || 0 }) };
			if (kind === "damage-applied" && typeof name === "string" && typeof total === "number")
				return { speaker: name, body: t("dnd5r.applyDamage.record", { total }) };
			if (kind === "party-rest" && (type === "short" || type === "long"))
				return { speaker: "", body: t("dnd5r.partyRest." + type) };
			if (kind === "rest-resolved" && typeof name === "string" && typeof healing === "number")
				return { speaker: name, body: t("dnd5r.partyRest.record", { healing }) };
		}
		if (!["effect-applied", "effect-removed", "effect-expired"].includes(kind) || !payload || typeof payload !== "object") return null;
		const content = payload as { name?: unknown; effects?: unknown };
		if (typeof content.name !== "string" || !Array.isArray(content.effects)) return null;
		return { speaker: content.name, body: t("dnd5r.effects." + kind) + " " + content.effects.filter((effect): effect is string => typeof effect === "string").map((effect) =>
			dnd5r.Condition.safeParse(effect).success ? conditionLabel(effect) : effect,
		).join(t("common.listSeparator")) };
	},
};
