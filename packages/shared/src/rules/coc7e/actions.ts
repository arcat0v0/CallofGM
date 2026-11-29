import { z } from "zod";
import { CharacterStatusFlag } from "./state";

/**
 * CoC 7e 专属规则动作（经通用 `rule:action` 指令提交，由 Coc7eRuleSystem.applyRuleAction 处理）。
 * 取代原先的 `check:san` / `check:spend-luck` / `luck:recover` 三个通用命令类型。
 */

const characterId = z.string().min(1).max(128);

/** 理智检定：GM 发起，"成功损失/失败损失"，如 "1/1d6" */
export const SanCheckActionInput = z.object({
	sanLossExpression: z.string().min(1).max(64),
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
