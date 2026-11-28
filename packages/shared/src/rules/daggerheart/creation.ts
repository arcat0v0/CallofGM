import { z } from "zod";
import { type CharacterSheet, createBlankSheet } from "./sheet";
import { contentEntrySchemas } from "./content";
import { EntryReference, TRAITS } from "./definitions";

type EntryType = keyof typeof contentEntrySchemas;
type Reference = z.infer<typeof EntryReference>;
type Entry<T extends EntryType> = z.infer<(typeof contentEntrySchemas)[T]>;
export type CreationCatalog = ReadonlyMap<
	string,
	{ type: string; data: unknown }
>;

export const creationKey = (ref: Reference) =>
	JSON.stringify([ref.packId, ref.entryId]);

export function catalogEntry<T extends EntryType>(
	catalog: CreationCatalog,
	type: T,
	ref: unknown,
): Entry<T> | undefined {
	const reference = EntryReference.safeParse(ref);
	if (!reference.success) return;
	const row = catalog.get(creationKey(reference.data));
	if (row?.type !== type) return;
	const parsed = contentEntrySchemas[type].safeParse(row.data);
	if (parsed.success) return parsed.data as Entry<T>;
}

export function sameReference(left: unknown, right: unknown): boolean {
	const a = EntryReference.safeParse(left);
	const b = EntryReference.safeParse(right);
	return a.success && b.success && creationKey(a.data) === creationKey(b.data);
}

export const STARTING_TRAITS = [2, 1, 1, 0, 0, -1] as const;
export const creationSteps = [
	"class",
	"subclass",
	"ancestry",
	"community",
	"traits",
	"equipment",
	"background",
	"experiences",
	"cards",
	"connections",
] as const;

export function deriveStartingStats(
	sheet: CharacterSheet,
	catalog: CreationCatalog,
) {
	const profession = catalogEntry(catalog, "class", sheet.class);
	const armor = catalogEntry(catalog, "armor", sheet.armor);
	const mods = armor?.equippedModifiers ?? {};
	const traits = { ...sheet.traits };
	for (const trait of TRAITS) traits[trait] += mods[trait] ?? 0;
	return {
		traits,
		evasion: Math.max(0, (profession?.startingEvasion ?? 0) + (mods.evasion ?? 0)),
		hpSlots: profession?.startingHp ?? 1,
		stressSlots: 6,
		startingHope: 2,
		maxHope: 6,
		proficiency: 1,
		armorScore: Math.min(12, armor?.baseScore ?? 0),
		armorSlots: Math.min(12, armor?.baseScore ?? 0),
		damageThresholds: {
			major: (armor?.baseThresholds.major ?? 0) + 1,
			severe: (armor?.baseThresholds.severe ?? 1) + 1,
		},
	};
}

export function creationErrors(
	sheet: CharacterSheet,
	catalog: CreationCatalog,
) {
	const errors: (typeof creationSteps)[number][] = [];
	const profession = catalogEntry(catalog, "class", sheet.class);
	const subclass = catalogEntry(catalog, "subclass", sheet.subclass);
	if (
		!profession ||
		profession.domains.length !== 2 ||
		sameReference(profession.domains[0], profession.domains[1]) ||
		profession.domains.some((ref) => !catalogEntry(catalog, "domain", ref))
	)
		errors.push("class");
	if (
		!subclass ||
		!subclass.foundation.length ||
		!sameReference(subclass.class, sheet.class)
	)
		errors.push("subclass");
	const featurePositions = sheet.ancestry.map(({ entry, featureId }) =>
		catalogEntry(catalog, "ancestry", entry)?.features.findIndex(
			(feature) => feature.id === featureId,
		),
	);
	if (
		(sheet.ancestry.length === 2 &&
			featurePositions.slice().sort().join() !== "0,1") ||
		!sheet.ancestry.length ||
		sameReference(sheet.ancestry[0]?.entry, sheet.ancestry[1]?.entry) ||
		sheet.ancestry.some(({ entry, featureId }) => {
			const ancestry = catalogEntry(catalog, "ancestry", entry);
			return (
				!ancestry ||
				(sheet.ancestry.length === 2
					? !ancestry.features.some((feature) => feature.id === featureId)
					: featureId !== undefined)
			);
		})
	)
		errors.push("ancestry");
	if (!catalogEntry(catalog, "community", sheet.community))
		errors.push("community");
	if (
		TRAITS.map((trait) => sheet.traits[trait])
			.sort((a, b) => b - a)
			.join() !== STARTING_TRAITS.join()
	)
		errors.push("traits");
	const primary = catalogEntry(catalog, "weapon", sheet.primaryWeapon);
	const secondary = catalogEntry(catalog, "weapon", sheet.secondaryWeapon);
	const armor = catalogEntry(catalog, "armor", sheet.armor);
	if (
		primary?.tier !== 1 ||
		primary.slot !== "primary" ||
		armor?.tier !== 1 ||
		(sheet.secondaryWeapon &&
			(secondary?.tier !== 1 ||
				secondary.slot !== "secondary" ||
				secondary.burden !== "one-handed" ||
				primary?.burden !== "one-handed"))
	)
		errors.push("equipment");
	if (
		sheet.experiences.length !== 2 ||
		new Set(sheet.experiences.map((exp) => exp.id)).size !== 2 ||
		sheet.experiences.some((exp) => exp.modifier !== 2 || !exp.name.trim())
	)
		errors.push("experiences");
	const cards = sheet.domainCards.loadout;
	if (
		cards.length !== 2 ||
		sameReference(cards[0], cards[1]) ||
		sheet.domainCards.vault.length ||
		cards.some((ref) => {
			const card = catalogEntry(catalog, "domainCard", ref);
			return (
				card?.level !== 1 ||
				!profession?.domains.some((domain) =>
					sameReference(domain, card.domain),
				)
			);
		})
	)
		errors.push("cards");
	return errors;
}

export function createGuidedSheet(
	sheet: CharacterSheet,
	catalog: CreationCatalog,
): CharacterSheet {
	return {
		...createBlankSheet(),
		class: sheet.class,
		subclass: sheet.subclass,
		ancestry: sheet.ancestry,
		community: sheet.community,
		primaryWeapon: sheet.primaryWeapon,
		secondaryWeapon: sheet.secondaryWeapon,
		armor: sheet.armor,
		experiences: sheet.experiences,
		domainCards: sheet.domainCards,
		background: sheet.background,
		backgroundAnswers: sheet.backgroundAnswers,
		connections: sheet.connections,
		...deriveStartingStats(sheet, catalog),
	};
}
