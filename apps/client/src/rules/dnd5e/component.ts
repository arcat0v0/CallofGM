import { DndActivityEvent } from "./activity-event";
import { loadDndCatalog } from "./content-catalog";
import { dnd5e } from "@cogm/shared";
import { t } from "@/i18n";
import type { RuleComponent } from "../types";
import {
	describeOptions,
	DndCreationOptionsEditor,
	DndCreationReview,
} from "./creation-roll";
import { DndCharacterCreationEditor } from "./character-creation-editor";
import { DndCheckCard } from "./check-card";
import { DndDiceTray, DndGmCheckPanel } from "./check-controls";
import {
	buildCheckDiceAnimation,
	formatCheckEvent,
	formatCheckRequest,
} from "./check-view";
import {
	ABILITIES,
	abilityLabel,
	activityLabel,
	backgroundLabel,
	checkLabel,
	classLabel,
	conditionLabel,
	SKILLS,
	raceLabel,
} from "./labels";
import { DndTurnTrackerControls } from "./encounter-controls";
import { DndSessionSheet } from "./session-sheet";
import { DndSheetViewer } from "./sheet-viewer";
import { DndStateEditor } from "./state-editor";
import { dnd5eStatusEffects, dnd5eTokenBars } from "./token";

function parseSheet(value: unknown): dnd5e.CharacterSheet | null {
	const parsed = dnd5e.CharacterSheet.safeParse(value);
	return parsed.success ? parsed.data : null;
}

function parseState(value: unknown): dnd5e.SessionState | null {
	const parsed = dnd5e.SessionState.safeParse(value);
	return parsed.success ? parsed.data : null;
}
function parsePublicState(value: unknown): dnd5e.PublicSessionState | null {
	const parsed = dnd5e.PublicSessionState.safeParse(value);
	return parsed.success ? parsed.data : null;
}

function stateLabels(
	state: dnd5e.PublicSessionState,
	deathSaves?: dnd5e.SessionState["deathSaves"],
): string[] {
	return [
		...(state.conditions ?? []).map(conditionLabel),
		...(state.exhaustion
			? [t("dnd5e.state.exhaustionLevel", { level: state.exhaustion })]
			: []),
		...(deathSaves?.stable ? [t("dnd5e.state.stable")] : []),
		...(deathSaves?.dead ? [t("dnd5e.state.dead")] : []),
	];
}
const conditionWeight: Partial<
	Record<dnd5e.SessionState["conditions"][number], number>
> = { unconscious: 80, petrified: 75, incapacitated: 60 };

export const dnd5eComponent: RuleComponent = {
	shortName: "D&D 5e（2014）",
	senses: dnd5e.senses,
	get regionActions() {
		return [{ id: "long-rest", label: t("dnd5e.actions.longRest") }];
	},
	metadata: {
		id: "dnd5e",
		name: "D&D 5e（2014）",
		automationLevels: dnd5e.automationLevels,
		version: "1.0.0",
		apiVersion: 1,
		description: "D&D 2014 SRD 5.1 character sheets and play",
		permanentSheetFields: ABILITIES.map((ability) => `abilities.${ability}`),
	},
	createEmptySheet: dnd5e.createBlankSheet,
	creationEditor: DndCharacterCreationEditor,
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
		const derived = dnd5e.deriveCharacter(parsed);
		return ABILITIES.map((ability) => ({
			key: `abilities.${ability}`,
			label: abilityLabel(ability),
			value: derived.abilities[ability],
		}));
	},
	attributeLabel: (key) =>
		dnd5e.ABILITIES.includes(key.replace("abilities.", "") as dnd5e.Ability)
			? abilityLabel(key.replace("abilities.", ""))
			: null,
	attributePair: (key) => {
		const ability = key.replace("abilities.", "");
		return dnd5e.ABILITIES.includes(ability as dnd5e.Ability)
			? { key, label: abilityLabel(ability), abbr: ability.toUpperCase() }
			: null;
	},
	skillEntries: (sheet) => {
		const parsed = parseSheet(sheet);
		if (!parsed) return [];
		const derived = dnd5e.deriveCharacter(parsed);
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
				? `${t("dnd5e.state.tempHp")} ${projected.tempHp}`
				: null,
		].filter((part) => part !== null);
		return parts.length > 0 ? parts.join(" · ") : null;
	},
	stateFieldLabel: (key) => t(`dnd5e.state.field.${key}`),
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
				label: t("dnd5e.state.tempHp"),
				current: projected.tempHp,
				max: Math.max(1, projected.tempHp),
				barClassName: "bg-brand-fuji",
			});
		return bars;
	},
	measurementPolicy: dnd5e.dnd5eMeasurementPolicy,
	tokenBars: dnd5eTokenBars,
	statusEffects: dnd5eStatusEffects,
	publicStateOptions: () => [
		{ value: "hp", label: "HP" },
		{ value: "tempHp", label: t("dnd5e.state.tempHp") },
		{ value: "conditions", label: t("dnd5e.state.conditions") },
	],
	summaryMetrics: (sheet) => {
		const parsed = parseSheet(sheet);
		if (!parsed) return [];
		const { maxHp, armorClass, speed } = dnd5e.deriveCharacter(parsed);
		return [
			{ key: "hp", label: "HP", value: `${maxHp}/${maxHp}` },
			{ key: "ac", label: "AC", value: String(armorClass) },
			{ key: "speed", label: t("dnd5e.derived.speed"), value: String(speed) },
		];
	},
	sheetOverview: (sheet) => {
		const parsed = parseSheet(sheet);
		return parsed
			? [
					{
						label: t("dnd5e.concept.class"),
						value: `${classLabel(parsed)} · ${parsed.level}`,
					},
					{ label: t("dnd5e.concept.race"), value: raceLabel(parsed) },
					{
						label: t("dnd5e.concept.background"),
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
			lines.push(`${t("dnd5e.state.tempHp")} ${state.tempHp}`);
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
	capabilities: {
		characterCreation: {
			optionsEditor: DndCreationOptionsEditor,
			describeOptions,
			reviewSummary: DndCreationReview,
		},
	},
	prepareContent: loadDndCatalog,
	ruleEventCard: DndActivityEvent,
	formatRuleEvent: ({ kind, payload }) => {
		if (kind === "activity-used") {
			const card = dnd5e.ActivityCard.safeParse(payload).data;
			return card
				? {
						speaker: card.actor,
						body: card.entry + " · " + activityLabel(card.type, card.activity),
						groupedRequestIds: card.requests.map(({ id }) => id),
					}
				: null;
		}
		if (payload && typeof payload === "object") {
			const { name, total, type, healing, spell, dc } = payload as Record<
				string,
				unknown
			>;
			if (
				(kind === "concentration-started" ||
					kind === "concentration-ended" ||
					kind === "concentration-check") &&
				typeof name === "string" &&
				typeof spell === "string"
			)
				return {
					speaker: name,
					body: t("dnd5e.concentration." + kind, {
						spell,
						dc: Number(dc) || 0,
					}),
				};
			if (
				kind === "damage-applied" &&
				typeof name === "string" &&
				typeof total === "number"
			)
				return {
					speaker: name,
					body: t("dnd5e.applyDamage.record", { total }),
				};
			if (kind === "party-rest" && (type === "short" || type === "long"))
				return { speaker: "", body: t("dnd5e.partyRest." + type) };
			if (
				kind === "rest-resolved" &&
				typeof name === "string" &&
				typeof healing === "number"
			)
				return {
					speaker: name,
					body: t("dnd5e.partyRest.record", { healing }),
				};
		}
		if (
			!["effect-applied", "effect-removed", "effect-expired"].includes(kind) ||
			!payload ||
			typeof payload !== "object"
		)
			return null;
		const content = payload as { name?: unknown; effects?: unknown };
		if (typeof content.name !== "string" || !Array.isArray(content.effects))
			return null;
		return {
			speaker: content.name,
			body: t("dnd5e.effects." + kind) + " " + content.effects.join(", "),
		};
	},
};
