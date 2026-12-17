import { z } from "zod";
import { MAX_WEAPON_AMMO } from "./ammo";
import {
	ChaseCautiousActionInput,
	ChaseHazardCheckActionInput,
	ChaseInitActionInput,
	ChaseMoveActionInput,
	ChaseNextRoundActionInput,
	ChaseSetLocationActionInput,
	ChaseUpdateParticipantActionInput,
} from "./chase";
import { Coc7eAttackMode, Coc7eDefenseChoice } from "./combat";
import {
	Coc7eFireMode,
	Coc7eRangeBand,
	Coc7eRangedModifiers,
	MAX_ATTACK_SHOTS,
} from "./ranged";
import {
	SanClearHistoryActionInput,
	SanClearInsanityActionInput,
	SanEndBoutActionInput,
	SanIntCheckActionInput,
	SanResetDailyActionInput,
	SanResolveMythosActionInput,
	SanStartBoutActionInput,
} from "./sanity";
import {
	SpellCastActionInput,
	SpellDismissActionInput,
	SpellResolveActionInput,
	SpellRevertActionInput,
} from "./spell-casting";
import { CharacterStatusFlag } from "./state";

/**
 * CoC 7e 专属规则动作（经通用 `rule:action` 指令提交，由 Coc7eRuleSystem.applyRuleAction 处理）。
 * 取代原先的 `check:san` / `check:spend-luck` / `luck:recover` 三个通用命令类型。
 */

const characterId = z.string().min(1).max(128);

/** 理智检定：GM 发起，"成功损失/失败损失"，如 "1/1d6" */
export const SanCheckActionInput = z.object({
	sanLossExpression: z.string().min(1).max(64),
	reason: z.string().max(120).optional(),
	hidden: z.boolean().optional(),
});
export type SanCheckActionInput = z.infer<typeof SanCheckActionInput>;

/** 玩家花费幸运修正最近一次自己的检定 */
export const SpendLuckActionInput = z.object({
	eventId: z.number().int().min(1),
	points: z.number().int().min(1).max(99),
});
export type SpendLuckActionInput = z.infer<typeof SpendLuckActionInput>;

const encounterCharacters = z.array(characterId).min(1).max(100);

export const Coc7eRuleAction = z.discriminatedUnion("action", [
	z.object({ action: z.literal("region-damage"), characterId, input: z.object({ amount: z.number().int().min(0).max(99) }) }),
	z.object({ action: z.literal("region-status"), characterId, input: z.object({ status: CharacterStatusFlag, active: z.boolean() }) }),
	z.object({
		action: z.literal("san-check"),
		characterId,
		input: SanCheckActionInput,
	}),
	z.object({
		action: z.literal("san-int-check"),
		characterId,
		input: SanIntCheckActionInput,
	}),
	z.object({
		action: z.literal("san-start-bout"),
		characterId,
		input: SanStartBoutActionInput,
	}),
	z.object({
		action: z.literal("san-end-bout"),
		characterId,
		input: SanEndBoutActionInput,
	}),
	z.object({
		action: z.literal("san-resolve-mythos"),
		characterId,
		input: SanResolveMythosActionInput,
	}),
	z.object({
		action: z.literal("san-reset-daily"),
		characterId,
		input: SanResetDailyActionInput,
	}),
	z.object({
		action: z.literal("san-clear-history"),
		characterId,
		input: SanClearHistoryActionInput,
	}),
	z.object({
		action: z.literal("san-clear-insanity"),
		characterId,
		input: SanClearInsanityActionInput,
	}),
	z.object({
		action: z.literal("spell-cast"),
		characterId,
		input: SpellCastActionInput,
	}),
	z.object({
		action: z.literal("spell-resolve"),
		characterId,
		input: SpellResolveActionInput,
	}),
	z.object({
		action: z.literal("spell-dismiss"),
		characterId,
		input: SpellDismissActionInput,
	}),
	z.object({
		action: z.literal("spell-revert"),
		characterId,
		input: SpellRevertActionInput,
	}),
	z.object({
		action: z.literal("spend-luck"),
		characterId,
		input: SpendLuckActionInput,
	}),
	z.object({
		action: z.literal("recover-luck"),
		characterId,
	}),
	/** DEX 顺序遭遇：仅 GM 可操作，开始时按 DEX 降序，就绪火器者按 DEX + 50 */
	z.object({
		action: z.literal("encounter-start"),
		input: z.object({
			characterIds: encounterCharacters,
			readiedFirearmIds: z.array(characterId).max(100).optional(),
			hiddenCharacterIds: z.array(characterId).max(100).optional(),
		}),
	}),
	z.object({ action: z.literal("encounter-next") }),
	z.object({ action: z.literal("encounter-end") }),
	z.object({
		action: z.literal("encounter-add"),
		characterId,
		input: z
			.object({
				firearmReady: z.boolean().optional(),
				hidden: z.boolean().optional(),
			})
			.optional(),
	}),
	z.object({ action: z.literal("encounter-remove"), characterId }),
	z.object({
		action: z.literal("encounter-set-firearm"),
		characterId,
		input: z.object({ ready: z.boolean() }),
	}),
	z.object({
		action: z.literal("encounter-hide"),
		characterId,
		input: z.object({ hidden: z.boolean() }),
	}),
	/** CoC 7e 多阶段攻击卡（近战与远程端到端） */
	z.object({
		action: z.literal("attack-start"),
		characterId,
		input: z.object({
			mode: Coc7eAttackMode.default("melee"),
			weaponIndex: z.number().int().min(0).max(99).nullable().optional(),
			targetCharacterId: characterId.nullable().optional(),
			targetCharacterIds: z.array(characterId).max(10).optional(),
			bonusDice: z.number().int().min(0).max(2).default(0),
			penaltyDice: z.number().int().min(0).max(2).default(0),
			hidden: z.boolean().optional(),
			fireMode: Coc7eFireMode.optional(),
			shotCount: z.number().int().min(1).max(MAX_ATTACK_SHOTS).optional(),
			burstRounds: z.number().int().min(1).max(30).optional(),
			distanceMeters: z.number().finite().min(0).max(10000).nullable().optional(),
			targetDistances: z.record(z.string(), z.number().finite().min(0).max(10000)).optional(),
			rangeBand: Coc7eRangeBand.optional(),
			modifiers: Coc7eRangedModifiers.partial().optional(),
		}),
	}),
	z.object({
		action: z.literal("attack-adjust-dice"),
		characterId,
		input: z.object({
			attackId: z.string().min(1).max(128),
			side: z.enum(["attack", "defense"]),
			kind: z.enum(["bonus", "penalty"]),
			shotId: z.string().min(1).max(64).optional(),
		}),
	}),
	z.object({
		action: z.literal("attack-reveal"),
		characterId,
		input: z.object({
			attackId: z.string().min(1).max(128),
		}),
	}),
	z.object({
		action: z.literal("attack-defend"),
		characterId,
		input: z.object({
			attackId: z.string().min(1).max(128),
			choice: Coc7eDefenseChoice,
			weaponIndex: z.number().int().min(0).max(99).nullable().optional(),
			bonusDice: z.number().int().min(0).max(2).default(0),
			penaltyDice: z.number().int().min(0).max(2).default(0),
		}),
	}),
	z.object({
		action: z.literal("attack-spend-luck"),
		characterId,
		input: z.object({
			attackId: z.string().min(1).max(128),
			side: z.enum(["attack", "defense"]),
			points: z.number().int().min(1).max(99),
			shotId: z.string().min(1).max(64).optional(),
		}),
	}),
	z.object({
		action: z.literal("attack-roll-damage"),
		characterId,
		input: z.object({
			attackId: z.string().min(1).max(128),
			shotId: z.string().min(1).max(64).optional(),
		}),
	}),
	z.object({
		action: z.literal("attack-apply-damage"),
		characterId: characterId.optional(),
		input: z.object({
			attackId: z.string().min(1).max(128),
			shotId: z.string().min(1).max(64).optional(),
			armor: z.number().int().min(0).max(99).optional(),
			ignoreArmor: z.boolean().optional(),
		}),
	}),
	z.object({
		action: z.literal("attack-reload"),
		characterId,
		input: z.object({
			weaponIndex: z.number().int().min(0).max(99),
			count: z.number().int().min(1).max(MAX_WEAPON_AMMO).optional(),
		}),
	}),
	z.object({
		action: z.literal("chase-init"),
		input: ChaseInitActionInput,
	}),
	z.object({
		action: z.literal("chase-start"),
	}),
	z.object({
		action: z.literal("chase-move"),
		characterId,
		input: ChaseMoveActionInput.optional(),
	}),
	z.object({
		action: z.literal("chase-cautious"),
		characterId,
		input: ChaseCautiousActionInput.optional(),
	}),
	z.object({
		action: z.literal("chase-hazard-check"),
		characterId,
		input: ChaseHazardCheckActionInput.optional(),
	}),
	z.object({
		action: z.literal("chase-set-location"),
		input: ChaseSetLocationActionInput,
	}),
	z.object({
		action: z.literal("chase-update-participant"),
		characterId,
		input: ChaseUpdateParticipantActionInput,
	}),
	z.object({
		action: z.literal("chase-next-round"),
		input: ChaseNextRoundActionInput.optional(),
	}),
	z.object({
		action: z.literal("chase-restart"),
	}),
	z.object({
		action: z.literal("chase-end"),
	}),
]);
export type Coc7eRuleAction = z.infer<typeof Coc7eRuleAction>;
/** 本规则识别的规则动作名；其余动作名由服务端视为不支持而非校验失败 */
export const COC7E_ACTION_NAMES: readonly string[] = Coc7eRuleAction.options.map(
	(option) => option.shape.action.value,
);

/** `rule:event` 的 kind：GM 幸运恢复检定 */
export const LUCK_RECOVERED_EVENT_KIND = "luck-recovered";

/**
 * 幸运恢复结算载荷。新事件为 `rule:event { ruleId: "coc7e", kind: "luck-recovered", payload }`；
 * 历史中的旧 `luck:recovered` 事件载荷（含 characterId）同形，客户端以 legacy 格式化函数渲染。
 */
export const LuckRecoveredPayload = z.object({
	characterName: z.string().nullable(),
	roll: z.number().int().min(1).max(100),
	luckBefore: z.number().int().min(0).max(99),
	luckAfter: z.number().int().min(0).max(99),
	gain: z.number().int().min(0).max(10),
});
export type LuckRecoveredPayload = z.infer<typeof LuckRecoveredPayload>;
