import { z } from "zod";
import { Count, EntryReference, Id, Name, PositiveCount } from "./definitions";

export const Visibility = z.enum(["public", "gm"]);
export const COUNTDOWN_OUTCOMES = [
	"failureFear",
	"failureHope",
	"successFear",
	"successHope",
	"critical",
] as const;
const Step = Count.max(3);
export const DynamicCountdown = z.object({
	preset: z.enum(["progress", "consequence"]).default("progress"),
	steps: z.partialRecord(z.enum(COUNTDOWN_OUTCOMES), Step).default({}),
});
export const CountdownInput = z
	.object({
		name: Name,
		current: Count.max(10000),
		max: PositiveCount.max(10000),
		type: z.enum(["standard", "dynamic", "looping"]),
		visibility: Visibility.default("public"),
		dynamic: DynamicCountdown.prefault({}),
	})
	.refine(({ current, max }) => current <= max, {
		path: ["current"],
		message: "Countdown exceeds maximum",
	});
export const Countdown = CountdownInput.safeExtend({ id: Id });
export type Countdown = z.infer<typeof Countdown>;
const Reason = z.string().trim().min(1).max(500);

export const GmAction = z.discriminatedUnion("action", [
	z.object({
		action: z.literal("fear-adjust"),
		input: z.object({
			operation: z.enum(["spend", "gain"]),
			amount: PositiveCount.max(12),
			reason: Reason,
		}),
	}),
	z.object({
		action: z.literal("fear-visibility"),
		input: z.object({ visibility: Visibility }),
	}),
	z.object({ action: z.literal("countdown-create"), input: CountdownInput }),
	z.object({ action: z.literal("countdown-edit"), input: Countdown }),
	z.object({
		action: z.literal("countdown-delete"),
		input: z.object({ id: Id }),
	}),
	z.object({
		action: z.literal("countdown-tick"),
		input: z.object({ id: Id, amount: PositiveCount.max(100).default(1) }),
	}),
	z.object({
		action: z.literal("use-gm-feature"),
		input: z.object({
			entry: EntryReference,
			type: z.enum(["adversary", "environment"]),
			featureId: Id,
			activityId: Id.optional(),
		}),
	}),
]);
export const FearAdjusted = z.object({
	delta: z.number().int(),
	current: Count.max(12),
	reason: Reason,
});
export const CountdownCompleted = z.object({
	id: Id,
	name: Name,
	completions: PositiveCount,
});
export const GmFeatureUsed = z.object({
	type: z.enum(["adversary", "environment"]),
	name: Name,
	description: z.string(),
	activity: Name.optional(),
});
