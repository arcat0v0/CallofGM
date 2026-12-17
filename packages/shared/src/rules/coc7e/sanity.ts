import { z } from "zod";

/** 疯狂类型：临时疯狂 / 不定性疯狂 / 永久疯狂（SAN 归零） */
export const Coc7eInsanityKind = z.enum([
	"temporary",
	"indefinite",
	"permanent",
]);
export type Coc7eInsanityKind = z.infer<typeof Coc7eInsanityKind>;

/** 疯狂发作模式：实时（1d10 轮）或总结（1d10 小时） */
export const Coc7eMadnessBoutMode = z.enum(["realtime", "summary"]);
export type Coc7eMadnessBoutMode = z.infer<typeof Coc7eMadnessBoutMode>;

/** 疯狂发作计时单位 */
export const Coc7eMadnessBoutUnit = z.enum(["rounds", "hours"]);
export type Coc7eMadnessBoutUnit = z.infer<typeof Coc7eMadnessBoutUnit>;

/** 单次理智危机结算阶段 */
export const Coc7eSanityFlowPhase = z.enum([
	"pending_int",
	"madness_pending",
	"bout_active",
	"mythos_pending",
]);
export type Coc7eSanityFlowPhase = z.infer<typeof Coc7eSanityFlowPhase>;

/** 单次大量损失（>=5）后的智力检定结果 */
export const Coc7eSanityIntCheck = z.object({
	roll: z.number().int().min(1).max(100),
	target: z.number().int().min(0).max(99),
	success: z.boolean(),
});
export type Coc7eSanityIntCheck = z.infer<typeof Coc7eSanityIntCheck>;

/** 疯狂发作记录 */
export const Coc7eSanityBout = z.object({
	mode: Coc7eMadnessBoutMode,
	duration: z.number().int().min(1).max(10),
	unit: Coc7eMadnessBoutUnit,
	symptom: z.string().max(240).optional(),
	endedAt: z.number().int().optional(),
});
export type Coc7eSanityBout = z.infer<typeof Coc7eSanityBout>;

/** 进行中的理智检定→疯狂结算流程 */
export const Coc7eSanityFlow = z.object({
	id: z.string().min(1).max(64),
	reason: z.string().max(120).optional(),
	lossExpression: z.string().max(64),
	roll: z.number().int().min(1).max(100),
	success: z.boolean(),
	loss: z.number().int().min(0).max(99),
	sanBefore: z.number().int().min(0).max(99),
	sanAfter: z.number().int().min(0).max(99),
	dailyLossAfter: z.number().int().min(0).max(99),
	dailyThreshold: z.number().int().min(0).max(99),
	phase: Coc7eSanityFlowPhase,
	insanityKind: Coc7eInsanityKind.nullable(),
	intCheck: Coc7eSanityIntCheck.nullable().optional(),
	bout: Coc7eSanityBout.nullable().optional(),
	mythosGain: z.number().int().min(0).max(99).nullable().optional(),
	hidden: z.boolean().default(false),
	createdAt: z.number().int().optional(),
});
export type Coc7eSanityFlow = z.infer<typeof Coc7eSanityFlow>;

/** 历史条目最终结果 */
export const Coc7eSanityHistoryOutcome = z.enum([
	"none",
	"repressed",
	"temporary",
	"indefinite",
	"permanent",
	"superseded",
]);
export type Coc7eSanityHistoryOutcome = z.infer<
	typeof Coc7eSanityHistoryOutcome
>;

/** 单条理智遭遇历史 */
export const Coc7eSanityHistoryEntry = z.object({
	id: z.string().min(1).max(64),
	reason: z.string().max(120).optional(),
	lossExpression: z.string().max(64),
	roll: z.number().int().min(1).max(100),
	success: z.boolean(),
	loss: z.number().int().min(0).max(99),
	sanBefore: z.number().int().min(0).max(99),
	sanAfter: z.number().int().min(0).max(99),
	dailyLossAfter: z.number().int().min(0).max(99),
	dailyThreshold: z.number().int().min(0).max(99),
	outcome: Coc7eSanityHistoryOutcome,
	intCheck: Coc7eSanityIntCheck.nullable().optional(),
	bout: Coc7eSanityBout.nullable().optional(),
	mythosGain: z.number().int().min(0).max(99).default(0),
	hidden: z.boolean().default(false),
	recordedAt: z.number().int().optional(),
});
export type Coc7eSanityHistoryEntry = z.infer<typeof Coc7eSanityHistoryEntry>;

export const COC7E_SANITY_HISTORY_LIMIT = 50;

/** 角色团内理智追踪器（归属 CharacterSessionState，不占用 encounter ruleState） */
export const Coc7eSanityTracker = z.object({
	dailyStartSan: z.number().int().min(0).max(99),
	dailyLoss: z.number().int().min(0).max(99).default(0),
	dailyThresholdOverride: z.number().int().min(0).max(99).nullable().optional(),
	mythosGain: z.number().int().min(0).max(99).default(0),
	firstMythosInsanityDone: z.boolean().default(false),
	activeFlow: Coc7eSanityFlow.nullable().optional(),
	history: z
		.array(Coc7eSanityHistoryEntry)
		.max(COC7E_SANITY_HISTORY_LIMIT)
		.default([]),
});
export type Coc7eSanityTracker = z.infer<typeof Coc7eSanityTracker>;

/** 默认当日不定性疯狂阈值：当日起始 SAN 的 1/5（起始 > 0 时至少为 1，避免误用 0 阈值） */
export function coc7eDefaultDailyThreshold(dailyStartSan: number): number {
	const clamped = Math.min(99, Math.max(0, Math.trunc(dailyStartSan)));
	if (clamped <= 0) return 0;
	return Math.max(1, Math.floor(clamped / 5));
}

/** 当前生效的当日不定性疯狂阈值 */
export function coc7eEffectiveDailyThreshold(
	tracker: Pick<Coc7eSanityTracker, "dailyStartSan" | "dailyThresholdOverride">,
): number {
	if (
		typeof tracker.dailyThresholdOverride === "number" &&
		Number.isInteger(tracker.dailyThresholdOverride)
	) {
		return Math.min(99, Math.max(0, tracker.dailyThresholdOverride));
	}
	return coc7eDefaultDailyThreshold(tracker.dailyStartSan);
}

/** 构造初始团内理智追踪器 */
export function createInitialCoc7eSanityTracker(
	initialSan: number,
): Coc7eSanityTracker {
	const clamped = Math.min(99, Math.max(0, Math.trunc(initialSan)));
	return {
		dailyStartSan: clamped,
		dailyLoss: 0,
		dailyThresholdOverride: null,
		mythosGain: 0,
		firstMythosInsanityDone: false,
		activeFlow: null,
		history: [],
	};
}

/** 推荐的克苏鲁神话增长值：首次疯狂 +5，后续疯狂 +1 */
export function coc7eRecommendedMythosGain(
	tracker: Pick<Coc7eSanityTracker, "firstMythosInsanityDone">,
): number {
	return tracker.firstMythosInsanityDone ? 1 : 5;
}

// ── 规则动作载荷（经 actions.ts 接入 Coc7eRuleAction） ──

const flowId = z.string().min(1).max(64);

export const SanIntCheckActionInput = z
	.object({
		flowId: flowId.optional(),
		hidden: z.boolean().optional(),
	})
	.optional();
export type SanIntCheckActionInput = z.infer<typeof SanIntCheckActionInput>;

export const SanStartBoutActionInput = z.object({
	flowId: flowId.optional(),
	mode: Coc7eMadnessBoutMode,
	duration: z.number().int().min(1).max(10).optional(),
	symptom: z.string().max(240).optional(),
	hidden: z.boolean().optional(),
});
export type SanStartBoutActionInput = z.infer<typeof SanStartBoutActionInput>;

export const SanEndBoutActionInput = z
	.object({
		flowId: flowId.optional(),
		keepTempInsanity: z.boolean().optional(),
		hidden: z.boolean().optional(),
	})
	.optional();
export type SanEndBoutActionInput = z.infer<typeof SanEndBoutActionInput>;

export const SanResolveMythosActionInput = z.object({
	flowId: flowId.optional(),
	gain: z.number().int().min(0).max(99),
	keepHistory: z.boolean().default(true),
	hidden: z.boolean().optional(),
});
export type SanResolveMythosActionInput = z.infer<
	typeof SanResolveMythosActionInput
>;

export const SanResetDailyActionInput = z
	.object({
		startSan: z.number().int().min(0).max(99).optional(),
		threshold: z.number().int().min(0).max(99).nullable().optional(),
	})
	.optional();
export type SanResetDailyActionInput = z.infer<typeof SanResetDailyActionInput>;

export const SanClearHistoryActionInput = z
	.object({
		entryId: flowId.optional(),
	})
	.optional();
export type SanClearHistoryActionInput = z.infer<
	typeof SanClearHistoryActionInput
>;

export const SanClearInsanityActionInput = z
	.object({
		kind: z.enum(["temp_insanity", "indefinite_insanity", "all"]).default("all"),
	})
	.optional();
export type SanClearInsanityActionInput = z.infer<
	typeof SanClearInsanityActionInput
>;

// ── `rule:event` 事件定义 ──

export const SAN_FLOW_EVENT_KIND = "san-flow";

export const SanFlowEventStep = z.enum([
	"int-check",
	"bout-started",
	"bout-ended",
	"mythos-resolved",
	"daily-reset",
	"history-cleared",
	"insanity-cleared",
]);
export type SanFlowEventStep = z.infer<typeof SanFlowEventStep>;

export const SanFlowEventPayload = z.object({
	characterName: z.string().nullable(),
	step: SanFlowEventStep,
	insanityKind: Coc7eInsanityKind.nullable().optional(),
	reason: z.string().max(120).optional(),
	intRoll: z.number().int().min(1).max(100).optional(),
	intTarget: z.number().int().min(0).max(99).optional(),
	intSuccess: z.boolean().optional(),
	boutMode: Coc7eMadnessBoutMode.optional(),
	boutDuration: z.number().int().min(1).max(10).optional(),
	boutUnit: Coc7eMadnessBoutUnit.optional(),
	symptom: z.string().max(240).optional(),
	mythosGain: z.number().int().min(0).max(99).optional(),
	maxSanAfter: z.number().int().min(0).max(99).optional(),
	sanAfter: z.number().int().min(0).max(99).optional(),
	keepHistory: z.boolean().optional(),
	dailyStartSan: z.number().int().min(0).max(99).optional(),
	dailyThreshold: z.number().int().min(0).max(99).optional(),
	clearedKind: z.enum(["temp_insanity", "indefinite_insanity", "all"]).optional(),
});
export type SanFlowEventPayload = z.infer<typeof SanFlowEventPayload>;
