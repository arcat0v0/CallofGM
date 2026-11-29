import { daggerheart } from "@cogm/shared";
import { EyeOff, Link, ShieldAlert, Tag } from "lucide-react";
import { t } from "@/i18n";
import type {
	RuleStatusEffect,
	RuleStatusEffects,
	RuleTokenBars,
	RuleTokenTone,
} from "../types";

export function parseState(value: unknown) {
	const parsed = daggerheart.PublicSessionState.safeParse(value);
	return parsed.success ? parsed.data : null;
}

export function stateFieldLabel(key: string) {
	return t(`daggerheart.state.${key}`);
}

const fields = {
	hpMarked: { maximum: "hpSlots", tone: "danger", className: "bg-brand-shu" },
	stressMarked: {
		maximum: "stressSlots",
		tone: "warning",
		className: "bg-md-tertiary",
	},
	hope: { maximum: "maxHope", tone: "accent", className: "bg-brand-fuji" },
	armorSlotsUsed: {
		maximum: "armorSlots",
		tone: "info",
		className: "bg-md-primary",
	},
} as const satisfies Record<
	string,
	{ maximum: string; tone: RuleTokenTone; className: string }
>;

const tokenKeys = ["hpMarked", "stressMarked", "hope"] as const;

function readBar(
	state: ReturnType<typeof parseState>,
	key: keyof typeof fields,
) {
	const current = state?.[key];
	const max = state?.[fields[key].maximum];
	return current === undefined || max === undefined ? null : { current, max };
}

export const daggerheartTokenBars: RuleTokenBars = {
	fields: () =>
		tokenKeys.map((key) => ({
			key,
			label: stateFieldLabel(key),
			tone: fields[key].tone,
		})),
	defaultKeys: () => [...tokenKeys],
	read: (value, key) => {
		const field = tokenKeys.find((candidate) => candidate === key);
		return field ? readBar(parseState(value), field) : null;
	},
};

export function stateBars(value: unknown) {
	const state = parseState(value);
	return [...tokenKeys, "armorSlotsUsed" as const].flatMap((key) => {
		const bar = readBar(state, key);
		return bar
			? [
					{
						key,
						label: stateFieldLabel(key),
						...bar,
						barClassName: fields[key].className,
					},
				]
			: [];
	});
}

const icons = {
	hidden: { icon: EyeOff, tone: "info" },
	restrained: { icon: Link, tone: "warning" },
	vulnerable: { icon: ShieldAlert, tone: "danger" },
} as const satisfies Record<
	daggerheart.Condition,
	Pick<RuleStatusEffect, "icon" | "tone">
>;

export function conditionLabel(id: daggerheart.Condition) {
	return t(`daggerheart.condition.${id}`);
}

export const daggerheartStatusEffects: RuleStatusEffects = {
	list: () =>
		daggerheart.Condition.options.map((id) => ({
			id,
			label: conditionLabel(id),
			...icons[id],
		})),
	stateEffects: (value) => [...new Set(parseState(value)?.temporaryTags ?? [])].map(label => ({ id: `tag:${label}`, label, icon: Tag, tone: "accent" })),
	activeIds: (value) => [...new Set(parseState(value)?.conditions ?? [])],
};

export function statusLabelsOfState(value: unknown) {
	const state = parseState(value);
	return [
		...(state?.conditions ?? []).map(conditionLabel),
		...(state?.temporaryTags ?? []),
		...(state?.customConditions ?? []),
		...(state?.deathStatus && state.deathStatus !== "active"
			? [t(`daggerheart.resources.outcome.${state.deathStatus}`)]
			: []),
	];
}
