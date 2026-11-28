import { expect, test } from "bun:test";
import { dnd5e } from "../src";

const starter = dnd5e.createBlankSheet();
const average = (classId: string, hp: number) => ({
	classId,
	hp,
	hpMethod: "average" as const,
	spellIds: [],
	skills: [],
});

test("standard array and point buy validate base scores before racial increases", () => {
	expect(dnd5e.isStandardArray(starter.abilities)).toBe(true);
	expect(dnd5e.pointBuyCost(starter.abilities)).toBe(27);
	expect(dnd5e.pointBuyCost({ ...starter.abilities, str: 16 })).toBe(Infinity);
	const dwarf = { ...starter, raceId: "hill-dwarf" };
	expect(dnd5e.applyAbilityIncreases(dwarf)).toMatchObject({
		str: 15,
		con: 16,
		wis: 13,
	});
	expect(dnd5e.pointBuyCost(dwarf.abilities)).toBe(27);
});

test("ability rolls drop each lowest die and can be reassigned but not replaced", () => {
	const dice = [1, 2, 3, 4, 6, 6, 6, 6, ...Array<number>(16).fill(3)];
	const result = dnd5e.rollAbilities(() => dice.shift()!);
	expect(result.scores).toEqual([9, 18, 9, 9, 9, 9]);
	expect(
		dnd5e.matchesRolledAbilities(
			{ str: 18, dex: 9, con: 9, int: 9, wis: 9, cha: 9 },
			result.scores,
		),
	).toBe(true);
	expect(dnd5e.matchesRolledAbilities(starter.abilities, result.scores)).toBe(
		false,
	);
});

test("multiclass prerequisites use final abilities and both class requirements", () => {
	expect(
		dnd5e.meetsMulticlassPrerequisite("fighter", {
			...starter.abilities,
			str: 9,
			dex: 13,
		}),
	).toBe(true);
	expect(
		dnd5e.meetsMulticlassPrerequisite("paladin", {
			...starter.abilities,
			str: 13,
			cha: 12,
		}),
	).toBe(false);
	expect(() => dnd5e.advanceCharacter(starter, average("wizard", 4))).toThrow();
	const trained = { ...starter, abilities: { ...starter.abilities, int: 12 } };
	expect(dnd5e.advanceCharacter(trained, average("wizard", 4)).level).toBe(2);
});

test("multiclass spellcasting combines full and half levels and separates Pact Magic", () => {
	const sheet = dnd5e.CharacterSheet.parse({
		...starter,
		classId: "wizard",
		level: 5,
		abilities: { str: 12, dex: 8, con: 12, int: 14, wis: 8, cha: 12 },
		levelHistory: [
			average("paladin", 6),
			average("paladin", 6),
			average("warlock", 5),
		],
	});
	const career = dnd5e.classProgress(sheet);
	expect(career.map(({ classId, level }) => [classId, level])).toEqual([
		["wizard", 2],
		["paladin", 2],
		["warlock", 1],
	]);
	expect(dnd5e.multiclassCasterLevel(career)).toBe(3);
	expect(dnd5e.deriveCharacter(sheet)).toMatchObject({
		spellSlots: [4, 2],
		pactSlots: [1],
		savingThrows: { int: 5 },
		armorTrained: false,
	});
});

test("level history records Hit Dice values and undo restores HP and advancement", () => {
	const base = { ...starter, level: 3 };
	const next = dnd5e.advanceCharacter(
		base,
		{ ...average("fighter", 8), hpMethod: "rolled" },
		{ kind: "ability", level: 4, abilities: ["str", "str"] },
	);
	expect(
		dnd5e.deriveCharacter(next).maxHp - dnd5e.deriveCharacter(base).maxHp,
	).toBe(10);
	expect(dnd5e.deriveCharacter(next).abilities.str).toBe(18);
	expect(dnd5e.undoLevel(next)).toEqual(base);
});
