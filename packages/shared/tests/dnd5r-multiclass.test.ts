import { expect, test } from "bun:test";
import { dnd5r } from "../src";

const packId = "dnd5r-srd";
const proficiencies = { armor: ["light"], weapons: ["sim"] };
const rows = [
	{ entryId: "fighter", name: "Fighter", hitDie: 10, multiclass: { prerequisites: [{ str: 13 }, { dex: 13 }] } },
	{ entryId: "wizard", name: "Wizard", hitDie: 6, multiclass: { prerequisites: [{ int: 13 }] }, spellcasting: { progression: "full", ability: "int" } },
	{ entryId: "ranger", name: "Ranger", hitDie: 10, multiclass: { prerequisites: [{ dex: 13, wis: 13 }],
		proficiencies: { armor: ["light", "medium", "shield"], weapons: ["mar"], skillChoices: { count: 1, from: ["nature"] } } },
		spellcasting: { progression: "half", ability: "wis" } },
	{ entryId: "warlock", name: "Warlock", hitDie: 8, multiclass: { prerequisites: [{ cha: 13 }] }, spellcasting: { progression: "pact", ability: "cha" } },
].map(({ entryId, name, ...data }) => ({
	packId, entryId, name, type: "class", data: { ...data, saves: ["str"], proficiencies, levels: [{ level: 1 }] },
}));
const catalog = dnd5r.createCatalog(rows);

function sheet(entries: [string, number][]) {
	return dnd5r.CharacterSheet.parse({
		...dnd5r.createBlankSheet(),
		level: entries.reduce((sum, [, level]) => sum + level, 0),
		abilities: { str: 8, dex: 13, con: 14, int: 14, wis: 13, cha: 13 },
		classLevels: entries.map(([entryId, level], i) => ({
			class: { packId, entryId }, level, skills: i > 0 && entryId === "ranger" ? ["nature"] : [],
		})),
	});
}

test("multiclass checks every class, preserving alternatives and conjunctive requirements", () => {
	const value = sheet([["fighter", 1], ["ranger", 1]]);
	expect(dnd5r.multiclassIssues(value, catalog)).toEqual([]);
	expect(dnd5r.multiclassIssues({ ...value, abilities: { ...value.abilities, wis: 12 } }, catalog)).toContain("Multiclass ability scores do not meet prerequisites");
	expect(dnd5r.multiclassIssues({ ...value, classLevels: [value.classLevels![0]!, { ...value.classLevels![1]!, skills: ["arcana"] }] }, catalog)).toContain("Invalid multiclass skill choices");
});

test("effective spellcaster level rounds half caster up and Pact Magic has a separate pool", () => {
	const value = sheet([["wizard", 3], ["ranger", 3], ["warlock", 3]]);
	const derived = dnd5r.deriveCharacter(value, catalog);
	expect(derived.spellSlots).toEqual([4, 3, 2]);
	expect(derived.pactSlots).toEqual([0, 2]);
	expect(derived.proficiencyBonus).toBe(4);
	expect(derived.skillProficiencies).toContain("nature");
	expect(dnd5r.spellSlotsForLevel("third", 5)).toEqual([2]);
});

test("multiclass Hit Dice pool by die size and only the initial class grants maximum starting HP", () => {
	const derived = dnd5r.deriveCharacter(sheet([["fighter", 2], ["ranger", 1], ["wizard", 2]]), catalog);
	expect(derived.hitDicePools).toEqual({ 10: 3, 6: 2 });
	expect(derived.maxHp).toBe(40);
});
