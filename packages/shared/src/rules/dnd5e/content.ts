import { z } from "zod";

import {
	BackgroundEntryData,
	ClassEntryData,
	ConsumableEntryData,
	ContainerEntryData,
	EquipmentEntryData,
	FeatEntryData,
	LootEntryData,
	SpeciesEntryData,
	SpellEntryData,
	SubclassEntryData,
	ToolEntryData,
	WeaponEntryData,
} from "./content/entries";
import { MonsterEntryData } from "./content/monster";

export * from "./content/activities";
export * from "./content/effects";
export {
	BackgroundEntryData,
	ClassEntryData,
	ConsumableEntryData,
	ContainerEntryData,
	EquipmentEntryData,
	FeatEntryData,
	LootEntryData,
	SpeciesEntryData,
	SpellEntryData,
	SubclassEntryData,
	ToolEntryData,
	WeaponEntryData,
};
export { EntryReference } from "./content/fields";
export { MonsterEntryData, Multiattack } from "./content/monster";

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

export const contentEntrySchemas = {
	reference: ReferenceEntryData,
	class: ClassEntryData,
	subclass: SubclassEntryData,
	species: SpeciesEntryData,
	background: BackgroundEntryData,
	feat: FeatEntryData,
	spell: SpellEntryData,
	weapon: WeaponEntryData,
	equipment: EquipmentEntryData,
	consumable: ConsumableEntryData,
	tool: ToolEntryData,
	loot: LootEntryData,
	container: ContainerEntryData,
	monster: MonsterEntryData,
} as const satisfies Record<string, z.ZodType>;

const activityText = ["name", "description", "activation.condition"] as const;
const mechanicalText = ["summary", "body", "effects.*.name", ...activityText.map((path) => "activities.*." + path)];
const itemText = [...mechanicalText, "attunementRequirement"];
const monsterActions = ["traits", "actions", "bonusActions", "reactions", "legendaryActions", "lairActions"];

export const contentTranslatablePaths = {
	reference: ["summary", "body", "fields.*"],
	class: mechanicalText,
	subclass: mechanicalText,
	species: [...mechanicalText, "lineages.*.name"],
	background: mechanicalText,
	feat: [...mechanicalText, "prerequisite"],
	spell: [...mechanicalText, "activation.condition", "components.material.description"],
	weapon: itemText,
	equipment: itemText,
	consumable: itemText,
	tool: itemText,
	loot: itemText,
	container: itemText,
	monster: [
		...mechanicalText,
		"alignment", "armorClassDetails", "senses.special", "languages.*",
		"resistances.*.condition", "immunities.*.condition", "vulnerabilities.*.condition",
		"multiattack.description", "multiattack.options.*.condition",
		...monsterActions.flatMap((group) => [
			group + ".*.name", group + ".*.description",
			...activityText.map((path) => group + ".*.activities.*." + path),
		]),
	],
} satisfies Record<keyof typeof contentEntrySchemas, readonly string[]>;
