import { expect, test } from "bun:test";
import { ContentEntry, dnd5r } from "../src";

const directory = new URL("../../../apps/server/content/dnd5r-srd/entries/", import.meta.url).pathname;
const rows = (await Promise.all([...new Bun.Glob("*.jsonl").scanSync(directory)].map(async (file) =>
	(await Bun.file(directory + file).text()).trim().split("\n").map((line) => {
		const row = ContentEntry.parse(JSON.parse(line));
		return { ...row, packId: dnd5r.SRD_PACK_ID, entryId: row.id };
	}),
))).flat();
const catalog = dnd5r.createCatalog(rows);
const derive = (sheet: dnd5r.CharacterSheet) => dnd5r.deriveCharacter(sheet, catalog);

const starter = dnd5r.createBlankSheet();

test("the ready-to-play Fighter starts with origin boosts, class saves and trained armor", () => {
	expect(starter.abilities).toEqual({
		str: 17,
		dex: 13,
		con: 15,
		int: 10,
		wis: 12,
		cha: 8,
	});
	expect(starter.languages).toEqual(["Common", "Dwarvish", "Elvish"]);
	expect(derive(starter)).toMatchObject({
		proficiencyBonus: 2,
		armorClass: 18,
		maxHp: 12,
		initiative: 1,
		savingThrows: { str: 5, dex: 1, con: 4, int: 0, wis: 1, cha: -1 },
		skillModifiers: { athletics: 5, perception: 3 },
		passivePerception: 13,
	});
});

test("full, half and pact casting advance through level 20 using 2024 slot progressions", () => {
	const wizard = {
		...starter,
		classId: "wizard",
		armorId: null,
		shield: false,
		abilities: { ...starter.abilities, int: 20 },
		backgroundId: "sage",
		level: 20,
	};
	expect(derive(wizard)).toMatchObject({
		proficiencyBonus: 6,
		spellSaveDc: 19,
		spellAttackBonus: 11,
		spellSlots: [4, 3, 3, 3, 3, 2, 2, 1, 1],
	});
	expect(
		derive({ ...starter, classId: "ranger" }).spellSlots,
	).toEqual([2]);
	expect(
		derive({ ...wizard, classId: "warlock", level: 17 }),
	).toMatchObject({ pactMagic: true, spellSlots: [0, 0, 0, 0, 4] });
	expect(
		derive({
			...starter,
			classId: "custom",
			spellcastingAbility: "wis",
			spellSlotsOverride: [1, 0, 1],
		}),
	).toMatchObject({ spellSaveDc: 11, spellSlots: [1, 0, 1] });
});

test("Monk martial arts applies to the class's melee weapons without granting rapier proficiency", () => {
	const monk = {
		...starter,
		classId: "monk",
		armorId: null,
		shield: false,
		abilities: { ...starter.abilities, str: 10, dex: 16 },
		level: 5,
		weaponIds: ["dagger", "rapier", "shortsword"],
	};
	const derived = derive(monk);
	expect(derived.attacks.find(({ id }) => id === "dagger")).toMatchObject({
		ability: "dex",
		attackBonus: 6,
		damage: { sides: 8 },
	});
	expect(derived.attacks.find(({ id }) => id === "rapier")).toMatchObject({
		attackBonus: 3,
	});
	expect(derived.attacks.find(({ id }) => id === "shortsword")).toMatchObject({
		attackBonus: 6,
		damage: { sides: 8 },
	});
});

test("every old catalog alias points to a real typed entry in the installed pack", () => {
	const types = { classId: "class", backgroundId: "background", speciesId: "species", armorId: "equipment", weaponIds: "weapon", spellIds: "spell", creatureId: "monster" };
	const keys = Object.entries(dnd5r.legacyCatalogIds).flatMap(([field, aliases]) => Object.keys(aliases).map((alias) => field + ":" + alias)).sort();
	// SHA-256 of the field/ID pairs before the compiled catalogs were removed.
	expect(new Bun.CryptoHasher("sha256").update(keys.join("\n")).digest("hex")).toBe("e5ef8dcf30fdb19acc5dd28d2f338a21d6787594ee2cebb0e5bc5d17ab85dba8");
	const expected = { classId: 12, backgroundId: 4, speciesId: 9, armorId: 12, weaponIds: 38, spellIds: 339, creatureId: 13 };
	for (const [field, aliases] of Object.entries(dnd5r.legacyCatalogIds)) {
		const key = field as dnd5r.CatalogField;
		expect(Object.keys(aliases)).toHaveLength(expected[key]);
		for (const [legacy, id] of Object.entries(aliases)) {
			expect(rows.find((row) => row.type === types[key] && row.entryId === id)).toBeDefined();
			expect(dnd5r.catalogRef(key, legacy)).toEqual({ packId: dnd5r.SRD_PACK_ID, entryId: id });
		}
	}
	expect(catalog.spells["divine-smite"]).toMatchObject({ level: 1, classes: ["paladin"] });
	expect(catalog.creatures["goblin-warrior"]).toMatchObject({ maxHp: 10, armorClass: 15, initiative: 2 });
});

test("legacy sheets round-trip as pack references and preserve an unknown ID as custom", () => {
	const old = { ...starter, catalogRefs: undefined, spellIds: ["ice-knife", "forgotten-spell"], creatureId: "goblin-warrior" };
	const upgraded = dnd5r.CharacterSheet.parse(old);
	const persisted = JSON.parse(JSON.stringify(upgraded));
	expect(persisted).not.toHaveProperty("classId");
	expect(persisted).not.toHaveProperty("spellIds");
	expect(persisted.catalogRefs.spellIds).toEqual([
		{ packId: "dnd5r-srd", entryId: "srd-ice-knife" },
		{ customId: "forgotten-spell" },
	]);
	expect(dnd5r.CharacterSheet.parse(persisted)).toEqual(upgraded);
	const cleared = dnd5r.CharacterSheet.parse({ ...upgraded, creatureId: undefined });
	expect(cleared.catalogRefs.creatureId).toBeUndefined();
	expect(dnd5r.CharacterSheet.safeParse({ ...starter, weaponIds: ["shortbow", "shortbow"] }).success).toBe(false);
});
