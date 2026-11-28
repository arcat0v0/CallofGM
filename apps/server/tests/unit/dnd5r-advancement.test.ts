import { beforeAll, expect, test } from "bun:test";
import { dnd5r } from "@cogm/shared";
import { Dnd5rRuleSystem } from "@/rules/dnd5r";
import { ScriptedRandomSource } from "../helpers/setup";

let catalog: dnd5r.DndCatalog;
let rule: Dnd5rRuleSystem;
const packId = "dnd5r-srd";
const ref = (entryId: string) => ({ packId, entryId });
const fighter = ref("phbftrFighter000");
const cleric = ref("phbclcCleric0000");

beforeAll(async () => {
	const types = ["class", "subclass", "background", "species", "feat", "spell", "weapon", "equipment", "tool", "container", "consumable", "loot"];
	const rows = (await Promise.all(types.map(async (type) => {
		const url = new URL("../../content/dnd5r-srd/entries/" + type + ".jsonl", import.meta.url);
		return (await Bun.file(url).text()).trim().split("\n").map((line) => {
			const entry = JSON.parse(line);
			return { packId, entryId: entry.id, type, name: entry.name, data: entry.data };
		});
	}))).flat();
	catalog = dnd5r.createCatalog(rows);
	rule = new Dnd5rRuleSystem(catalog);
});

function plan(): dnd5r.CreationPlan {
	const classData = dnd5r.ClassEntryData.parse(dnd5r.catalogRow(catalog, fighter)?.data);
	const background = ref("phbbgSoldier0000");
	const bg = dnd5r.BackgroundEntryData.parse(dnd5r.catalogRow(catalog, background)?.data);
	return {
		class: fighter, background, species: ref("phbspDwarf000000"), size: "medium",
		method: "standard", scores: { str: 15, dex: 13, con: 14, int: 8, wis: 12, cha: 10 },
		increases: { str: 2, con: 1 }, classEquipment: classData.startingOptions![0]!.label,
		backgroundEquipment: bg.startingOptions![0]!.label, backgroundTools: [ref("phbgstDice000000")], skills: ["insight", "perception"],
		languages: ["Dwarvish", "Elvish"], spells: [],
		masteries: dnd5r.masteryChoices(catalog, fighter).slice(0, 3).map(({ entryId }) => ref(entryId)),
	};
}

test("background increases, standard array, equipment and 27-point buy validate against bundled entries", () => {
	const input = plan();
	const sheet = dnd5r.buildGuidedSheet(input, catalog);
	rule.validateNewSheet(sheet);
	expect(sheet.abilities).toMatchObject({ str: 17, con: 15 });
	expect(sheet.languages).toEqual(["Common", "Dwarvish", "Elvish"]);
	expect(sheet.feats.length).toBe(1);
	expect(sheet.inventory.some(({ name }) => name === "Dice")).toBe(true);
	expect(() => dnd5r.buildGuidedSheet({ ...input, backgroundTools: [] }, catalog)).toThrow("tool proficiencies");
	expect(() => dnd5r.buildGuidedSheet({ ...input, increases: { str: 2, wis: 1 } }, catalog)).toThrow("background");
	expect(dnd5r.backgroundIncreases(["str", "dex", "con"], { str: 1, dex: 1, con: 1 })).toBe(true);
	const scores = { str: 15, con: 15, dex: 15, int: 8, wis: 8, cha: 8 };
	expect(dnd5r.pointBuyCost(scores)).toBe(27);
	expect(dnd5r.buildGuidedSheet({ ...input, method: "point-buy", scores }, catalog).level).toBe(1);
	expect(() => dnd5r.buildGuidedSheet({ ...input, method: "point-buy", scores: { ...scores, int: 9 } }, catalog)).toThrow("27");
});

test("server generates six 4d6 totals and validates rolled assignments", () => {
	const roll = rule.rollCreation({ mode: "rolled" }, new ScriptedRandomSource(Array.from({ length: 6 }, () => [6, 4, 3, 2]).flat()));
	expect(roll.scores).toEqual([13, 13, 13, 13, 13, 13]);
	const input = { ...plan(), method: "rolled" as const, scores: { str: 13, dex: 13, con: 13, wis: 13, int: 13, cha: 13 } };
	const sheet = dnd5r.buildGuidedSheet(input, catalog);
	expect(() => rule.validateNewSheet(sheet)).toThrow("recorded");
	rule.validateNewSheet(sheet, roll);
});

test("guided advancement validates subclass, ASI versus feat, and rolls then undoes the latest HP gain", () => {
	const start = dnd5r.buildGuidedSheet(plan(), catalog);
	const action = { action: "level-up" as const, class: fighter, hp: "average" as const, newClassSkills: [] };
	const at2 = rule.applySheetAction(start, { ...action, hp: "roll" }, new ScriptedRandomSource([9]));
	expect(at2.levelHistory?.at(-1)?.hpDie).toBe(9);
	const champion = dnd5r.levelOptions(at2, fighter, catalog).subclasses[0]!;
	expect(() => rule.applySheetAction(at2, action, new ScriptedRandomSource([]))).toThrow("subclass");
	const at3 = rule.applySheetAction(at2, { ...action, subclass: ref(champion.entryId) }, new ScriptedRandomSource([]));
	const choices = dnd5r.masteryChoices(catalog, fighter).slice(0, 4).map(({ entryId }) => ref(entryId));
	const at4 = rule.applySheetAction(at3, { ...action, masteries: choices, advancement: { type: "asi", increases: { str: 2 } } }, new ScriptedRandomSource([]));
	expect(at4.abilities.str).toBe(19);
	const grappler = [...catalog.entries.values()].find((row) => row.name === "Grappler")!;
	const alternate = rule.applySheetAction(at3, { ...action, masteries: choices,
		advancement: { type: "feat", feat: ref(grappler.entryId), increases: { str: 1 } } }, new ScriptedRandomSource([]));
	expect(alternate.feats).toContain("Grappler");
	const reverted = rule.applySheetAction(at4, { action: "undo-level" }, new ScriptedRandomSource([]));
	expect(JSON.stringify(reverted)).toBe(JSON.stringify(at3));
});

test("a new casting class requires prerequisites and its own legal spell counts", () => {
	const start = dnd5r.buildGuidedSheet(plan(), catalog);
	const action = { action: "level-up", class: cleric, hp: "average", newClassSkills: [] };
	expect(() => rule.applySheetAction(start, action, new ScriptedRandomSource([]))).toThrow("prerequisites");
	const qualified = dnd5r.CharacterSheet.parse({ ...start, abilities: { ...start.abilities, wis: 13 } });
	const options = dnd5r.spellChoices(catalog, cleric, 1);
	expect([options.cantrips, options.prepared]).toEqual([3, 4]);
	expect(() => rule.applySheetAction(qualified, action, new ScriptedRandomSource([]))).toThrow("spell counts");
	const spells = [...options.spells.filter(({ rank }) => !rank).slice(0, 3),
		...options.spells.filter(({ rank }) => rank === 1).slice(0, 4)].map(({ row }) => ref(row.entryId));
	const result = rule.applySheetAction(qualified, { ...action, spells }, new ScriptedRandomSource([]));
	expect(result.classLevels?.map(({ level }) => level)).toEqual([1, 1]);
	expect(result.spellIds.length).toBe(7);
});

test("Wizard level one records six spellbook spells and prepares four from those spells", () => {
	const wizard = ref("phbwzdWizard0000");
	const options = dnd5r.spellChoices(catalog, wizard, 1);
	expect([options.cantrips, options.prepared, options.spellbook]).toEqual([3, 4, 6]);
	const learned = options.spells.filter(({ rank }) => rank === 1).map(({ row }) => ref(row.entryId));
	const cantrips = options.spells.filter(({ rank }) => !rank).slice(0, 3).map(({ row }) => ref(row.entryId));
	const input = {
		...plan(), class: wizard, skills: ["arcana", "history"] as const,
		classEquipment: "gold", masteries: [], spellbook: learned.slice(0, 6),
		spells: [...cantrips, ...learned.slice(0, 4)],
	};
	const creation = { ...input, skills: [...input.skills] };
	expect(dnd5r.buildGuidedSheet(creation, catalog).classLevels?.[0]?.spellbook?.length).toBe(6);
	expect(() => dnd5r.buildGuidedSheet({ ...creation, spells: [...cantrips, ...learned.slice(5, 9)] }, catalog)).toThrow("spellbook");
});

test("multiclass spells share one sheet entry even when the SRD spell has a legacy alias", () => {
	const wizard = ref("phbwzdWizard0000");
	const detectMagic = ref("phbsplDetectMagi");
	const start = dnd5r.CharacterSheet.parse({
		...dnd5r.createBlankSheet(),
		abilities: { str: 10, dex: 10, con: 12, wis: 14, int: 15, cha: 10 },
		classLevels: [{ class: wizard, level: 1, spells: [detectMagic] }],
		levelHistory: [],
		spellIds: ["detect-magic", "my-custom-spell"],
	});
	const options = dnd5r.spellChoices(catalog, cleric, 1);
	const spells = [
		detectMagic,
		...options.spells.filter(({ rank }) => rank === 0).slice(0, 3).map(({ row }) => ref(row.entryId)),
		...options.spells.filter(({ rank, row }) => rank === 1 && row.entryId !== detectMagic.entryId)
			.slice(0, 3).map(({ row }) => ref(row.entryId)),
	];
	const result = rule.applySheetAction(start, {
		action: "level-up", class: cleric, hp: "average", newClassSkills: [], spells,
	}, new ScriptedRandomSource([]));
	expect(result.spellIds.filter((id) => id === "detect-magic")).toHaveLength(1);
	expect(result.spellIds).toContain("my-custom-spell");
	expect(result.classLevels?.map(({ spells }) => spells?.some(({ entryId }) => entryId === detectMagic.entryId))).toEqual([true, true]);
	expect(JSON.stringify(rule.applySheetAction(result, { action: "undo-level" }, new ScriptedRandomSource([])))).toBe(JSON.stringify(start));
});
