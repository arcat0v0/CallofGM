import { z } from "zod";
import { ContentPackId } from "../../../content-packs";

export const LocalId = z.string().min(1).max(128);
export const Name = z.string().min(1).max(300);
export const Description = z.string().max(20000);
export const Formula = z.string().trim().min(1).max(500);
export const PositiveInt = z.number().int().positive();
export const NonnegativeInt = z.number().int().nonnegative();
export const Level = z.number().int().min(1).max(20);
export const SpellLevel = z.number().int().min(0).max(9);

/** 缺省 packId 指向当前条目所在的内容包。 */
export const EntryReference = z.strictObject({
	entryId: LocalId,
	packId: ContentPackId.optional(),
});
export type EntryReference = z.infer<typeof EntryReference>;

export const DistanceUnit = z.enum(["foot", "mile", "meter", "kilometer"]);
export const CreatureSize = z.enum([
	"tiny",
	"small",
	"medium",
	"large",
	"huge",
	"gargantuan",
]);

export const Recharge = z.discriminatedUnion("type", [
	z.strictObject({
		type: z.enum(["shortRest", "longRest", "dawn", "dusk", "day"]),
		formula: Formula.optional(),
	}),
	z.strictObject({
		type: z.literal("roll"),
		minimum: z.number().int().min(2).max(6),
	}),
]);
export const Uses = z.strictObject({
	max: z.union([PositiveInt, Formula]),
	recharge: Recharge.optional(),
	additionalRecharge: z.array(Recharge).max(10).optional(),
});

export function hasUniqueIds(items: readonly { id: string }[]): boolean {
	return new Set(items.map(({ id }) => id)).size === items.length;
}
