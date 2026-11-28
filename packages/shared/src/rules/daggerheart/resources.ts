import { z } from "zod";
import { Condition, Count, Id, Name, PositiveCount } from "./definitions";

export const DamageType = z.enum(["physical", "magic"]);
export const Defense = z.enum(["normal", "resistant", "immune"]);
export const Defenses = z.object({
	physical: Defense.default("normal"),
	magic: Defense.default("normal"),
});
export const RestKind = z.enum(["short", "long"]);
export const DowntimeMove = z.discriminatedUnion("move", [
	z.object({ move: z.literal("heal"), targetId: Id.optional() }),
	z.object({ move: z.literal("repair"), targetId: Id.optional() }),
	z.object({ move: z.literal("clearStress") }),
	z.object({
		move: z.literal("prepare"),
		together: z.boolean().default(false),
		note: z.string().trim().max(500).optional(),
	}),
	z.object({
		move: z.literal("project"),
		note: z.string().trim().min(1).max(500),
	}),
]);
export const RestPlan = z
	.object({
		kind: RestKind,
		moves: z.tuple([DowntimeMove, DowntimeMove]),
		// This order replaces the loadout; all other known cards stay in the vault.
		loadout: z.array(z.string().min(1).max(500)).max(5).optional(),
	})
	.refine(
		(plan) =>
			plan.kind === "long" ||
			plan.moves.every((move) => move.move !== "project"),
		{ message: "Projects require a long rest" },
	);
export type RestPlan = z.infer<typeof RestPlan>;

export const DeathMove = z.enum(["blazeOfGlory", "avoidDeath", "riskItAll"]);
export const DeathStatus = z.enum([
	"active",
	"fallen",
	"unconscious",
	"dead",
	"retired",
]);
export const DeathRecord = z.object({
	move: DeathMove,
	outcome: z.string().optional(),
	scar: z.boolean().default(false),
	hopeDie: Count.min(1).max(12).optional(),
	fearDie: Count.min(1).max(12).optional(),
	hpCleared: Count.optional(),
	stressCleared: Count.optional(),
	note: z.string().max(500).optional(),
});
export const RiskRecovery = z.object({
	hopeDie: Count.min(1).max(12),
	fearDie: Count.min(1).max(12),
});

export const SlotChange = z.strictObject({
	field: z.enum(["hpMarked", "stressMarked", "hope", "armorSlotsUsed"]),
	expected: Count,
	value: Count,
});

export const ResourceAction = z.discriminatedUnion("action", [
	z.object({ action: z.literal("set-slot-track"), input: SlotChange }),
	z.object({
		action: z.literal("apply-damage"),
		input: z.strictObject({
			amount: Count.max(10000),
			type: DamageType,
			direct: z.boolean().default(false),
			armor: z.boolean().default(false),
		}),
	}),
	z.object({
		action: z.literal("set-damage-variant"),
		input: z.strictObject({ massiveDamage: z.boolean() }),
	}),
	z.object({ action: z.literal("set-damage-defenses"), input: Defenses }),
	z.object({
		action: z.literal("mark-stress"),
		input: z.strictObject({ amount: PositiveCount.max(1000) }),
	}),
	z.object({
		action: z.literal("clear-stress"),
		input: z.strictObject({ amount: PositiveCount.max(1000) }),
	}),
	z.object({
		action: z.literal("condition"),
		input: z.discriminatedUnion("kind", [
			z.object({
				kind: z.literal("standard"),
				condition: Condition,
				active: z.boolean(),
			}),
			z.object({
				kind: z.literal("temporary"),
				condition: Name,
				active: z.boolean(),
			}),
			z.object({
				kind: z.literal("custom"),
				condition: Name,
				active: z.boolean(),
			}),
		]),
	}),
	z.object({ action: z.literal("rest-plan"), input: RestPlan }),
	z.object({
		action: z.literal("rest-resolve"),
		input: z.strictObject({
			kind: RestKind,
			interrupted: z.boolean().default(false),
		}),
	}),
	z.object({
		action: z.literal("death-move"),
		input: z.strictObject({
			move: DeathMove,
			note: z.string().trim().min(1).max(500).optional(),
		}),
	}),
	z.object({
		action: z.literal("risk-recovery"),
		input: z.strictObject({ hp: Count.max(12), stress: Count.max(12) }),
	}),
]);
export type ResourceAction = z.infer<typeof ResourceAction>;

export const DamageApplied = z.object({
	amount: Count,
	type: DamageType,
	direct: z.boolean(),
	defense: Defense,
	effectiveDamage: Count,
	severity: Count.max(4),
	armorSpent: z.boolean(),
	hpMarked: Count,
	hpTotal: Count,
});
export const StressChanged = z.object({
	delta: z.number().int(),
	overflowHp: Count,
	stressMarked: Count,
	vulnerable: z.boolean(),
});
export const RestResolved = z.object({
	kind: RestKind,
	requested: RestKind,
	interrupted: z.boolean(),
	fearDie: Count.min(1).max(4).optional(),
	fearGained: Count,
	fearHidden: z.boolean().optional(),
	moves: z.array(
		z.object({
			characterId: Id,
			targetId: Id,
			move: z.enum(["heal", "repair", "clearStress", "prepare", "project"]),
			amount: Count.optional(),
			die: Count.min(1).max(4).optional(),
			note: z.string().optional(),
		}),
	),
});
