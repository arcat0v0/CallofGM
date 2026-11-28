import { z } from "zod";
import { ABILITIES, DAMAGE_TYPES, SKILLS, Condition } from "../gameplay";
import { EntryReference, LocalId, Name, PositiveInt } from "./fields";

export const EFFECT_MODES = [
	"custom",
	"multiply",
	"add",
	"downgrade",
	"upgrade",
	"override",
] as const;
const numeric = new Set([
	"armorClass",
	"speed",
	"maxHp",
	"attackBonus",
	"damageBonus",
	...ABILITIES.flatMap((key) => ["abilities." + key, "saves." + key]),
	...Object.keys(SKILLS).map((key) => "skills." + key),
]);
const flags = new Set([
	...["resistances", "immunities", "vulnerabilities"].flatMap((prefix) =>
		DAMAGE_TYPES.map((type) => prefix + "." + type),
	),
	...["advantage", "disadvantage"].flatMap((prefix) =>
		["attack", "check", "save"].map((kind) => prefix + "." + kind),
	),
]);
export const EFFECT_KEYS = [...numeric, ...flags];

export const EffectChange = z
	.strictObject({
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
	})
	.refine(
		({ key, value, mode }) =>
			numeric.has(key)
				? typeof value === "number" && Math.abs(value) <= 9999
				: flags.has(key) &&
					typeof value === "boolean" &&
					(mode === "custom" || mode === "override"),
		{ path: ["key"], message: "Unsupported effect key, value, or mode" },
	);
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
