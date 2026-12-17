import { SRD_SPELLS } from "./srd-spells";
import type { Ability, DamageType, Skill } from "./gameplay";
import type { AttackDamage } from "./sheet";
import { CREATURES } from "./creature-data";
export { CREATURES };
export const SRD_ATTRIBUTION =
	"This work includes material taken from the System Reference Document 5.1 (“SRD 5.1”) by Wizards of the Coast LLC and available at https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1 is licensed under the Creative Commons Attribution 4.0 International License available at https://creativecommons.org/licenses/by/4.0/legalcode.";
export const SRD_URL =
	"https://media.dndbeyond.com/compendium-images/srd/5.1/SRD_CC_v5.1.pdf";

export interface ClassEntry {
	name: string;
	hitDie: 6 | 8 | 10 | 12;
	saves: readonly Ability[];
	armor: readonly ("light" | "medium" | "heavy" | "shield")[];
	weapons: "simple" | "martial" | "finesse-light";
	spellcastingAbility?: Ability;
	casting?: "full" | "half" | "pact";
	subclass: string;
}

export const CLASSES: Readonly<Record<string, ClassEntry>> = {
	barbarian: {
		name: "Barbarian",
		hitDie: 12,
		saves: ["str", "con"],
		armor: ["light", "medium", "shield"],
		weapons: "martial",
		subclass: "Path of the Berserker",
	},
	bard: {
		name: "Bard",
		hitDie: 8,
		saves: ["dex", "cha"],
		armor: ["light"],
		weapons: "simple",
		spellcastingAbility: "cha",
		casting: "full",
		subclass: "College of Lore",
	},
	cleric: {
		name: "Cleric",
		hitDie: 8,
		saves: ["wis", "cha"],
		armor: ["light", "medium", "shield"],
		weapons: "simple",
		spellcastingAbility: "wis",
		casting: "full",
		subclass: "Life Domain",
	},
	druid: {
		name: "Druid",
		hitDie: 8,
		saves: ["int", "wis"],
		armor: ["light", "medium", "shield"],
		weapons: "simple",
		spellcastingAbility: "wis",
		casting: "full",
		subclass: "Circle of the Land",
	},
	fighter: {
		name: "Fighter",
		hitDie: 10,
		saves: ["str", "con"],
		armor: ["light", "medium", "heavy", "shield"],
		weapons: "martial",
		subclass: "Champion",
	},
	monk: {
		name: "Monk",
		hitDie: 8,
		saves: ["str", "dex"],
		armor: [],
		weapons: "finesse-light",
		subclass: "Way of the Open Hand",
	},
	paladin: {
		name: "Paladin",
		hitDie: 10,
		saves: ["wis", "cha"],
		armor: ["light", "medium", "heavy", "shield"],
		weapons: "martial",
		spellcastingAbility: "cha",
		casting: "half",
		subclass: "Oath of Devotion",
	},
	ranger: {
		name: "Ranger",
		hitDie: 10,
		saves: ["str", "dex"],
		armor: ["light", "medium", "shield"],
		weapons: "martial",
		spellcastingAbility: "wis",
		casting: "half",
		subclass: "Hunter",
	},
	rogue: {
		name: "Rogue",
		hitDie: 8,
		saves: ["dex", "int"],
		armor: ["light"],
		weapons: "finesse-light",
		subclass: "Thief",
	},
	sorcerer: {
		name: "Sorcerer",
		hitDie: 6,
		saves: ["con", "cha"],
		armor: [],
		weapons: "simple",
		spellcastingAbility: "cha",
		casting: "full",
		subclass: "Draconic Bloodline",
	},
	warlock: {
		name: "Warlock",
		hitDie: 8,
		saves: ["wis", "cha"],
		armor: ["light"],
		weapons: "simple",
		spellcastingAbility: "cha",
		casting: "pact",
		subclass: "The Fiend",
	},
	wizard: {
		name: "Wizard",
		hitDie: 6,
		saves: ["int", "wis"],
		armor: [],
		weapons: "simple",
		spellcastingAbility: "int",
		casting: "full",
		subclass: "School of Evocation",
	},
};

type BackgroundEntry = { name: string; skills: readonly Skill[] };
export const BACKGROUNDS: Readonly<Record<string, BackgroundEntry>> = {
	acolyte: { name: "Acolyte", skills: ["insight", "religion"] },
};

type RaceEntry = {
	name: string;
	speed: number;
	abilityIncreases: Readonly<Partial<Record<Ability, number>>>;
	darkvision?: number;
	size?: "small";
	hpPerLevel?: number;
	resistances?: readonly DamageType[];
	skills?: readonly Skill[];
	ignoreHeavyArmorSpeedPenalty?: boolean;
};
export const RACES: Readonly<Record<string, RaceEntry>> = {
	dragonborn: {
		name: "Dragonborn",
		speed: 30,
		abilityIncreases: { str: 2, cha: 1 },
	},
	"hill-dwarf": {
		name: "Hill Dwarf",
		speed: 25,
		abilityIncreases: { con: 2, wis: 1 },
		darkvision: 60,
		hpPerLevel: 1,
		resistances: ["poison"],
		ignoreHeavyArmorSpeedPenalty: true,
	},
	"high-elf": {
		name: "High Elf",
		speed: 30,
		abilityIncreases: { dex: 2, int: 1 },
		darkvision: 60,
		skills: ["perception"],
	},
	"rock-gnome": {
		name: "Rock Gnome",
		speed: 25,
		abilityIncreases: { int: 2, con: 1 },
		darkvision: 60,
		size: "small",
	},
	"lightfoot-halfling": {
		name: "Lightfoot Halfling",
		speed: 25,
		abilityIncreases: { dex: 2, cha: 1 },
		size: "small",
	},
	human: {
		name: "Human",
		speed: 30,
		abilityIncreases: { str: 1, dex: 1, con: 1, int: 1, wis: 1, cha: 1 },
	},
	"half-orc": {
		name: "Half-Orc",
		speed: 30,
		abilityIncreases: { str: 2, con: 1 },
		darkvision: 60,
		skills: ["intimidation"],
	},
	tiefling: {
		name: "Tiefling",
		speed: 30,
		abilityIncreases: { int: 1, cha: 2 },
		darkvision: 60,
		resistances: ["fire"],
	},
};

export const RACE_FAMILIES: Readonly<Record<string, readonly string[]>> = {
	dwarf: ["hill-dwarf"],
	elf: ["high-elf"],
	gnome: ["rock-gnome"],
	halfling: ["lightfoot-halfling"],
};

type ArmorCategory = "light" | "medium" | "heavy";
type ArmorEntry = {
	name: string;
	category: ArmorCategory;
	ac: number;
	strength?: number;
	stealthDisadvantage?: boolean;
};
const armor = (
	name: string,
	category: ArmorCategory,
	ac: number,
	strength?: number,
	stealthDisadvantage?: boolean,
): ArmorEntry => ({ name, category, ac, strength, stealthDisadvantage });
export const ARMORS: Readonly<Record<string, ArmorEntry>> = {
	padded: armor("Padded Armor", "light", 11, undefined, true),
	leather: armor("Leather Armor", "light", 11),
	"studded-leather": armor("Studded Leather Armor", "light", 12),
	hide: armor("Hide Armor", "medium", 12),
	"chain-shirt": armor("Chain Shirt", "medium", 13),
	"scale-mail": armor("Scale Mail", "medium", 14, undefined, true),
	breastplate: armor("Breastplate", "medium", 14),
	"half-plate": armor("Half Plate Armor", "medium", 15, undefined, true),
	"ring-mail": armor("Ring Mail", "heavy", 14, undefined, true),
	"chain-mail": armor("Chain Mail", "heavy", 16, 13, true),
	splint: armor("Splint Armor", "heavy", 17, 15, true),
	plate: armor("Plate Armor", "heavy", 18, 15, true),
};

export type WeaponEntry = {
	name: string;
	category: "simple" | "martial";
	kind: "melee" | "ranged";
	damage: AttackDamage;
	properties: readonly string[];
	versatileDie?: AttackDamage["sides"];
	flatDamage?: number;
	range?: { normal: number; long?: number };
};
const weapon = (
	name: string,
	category: WeaponEntry["category"],
	kind: WeaponEntry["kind"],
	sides: AttackDamage["sides"],
	type: DamageType,
	properties: readonly string[] = [],
	versatileDie?: AttackDamage["sides"],
	count = 1,
	flatDamage?: number,
	range?: { normal: number; long?: number },
): WeaponEntry => ({
	name,
	category,
	kind,
	damage: { count, sides, type },
	properties,
	versatileDie,
	flatDamage,
	...(range ? { range } : {}),
});
export const WEAPONS: Readonly<Record<string, WeaponEntry>> = {
	club: weapon("Club", "simple", "melee", 4, "bludgeoning", ["light"]),
	dagger: weapon("Dagger", "simple", "melee", 4, "piercing", [
		"finesse",
		"light",
		"thrown",
	], undefined, 1, undefined, { normal: 20, long: 60 }),
	greatclub: weapon("Greatclub", "simple", "melee", 8, "bludgeoning", [
		"two-handed",
	]),
	handaxe: weapon("Handaxe", "simple", "melee", 6, "slashing", [
		"light",
		"thrown",
	], undefined, 1, undefined, { normal: 20, long: 60 }),
	javelin: weapon("Javelin", "simple", "melee", 6, "piercing", ["thrown"], undefined, 1, undefined, { normal: 30, long: 120 }),
	"light-hammer": weapon("Light Hammer", "simple", "melee", 4, "bludgeoning", [
		"light",
		"thrown",
	], undefined, 1, undefined, { normal: 20, long: 60 }),
	mace: weapon("Mace", "simple", "melee", 6, "bludgeoning"),
	quarterstaff: weapon(
		"Quarterstaff",
		"simple",
		"melee",
		6,
		"bludgeoning",
		["versatile"],
		8,
	),
	sickle: weapon("Sickle", "simple", "melee", 4, "slashing", ["light"]),
	spear: weapon(
		"Spear",
		"simple",
		"melee",
		6,
		"piercing",
		["thrown", "versatile"],
		8,
		1,
		undefined,
		{ normal: 20, long: 60 },
	),
	dart: weapon("Dart", "simple", "ranged", 4, "piercing", [
		"finesse",
		"thrown",
	], undefined, 1, undefined, { normal: 20, long: 60 }),
	"light-crossbow": weapon(
		"Light Crossbow",
		"simple",
		"ranged",
		8,
		"piercing",
		["ammunition", "loading", "two-handed"],
		undefined,
		1,
		undefined,
		{ normal: 80, long: 320 },
	),
	shortbow: weapon("Shortbow", "simple", "ranged", 6, "piercing", [
		"ammunition",
		"two-handed",
	], undefined, 1, undefined, { normal: 80, long: 320 }),
	sling: weapon("Sling", "simple", "ranged", 4, "bludgeoning", ["ammunition"], undefined, 1, undefined, { normal: 30, long: 120 }),
	battleaxe: weapon(
		"Battleaxe",
		"martial",
		"melee",
		8,
		"slashing",
		["versatile"],
		10,
	),
	flail: weapon("Flail", "martial", "melee", 8, "bludgeoning"),
	glaive: weapon("Glaive", "martial", "melee", 10, "slashing", [
		"heavy",
		"reach",
		"two-handed",
	]),
	greataxe: weapon("Greataxe", "martial", "melee", 12, "slashing", [
		"heavy",
		"two-handed",
	]),
	greatsword: weapon(
		"Greatsword",
		"martial",
		"melee",
		6,
		"slashing",
		["heavy", "two-handed"],
		undefined,
		2,
	),
	halberd: weapon("Halberd", "martial", "melee", 10, "slashing", [
		"heavy",
		"reach",
		"two-handed",
	]),
	lance: weapon("Lance", "martial", "melee", 12, "piercing", [
		"reach",
		"two-handed-unmounted",
		"close-range-disadvantage",
	]),
	longsword: weapon(
		"Longsword",
		"martial",
		"melee",
		8,
		"slashing",
		["versatile"],
		10,
	),
	maul: weapon(
		"Maul",
		"martial",
		"melee",
		6,
		"bludgeoning",
		["heavy", "two-handed"],
		undefined,
		2,
	),
	morningstar: weapon("Morningstar", "martial", "melee", 8, "piercing"),
	pike: weapon("Pike", "martial", "melee", 10, "piercing", [
		"heavy",
		"reach",
		"two-handed",
	]),
	rapier: weapon("Rapier", "martial", "melee", 8, "piercing", ["finesse"]),
	scimitar: weapon("Scimitar", "martial", "melee", 6, "slashing", [
		"finesse",
		"light",
	]),
	shortsword: weapon("Shortsword", "martial", "melee", 6, "piercing", [
		"finesse",
		"light",
	]),
	trident: weapon(
		"Trident",
		"martial",
		"melee",
		6,
		"piercing",
		["thrown", "versatile"],
		8,
		1,
		undefined,
		{ normal: 20, long: 60 },
	),
	warhammer: weapon(
		"Warhammer",
		"martial",
		"melee",
		8,
		"bludgeoning",
		["versatile"],
		10,
	),
	"war-pick": weapon("War Pick", "martial", "melee", 8, "piercing"),
	whip: weapon("Whip", "martial", "melee", 4, "slashing", ["finesse", "reach"]),
	blowgun: weapon(
		"Blowgun",
		"martial",
		"ranged",
		4,
		"piercing",
		["ammunition", "loading"],
		undefined,
		0,
		1,
		{ normal: 25, long: 100 },
	),
	"hand-crossbow": weapon("Hand Crossbow", "martial", "ranged", 6, "piercing", [
		"ammunition",
		"light",
		"loading",
	], undefined, 1, undefined, { normal: 30, long: 120 }),
	"heavy-crossbow": weapon(
		"Heavy Crossbow",
		"martial",
		"ranged",
		10,
		"piercing",
		["ammunition", "heavy", "loading", "two-handed"],
		undefined,
		1,
		undefined,
		{ normal: 100, long: 400 },
	),
	longbow: weapon("Longbow", "martial", "ranged", 8, "piercing", [
		"ammunition",
		"heavy",
		"two-handed",
	], undefined, 1, undefined, { normal: 150, long: 600 }),
};

export interface SpellEntry {
	name: string;
	level: number;
	school: string;
	classes: readonly string[];
}
// SRD 5.1 examples. The full catalog will use content packs.
export const SPELLS: Readonly<Record<string, SpellEntry>> = SRD_SPELLS;
