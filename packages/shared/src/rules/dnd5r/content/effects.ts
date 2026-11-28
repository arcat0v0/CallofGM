import { z } from "zod";
import { Condition } from "../gameplay";
import { EntryReference, LocalId, Name, PositiveInt } from "./fields";

export const EffectChange = z.strictObject({
	key: z.string().min(1).max(256),
	mode: z.enum([
		"add",
		"multiply",
		"override",
		"upgrade",
		"downgrade",
		"custom",
	]),
	value: z.union([z.string().max(500), z.number(), z.boolean()]),
	priority: z.number().int().optional(),
});
export type EffectChange = z.infer<typeof EffectChange>;

export const SpecialExpiry = z.enum([
	"startOfSourceTurn",
	"endOfSourceTurn",
	"startOfTargetTurn",
	"endOfTargetTurn",
	"shortRest",
	"longRest",
	"combatEnd",
	"concentrationEnd",
	"manual",
]);

export const EffectDuration = z.strictObject({
	turns: PositiveInt.optional(),
	rounds: PositiveInt.optional(),
	seconds: z.number().positive().optional(),
	special: z.array(SpecialExpiry).min(1).optional(),
});
export type EffectDuration = z.infer<typeof EffectDuration>;

export const ActiveEffect = z.strictObject({
	id: LocalId,
	name: Name,
	changes: z.array(EffectChange),
	duration: EffectDuration.optional(),
	origin: EntryReference.optional(),
	// 此定义随施放者的专注结束而移除；运行时实例 ID 由执行器分配。
	concentration: z.boolean().optional(),
	statuses: z.array(Condition).optional(),
	icon: z.string().min(1).max(300).optional(),
});
export type ActiveEffect = z.infer<typeof ActiveEffect>;
