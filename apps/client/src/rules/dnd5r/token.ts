import { dnd5r } from "@cogm/shared";
import {
	ArrowDownToLine,
	Ban,
	BatteryLow,
	Droplets,
	EarOff,
	EyeOff,
	Ghost,
	Focus,
	Hand,
	Heart,
	Link,
	Moon,
	Mountain,
	Sparkles,
	TriangleAlert,
	Zap,
} from "lucide-react";
import type {
	RuleStatusEffect,
	RuleStatusEffects,
	RuleTokenBarEdit,
	RuleTokenBars,
	RuleTokenBarValue,
} from "../types";
import { t } from "@/i18n";
import { conditionLabel } from "./labels";

function parseState(
	state: unknown,
): dnd5r.SessionState | dnd5r.PublicSessionState | null {
	const full = dnd5r.SessionState.safeParse(state);
	if (full.success) {
		return full.data;
	}
	const partial = dnd5r.PublicSessionState.safeParse(state);
	return partial.success ? partial.data : null;
}

const editDnd5rTokenBar: RuleTokenBarEdit = (state, key, input) => {
	if (key !== "hp") {
		return null;
	}
	const view = parseState(state);
	if (!view || typeof view.hp !== "number" || typeof view.maxHp !== "number") {
		return null;
	}
	if (input.mode === "delta") {
		if (!Number.isSafeInteger(input.amount)) {
			return null;
		}
		return {
			value: Math.min(view.maxHp, Math.max(0, view.hp + input.amount)),
			edit: { hpDelta: input.amount },
		};
	}
	if (!Number.isSafeInteger(input.value)) {
		return null;
	}
	const value = Math.min(view.maxHp, Math.max(0, input.value));
	return { value, edit: { hp: value } };
};

export const dnd5rTokenBars: RuleTokenBars = {
	fields: () => [
		{ key: "hp", label: "HP", tone: "danger" },
		{ key: "tempHp", label: "THP", tone: "tertiary" },
	],
	defaultKeys: () => ["hp"],
	read: (state, key): RuleTokenBarValue | null => {
		const view = parseState(state);
		if (!view) {
			return null;
		}
		if (key === "hp") {
			return view.hp === undefined || view.maxHp === undefined
				? null
				: { current: view.hp, max: view.maxHp };
		}
		if (key === "tempHp") {
			// 临时生命没有上限：以当前值作满条，空时不显示
			return view.tempHp === undefined || view.tempHp <= 0
				? null
				: { current: view.tempHp, max: view.tempHp };
		}
		return null;
	},
	edit: editDnd5rTokenBar,
};

const CONDITION_ICONS: Record<
	dnd5r.Condition,
	{ icon: RuleStatusEffect["icon"]; tone: RuleStatusEffect["tone"] }
> = {
	blinded: { icon: EyeOff, tone: "info" },
	charmed: { icon: Heart, tone: "tertiary" },
	deafened: { icon: EarOff, tone: "info" },
	exhaustion: { icon: BatteryLow, tone: "warning" },
	frightened: { icon: TriangleAlert, tone: "tertiary" },
	grappled: { icon: Hand, tone: "warning" },
	incapacitated: { icon: Ban, tone: "danger" },
	invisible: { icon: Ghost, tone: "info" },
	paralyzed: { icon: Zap, tone: "danger" },
	petrified: { icon: Mountain, tone: "warning" },
	poisoned: { icon: Droplets, tone: "success" },
	prone: { icon: ArrowDownToLine, tone: "warning" },
	restrained: { icon: Link, tone: "warning" },
	stunned: { icon: Sparkles, tone: "warning" },
	unconscious: { icon: Moon, tone: "info" },
};

export const dnd5rStatusEffects: RuleStatusEffects = {
	list: () => [
		...dnd5r.CONDITIONS.map((id) => ({ id, label: conditionLabel(id), ...CONDITION_ICONS[id] })),
		{ id: "concentration", label: t("dnd5r.concentration.badge"), icon: Focus, tone: "accent", stateOnly: true },
	],
	activeIds: (state) => {
		const view = parseState(state);
		if (!view) {
			return [];
		}
		const effective = dnd5r.activeConditions({
			conditions: view.conditions ?? [], exhaustion: view.exhaustion ?? 0,
			effects: "effects" in view ? view.effects : undefined,
		});
		const ids = new Set<string>(effective.conditions);
		if ((view.exhaustion ?? 0) > 0) {
			ids.add("exhaustion");
		}
		if (("concentrating" in view && view.concentrating) || ("concentration" in view && view.concentration))
			ids.add("concentration");
		return [...ids];
	},
};
