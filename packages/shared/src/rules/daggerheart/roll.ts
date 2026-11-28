import { z } from "zod";
import { Count, Id, Trait } from "./definitions";

const uniqueIds = z
	.array(Id)
	.max(20)
	.refine((ids) => new Set(ids).size === ids.length);
const modifier = z.number().int().min(-1000).max(1000);
const difficulty = Count.max(1000);
export const RollOptions = z.strictObject({
	trait: Trait.optional(),
	experiences: uniqueIds.default([]),
	advantage: Count.max(20).default(0),
	disadvantage: Count.max(20).default(0),
	modifier: modifier.default(0),
	difficulty: difficulty.optional(),
});
export type RollOptions = z.infer<typeof RollOptions>;

export const DamageInput = z.strictObject({
	count: z.number().int().min(1).max(50),
	faces: z.union([
		z.literal(4),
		z.literal(6),
		z.literal(8),
		z.literal(10),
		z.literal(12),
		z.literal(20),
	]),
	modifier: modifier.default(0),
});
export type DamageInput = z.infer<typeof DamageInput>;

const AttackOptions = RollOptions.omit({
	trait: true,
	difficulty: true,
}).extend({
	targetId: Id,
	weapon: z.enum(["primary", "secondary"]),
	spellcastSource: z.enum(["primary", "multiclass"]).optional(),
});
const Participant = z.object({ characterId: Id, options: RollOptions });
export const RollAction = z.discriminatedUnion("action", [
	z.object({ action: z.literal("damage-roll"), input: DamageInput }),
	z.object({
		action: z.literal("adversary-attack"),
		input: z.strictObject({
			targetId: Id,
			bonus: modifier,
			damage: DamageInput.optional(),
		}),
	}),
	z.object({
		action: z.literal("group-roll"),
		input: z.strictObject({
			leader: RollOptions,
			participants: z.array(Participant).min(1).max(20),
		}),
	}),
	z.object({
		action: z.literal("help-roll"),
		input: z.strictObject({
			leader: RollOptions,
			helperIds: uniqueIds.min(1),
		}),
	}),
	z.object({
		action: z.literal("tag-team-start"),
		input: z.strictObject({
			partnerId: Id,
			initiator: RollOptions,
			partner: RollOptions,
			attack: z
				.object({
					targetId: Id,
					initiatorWeapon: z.enum(["primary", "secondary"]),
					partnerWeapon: z.enum(["primary", "secondary"]),
				})
				.optional(),
		}),
	}),
	z.object({
		action: z.literal("tag-team-choose"),
		input: z.strictObject({
			choice: z.enum(["initiator", "partner"]),
			damageType: z.enum(["physical", "magic"]).optional(),
		}),
	}),
]);

export const AttackInput = AttackOptions;
export const DamageResult = DamageInput.extend({
	dice: z.array(Count),
	criticalBonus: Count,
	total: Count,
	damageType: z.enum(["physical", "magic"]).optional(),
});
export type DamageResult = z.infer<typeof DamageResult>;
export const DualityResult = z.object({
	mode: z.enum(["action", "reaction", "attack"]),
	hopeDie: Count.min(1).max(12),
	fearDie: Count.min(1).max(12),
	total: z.number().int(),
	target: difficulty.nullable(),
	success: z.boolean().nullable(),
	outcome: z.enum(["critical", "hope", "fear"]),
	trait: Trait.optional(),
	advantageDie: z.number().int().min(-6).max(6),
	experienceCost: Count,
	hopeDelta: z.number().int(),
	fearDelta: Count,
	fearHidden: z.boolean().optional(),
	stressDelta: z.number().int(),
	spotlightPass: z.boolean(),
	damage: DamageResult.optional(),
});
export type DualityResult = z.infer<typeof DualityResult>;
export const AdversaryResult = z.object({
	die: Count.min(1).max(20),
	total: z.number().int(),
	target: Count,
	success: z.boolean(),
	damage: DamageResult.optional(),
});
export const TypedDamageInput = DamageInput.extend({
	damageType: z.enum(["physical", "magic"]),
});
export const PendingTagTeam = z.object({
	partnerId: Id,
	initiator: DualityResult,
	partner: DualityResult,
	damage: z.tuple([TypedDamageInput, TypedDamageInput]).optional(),
});
export const TagTeamResult = z.object({
	result: DualityResult,
	partnerHopeDelta: z.number().int(),
	selected: z.enum(["initiator", "partner"]),
	damage: z
		.object({
			parts: z.array(DamageResult),
			damageType: z.enum(["physical", "magic"]),
			total: Count,
		})
		.optional(),
});
export const GroupRollDetails = z.object({
	groupModifier: z.number().int(),
	helperDice: z.array(Count.min(1).max(6)),
});

export function parseDamageExpression(expression: string): DamageInput | null {
	const parts = /^(\d*)d(\d+)([+-]\d+)?$/i.exec(expression);
	if (!parts) return null;
	const result = DamageInput.safeParse({
		count: Number(parts[1] || 1),
		faces: Number(parts[2]),
		modifier: Number(parts[3] ?? 0),
	});
	return result.success ? result.data : null;
}
