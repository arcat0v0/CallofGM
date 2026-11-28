import type { RandomSource } from "@/platform/ports";
import { type RuleSystem, unsupportedRuleAction } from "./rule-system";

export interface SkillGrowthCapability<TSheet> {
	applySkillGrowthBatch(
		sheet: TSheet,
		gains: readonly { skillKey: string; delta: number }[],
	): {
		sheet: TSheet;
		applied: Array<{ skillKey: string; oldValue: number; newValue: number }>;
	};
}

/** 规则具备技能成长能力时返回该能力，否则 null（成长相关路由与生命周期据此门控） */
export function findSkillGrowthCapability<TSheet, TState>(
	rule: RuleSystem<TSheet, TState>,
): SkillGrowthCapability<TSheet> | null {
	return "applySkillGrowthBatch" in rule &&
		typeof rule.applySkillGrowthBatch === "function"
		? (rule as SkillGrowthCapability<TSheet>)
		: null;
}

export function requireSkillGrowthCapability<TSheet, TState>(
	rule: RuleSystem<TSheet, TState>,
): SkillGrowthCapability<TSheet> {
	const capability = findSkillGrowthCapability(rule);
	if (!capability) unsupportedRuleAction();
	return capability;
}

/**
 * 车卡属性生成（可选能力）：规则声明 GM 可在提交链接上设定的生成方式，
 * 并由服务端注入随机源一次性掷出结果。通用代码只保存/转发不透明 JSON。
 */
export interface CharacterCreationCapability {
	/** 校验并规范化 GM 提交的生成方式；非法时抛出校验错误 */
	parseCreationOptions(input: unknown): unknown;
	rollCreation(options: unknown, random: RandomSource): unknown;
	/** 结果中可供玩家选择的套数（无需选择时为 1） */
	creationChoiceCount(result: unknown): number;
	validateCreationSheet?(sheet: unknown, result: unknown, chosenIndex: number): void;
}

export function findCharacterCreationCapability<TSheet, TState>(
	rule: RuleSystem<TSheet, TState>,
): CharacterCreationCapability | null {
	if (
		"parseCreationOptions" in rule &&
		typeof rule.parseCreationOptions === "function" &&
		"rollCreation" in rule &&
		typeof rule.rollCreation === "function" &&
		"creationChoiceCount" in rule &&
		typeof rule.creationChoiceCount === "function"
	) {
		return rule as unknown as CharacterCreationCapability;
	}
	return null;
}
