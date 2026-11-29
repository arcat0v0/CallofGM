import { z } from "zod";
import { Ability, Skill } from "./gameplay";
import { EntryReference } from "./content/fields";

export const RequiredRef = EntryReference.required();
export const ScoreAssignments = z.record(Ability, z.number().int().min(3).max(18));
export const AbilityIncreases = z.partialRecord(Ability, z.number().int().min(1).max(2));
export const CreationRollOptions = z.strictObject({ mode: z.literal("rolled") });
export const CreationRollResult = z.object({
	dice: z.array(z.array(z.number().int().min(1).max(6)).length(4)).length(6),
	scores: z.array(z.number().int().min(3).max(18)).length(6),
});
export const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8] as const;
export const STANDARD_LANGUAGES = [
	"Common", "Common Sign Language", "Draconic", "Dwarvish", "Elvish", "Giant",
	"Gnomish", "Goblin", "Halfling", "Orc",
] as const;

export const CreationPlan = z.strictObject({
	class: RequiredRef,
	background: RequiredRef,
	species: RequiredRef,
	size: z.enum(["tiny", "small", "medium", "large", "huge", "gargantuan"]),
	lineage: z.string().max(120).optional(),
	bonusSkill: Skill.optional(),
	bonusOriginFeat: RequiredRef.optional(),
	increases: AbilityIncreases,
	method: z.enum(["standard", "point-buy", "rolled"]),
	scores: ScoreAssignments,
	classEquipment: z.string(),
	classTools: z.array(RequiredRef).max(10).optional(),
	backgroundTools: z.array(RequiredRef).max(10).optional(),
	backgroundEquipment: z.string(),
	skills: z.array(Skill).max(18),
	languages: z.array(z.string()).length(2),
	spells: z.array(RequiredRef).max(40),
	spellbook: z.array(RequiredRef).max(64).optional(),
	masteries: z.array(RequiredRef).max(10),
});
export type CreationPlan = z.infer<typeof CreationPlan>;

export const LevelChoice = z.strictObject({
	action: z.literal("level-up"),
	class: RequiredRef,
	hp: z.enum(["average", "roll"]),
	subclass: RequiredRef.optional(),
	newClassSkills: z.array(Skill).max(18).default([]),
	newClassTools: z.array(RequiredRef).max(10).optional(),
	advancement: z.discriminatedUnion("type", [
		z.strictObject({ type: z.literal("asi"), increases: AbilityIncreases }),
		z.strictObject({ type: z.literal("feat"), feat: RequiredRef, increases: AbilityIncreases.optional() }),
	]).optional(),
	spells: z.array(RequiredRef).max(40).optional(),
	spellbook: z.array(RequiredRef).max(64).optional(),
	masteries: z.array(RequiredRef).max(10).optional(),
});
export type LevelChoice = z.infer<typeof LevelChoice>;
export const AdvancementAction = z.discriminatedUnion("action", [
	LevelChoice, z.strictObject({ action: z.literal("undo-level") }),
]);
