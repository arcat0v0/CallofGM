import { z } from "zod";
import { ContentPackId } from "../../content-packs";

export const TRAITS = [
	"agility",
	"strength",
	"finesse",
	"instinct",
	"presence",
	"knowledge",
] as const;
export const Trait = z.enum(TRAITS);
export type Trait = z.infer<typeof Trait>;
export const Condition = z.enum(["hidden", "restrained", "vulnerable"]);
export type Condition = z.infer<typeof Condition>;
export const RangeBand = z.enum([
	"melee",
	"veryClose",
	"close",
	"far",
	"veryFar",
]);
export type RangeBand = z.infer<typeof RangeBand>;
export const Level = z.number().int().min(1).max(10);
export const Tier = z.union([
	z.literal(1),
	z.literal(2),
	z.literal(3),
	z.literal(4),
]);
export const Count = z.number().int().nonnegative();
export const PositiveCount = Count.min(1);
export const Id = z.string().min(1).max(128);
export const Name = z.string().trim().min(1).max(200);
export const Hope = Count.max(6);
export const EntryReference = z.strictObject({
	packId: ContentPackId,
	entryId: Id,
});
export type EntryReference = z.infer<typeof EntryReference>;
export const DamageThresholds = z
	.object({ major: Count, severe: Count })
	.refine(({ major, severe }) => severe >= major, {
		path: ["severe"],
		message: "Severe threshold must be at least the major threshold",
	});

export function tierForLevel(level: number): z.infer<typeof Tier> {
	if (level === 1) return 1;
	if (level <= 4) return 2;
	if (level <= 7) return 3;
	return 4;
}
