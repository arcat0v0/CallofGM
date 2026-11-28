import { z } from "zod";
import { Ability, DamageType, Skill } from "../gameplay";
import {
	ActivityDuration,
	ActivityList,
	ActivityRange,
	ActivityTarget,
	Activation,
	DamagePart,
} from "./activities";
import { ActiveEffect } from "./effects";
import {
	CreatureSize,
	Description,
	EntryReference,
	Formula,
	Level,
	LocalId,
	Name,
	NonnegativeInt,
	PositiveInt,
	SpellLevel,
	Uses,
	hasUniqueIds,
} from "./fields";

export const EntryBase = z.strictObject({
	summary: z.string().max(2000).optional(),
	body: Description.optional(),
});

export const MechanicalEntry = EntryBase.extend({
	activities: ActivityList.optional(),
	effects: z
		.array(ActiveEffect)
		.refine(hasUniqueIds, "Duplicate effect IDs")
		.optional(),
});

const Features = z.array(EntryReference);
export const EquipmentOption = z.strictObject({
	label: LocalId,
	gold: NonnegativeInt,
	tools: z.array(LocalId).optional(),
	items: z.array(
		z.strictObject({ item: EntryReference, quantity: PositiveInt }),
	),
});
const LevelRow = z.strictObject({
	level: Level,
	features: Features.optional(),
	proficiencyBonus: PositiveInt.optional(),
	cantripsKnown: NonnegativeInt.optional(),
	weaponMasteries: NonnegativeInt.optional(),
	spellsKnown: NonnegativeInt.optional(),
	spellsPrepared: NonnegativeInt.optional(),
	slots: z
		.partialRecord(
			z.enum(["1", "2", "3", "4", "5", "6", "7", "8", "9"]),
			NonnegativeInt,
		)
		.optional(),
});
const LevelTable = z
	.array(LevelRow)
	.min(1)
	.max(20)
	.refine(
		(rows) => new Set(rows.map(({ level }) => level)).size === rows.length,
		"Duplicate levels",
	);

const Proficiencies = z.strictObject({
	armor: z.array(z.enum(["light", "medium", "heavy", "shield"])).optional(),
	weapons: z.array(LocalId).optional(),
	tools: z.array(LocalId).optional(),
	toolChoices: z
		.strictObject({ count: PositiveInt, categories: z.array(LocalId).min(1) })
		.optional(),
	skills: z.array(Skill).optional(),
	skillChoices: z
		.strictObject({ count: PositiveInt, from: z.array(Skill).min(1) })
		.optional(),
});
const Spellcasting = z.strictObject({
	progression: z.enum(["full", "half", "third", "pact", "artificer"]),
	ability: Ability,
	startLevel: Level.optional(),
	spellList: z.array(EntryReference).optional(),
});

export const ClassEntryData = MechanicalEntry.extend({
	startingOptions: z.array(EquipmentOption).optional(),
	hitDie: z.literal([6, 8, 10, 12]),
	saves: z.array(Ability),
	proficiencies: Proficiencies,
	levels: LevelTable,
	spellcasting: Spellcasting.optional(),
	multiclass: z
		.strictObject({
			// 每组是「且」，组之间是「或」。
			prerequisites: z
				.array(z.partialRecord(Ability, z.number().int().min(1).max(30)))
				.optional(),
			proficiencies: Proficiencies.optional(),
		})
		.optional(),
});
export type ClassEntryData = z.infer<typeof ClassEntryData>;

export const SubclassEntryData = MechanicalEntry.extend({
	class: EntryReference,
	levels: LevelTable,
	spellcasting: Spellcasting.optional(),
});
export type SubclassEntryData = z.infer<typeof SubclassEntryData>;

export const Movement = z.strictObject({
	walk: NonnegativeInt.optional(),
	fly: NonnegativeInt.optional(),
	swim: NonnegativeInt.optional(),
	climb: NonnegativeInt.optional(),
	burrow: NonnegativeInt.optional(),
	hover: z.boolean().optional(),
});

export const SpeciesEntryData = MechanicalEntry.extend({
	abilityIncreases: z
		.partialRecord(Ability, z.number().int().min(1).max(2))
		.optional(),
	lineages: z
		.array(z.strictObject({ name: Name, resistance: DamageType.optional() }))
		.optional(),
	bonusSkill: z.boolean().optional(),
	bonusOriginFeat: z.boolean().optional(),
	sizes: z.array(CreatureSize).min(1),
	creatureType: LocalId.optional(),
	movement: Movement,
	darkvision: NonnegativeInt.optional(),
	hpPerLevel: PositiveInt.optional(),
	resistances: z.array(DamageType).optional(),
	features: Features.optional(),
});
export type SpeciesEntryData = z.infer<typeof SpeciesEntryData>;

export const BackgroundEntryData = MechanicalEntry.extend({
	startingOptions: z.array(EquipmentOption).optional(),
	abilities: z.array(Ability).max(0).default([]),
	proficiencies: Proficiencies,
	feat: EntryReference.optional(),
	startingEquipment: z.array(EntryReference).optional(),
});
export type BackgroundEntryData = z.infer<typeof BackgroundEntryData>;

export const FeatEntryData = MechanicalEntry.extend({
	uses: Uses.optional(),
	category: z.enum([
		"origin",
		"general",
		"fightingStyle",
		"epicBoon",
		"classFeature",
		"speciesTrait",
		"other",
	]),
	prerequisite: Description.optional(),
	minLevel: Level.optional(),
	repeatable: z.boolean().optional(),
});
export type FeatEntryData = z.infer<typeof FeatEntryData>;

export const SpellEntryData = MechanicalEntry.extend({
	level: SpellLevel,
	school: z.enum([
		"abjuration",
		"conjuration",
		"divination",
		"enchantment",
		"evocation",
		"illusion",
		"necromancy",
		"transmutation",
	]),
	classes: z.array(EntryReference).optional(),
	activation: Activation.optional(),
	target: ActivityTarget.optional(),
	range: ActivityRange.optional(),
	duration: ActivityDuration.optional(),
	components: z
		.strictObject({
			verbal: z.boolean().optional(),
			somatic: z.boolean().optional(),
			material: z
				.strictObject({
					description: Description,
					costGp: z.number().nonnegative().optional(),
					consumed: z.boolean().optional(),
				})
				.optional(),
		})
		.optional(),
	ritual: z.boolean().optional(),
});
export type SpellEntryData = z.infer<typeof SpellEntryData>;

const ItemEntry = MechanicalEntry.extend({
	weightLb: z.number().nonnegative().optional(),
	priceGp: z.number().nonnegative().optional(),
	rarity: z
		.enum([
			"common",
			"uncommon",
			"rare",
			"veryRare",
			"legendary",
			"artifact",
			"varies",
		])
		.optional(),
	attunement: z.boolean().optional(),
	attunementRequirement: Description.optional(),
	uses: Uses.optional(),
});

export const WeaponEntryData = ItemEntry.extend({
	category: z.enum(["simple", "martial", "natural", "improvised"]),
	attackType: z.enum(["melee", "ranged"]),
	properties: z.array(LocalId).optional(),

	versatileDamage: DamagePart.optional(),
	range: ActivityRange.optional(),
});
export type WeaponEntryData = z.infer<typeof WeaponEntryData>;

export const EquipmentEntryData = ItemEntry.extend({
	category: z.enum([
		"light",
		"medium",
		"heavy",
		"shield",
		"gear",
		"trinket",
		"vehicle",
		"other",
	]),
	armorClass: NonnegativeInt.optional(),
	dexterityCap: NonnegativeInt.optional(),
	strengthRequirement: PositiveInt.optional(),
	stealthDisadvantage: z.boolean().optional(),
});
export type EquipmentEntryData = z.infer<typeof EquipmentEntryData>;

export const ConsumableEntryData = ItemEntry.extend({
	category: z.enum([
		"ammo",
		"food",
		"poison",
		"potion",
		"scroll",
		"wand",
		"other",
	]),
	destroyOnDepletion: z.boolean().optional(),
	spell: EntryReference.optional(),
});
export type ConsumableEntryData = z.infer<typeof ConsumableEntryData>;

export const ToolEntryData = ItemEntry.extend({
	category: z.enum(["artisan", "gaming", "musical", "other"]),
	ability: Ability.optional(),
});
export type ToolEntryData = z.infer<typeof ToolEntryData>;

export const LootEntryData = ItemEntry.extend({
	category: z.enum(["art", "gem", "material", "treasure", "other"]),
});
export type LootEntryData = z.infer<typeof LootEntryData>;

export const ContainerEntryData = ItemEntry.extend({
	capacity: z
		.strictObject({
			weightLb: z.number().positive().optional(),
			volumeFt3: z.number().positive().optional(),
			items: PositiveInt.optional(),
		})
		.optional(),
	currency: z
		.partialRecord(z.enum(["cp", "sp", "ep", "gp", "pp"]), NonnegativeInt)
		.optional(),
	contents: z
		.array(z.strictObject({ item: EntryReference, quantity: PositiveInt }))
		.optional(),
	weightlessContents: z.boolean().optional(),
});
export type ContainerEntryData = z.infer<typeof ContainerEntryData>;

export const HitPoints = z
	.strictObject({
		average: PositiveInt.optional(),
		formula: Formula.optional(),
	})
	.refine(
		({ average, formula }) => average !== undefined || formula !== undefined,
		{ message: "Hit points require an average or a formula" },
	);
