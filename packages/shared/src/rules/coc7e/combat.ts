import { z } from "zod";
import { MAX_WEAPON_AMMO } from "./ammo";
import { Coc7eChaseState } from "./chase";
import {
	CheckDifficulty,
	CheckOutcome,
	type LuckSpendOption,
	luckSpendOptionsFor,
} from "./check";
import { Coc7eEncounterState } from "./encounter";
import {
	Coc7eFireMode,
	Coc7eRangeBand,
	Coc7eRangedModifiers,
} from "./ranged";

/** `rule:event` 的 kind：CoC 7e 多阶段攻击卡 */
export const COC7E_COMBAT_ATTACK_EVENT_KIND = "combat-attack";

/** 单团运行态最多保留的近期攻击卡数量（超限时淘汰最早已结算的卡片） */
export const MAX_COC7E_ATTACK_CARDS = 30;

/** 攻击模式：当前实现近战（melee），预留远程（ranged）扩展点 */
export const Coc7eAttackMode = z.enum(["melee", "ranged"]);
export type Coc7eAttackMode = z.infer<typeof Coc7eAttackMode>;

export const Coc7eCombatActorRef = z.object({
	characterId: z.string().min(1).max(128),
	name: z.string(),
	kind: z.enum(["pc", "npc"]),
});
export type Coc7eCombatActorRef = z.infer<typeof Coc7eCombatActorRef>;

export const Coc7eAttackWeaponSnapshot = z.object({
	weaponIndex: z.number().int().min(0).max(99).nullable(),
	name: z.string().min(1).max(120),
	skillKey: z.string().min(1).max(100),
	damage: z.string().min(1).max(100),
	impale: z.boolean().default(false),
	applyDamageBonus: z.boolean().default(false),
	damageBonusMode: z.enum(["none", "half", "full"]).default("none"),
	range: z.string().max(100).default(""),
	malfunction: z.number().int().min(0).max(999).nullable().default(null),
});
export type Coc7eAttackWeaponSnapshot = z.infer<
	typeof Coc7eAttackWeaponSnapshot
>;

export const Coc7eCombatRoll = z.object({
	characterId: z.string().min(1).max(128),
	skillKey: z.string().min(1).max(100),
	targetValue: z.number().int().min(0).max(999),
	difficulty: CheckDifficulty.default("regular"),
	bonusDice: z.number().int().min(0).max(2),
	penaltyDice: z.number().int().min(0).max(2),
	unitsDigit: z.number().int().min(0).max(9),
	tensCandidates: z.array(z.number().int().min(0).max(9)).min(1).max(3),
	roll: z.number().int().min(1).max(100),
	outcome: CheckOutcome,
	success: z.boolean(),
	/** 是否已执行过一次掷后奖惩骰调整（每骰最多 1 次，防止反复刷骰） */
	diceAdjusted: z.boolean().optional(),
	luckSpent: z.number().int().min(1).max(99).optional(),
	originalRoll: z.number().int().min(1).max(100).optional(),
	luckBefore: z.number().int().min(0).max(99).optional(),
	luckAfter: z.number().int().min(0).max(99).optional(),
});
export type Coc7eCombatRoll = z.infer<typeof Coc7eCombatRoll>;

/** 近战防守选项（后续远程可扩展 dive_for_cover） */
export const Coc7eDefenseChoice = z.enum(["none", "dodge", "fight_back"]);
export type Coc7eDefenseChoice = z.infer<typeof Coc7eDefenseChoice>;

export const Coc7eAttackDefense = z.object({
	choice: Coc7eDefenseChoice,
	weapon: Coc7eAttackWeaponSnapshot.nullable().optional(),
	roll: Coc7eCombatRoll.nullable().optional(),
	decidedAt: z.number().int(),
});
export type Coc7eAttackDefense = z.infer<typeof Coc7eAttackDefense>;

export const Coc7eCombatWinner = z.enum([
	"pending",
	"attacker",
	"defender_dodged",
	"defender_counter",
	"none",
]);
export type Coc7eCombatWinner = z.infer<typeof Coc7eCombatWinner>;

export const Coc7eAttackDamage = z.object({
	dealerCharacterId: z.string().min(1).max(128),
	dealerName: z.string(),
	targetCharacterId: z.string().min(1).max(128).nullable(),
	targetName: z.string().nullable(),
	weaponName: z.string(),
	expression: z.string(),
	detail: z.string(),
	rawTotal: z.number().int().min(0),
	/** 多发命中时每发原始伤害（用于按发扣除护甲） */
	hitTotals: z.array(z.number().int().min(0)).optional(),
	extreme: z.boolean().default(false),
	impale: z.boolean().default(false),
	armorDefault: z.number().int().min(0).max(99).nullable().default(null),
	applied: z.boolean().default(false),
	effectiveArmor: z.number().int().min(0).max(99).optional(),
	finalDamage: z.number().int().min(0).optional(),
	hpBefore: z.number().int().min(0).max(99).optional(),
	hpAfter: z.number().int().min(0).max(99).optional(),
	appliedAt: z.number().int().optional(),
});
export type Coc7eAttackDamage = z.infer<typeof Coc7eAttackDamage>;

export const Coc7eRangedShotPhase = z.enum([
	"rolled",
	"damage_pending",
	"damage_rolled",
	"damage_applied",
	"missed",
]);
export type Coc7eRangedShotPhase = z.infer<typeof Coc7eRangedShotPhase>;

export const Coc7eRangedShot = z.object({
	shotId: z.string().min(1).max(64),
	index: z.number().int().min(1),
	target: Coc7eCombatActorRef.nullable().default(null),
	distanceMeters: z.number().finite().min(0).max(10000).nullable().default(null),
	rangeBand: Coc7eRangeBand.default("unspecified"),
	difficulty: CheckDifficulty.default("regular"),
	roundsFired: z.number().int().min(1).max(100).default(1),
	malfunctioned: z.boolean().default(false),
	damageExpression: z.string().min(1).max(100),
	roll: Coc7eCombatRoll,
	hitsCount: z.number().int().min(0).max(100).default(0),
	extremeHits: z.number().int().min(0).max(100).default(0),
	phase: Coc7eRangedShotPhase,
	damage: Coc7eAttackDamage.nullable().default(null),
});
export type Coc7eRangedShot = z.infer<typeof Coc7eRangedShot>;

/** 远程战斗扩展元数据（射程档位、射击模式、修正、弹药变化与逐发/逐目标检定） */
export const Coc7eRangedAttackMeta = z.object({
	fireMode: Coc7eFireMode.default("single"),
	modifiers: Coc7eRangedModifiers.optional(),
	ammoBefore: z.number().int().min(0).max(MAX_WEAPON_AMMO).nullable().optional(),
	ammoAfter: z.number().int().min(0).max(MAX_WEAPON_AMMO).nullable().optional(),
	ammoCapacity: z.number().int().min(0).max(MAX_WEAPON_AMMO).nullable().optional(),
	ammoSpent: z.number().int().min(0).max(MAX_WEAPON_AMMO).default(0),
	shots: z.array(Coc7eRangedShot).default([]),
});
export type Coc7eRangedAttackMeta = z.infer<typeof Coc7eRangedAttackMeta>;

export const Coc7eAttackPhase = z.enum([
	"rolled",
	"awaiting_defense",
	"damage_pending",
	"damage_rolled",
	"damage_applied",
	"resolved",
]);
export type Coc7eAttackPhase = z.infer<typeof Coc7eAttackPhase>;

export const Coc7eAttackCard = z.object({
	id: z.string().min(1).max(128),
	mode: Coc7eAttackMode.default("melee"),
	phase: Coc7eAttackPhase,
	hidden: z.boolean().default(false),
	attacker: Coc7eCombatActorRef,
	target: Coc7eCombatActorRef.nullable().default(null),
	weapon: Coc7eAttackWeaponSnapshot,
	attackRoll: Coc7eCombatRoll,
	defense: Coc7eAttackDefense.nullable().default(null),
	winner: Coc7eCombatWinner.default("pending"),
	damage: Coc7eAttackDamage.nullable().default(null),
	ranged: Coc7eRangedAttackMeta.optional(),
	createdAt: z.number().int(),
	updatedAt: z.number().int(),
});
export type Coc7eAttackCard = z.infer<typeof Coc7eAttackCard>;

export const Coc7eCombatAttackEventPayload = z.object({
	attackId: z.string().min(1).max(128),
	snapshot: Coc7eAttackCard,
});
export type Coc7eCombatAttackEventPayload = z.infer<
	typeof Coc7eCombatAttackEventPayload
>;

const COMBAT_OUTCOME_RANK: Record<CheckOutcome, number> = {
	fumble: 0,
	failure: 0,
	regular_success: 1,
	hard_success: 2,
	extreme_success: 3,
	critical: 4,
};

export function coc7eCombatOutcomeRank(outcome: CheckOutcome): number {
	return COMBAT_OUTCOME_RANK[outcome];
}

/**
 * CoC 7e 近战对抗裁决：
 * - 不回应：攻击者成功即胜，否则未命中；
 * - 闪避：平级防守方胜（攻击者须严格高于闪避成功等级）；
 * - 反击：平级攻击方胜（防守方须严格高于攻击成功等级）。
 */
export function evaluateCoc7eMeleeContest(
	attackRoll: Pick<Coc7eCombatRoll, "outcome">,
	defense: Pick<Coc7eAttackDefense, "choice" | "roll"> | null,
): Coc7eCombatWinner {
	if (!defense) return "pending";
	const attackRank = coc7eCombatOutcomeRank(attackRoll.outcome);
	if (defense.choice === "none") {
		return attackRank >= 1 ? "attacker" : "none";
	}
	const defenseRank = defense.roll
		? coc7eCombatOutcomeRank(defense.roll.outcome)
		: 0;
	if (defense.choice === "dodge") {
		if (attackRank >= 1 && attackRank > defenseRank) return "attacker";
		if (defenseRank >= 1 && defenseRank >= attackRank) return "defender_dodged";
		return "none";
	}
	if (attackRank >= 1 && attackRank >= defenseRank) return "attacker";
	if (defenseRank >= 1 && defenseRank > attackRank) return "defender_counter";
	return "none";
}

/** 计算攻击或防守掷骰可花费幸运达到的改善档位（按该检定难度计算） */
export function coc7eCombatLuckOptions(
	roll: Coc7eCombatRoll,
	luckCurrent: number,
): LuckSpendOption[] {
	return luckSpendOptionsFor(
		{
			skillKey: roll.skillKey,
			targetValue: roll.targetValue,
			difficulty: roll.difficulty ?? "regular",
			roll: roll.roll,
			outcome: roll.outcome,
			luckSpent: roll.luckSpent,
		},
		luckCurrent,
	);
}

const KNOWN_RULE_STATE_KEYS = new Set([
	"round",
	"turnIndex",
	"combatants",
	"attacks",
	"chase",
]);

/**
 * 从 `sessions.rule_state_json` 读取 CoC 7e 运行态（兼容纯遭遇、纯攻击卡、追逐与其它模块字段共存）。
 */
export function readCoc7eRuleState(raw: unknown): {
	encounter: Coc7eEncounterState | null;
	attacks: Coc7eAttackCard[];
	chase: Coc7eChaseState | null;
	extras: Record<string, unknown>;
} {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
		return { encounter: null, attacks: [], chase: null, extras: {} };
	}
	const encounterParsed = Coc7eEncounterState.safeParse(raw);
	const record = raw as Record<string, unknown>;
	const attacksParsed = Array.isArray(record.attacks)
		? z.array(Coc7eAttackCard).safeParse(record.attacks)
		: null;
	const chaseParsed =
		record.chase !== undefined
			? Coc7eChaseState.safeParse(record.chase)
			: null;
	const extras: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(record)) {
		if (!KNOWN_RULE_STATE_KEYS.has(key) && value !== undefined) {
			extras[key] = value;
		}
	}
	return {
		encounter: encounterParsed.success ? encounterParsed.data : null,
		attacks: attacksParsed?.success ? attacksParsed.data : [],
		chase: chaseParsed?.success ? chaseParsed.data : null,
		extras,
	};
}

/**
 * 组合 CoC 7e 运行态：无攻击卡、无追逐且无扩展字段时保持与既有 `Coc7eEncounterState | null` 完全一致，
 * 并始终保留 `encounter`、`attacks`、`chase` 与 `extras` 中的字段。
 */
export function composeCoc7eRuleState(
	encounter: Coc7eEncounterState | null,
	attacks: readonly Coc7eAttackCard[],
	extras?: Record<string, unknown>,
	chase?: Coc7eChaseState | null,
): unknown {
	const resolvedChase =
		chase !== undefined
			? chase
			: extras && "chase" in extras
				? (Coc7eChaseState.safeParse(extras.chase).data ?? null)
				: null;
	const cleanExtras = extras
		? Object.fromEntries(
				Object.entries(extras).filter(([key]) => key !== "chase"),
			)
		: undefined;
	const hasExtras = Boolean(cleanExtras && Object.keys(cleanExtras).length > 0);
	if (!encounter && attacks.length === 0 && !resolvedChase && !hasExtras)
		return null;
	if (encounter && attacks.length === 0 && !resolvedChase && !hasExtras)
		return encounter;
	return {
		...(cleanExtras ?? {}),
		...(encounter ?? {}),
		...(attacks.length > 0 ? { attacks: [...attacks] } : {}),
		...(resolvedChase ? { chase: resolvedChase } : {}),
	};
}
