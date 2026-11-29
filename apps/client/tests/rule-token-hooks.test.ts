import { describe, expect, test } from "bun:test";
import { coc7e, dnd5r } from "@cogm/shared";
import { coc7eComponent } from "../src/rules/coc7e/component";
import { dnd5rComponent } from "../src/rules/dnd5r/component";

const cocState = coc7e.CharacterSessionState.parse({
	sessionId: "s",
	characterId: "c",
	hp: 7,
	maxHp: 14,
	mp: 10,
	maxMp: 12,
	san: 40,
	maxSan: 80,
	statuses: ["major_wound", "dying"],
	tags: [],
	growthMarks: [],
});

const dndState = dnd5r.SessionState.parse({
	hp: 12,
	maxHp: 30,
	tempHp: 4,
	conditions: ["prone", "poisoned"],
	exhaustion: 2,
	deathSaves: { successes: 0, failures: 0, stable: false, dead: false },
	hitDice: 1,
	maxHitDice: 1,
	spellSlots: [],
	maxSpellSlots: [],
	resources: {},
});

describe("coc7e token hooks", () => {
	const bars = coc7eComponent.tokenBars;
	const effects = coc7eComponent.statusEffects;

	test("offers HP / MP / SAN with HP as the default", () => {
		expect(bars?.fields().map((field) => field.key)).toEqual(["hp", "mp", "san"]);
		expect(bars?.defaultKeys()).toEqual(["hp"]);
	});

	test("reads current / max from the full state", () => {
		expect(bars?.read(cocState, "hp")).toEqual({ current: 7, max: 14 });
		expect(bars?.read(cocState, "san")).toEqual({ current: 40, max: 80 });
		expect(bars?.read(cocState, "unknown")).toBeNull();
	});

	test("reads from the public projection and hides fields it does not expose", () => {
		const projected = { hp: 3, maxHp: 10 };
		expect(bars?.read(projected, "hp")).toEqual({ current: 3, max: 10 });
		expect(bars?.read(projected, "mp")).toBeNull();
		expect(bars?.read(null, "hp")).toBeNull();
		expect(bars?.read({ nonsense: true }, "hp")).toBeNull();
	});

	test("status effects cover every rule status flag and report the active ones", () => {
		const ids = effects?.list().map((effect) => effect.id) ?? [];
		expect(ids.sort()).toEqual([...coc7e.CharacterStatusFlag.options].sort());
		for (const effect of effects?.list() ?? []) {
			expect(effect.label.length).toBeGreaterThan(0);
			expect(effect.icon).toBeDefined();
		}
		expect(effects?.activeIds(cocState)).toEqual(["major_wound", "dying"]);
		expect(effects?.activeIds({ statuses: ["dead"] })).toEqual(["dead"]);
		expect(effects?.activeIds(null)).toEqual([]);
	});
});

describe("dnd5r token hooks", () => {
	const bars = dnd5rComponent.tokenBars;
	const effects = dnd5rComponent.statusEffects;

	test("offers HP and temporary HP with HP as the default", () => {
		expect(bars?.fields().map((field) => field.key)).toEqual(["hp", "tempHp"]);
		expect(bars?.defaultKeys()).toEqual(["hp"]);
	});

	test("reads HP and temp HP; empty temp HP shows no bar", () => {
		expect(bars?.read(dndState, "hp")).toEqual({ current: 12, max: 30 });
		expect(bars?.read(dndState, "tempHp")).toEqual({ current: 4, max: 4 });
		expect(bars?.read({ ...dndState, tempHp: 0 }, "tempHp")).toBeNull();
		expect(bars?.read({ hp: 5, maxHp: 9 }, "hp")).toEqual({ current: 5, max: 9 });
		expect(bars?.read({ tempHp: 2 }, "hp")).toBeNull();
		expect(bars?.read("garbage", "hp")).toBeNull();
	});

	test("status effects map to every condition and the read-only concentration badge", () => {
		const ids = effects?.list().map((effect) => effect.id) ?? [];
		expect(ids.sort()).toEqual([...dnd5r.CONDITIONS, "concentration"].sort());
		expect(effects?.list().find(({ id }) => id === "concentration")?.stateOnly).toBe(true);
		expect(effects?.activeIds({ conditions: [], concentrating: true })).toEqual(["concentration"]);
		for (const effect of effects?.list() ?? []) {
			expect(effect.label.length).toBeGreaterThan(0);
		}
		const active = effects?.activeIds(dndState) ?? [];
		expect(active.sort()).toEqual(["exhaustion", "poisoned", "prone"]);
		expect(effects?.activeIds({ conditions: ["blinded"] })).toEqual(["blinded"]);
	});
});

