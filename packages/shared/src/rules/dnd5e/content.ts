import { z } from "zod";
import { Ability, Skill } from "./gameplay";
import { AbilityScores } from "./sheet";

export const ReferenceEntryData = z.object({
	summary: z.string().max(2000).optional(),
	body: z.string().max(20000).optional(),
	fields: z
		.record(
			z.string().min(1).max(64),
			z.union([z.string().max(500), z.number(), z.boolean()]),
		)
		.optional(),
});
export type ReferenceEntryData = z.infer<typeof ReferenceEntryData>;

export const RaceEntryData = z.object({
	speed: z.number().int().nonnegative(),
	abilityIncreases: z.partialRecord(Ability, z.number().int().min(1).max(2)),
});
export const BackgroundEntryData = z.strictObject({
	skills: z.array(Skill).max(2),
});
export const SpellEntryData = z.object({
	level: z.number().int().min(0).max(9),
	school: z.string().min(1).max(64),
	description: z.string().max(20000).optional(),
});
export const MonsterEntryData = z.object({
	abilities: AbilityScores,
	armorClass: z.number().int().positive(),
	maxHp: z.number().int().positive(),
	challengeRating: z.string().min(1).max(16),
});

export const contentEntrySchemas = {
	reference: ReferenceEntryData,
	race: RaceEntryData,
	background: BackgroundEntryData,
	spell: SpellEntryData,
	monster: MonsterEntryData,
} as const satisfies Record<string, z.ZodType>;
