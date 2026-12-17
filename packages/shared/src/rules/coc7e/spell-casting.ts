import { z } from "zod";
import { Coc7eInsanityKind } from "./sanity";

export const COC7E_SPELL_HISTORY_LIMIT = 50;

export const Coc7eSpellCastStatus = z.enum([
	"pending",
	"resolved",
	"dismissed",
]);
export type Coc7eSpellCastStatus = z.infer<typeof Coc7eSpellCastStatus>;

export const Coc7eSpellRevertMode = z.enum([
	"safe",
	"delta",
	"restore_before",
]);
export type Coc7eSpellRevertMode = z.infer<typeof Coc7eSpellRevertMode>;

export const Coc7eSpellRevertScope = z.object({
	mp: z.boolean().default(true),
	san: z.boolean().default(true),
	hp: z.boolean().default(true),
});
export type Coc7eSpellRevertScope = z.infer<typeof Coc7eSpellRevertScope>;

export const Coc7eSpellResourceSnapshot = z.object({
	hp: z.number().int().min(0).max(99),
	mp: z.number().int().min(0).max(99),
	san: z.number().int().min(0).max(99),
	dailyLoss: z.number().int().min(0).max(99),
	maxSan: z.number().int().min(0).max(99),
});
export type Coc7eSpellResourceSnapshot = z.infer<
	typeof Coc7eSpellResourceSnapshot
>;

export const Coc7eSpellAppliedCosts = z.object({
	mp: z.number().int().min(0).max(99),
	san: z.number().int().min(0).max(99),
	hp: z.number().int().min(0).max(99),
	pow: z.number().int().min(0).max(99).default(0),
	manualNote: z.string().max(240).optional(),
	sanityTriggeredPhase: z
		.enum(["pending_int", "madness_pending"])
		.nullable()
		.optional(),
	sanityInsanityKind: Coc7eInsanityKind.nullable().optional(),
});
export type Coc7eSpellAppliedCosts = z.infer<typeof Coc7eSpellAppliedCosts>;

export const Coc7eSpellCastRecord = z.object({
	id: z.string().min(1).max(64),
	spellIndex: z.number().int().min(0).max(999),
	spellName: z.string().min(1).max(200),
	castingTime: z.string().max(100).default(""),
	effect: z.string().max(4000).default(""),
	mpCostRaw: z.string().max(100).default(""),
	sanCostRaw: z.string().max(100).default(""),
	hpCostRaw: z.string().max(100).default(""),
	powCostRaw: z.string().max(100).default(""),
	note: z.string().max(240).optional(),
	status: Coc7eSpellCastStatus,
	hidden: z.boolean().default(false),
	createdAt: z.number().int().optional(),
	resolvedAt: z.number().int().optional(),
	applied: Coc7eSpellAppliedCosts.nullable().optional(),
	before: Coc7eSpellResourceSnapshot.nullable().optional(),
	after: Coc7eSpellResourceSnapshot.nullable().optional(),
	revertedAt: z.number().int().optional(),
	revertMode: Coc7eSpellRevertMode.optional(),
	revertScope: Coc7eSpellRevertScope.optional(),
});
export type Coc7eSpellCastRecord = z.infer<typeof Coc7eSpellCastRecord>;

/** 角色团内施法状态与可恢复历史（最近 50 条） */
export const Coc7eSpellState = z.object({
	history: z
		.array(Coc7eSpellCastRecord)
		.max(COC7E_SPELL_HISTORY_LIMIT)
		.default([]),
});
export type Coc7eSpellState = z.infer<typeof Coc7eSpellState>;

export type ParsedCoc7eSpellCost =
	| { kind: "none"; raw: string }
	| { kind: "fixed"; amount: number; raw: string }
	| { kind: "dice"; expression: string; raw: string }
	| { kind: "manual"; raw: string };

const NONE_COST_TOKENS = new Set(["", "0", "无", "无消耗", "-", "—", "none"]);
const UNIT_SUFFIX = /\s*(?:mp|san|hp|点|魔法值|理智值?|生命值?)\s*$/i;
const DICE_EXPRESSION = /^\d*[dD]\d+(?:\s*[+-]\s*\d+)?$/;

/** 解析常见固定值或骰点代价表达式；无法安全解析的交由 GM 手动裁定 */
export function parseCoc7eSpellCostExpression(
	raw: string | undefined | null,
): ParsedCoc7eSpellCost {
	const original = (raw ?? "").trim();
	const normalized = original.replace(UNIT_SUFFIX, "").trim();
	if (NONE_COST_TOKENS.has(normalized.toLowerCase())) {
		return { kind: "none", raw: original };
	}
	if (/^\d+$/.test(normalized)) {
		const amount = Number.parseInt(normalized, 10);
		if (amount >= 0 && amount <= 99) {
			return amount === 0
				? { kind: "none", raw: original }
				: { kind: "fixed", amount, raw: original };
		}
		return { kind: "manual", raw: original };
	}
	const compactDice = normalized.replace(/\s+/g, "");
	if (DICE_EXPRESSION.test(compactDice)) {
		const canonical = compactDice.toLowerCase().startsWith("d")
			? `1${compactDice.toLowerCase()}`
			: compactDice.toLowerCase();
		return { kind: "dice", expression: canonical, raw: original };
	}
	return { kind: "manual", raw: original };
}

export interface Coc7eSpellRevertCurrentState {
	hp: number;
	maxHp: number;
	mp: number;
	maxMp: number;
	san: number;
	maxSan: number;
	dailyLoss: number;
}

export type Coc7eSpellRevertField = "mp" | "san" | "hp";

export interface Coc7eSpellRevertPreview {
	canApply: boolean;
	requiresOverwriteConfirm: boolean;
	driftedFields: Coc7eSpellRevertField[];
	before: {
		hp: number;
		mp: number;
		san: number;
		dailyLoss: number;
	};
	after: {
		hp: number;
		mp: number;
		san: number;
		dailyLoss: number;
	};
}

function clampResource(value: number, max: number): number {
	return Math.min(max, Math.max(0, Math.trunc(value)));
}

/** 计算撤销施法结算的实时预览与漂移检测（前后端共用） */
export function previewCoc7eSpellRevert(
	current: Coc7eSpellRevertCurrentState,
	entry: Pick<
		Coc7eSpellCastRecord,
		"status" | "applied" | "before" | "after" | "revertedAt"
	>,
	mode: Coc7eSpellRevertMode,
	scope: Coc7eSpellRevertScope,
): Coc7eSpellRevertPreview {
	const baseBefore = {
		hp: current.hp,
		mp: current.mp,
		san: current.san,
		dailyLoss: current.dailyLoss,
	};
	if (
		entry.status !== "resolved" ||
		entry.revertedAt !== undefined ||
		!entry.applied ||
		!entry.before ||
		!entry.after ||
		(!scope.mp && !scope.san && !scope.hp)
	) {
		return {
			canApply: false,
			requiresOverwriteConfirm: false,
			driftedFields: [],
			before: baseBefore,
			after: baseBefore,
		};
	}

	const driftedFields: Coc7eSpellRevertField[] = [];
	if (scope.mp && current.mp !== entry.after.mp) driftedFields.push("mp");
	if (
		scope.san &&
		(current.san !== entry.after.san ||
			current.dailyLoss !== entry.after.dailyLoss)
	) {
		driftedFields.push("san");
	}
	if (scope.hp && current.hp !== entry.after.hp) driftedFields.push("hp");

	const after = { ...baseBefore };
	if (mode === "delta") {
		if (scope.mp) {
			after.mp = clampResource(current.mp + entry.applied.mp, current.maxMp);
		}
		if (scope.san) {
			after.san = clampResource(
				current.san + entry.applied.san,
				current.maxSan,
			);
			after.dailyLoss = Math.max(0, current.dailyLoss - entry.applied.san);
		}
		if (scope.hp) {
			after.hp = clampResource(current.hp + entry.applied.hp, current.maxHp);
		}
		return {
			canApply: true,
			requiresOverwriteConfirm: false,
			driftedFields,
			before: baseBefore,
			after,
		};
	}

	// safe or restore_before
	if (scope.mp) {
		after.mp = clampResource(entry.before.mp, current.maxMp);
	}
	if (scope.san) {
		after.san = clampResource(entry.before.san, current.maxSan);
		after.dailyLoss = clampResource(entry.before.dailyLoss, 99);
	}
	if (scope.hp) {
		after.hp = clampResource(entry.before.hp, current.maxHp);
	}

	if (mode === "safe") {
		return {
			canApply: driftedFields.length === 0,
			requiresOverwriteConfirm: false,
			driftedFields,
			before: baseBefore,
			after,
		};
	}

	return {
		canApply: true,
		requiresOverwriteConfirm: driftedFields.length > 0,
		driftedFields,
		before: baseBefore,
		after,
	};
}

// ── 规则动作载荷（经 actions.ts 接入 Coc7eRuleAction） ──

const castId = z.string().min(1).max(64);

export const SpellCastActionInput = z.object({
	spellIndex: z.number().int().min(0).max(999).optional(),
	spellName: z.string().min(1).max(200).optional(),
	hpCostRaw: z.string().max(100).optional(),
	powCostRaw: z.string().max(100).optional(),
	note: z.string().max(240).optional(),
	hidden: z.boolean().optional(),
});
export type SpellCastActionInput = z.infer<typeof SpellCastActionInput>;

export const SpellResolveActionInput = z.object({
	castId,
	mpOverride: z.number().int().min(0).max(99).nullable().optional(),
	sanOverride: z.number().int().min(0).max(99).nullable().optional(),
	hpOverride: z.number().int().min(0).max(99).nullable().optional(),
	powCost: z.number().int().min(0).max(99).optional(),
	manualNote: z.string().max(240).optional(),
	hidden: z.boolean().optional(),
});
export type SpellResolveActionInput = z.infer<typeof SpellResolveActionInput>;

export const SpellDismissActionInput = z.object({
	castId,
	hidden: z.boolean().optional(),
});
export type SpellDismissActionInput = z.infer<typeof SpellDismissActionInput>;

export const SpellRevertActionInput = z.object({
	castId,
	mode: Coc7eSpellRevertMode,
	scope: Coc7eSpellRevertScope.default({ mp: true, san: true, hp: true }),
	confirmOverwrite: z.boolean().optional(),
});
export type SpellRevertActionInput = z.infer<typeof SpellRevertActionInput>;

// ── `rule:event` 事件定义 ──

export const SPELL_CAST_EVENT_KIND = "spell-cast";

export const SpellCastEventPayload = z.object({
	characterId: z.string(),
	characterName: z.string().nullable(),
	step: z.enum(["cast", "resolved", "dismissed", "reverted"]),
	record: Coc7eSpellCastRecord,
});
export type SpellCastEventPayload = z.infer<typeof SpellCastEventPayload>;
