import { expect, test } from "bun:test";
import { dnd5e } from "@cogm/shared";
import { Dnd5eRuleSystem } from "@/rules/dnd5e";
import type { RuleRuntime, RuntimeCharacter } from "@/rules/rule-system";
import { ScriptedRandomSource } from "../helpers/setup";

const rule = new Dnd5eRuleSystem();
const starter = dnd5e.createBlankSheet();
type Character = RuntimeCharacter<dnd5e.CharacterSheet, dnd5e.SessionState>;

function combat(sheet: dnd5e.CharacterSheet, rolls: number[]) {
	const character: Character = {
		id: "knight",
		name: "Knight",
		kind: "pc",
		sheet,
		state: rule.initializeSessionState(sheet),
	};
	const runtime: RuleRuntime<dnd5e.CharacterSheet, dnd5e.SessionState> = {
		isGm: true,
		requested: false,
		hidden: false,
		random: new ScriptedRandomSource(rolls),
		ruleState: null,
		async findCharacter(id) {
			return id === character.id ? character : null;
		},
		async recentCheckEvents() {
			return [];
		},
	};
	return { character, runtime };
}

test("racial increases and class advancement are applied independently of the background", () => {
	const sheet = dnd5e.CharacterSheet.parse({
		...starter,
		raceId: "hill-dwarf",
		level: 6,
		advancement: [
			{ level: 4, kind: "ability", abilities: ["str", "str"] },
			{ level: 6, kind: "feat", name: "Grappler" },
		],
	});
	expect(dnd5e.deriveCharacter(sheet).abilities).toMatchObject({
		str: 17,
		con: 16,
		wis: 13,
	});
	expect(
		dnd5e.deriveCharacter({ ...sheet, backgroundId: "custom" }).abilities,
	).toEqual(dnd5e.deriveCharacter(sheet).abilities);
	expect(dnd5e.BACKGROUNDS.acolyte).not.toHaveProperty("abilityIncreases");
	expect(dnd5e.WEAPONS.longsword).not.toHaveProperty("mastery");
	expect(
		dnd5e.CharacterSheet.safeParse({ ...sheet, classId: "wizard" }).success,
	).toBe(false);
	expect(
		dnd5e.CharacterSheet.safeParse({
			...sheet,
			advancement: [
				...sheet.advancement,
				{ level: 4, kind: "feat", name: "Test" },
			],
		}).success,
	).toBe(false);
	expect(
		dnd5e.CharacterSheet.safeParse({
			...sheet,
			abilities: { ...sheet.abilities, str: 19 },
		}).success,
	).toBe(false);
});

test("2014 exhaustion is cumulative and preserves the maximum HP penalty across sheet synchronization", async () => {
	const { character, runtime } = combat(starter, [18, 4, 16, 2, 18, 9]);
	const baseHp = character.state.maxHp;
	const setLevel = async (level: number) => {
		const action = await rule.applyRuleAction(
			{
				action: "condition",
				characterId: character.id,
				input: { condition: "exhaustion", active: true, level },
			},
			runtime,
		);
		character.state = action.mutations![0]!.state;
	};
	await setLevel(1);
	const check = await rule.resolveCheck(
		character,
		"ability:str",
		undefined,
		runtime,
	);
	expect(check.result).toMatchObject({
		mode: "disadvantage",
		rolls: [18, 4],
		roll: 4,
		modifier: 3,
	});
	const save = await rule.resolveCheck(
		character,
		"save:str",
		undefined,
		runtime,
	);
	expect(save.result).toMatchObject({
		mode: "normal",
		rolls: [16],
		modifier: 5,
	});
	await setLevel(2);
	expect(dnd5e.effectiveSpeed(30, character.state)).toBe(15);
	await setLevel(3);
	const exhaustedSave = await rule.resolveCheck(
		character,
		"save:str",
		undefined,
		runtime,
	);
	expect(exhaustedSave.result).toMatchObject({
		mode: "disadvantage",
		rolls: [2, 18],
		modifier: 5,
	});
	await setLevel(4);
	const reducedHp = Math.floor(baseHp / 2);
	expect(character.state).toMatchObject({ hp: reducedHp, maxHp: reducedHp });
	expect(rule.recalculateStateOnSync(character.state, starter).maxHp).toBe(
		reducedHp,
	);
	await setLevel(5);
	expect(dnd5e.effectiveSpeed(30, character.state)).toBe(0);
	await setLevel(6);
	expect(character.state).toMatchObject({ hp: 0, deathSaves: { dead: true } });
	await expect(
		rule.resolveCheck(character, "death", undefined, runtime),
	).rejects.toThrow("dead");
});

test("attack criticals double dice, retain a single damage modifier, and natural ones miss", async () => {
	const { character, runtime } = combat(starter, [7, 20, 4, 5, 1]);
	const critical = await rule.resolveCheck(
		character,
		"attack:longsword",
		{ options: { mode: "advantage", dc: 40 } },
		runtime,
	);
	expect(critical.result).toMatchObject({
		ruleId: "dnd5e",
		mode: "advantage",
		rolls: [7, 20],
		outcome: "critical",
		damage: { rolls: [4, 5], modifier: 3, total: 12, type: "slashing" },
	});
	const miss = await rule.resolveCheck(
		character,
		"attack:longsword",
		{ options: { dc: 1 } },
		runtime,
	);
	expect(miss.result).toMatchObject({ outcome: "miss", success: false });
	expect(miss.result).not.toHaveProperty("damage");
});

test("only Small creatures take the heavy weapon penalty, and advantage cancels it", async () => {
	const sheet = { ...starter, shield: false, weaponIds: ["greatsword"] };
	const human = combat(
		{ ...sheet, abilities: { ...sheet.abilities, str: 8 } },
		[12, 4, 3],
	);
	const small = combat({ ...sheet, raceId: "rock-gnome" }, [14, 11, 8, 3, 5]);
	expect(
		(
			await rule.resolveCheck(
				human.character,
				"attack:greatsword",
				{ options: { dc: 10 } },
				human.runtime,
			)
		).result,
	).toMatchObject({ mode: "normal", roll: 12 });
	expect(
		(
			await rule.resolveCheck(
				small.character,
				"attack:greatsword",
				{ options: { dc: 30 } },
				small.runtime,
			)
		).result,
	).toMatchObject({ mode: "disadvantage", roll: 11 });
	expect(
		(
			await rule.resolveCheck(
				small.character,
				"attack:greatsword",
				{ options: { mode: "advantage", dc: 10 } },
				small.runtime,
			)
		).result,
	).toMatchObject({ mode: "normal", roll: 8 });
});

test("condition effects include automatic Strength and Dexterity save failure and speed loss", async () => {
	const { character, runtime } = combat(starter, [20, 18, 2]);
	character.state.conditions = ["paralyzed"];
	expect(dnd5e.effectiveSpeed(30, character.state)).toBe(0);
	expect(
		(
			await rule.resolveCheck(
				character,
				"save:dex",
				{ options: { dc: 5 } },
				runtime,
			)
		).result,
	).toMatchObject({ success: false });
	await expect(
		rule.resolveCheck(character, "attack:longsword", undefined, runtime),
	).rejects.toThrow("incapacitated");
	character.state.conditions = ["poisoned"];
	expect(
		(await rule.resolveCheck(character, "skill:perception", undefined, runtime))
			.result,
	).toMatchObject({ mode: "disadvantage", roll: 2 });
});

test("death saves apply natural ones, natural twenties, and exhaustion disadvantage", async () => {
	const { character, runtime } = combat(starter, [20, 1, 20]);
	character.state = {
		...character.state,
		hp: 0,
		conditions: ["unconscious"],
		exhaustion: 3,
	};
	const save = await rule.resolveCheck(character, "death", undefined, runtime);
	expect(save.result).toMatchObject({
		rolls: [20, 1],
		roll: 1,
		modifier: 0,
		outcome: "failure",
	});
	expect(save.mutations![0]!.state.deathSaves.failures).toBe(2);
	character.state = save.mutations![0]!.state;
	const revived = await rule.resolveCheck(
		character,
		"death",
		{ options: { mode: "advantage" } },
		runtime,
	);
	expect(revived.result).toMatchObject({ roll: 20, outcome: "revived" });
	expect(revived.mutations![0]!.state).toMatchObject({
		hp: 1,
		conditions: [],
		deathSaves: { failures: 0 },
	});
});

test("a hit on a nearby paralyzed target is critical and petrification halves damage", async () => {
	const { character, runtime } = combat(starter, [5, 12, 4, 5]);
	const target: Character = {
		...character,
		id: "target",
		sheet: { ...starter, armorClassOverride: 10, maxHpOverride: 20 },
		state: {
			...character.state,
			hp: 20,
			maxHp: 20,
			conditions: ["paralyzed", "petrified"],
		},
	};
	runtime.findCharacter = async (id) => (id === target.id ? target : null);
	const result = await rule.resolveCheck(
		character,
		"attack:longsword",
		{
			options: { targetId: target.id, distanceFeet: 5 },
		},
		runtime,
	);
	expect(result.result).toMatchObject({
		mode: "advantage",
		roll: 12,
		outcome: "critical",
		damage: { total: 12 },
	});
	expect(result.mutations?.[0]?.state.hp).toBe(14);
});

test("a long rest reduces one exhaustion level and restores half of total Hit Dice", async () => {
	const { character, runtime } = combat({ ...starter, level: 5 }, []);
	character.state = {
		...character.state,
		exhaustion: 4,
		hitDice: 0,
		hp: 2,
		maxHp: 22,
		conditions: ["exhaustion"],
	};
	const result = await rule.applyRuleAction(
		{ action: "long-rest", characterId: character.id },
		runtime,
	);
	const maxHp = dnd5e.deriveCharacter(character.sheet).maxHp;
	expect(result.mutations?.[0]?.state).toMatchObject({
		exhaustion: 3,
		hp: maxHp,
		maxHp,
		hitDice: 2,
	});
});

test("GM hpDelta edits use current state, clamp, and preserve death and zero-HP rules", () => {
	const state = rule.initializeSessionState(starter);
	const base = { ...state, hp: 12, maxHp: 30, tempHp: 4 };
	const lowered = rule.applyGmStateEdit(base, { hpDelta: -3 });
	expect(lowered.state).toMatchObject({ hp: 9, maxHp: 30, tempHp: 4 });
	const chained = rule.applyGmStateEdit(lowered.state, { hpDelta: -3 });
	expect(chained.state.hp).toBe(6);
	const clampedLow = rule.applyGmStateEdit(base, { hpDelta: -999 });
	expect(clampedLow.state.hp).toBe(0);
	expect(clampedLow.state.tempHp).toBe(4);
	expect(clampedLow.state.conditions).toContain("unconscious");
	const revived = rule.applyGmStateEdit(clampedLow.state, { hpDelta: 3 });
	expect(revived.state.hp).toBe(3);
	expect(revived.state.tempHp).toBe(4);
	expect(revived.state.conditions).not.toContain("unconscious");
	const clampedHigh = rule.applyGmStateEdit(
		{ ...base, hp: 28 },
		{ hpDelta: 999 },
	);
	expect(clampedHigh.state.hp).toBe(30);
	expect(clampedHigh.state.tempHp).toBe(4);
	const dead = {
		...base,
		hp: 0,
		deathSaves: { ...base.deathSaves, failures: 3, dead: true },
	};
	expect(() => rule.applyGmStateEdit(dead, { hpDelta: 1 })).toThrow(
		expect.objectContaining({ code: "VALIDATION_FAILED" }),
	);
	expect(() => rule.applyGmStateEdit(base, { hpDelta: 0 })).toThrow(
		expect.objectContaining({ code: "RULE_ACTION_UNSUPPORTED" }),
	);
	expect(() =>
		rule.applyGmStateEdit({ ...base, hp: 30 }, { hpDelta: 1 }),
	).toThrow(expect.objectContaining({ code: "RULE_ACTION_UNSUPPORTED" }));
	expect(() =>
		rule.applyGmStateEdit({ ...base, hp: 0 }, { hpDelta: -1 }),
	).toThrow(expect.objectContaining({ code: "RULE_ACTION_UNSUPPORTED" }));
	expect(rule.applyGmStateEdit(base, { hp: 3 }).state.hp).toBe(3);
	expect(rule.applyGmStateEdit(base, { hp: 999 }).state.hp).toBe(30);
});

test("GM state edit schema accepts signed safe hpDelta and rejects invalid input", () => {
	expect(
		dnd5e.StateEditInput.safeParse({ hpDelta: Number.MAX_SAFE_INTEGER })
			.success,
	).toBe(true);
	expect(
		dnd5e.StateEditInput.safeParse({ hpDelta: Number.MIN_SAFE_INTEGER })
			.success,
	).toBe(true);
	expect(
		dnd5e.StateEditInput.safeParse({
			hpDelta: Number.MAX_SAFE_INTEGER + 1,
		}).success,
	).toBe(false);
	expect(dnd5e.StateEditInput.safeParse({ hpDelta: 1.5 }).success).toBe(false);
	expect(dnd5e.StateEditInput.safeParse({ hp: 5, hpDelta: -1 }).success).toBe(
		false,
	);
	const base = {
		...rule.initializeSessionState(starter),
		hp: 12,
		maxHp: 30,
	};
	expect(() => rule.applyGmStateEdit(base, { hp: 5, hpDelta: -1 })).toThrow(
		expect.objectContaining({ code: "VALIDATION_FAILED" }),
	);
	expect(() => rule.applyGmStateEdit(base, { hpDelta: 1.5 })).toThrow(
		expect.objectContaining({ code: "VALIDATION_FAILED" }),
	);
	expect(() =>
		rule.applyGmStateEdit(base, {
			hpDelta: Number.MAX_SAFE_INTEGER + 1,
		}),
	).toThrow(expect.objectContaining({ code: "VALIDATION_FAILED" }));
});

test("2014 region actions validate and dispatch through existing rules", async () => {
	const { character, runtime } = combat(starter, []);
	const damage = rule.regionAction(
		{ type: "damage", amount: 4, damageType: "fire" },
		character.id,
	);
	expect(damage).toMatchObject({
		action: "damage",
		input: { amount: 4, type: "fire" },
	});
	const damaged = await rule.applyRuleAction(damage!, runtime);
	character.state = damaged.mutations![0]!.state;
	expect(character.state.hp).toBe(character.state.maxHp - 4);
	const status = rule.regionAction(
		{ type: "status", statusId: "poisoned", operation: "add" },
		character.id,
	);
	expect(
		(await rule.applyRuleAction(status!, runtime)).mutations?.[0]?.state
			.conditions,
	).toContain("poisoned");
	expect(
		(await rule.applyRuleAction(status!, runtime)).mutations?.[0]?.state
			.effects,
	).toMatchObject([{ id: "condition-poisoned", statuses: ["poisoned"] }]);
	const rest = rule.regionAction(
		{ type: "ruleAction", actionId: "long-rest", params: {} },
		character.id,
	);
	expect(
		(await rule.applyRuleAction(rest!, runtime)).mutations?.[0]?.state.hp,
	).toBe(character.state.maxHp);
	expect(
		rule.regionAction(
			{ type: "status", statusId: "unknown", operation: "add" },
			character.id,
		),
	).toBeUndefined();
	expect(
		rule.regionAction({ type: "damage", amount: 4 }, undefined),
	).toBeUndefined();
});
