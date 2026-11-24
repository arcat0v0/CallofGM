import { z } from "zod";

/**
 * 回合/战斗顺序的通用视图。通用层只负责「谁在场、谁在行动」的展示与同步；
 * 先攻、聚光灯、DEX 顺序等判定与状态推进全部由规则实现，并经 `rule:action` 驱动。
 */
export const TurnCombatant = z.object({
	/** 参战者 ID，由规则生成且稳定 */
	id: z.string().min(1).max(128),
	characterId: z.string().min(1).max(128).nullable(),
	/** 地图 token（P2 起填写） */
	tokenId: z.string().min(1).max(128).nullable(),
	name: z.string(),
	kind: z.enum(["pc", "npc"]),
	/** GM 隐藏的参战者；服务端对非 GM 视图过滤，GM 视图保留以便取消隐藏 */
	hidden: z.boolean(),
	/** 当前行动者（聚光灯等规则可有多人） */
	acting: z.boolean(),
	/** 先攻值 / DEX 等排序值，无则 null */
	order: z.number().nullable(),
	/** 规则提供的短标签，如「已行动」「延迟」 */
	badges: z.array(z.string()),
});
export type TurnCombatant = z.infer<typeof TurnCombatant>;

export const TurnTrackerView = z.object({
	/** 规则自定义的模式标识，如 "initiative" | "spotlight" | "dex-order" */
	mode: z.string().min(1).max(32),
	round: z.number().int().nullable(),
	active: z.boolean(),
	combatants: z.array(TurnCombatant),
});
export type TurnTrackerView = z.infer<typeof TurnTrackerView>;
