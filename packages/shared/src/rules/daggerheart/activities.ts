import { z } from "zod";
import { Count, Id, PositiveCount, Trait } from "./definitions";

export const ModifierField = z.union([
	Trait,
	z.enum(["evasion", "major", "severe", "armorScore", "proficiency"]),
]);
export const Duration = z.discriminatedUnion("kind", [
	z.object({ kind: z.literal("scene") }),
	z.object({ kind: z.literal("rest") }),
	z.object({ kind: z.literal("uses"), remaining: PositiveCount.max(100) }),
	z.object({ kind: z.literal("countdown"), countdownId: Id }),
]);
export const ActiveModifier = z.object({
	field: ModifierField,
	delta: z.number().int().min(-100).max(100),
	duration: Duration,
	sceneId: Id.nullable(),
});
export const ActivitySource = z.discriminatedUnion("kind", [
	z.object({ kind: z.enum(["community", "adversary"]) }),
	z.object({ kind: z.enum(["ancestry", "inventory"]), index: Count }),
	z.object({ kind: z.enum(["class", "subclass"]), multiclass: z.literal(true).optional() }),
	z.object({ kind: z.literal("domainCard"), key: z.string().min(1).max(500) }),
]);
export const ActivityAction = z.discriminatedUnion("action", [
	z.object({
		action: z.literal("use-activity"),
		input: z.object({
			source: ActivitySource,
			featureId: Id.optional(),
			activityId: Id.optional(),
			targetIds: z
				.array(Id)
				.max(30)
				.refine((ids) => new Set(ids).size === ids.length)
				.default([]),
		}),
	}),
	z.object({
		action: z.literal("recall-domain-card"),
		input: z.object({
			key: z.string().min(1).max(500),
			replace: z.string().min(1).max(500).optional(),
		}),
	}),
]);
export const ActivityResolved = z.object({
	name: z.string(),
	description: z.string(),
	targets: z.array(z.string()),
	results: z.array(
		z.object({
			kind: z.string(),
			target: z.string(),
			amount: z.number().optional(),
			detail: z.string().optional(),
		}),
	),
});
