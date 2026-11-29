import { z } from "zod";

/**
 * CoC 7e DEX 顺序遭遇的运行态（存于 `sessions.rule_state_json`）。
 * 行动顺序按 DEX 降序；持有就绪火器者按 DEX + 50 排序（CoC 7e 规则书：火器战斗）。
 */
export const COC7E_READIED_FIREARM_DEX_BONUS = 50;

export const Coc7eCombatant = z.object({
	characterId: z.string().min(1).max(128),
	name: z.string(),
	kind: z.enum(["pc", "npc"]),
	/** 角色 DEX 属性值（加入遭遇时读取） */
	dex: z.number().int().min(0).max(999),
	/** 持枪就绪：行动顺序按 DEX + 50 计 */
	firearmReady: z.boolean().default(false),
	/** GM 隐藏的参战者，服务端对玩家过滤 */
	hidden: z.boolean().default(false),
});
export type Coc7eCombatant = z.infer<typeof Coc7eCombatant>;

export const Coc7eEncounterState = z.object({
	round: z.number().int().positive(),
	/** 当前行动者在 combatants 中的下标 */
	turnIndex: z.number().int().nonnegative(),
	combatants: z.array(Coc7eCombatant).min(1).max(100),
});
export type Coc7eEncounterState = z.infer<typeof Coc7eEncounterState>;

/** 用于排序与展示的行动顺序值 */
export function coc7eCombatantOrder(
	combatant: Pick<Coc7eCombatant, "dex" | "firearmReady">,
): number {
	return (
		combatant.dex + (combatant.firearmReady ? COC7E_READIED_FIREARM_DEX_BONUS : 0)
	);
}
