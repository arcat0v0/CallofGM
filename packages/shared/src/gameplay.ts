import { z } from "zod";
import { DICE_SCRIPT_MAX_LENGTH, DiceRollResult } from "./dice";
import { TurnTrackerView } from "./turn-tracker";

// ---------- commands ----------

export const RollDiceCommand = z.object({
	expression: z.string().trim().min(1).max(DICE_SCRIPT_MAX_LENGTH),
	comment: z.string().max(200).optional(),
	hidden: z.boolean().optional(),
});
export type RollDiceCommand = z.infer<typeof RollDiceCommand>;

/** 规则专属的鉴定选项（难度、奖惩骰、优劣势等）一律放在 options，由所属规则校验 */
export const PerformCheckCommand = z.object({
	characterId: z.string().min(1),
	skillKey: z.string().min(1).max(64),
	hidden: z.boolean().optional(),
	ruleId: z.string().min(1).max(32).optional(),
	options: z.unknown().optional(),
});
export type PerformCheckCommand = z.infer<typeof PerformCheckCommand>;

export const CreateCheckRequestCommand = z.object({
	characterId: z.string().min(1),
	skillKey: z.string().min(1).max(64),
	hidden: z.boolean().optional(),
	ruleId: z.string().min(1).max(32).optional(),
	options: z.unknown().optional(),
});
export type CreateCheckRequestCommand = z.infer<
	typeof CreateCheckRequestCommand
>;

export const RespondCheckRequestCommand = z.object({
	requestId: z.string().min(1),
});
export type RespondCheckRequestCommand = z.infer<
	typeof RespondCheckRequestCommand
>;

export const RuleActionCommand = z.object({
	action: z.string().min(1).max(64),
	characterId: z.string().min(1).max(128).optional(),
	input: z.unknown().optional(),
});
export type RuleActionCommand = z.infer<typeof RuleActionCommand>;

/**
 * Event payload: rule:state-changed。同一次变更按受众拆成两条事件：
 * GM 收到完整状态与 GM 视图，其余连接只收到经规则过滤的状态与玩家视图。
 */
export const RuleStateChangedEvent = z.object({
	ruleId: z.string(),
	state: z.unknown().nullable(),
	turnTracker: TurnTrackerView.nullable().optional(),
});
export type RuleStateChangedEvent = z.infer<typeof RuleStateChangedEvent>;

/** GM 编辑角色团内状态。edit 的字段与校验由角色所属规则的 applyGmStateEdit 定义。 */
export const EditCharacterStateCommand = z.object({
	characterId: z.string().min(1),
	edit: z.record(z.string(), z.unknown()),
});
export type EditCharacterStateCommand = z.infer<
	typeof EditCharacterStateCommand
>;

export const UpdateNpcStateVisibilityCommand = z.object({
	characterId: z.string().min(1),
	fields: z.array(z.string().min(1).max(32)).max(16).default([]),
});
export type UpdateNpcStateVisibilityCommand = z.infer<
	typeof UpdateNpcStateVisibilityCommand
>;

// ---------- events & DTO ----------

/** Event payload: dice:rolled */
export const DiceRolledEvent = z.object({
	rollerType: z.enum(["gm", "player"]),
	rollerId: z.string().nullable(),
	characterId: z.string().nullable(),
	characterName: z.string().nullable(),
	hidden: z.boolean(),
	result: DiceRollResult,
});
export type DiceRolledEvent = z.infer<typeof DiceRolledEvent>;

/** Event payload: dice:sealed。玩家侧封存提示，绝不包含掷骰结果或目标身份。 */
export const DiceSealedEvent = z.object({
	activityType: z.enum(["dice:rolled", "check:resolved"]),
	rollerType: z.literal("gm"),
	hidden: z.literal(true),
});
export type DiceSealedEvent = z.infer<typeof DiceSealedEvent>;

export const CheckRequestDto = z.object({
	id: z.string(),
	sessionId: z.string(),
	characterId: z.string(),
	skillKey: z.string(),
	hidden: z.boolean(),
	/** 规则校验后的鉴定选项；旧版请求的难度/奖惩骰已回填到这里 */
	options: z.unknown().optional(),
	status: z.enum(["pending", "resolved"]),
	createdAt: z.number().int(),
});
export type CheckRequestDto = z.infer<typeof CheckRequestDto>;

/** Event payload: check:requested（visibility = 目标 PC） */
export const CheckRequestedEvent = z.object({
	request: CheckRequestDto,
});
export type CheckRequestedEvent = z.infer<typeof CheckRequestedEvent>;

/** Event payload: check:resolved。result 为规则专属 JSON（CoC 7e: SkillCheckResult / SanCheckResult） */
export const CheckResolvedEvent = z.object({
	/** 判定所属规则（团的 ruleId）；旧事件无此字段，客户端回退到角色/团规则 */
	ruleId: z.string().optional(),
	requestId: z.string().nullable(),
	characterId: z.string(),
	characterName: z.string().nullable(),
	skillKey: z.string(),
	hidden: z.boolean(),
	result: z.unknown(),
});
export type CheckResolvedEvent = z.infer<typeof CheckResolvedEvent>;

/** Event payload: check:amended。对同一条检定事件的修正结果，客户端按 amendsEventId 原地替换。 */
export const CheckAmendedEvent = z.object({
	ruleId: z.string().optional(),
	amendsEventId: z.number().int().min(1),
	characterId: z.string(),
	characterName: z.string().nullable(),
	skillKey: z.string(),
	hidden: z.boolean(),
	result: z.unknown(),
});
export type CheckAmendedEvent = z.infer<typeof CheckAmendedEvent>;

/**
 * Event payload: rule:event。规则专属的结算事件（如 CoC 幸运恢复），
 * 通用层只转发与持久化，`kind` 与 `payload` 由 `ruleId` 对应规则解释与渲染。
 */
export const RuleEvent = z.object({
	ruleId: z.string().min(1).max(32),
	kind: z.string().min(1).max(64),
	characterId: z.string().min(1).max(128).optional(),
	payload: z.unknown(),
});
export type RuleEvent = z.infer<typeof RuleEvent>;

/** Event payload: state:changed。state 为规则专属团内状态 JSON */
export const CharacterStateChangedEvent = z.object({
	characterId: z.string(),
	kind: z.enum(["pc", "npc"]),
	state: z.unknown(),
	publicState: z.unknown().nullable().optional(),
	publicStateFields: z.array(z.string()).optional(),
	/** 阈值提示（如单次 SAN 损失 >= 5），仅随 gmOnly 事件携带 */
	hints: z.array(z.string()).optional(),
});
export type CharacterStateChangedEvent = z.infer<
	typeof CharacterStateChangedEvent
>;

export const CharacterPublicStateChangedEvent = z.object({
	characterId: z.string(),
	kind: z.enum(["pc", "npc"]),
	state: z.unknown(),
});
export type CharacterPublicStateChangedEvent = z.infer<
	typeof CharacterPublicStateChangedEvent
>;

export const NpcStateVisibilityChangedEvent = z.object({
	characterId: z.string(),
	kind: z.enum(["npc"]),
	state: z.unknown(),
	publicState: z.unknown().nullable(),
	publicStateFields: z.array(z.string()),
});
export type NpcStateVisibilityChangedEvent = z.infer<
	typeof NpcStateVisibilityChangedEvent
>;
