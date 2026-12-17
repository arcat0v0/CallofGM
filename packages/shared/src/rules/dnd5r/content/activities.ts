import { z } from "zod";
import { Ability, DamageType, Skill } from "../gameplay";
import { SpecialExpiry } from "./effects";
import {
	Description,
	DistanceUnit,
	EntryReference,
	Formula,
	LocalId,
	Name,
	PositiveInt,
	SpellLevel,
	Uses,
	hasUniqueIds,
} from "./fields";

export const Activation = z.strictObject({
	type: z.enum([
		"action",
		"bonusAction",
		"reaction",
		"legendary",
		"lair",
		"special",
		"free",
		"minute",
		"hour",
		"day",
	]),
	cost: PositiveInt.optional(),
	condition: Description.optional(),
});

export const Consumption = z.discriminatedUnion("type", [
	z.strictObject({
		type: z.literal("resource"),
		resourceId: LocalId,
		amount: PositiveInt,
	}),
	z.strictObject({
		type: z.literal("spellSlot"),
		level: SpellLevel.min(1).optional(),
		amount: PositiveInt,
	}),
	z.strictObject({
		type: z.literal("ammo"),
		item: EntryReference.optional(),
		amount: PositiveInt,
	}),
	z.strictObject({
		type: z.literal("uses"),
		pool: z.enum(["activity", "item"]),
		item: EntryReference.optional(),
		amount: PositiveInt,
	}),
]);

export const ActivityTarget = z.strictObject({
	type: z
		.enum(["self", "creature", "ally", "enemy", "object", "point", "space"])
		.optional(),
	count: PositiveInt.optional(),
	template: z
		.strictObject({
			shape: z.enum([
				"circle",
				"cone",
				"cube",
				"cylinder",
				"line",
				"rectangle",
				"sphere",
				"square",
				"wall",
			]),
			size: z.number().positive(),
			width: z.number().positive().optional(),
			height: z.number().positive().optional(),
			unit: DistanceUnit,
		})
		.optional(),
});

export const ActivityRange = z.discriminatedUnion("type", [
	z
		.strictObject({
			type: z.literal("distance"),
			value: z.number().positive(),
			long: z.number().positive().optional(),
			unit: DistanceUnit,
		})
		.refine(({ value, long }) => long === undefined || long >= value, {
			path: ["long"],
			message: "Long range must be at least the normal range",
		}),
	z.strictObject({
		type: z.enum(["self", "touch", "sight", "unlimited", "special"]),
	}),
]);

export const ActivityDuration = z
	.strictObject({
		unit: z.enum([
			"instant",
			"turn",
			"round",
			"second",
			"minute",
			"hour",
			"day",
			"week",
			"month",
			"year",
			"permanent",
			"special",
		]),
		value: PositiveInt.optional(),
		concentration: z.boolean().optional(),
		expiry: z.array(SpecialExpiry).optional(),
	})
	.refine(
		({ unit, value }) => {
			const timed =
				unit !== "instant" && unit !== "permanent" && unit !== "special";
			return timed === (value !== undefined);
		},
		{
			path: ["value"],
			message: "Only timed durations require a positive value",
		},
	);

export const ActivityScaling = z.strictObject({
	type: z.enum(["spellLevel", "characterLevel"]),
	formula: Formula,
});

export const DamagePart = z.strictObject({
	formula: Formula,
	type: DamageType,
	scaling: ActivityScaling.optional(),
});
export type DamagePart = z.infer<typeof DamagePart>;
const DamageParts = z.array(DamagePart).min(1);

const ActivityBase = z.strictObject({
	id: LocalId,
	name: Name.optional(),
	description: Description.optional(),
	activation: Activation.optional(),
	consumption: z.array(Consumption).optional(),
	uses: Uses.optional(),
	target: ActivityTarget.optional(),
	range: ActivityRange.optional(),
	duration: ActivityDuration.optional(),
	effectIds: z.array(LocalId).optional(),
});

export const Activity = z.discriminatedUnion("type", [
	ActivityBase.extend({
		type: z.literal("attack"),
		attack: z.strictObject({
			type: z.enum(["melee", "ranged"]),
			source: z.enum(["weapon", "spell", "unarmed"]),
			ability: Ability.optional(),
			bonus: z.union([z.number().int(), Formula]).optional(),
			proficient: z.boolean().optional(),
		}),
		damage: DamageParts.optional(),
	}),
	ActivityBase.extend({ type: z.literal("damage"), damage: DamageParts }),
	ActivityBase.extend({
		type: z.literal("heal"),
		healing: z.strictObject({
			type: z.enum(["hp", "tempHp"]),
			formula: Formula,
			scaling: ActivityScaling.optional(),
		}),
	}),
	ActivityBase.extend({
		type: z.literal("save"),
		save: z.strictObject({
			abilities: z.array(Ability).min(1),
			dc: z.union([PositiveInt, Formula]).optional(),
			onSuccess: z.enum(["none", "half", "full"]).optional(),
		}),
		damage: DamageParts.optional(),
	}),
	ActivityBase.extend({
		type: z.literal("check"),
		check: z.strictObject({
			abilities: z.array(Ability).min(1),
			skills: z.array(Skill).optional(),
			tool: EntryReference.optional(),
			dc: z.union([PositiveInt, Formula]).optional(),
		}),
	}),
	ActivityBase.extend({ type: z.literal("utility"), roll: Formula.optional() }),
	ActivityBase.extend({
		type: z.literal("summon"),
		summons: z
			.array(
				z.strictObject({
					creature: EntryReference,
					count: z.union([PositiveInt, Formula]),
				}),
			)
			.min(1),
	}),
]);
export type Activity = z.infer<typeof Activity>;

export const ActivityList = z
	.array(Activity)
	.refine(hasUniqueIds, "Duplicate activity IDs");
