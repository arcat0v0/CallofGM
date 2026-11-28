import { z } from "zod";
import {
	Advancement,
	AdvancementRequest,
	CardDestination,
} from "./advancement-options";
import type { ActiveModifier } from "./activities";
import {
	AdversaryEntry,
	AncestryEntry,
	ArmorEntry,
	ClassEntry,
	CommunityEntry,
	ConsumableEntry,
	DomainCardEntry,
	ItemEntry,
	SubclassEntry,
	WeaponEntry,
} from "./content";
import {
	Count,
	DamageThresholds,
	EntryReference,
	Hope,
	Id,
	Level,
	Name,
	PositiveCount,
	TRAITS,
	Trait,
	tierForLevel,
} from "./definitions";

function entryChoice<T extends z.ZodType>(data: T) {
	return z.union([
		EntryReference,
		z.strictObject({ custom: z.object({ name: Name, data }) }),
	]);
}

const InventoryEntry = z.discriminatedUnion("type", [
	z.object({ type: z.literal("item"), entry: entryChoice(ItemEntry) }),
	z.object({
		type: z.literal("consumable"),
		entry: entryChoice(ConsumableEntry),
	}),
	z.object({ type: z.literal("weapon"), entry: entryChoice(WeaponEntry) }),
	z.object({ type: z.literal("armor"), entry: entryChoice(ArmorEntry) }),
]);

const TraitValue = z.number().int().min(-99).max(99);
export const Traits = z.object({
	agility: TraitValue.default(0),
	strength: TraitValue.default(0),
	finesse: TraitValue.default(0),
	instinct: TraitValue.default(0),
	presence: TraitValue.default(0),
	knowledge: TraitValue.default(0),
});

const Sheet = z.object({
	adversary: entryChoice(AdversaryEntry).nullable().default(null),
	level: Level.default(1),
	class: entryChoice(ClassEntry).nullable().default(null),
	subclass: entryChoice(SubclassEntry).nullable().default(null),
	ancestry: z
		.array(
			z.object({
				entry: entryChoice(AncestryEntry),
				featureId: Id.optional(),
			}),
		)
		.max(2)
		.refine(
			(ancestry) =>
				ancestry.length < 2 ||
				ancestry.every(({ featureId }) => featureId !== undefined),
			{
				message: "Mixed ancestry requires a feature from each ancestry",
			},
		)
		.default([]),
	community: entryChoice(CommunityEntry).nullable().default(null),
	traits: Traits.prefault({}),
	evasion: Count.default(0),
	armorScore: Count.default(0),
	armorSlots: Count.default(0),
	damageThresholds: DamageThresholds.default({ major: 1, severe: 1 }),
	hpSlots: PositiveCount.default(1),
	stressSlots: Count.default(6),
	maxHope: Hope.default(6),
	startingHope: Hope.default(2),
	proficiency: PositiveCount.default(1),
	experiences: z
		.array(z.object({ id: Id, name: Name, modifier: z.number().int() }))
		.default([]),
	primaryWeapon: entryChoice(WeaponEntry).nullable().default(null),
	secondaryWeapon: entryChoice(WeaponEntry).nullable().default(null),
	armor: entryChoice(ArmorEntry).nullable().default(null),
	inventory: z
		.array(
			z.object({
				item: InventoryEntry,
				quantity: PositiveCount.default(1),
			}),
		)
		.default([]),
	gold: z
		.object({
			handfuls: Count.default(0),
			bags: Count.default(0),
			chests: Count.default(0),
		})
		.prefault({}),
	domainCards: z
		.object({
			loadout: z.array(entryChoice(DomainCardEntry)).max(5).default([]),
			vault: z.array(entryChoice(DomainCardEntry)).default([]),
		})
		.prefault({}),
	background: z.string().default(""),
	backgroundAnswers: z.array(z.string()).default([]),
	connections: z
		.array(z.object({ question: z.string(), answer: z.string() }))
		.default([]),
});
export const Multiclass = z.object({
	class: EntryReference,
	subclass: EntryReference,
	domain: EntryReference,
});
export const AdvancementSnapshot = Sheet.pick({
	level: true,
	traits: true,
	evasion: true,
	hpSlots: true,
	stressSlots: true,
	proficiency: true,
	experiences: true,
	domainCards: true,
	damageThresholds: true,
}).extend({
	markedTraits: z.array(Trait).max(6),
	subclassRank: z.enum(["foundation", "specialization", "mastery"]),
	multiclass: Multiclass.nullable(),
});
export const CharacterSheet = Sheet.extend({
	markedTraits: AdvancementSnapshot.shape.markedTraits.default([]),
	subclassRank: AdvancementSnapshot.shape.subclassRank.default("foundation"),
	multiclass: Multiclass.nullable().default(null),
	advancementHistory: z
		.array(
			z.object({
				level: Level,
				choices: z.array(Advancement).max(2),
				card: EntryReference,
				destination: CardDestination.optional(),
				experience: Name.optional(),
				exchange: z
					.object({ remove: z.string(), card: EntryReference })
					.optional(),
				before: AdvancementSnapshot,
			}),
		)
		.max(9)
		.default([]),
	advancementRequest: AdvancementRequest.optional(),
});
export type CharacterSheet = z.infer<typeof CharacterSheet>;

export function applyModifiers(
	sheet: CharacterSheet,
	modifiers: readonly Pick<
		z.infer<typeof ActiveModifier>,
		"field" | "delta"
	>[],
): CharacterSheet {
	const totals = new Map<string, number>();
	for (const { field, delta } of modifiers)
		totals.set(field, (totals.get(field) ?? 0) + delta);
	const get = (field: string) => totals.get(field) ?? 0;
	const major = Math.max(0, sheet.damageThresholds.major + get("major"));
	const armorScore = Math.max(0, sheet.armorScore + get("armorScore"));
	return {
		...sheet,
		armorScore,
		armorSlots: Math.max(0, sheet.armorSlots + armorScore - sheet.armorScore),
		evasion: Math.max(0, sheet.evasion + get("evasion")),
		proficiency: Math.max(1, sheet.proficiency + get("proficiency")),
		damageThresholds: {
			major,
			severe: Math.max(major, sheet.damageThresholds.severe + get("severe")),
		},
		traits: {
			agility: sheet.traits.agility + get("agility"),
			strength: sheet.traits.strength + get("strength"),
			finesse: sheet.traits.finesse + get("finesse"),
			instinct: sheet.traits.instinct + get("instinct"),
			presence: sheet.traits.presence + get("presence"),
			knowledge: sheet.traits.knowledge + get("knowledge"),
		},
	};
}

export function domainCardKey(
	card: CharacterSheet["domainCards"]["loadout"][number],
): string {
	return "custom" in card
		? `custom:${card.custom.name}`
		: `${card.packId}/${card.entryId}`;
}

export function createBlankSheet(): CharacterSheet {
	return CharacterSheet.parse({});
}

/** Effective stats are stored on the sheet. Tier is always derived from level. */
export function deriveCharacter(sheet: CharacterSheet) {
	const {
		level,
		evasion,
		armorScore,
		armorSlots,
		damageThresholds,
		hpSlots,
		stressSlots,
		maxHope,
		proficiency,
	} = sheet;
	return {
		level,
		tier: tierForLevel(level),
		evasion,
		armorScore,
		armorSlots,
		damageThresholds,
		hpSlots,
		stressSlots,
		maxHope,
		proficiency,
	};
}

export const metadata = {
	id: "daggerheart",
	name: "匕首之心 · Daggerheart Compatible",
	version: "1.0.0",
	apiVersion: 1,
	description: "Daggerheart character sheets and session tracking",
	permanentSheetFields: TRAITS.map((trait) => `traits.${trait}`),
	permanentFieldRange: { min: -99, max: 99 },
};
