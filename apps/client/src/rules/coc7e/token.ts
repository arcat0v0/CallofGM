import { coc7e } from "@cogm/shared";
import {
	Bandage,
	Brain,
	BrainCircuit,
	HeartPulse,
	Moon,
	Skull,
} from "lucide-react";
import { t } from "@/i18n";
import type {
	RuleStatusEffect,
	RuleStatusEffects,
	RuleTokenBarEdit,
	RuleTokenBarField,
	RuleTokenBars,
	RuleTokenBarValue,
} from "../types";

/** 完整状态优先，其次按可见性裁剪后的公开状态 */
function stateView(state: unknown) {
	const full = coc7e.CharacterSessionState.safeParse(state);
	if (full.success) {
		return full.data;
	}
	const partial = coc7e.CharacterPublicSessionState.safeParse(state);
	return partial.success ? partial.data : null;
}

const BAR_FIELDS: ReadonlyArray<
	RuleTokenBarField & {
		current: "hp" | "mp" | "san";
		max: "maxHp" | "maxMp" | "maxSan";
		delta: "hpDelta" | "mpDelta" | "sanDelta";
	}
> = [
	{
		key: "hp",
		label: "HP",
		tone: "danger",
		current: "hp",
		max: "maxHp",
		delta: "hpDelta",
	},
	{
		key: "mp",
		label: "MP",
		tone: "info",
		current: "mp",
		max: "maxMp",
		delta: "mpDelta",
	},
	{
		key: "san",
		label: "SAN",
		tone: "tertiary",
		current: "san",
		max: "maxSan",
		delta: "sanDelta",
	},
];

const editCoc7eTokenBar: RuleTokenBarEdit = (state, key, input) => {
	const field = BAR_FIELDS.find((candidate) => candidate.key === key);
	const view = stateView(state);
	if (!field || !view) {
		return null;
	}
	const current = view[field.current];
	const max = view[field.max];
	if (typeof current !== "number" || typeof max !== "number") {
		return null;
	}
	if (input.mode === "delta") {
		if (!Number.isSafeInteger(input.amount)) {
			return null;
		}
		return {
			value: Math.min(max, Math.max(0, current + input.amount)),
			edit: { [field.delta]: input.amount },
		};
	}
	if (!Number.isSafeInteger(input.value)) {
		return null;
	}
	const value = Math.min(max, Math.max(0, input.value));
	return {
		value,
		edit: { [field.current]: value },
	};
};

export const coc7eTokenBars: RuleTokenBars = {
	fields: () =>
		BAR_FIELDS.map(({ key, label, tone }) => ({ key, label, tone })),
	defaultKeys: () => ["hp"],
	read: (state, key): RuleTokenBarValue | null => {
		const field = BAR_FIELDS.find((candidate) => candidate.key === key);
		const view = stateView(state);
		if (!field || !view) {
			return null;
		}
		const current = view[field.current];
		const max = view[field.max];
		return current === undefined || max === undefined
			? null
			: { current, max };
	},
	edit: editCoc7eTokenBar,
};

const STATUS_EFFECTS: ReadonlyArray<
	Omit<RuleStatusEffect, "label"> & { id: coc7e.CharacterStatusFlag }
> = [
	{ id: "major_wound", icon: Bandage, tone: "danger" },
	{ id: "dying", icon: HeartPulse, tone: "danger" },
	{ id: "unconscious", icon: Moon, tone: "info" },
	{ id: "temp_insanity", icon: Brain, tone: "tertiary" },
	{ id: "indefinite_insanity", icon: BrainCircuit, tone: "tertiary" },
	{ id: "dead", icon: Skull, tone: "warning" },
];

export const coc7eStatusEffects: RuleStatusEffects = {
	list: () =>
		STATUS_EFFECTS.map((effect) => ({
			...effect,
			label: t(`coc7e.status.${effect.id}`),
		})),
	activeIds: (state) => stateView(state)?.statuses ?? [],
};
