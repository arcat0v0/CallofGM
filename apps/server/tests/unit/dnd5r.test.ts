import { testDndCatalog } from "../helpers/dnd5r";
import { expect, test } from "bun:test";
import { dnd5r } from "@cogm/shared";
import { Dnd5rRuleSystem } from "@/rules/dnd5r";
import type { RuleRuntime, RuntimeCharacter } from "@/rules/rule-system";
import { ScriptedRandomSource } from "../helpers/setup";

const rule = new Dnd5rRuleSystem(await testDndCatalog());
const starter = dnd5r.createBlankSheet();
type Character = RuntimeCharacter<dnd5r.CharacterSheet, dnd5r.SessionState>;

function combat(sheet: dnd5r.CharacterSheet, rolls: number[]) {
	const character: Character = {
		id: "knight",
		name: "Knight",
		kind: "pc",
		sheet,
		state: rule.initializeSessionState(sheet),
	};
	const runtime: RuleRuntime<dnd5r.CharacterSheet, dnd5r.SessionState> = {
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

test("natural twenty and one do not force ability or save results", async () => {
	const { character, runtime } = combat(starter, [20, 1]);
	const failure = await rule.resolveCheck(
		character,
		"ability:cha",
		{ options: { dc: 20 } },
		runtime,
	);
	const success = await rule.resolveCheck(
		character,
		"save:str",
		{ options: { dc: 6 } },
		runtime,
	);
	expect(failure.result).toMatchObject({
		roll: 20,
		total: 19,
		outcome: "failure",
	});
	expect(success.result).toMatchObject({
		roll: 1,
		total: 6,
		outcome: "success",
	});
});

test("a shield blocks two-handed weapons before rolling, and disadvantage sources cancel advantage together", async () => {
	const { character, runtime } = combat(
		{
			...starter,
			weaponIds: ["greatsword"],
			abilities: { ...starter.abilities, str: 12 },
		},
		[11, 4, 6],
	);
	await expect(
		rule.resolveCheck(
			character,
			"attack:greatsword",
			{ options: { dc: 10 } },
			runtime,
		),
	).rejects.toThrow("A shield occupies one hand");
	character.sheet.shield = false;
	character.state.conditions = ["poisoned"];
	const { result } = await rule.resolveCheck(
		character,
		"attack:greatsword",
		{ options: { mode: "advantage", dc: 10 } },
		runtime,
	);
	expect(result).toMatchObject({
		mode: "normal",
		rolls: [11],
		outcome: "hit",
		damage: { rolls: [4, 6], total: 11 },
	});
});

test("Warlock pact slots recharge on a short rest without restoring all Hit Point Dice", async () => {
	const { character, runtime } = combat(
		{ ...starter, classId: "warlock", level: 5, armorId: null, shield: false },
		[6],
	);
	const spent = await rule.applyRuleAction(
		{ action: "spell-slot", characterId: character.id, input: { level: 3 } },
		runtime,
	);
	character.state = spent.mutations![0]!.state;
	const higherLevel = rule.recalculateStateOnSync(character.state, {
		...character.sheet,
		level: 7,
	});
	expect(higherLevel.spellSlots).toEqual([0, 0, 0, 1]);
	character.state.hp = 10;
	character.state.hitDice = 2;
	const rested = await rule.applyRuleAction(
		{ action: "short-rest", characterId: character.id, input: { hitDice: 1 } },
		runtime,
	);
	expect(rested.mutations?.[0]?.state).toMatchObject({
		hp: 18,
		hitDice: 1,
		spellSlots: [0, 0, 2],
	});
});

test("GM state edits are validated by the rule and only set HP", () => {
	const state = rule.initializeSessionState(starter);
	const lowered = rule.applyGmStateEdit(state, { hp: 1 });
	expect(lowered.state.hp).toBe(1);
	expect(() => rule.applyGmStateEdit(state, { hp: -1 })).toThrow(
		expect.objectContaining({ code: "VALIDATION_FAILED" }),
	);
	expect(() => rule.applyGmStateEdit(state, {})).toThrow(
		expect.objectContaining({ code: "RULE_ACTION_UNSUPPORTED" }),
	);
});

test("GM hpDelta edits use current state, clamp, and preserve HP rules", () => {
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
		tempHp: 4,
		conditions: [...base.conditions, "unconscious" as const],
		deathSaves: { ...base.deathSaves, failures: 3, dead: true },
	};
	const healedDead = rule.applyGmStateEdit(dead, { hpDelta: 3 });
	expect(healedDead.state).toMatchObject({
		hp: 3,
		tempHp: 4,
		deathSaves: { successes: 0, failures: 0, stable: false, dead: false },
	});
	expect(healedDead.state.conditions).not.toContain("unconscious");
	expect(() => rule.applyGmStateEdit(base, { hpDelta: 0 })).toThrow(
		expect.objectContaining({ code: "RULE_ACTION_UNSUPPORTED" }),
	);
	expect(() =>
		rule.applyGmStateEdit({ ...base, hp: 30 }, { hpDelta: 1 }),
	).toThrow(expect.objectContaining({ code: "RULE_ACTION_UNSUPPORTED" }));
	expect(() =>
		rule.applyGmStateEdit({ ...base, hp: 0 }, { hpDelta: -1 }),
	).toThrow(expect.objectContaining({ code: "RULE_ACTION_UNSUPPORTED" }));
	expect(rule.applyGmStateEdit(base, { hp: 999 }).state.hp).toBe(30);
});

test("GM state edit schema accepts signed safe hpDelta and rejects invalid input", () => {
	expect(
		dnd5r.StateEditInput.safeParse({ hpDelta: Number.MAX_SAFE_INTEGER })
			.success,
	).toBe(true);
	expect(
		dnd5r.StateEditInput.safeParse({ hpDelta: Number.MIN_SAFE_INTEGER })
			.success,
	).toBe(true);
	expect(
		dnd5r.StateEditInput.safeParse({
			hpDelta: Number.MAX_SAFE_INTEGER + 1,
		}).success,
	).toBe(false);
	expect(dnd5r.StateEditInput.safeParse({ hpDelta: 1.5 }).success).toBe(false);
	expect(dnd5r.StateEditInput.safeParse({ hp: 5, hpDelta: -1 }).success).toBe(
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
