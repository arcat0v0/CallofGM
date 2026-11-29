import { z } from "zod";
import { EntryReference } from "./content/fields";
import { ClassEntryData, SubclassEntryData } from "./content/entries";
import { ABILITIES, Skill, type Ability } from "./gameplay";
import type { CharacterSheet, AbilityScores } from "./sheet";
import type { DndCatalog } from "./content-catalog";
import { spellSlotsForLevel } from "./spell-slots";

export const ClassLevel = z.strictObject({
	class: EntryReference.required(),
	level: z.number().int().min(1).max(20),
	subclass: EntryReference.required().optional(),
	skills: z.array(Skill).max(18).optional(),
	tools: z.array(EntryReference.required()).max(10).optional(),
	spells: z.array(EntryReference.required()).max(40).optional(),
	spellbook: z.array(EntryReference.required()).max(64).optional(),
	masteries: z.array(EntryReference.required()).max(10).optional(),
});
export type ClassLevel = z.infer<typeof ClassLevel>;
export const entryKey = (ref: { packId: string; entryId: string }) => ref.packId + "/" + ref.entryId;

export function classProfiles(sheet: CharacterSheet, catalog: DndCatalog) {
	return (sheet.classLevels ?? []).flatMap((selection, index) => {
		const row = catalog.entries.get(entryKey(selection.class));
		const data = row?.type === "class" ? ClassEntryData.safeParse(row.data).data : undefined;
		if (!row || !data) return [];
		const sub = selection.subclass && catalog.entries.get(entryKey(selection.subclass));
		const subclass = sub?.type === "subclass" ? SubclassEntryData.safeParse(sub.data).data : undefined;
		const progress = data.spellcasting ?? (selection.level >= 3 ? subclass?.spellcasting : undefined);
		return [{ selection, row, data, subclass, progress, primary: index === 0 }];
	});
}

export function meetsClassPrerequisites(abilities: AbilityScores, data: z.infer<typeof ClassEntryData>) {
	const alternatives = data.multiclass?.prerequisites;
	return !alternatives?.length || alternatives.some((requirements) =>
		ABILITIES.every((ability: Ability) => abilities[ability] >= (requirements[ability] ?? 1)));
}

export function multiclassSpellSlots(profiles: ReturnType<typeof classProfiles>) {
	const casters = profiles.filter(({ progress }) => progress && progress.progression !== "pact");
	const pact = profiles.find(({ progress }) => progress?.progression === "pact");
	const effectiveLevel = casters.reduce((sum, { progress, selection }) => {
		const level = selection.level;
		switch (progress?.progression) {
			case "full": return sum + level;
			case "half":
			case "artificer": return sum + Math.ceil(level / 2);
			case "third": return sum + Math.floor(level / 3);
			default: return sum;
		}
	}, 0);
	const single = casters.length === 1 ? casters[0] : undefined;
	return {
		effectiveLevel,
		spellSlots: single
			? spellSlotsForLevel(single.progress?.progression, single.selection.level)
			: spellSlotsForLevel("full", effectiveLevel),
		pactSlots: pact ? spellSlotsForLevel("pact", pact.selection.level) : [],
	};
}

export function multiclassIssues(sheet: CharacterSheet, catalog: DndCatalog) {
	const profiles = classProfiles(sheet, catalog);
	if (!sheet.classLevels?.length) return [];
	const issues: string[] = [];
	if (profiles.length !== sheet.classLevels.length) issues.push("A class is unavailable");
	if (profiles.length > 1 && profiles.some(({ data }) => !meetsClassPrerequisites(sheet.abilities, data)))
		issues.push("Multiclass ability scores do not meet prerequisites");
	for (const { selection, data, primary, subclass, row } of profiles) {
		const allowed = data.multiclass?.proficiencies?.skillChoices;
		const skills = selection.skills ?? [];
		if (!primary && (skills.length !== (allowed?.count ?? 0) || new Set(skills).size !== skills.length
			|| skills.some((skill) => !allowed?.from.includes(skill)))) issues.push("Invalid multiclass skill choices");
		if (selection.subclass && (selection.level < 3 || !subclass || subclass.class.entryId !== row.entryId
			|| (subclass.class.packId ?? selection.subclass.packId) !== row.packId)) issues.push("Invalid subclass");
	}
	return issues;
}
