import { describe, expect, test } from "bun:test";
import { coc7e } from "@cogm/shared";
import { mapActivityEvent } from "../src/lib/chat-map";
import { coc7eComponent } from "../src/rules/coc7e/component";
import { skillKeysFor, skillValue } from "../src/rules/coc7e/sheet-data";

const sheet = coc7e.normalizeCoc7eSheet({
	attributes: {
		str: 60,
		con: 50,
		siz: 60,
		dex: 70,
		app: 50,
		int: 65,
		pow: 55,
		edu: 80,
		luck: 45,
	},
	skills: { 侦查: 70, 聆听: 40 },
});

describe("coc7e label mapping", () => {
	test("attributes map to Chinese names, skills keep their catalog key", () => {
		expect(coc7e.coc7eSkillLabel("str")).toBe("力量");
		expect(coc7e.coc7eSkillLabel("pow")).toBe("意志");
		expect(coc7e.coc7eSkillLabel("侦查")).toBe("侦查");
		expect(coc7e.coc7eSkillLabel("unknown-key")).toBe("unknown-key");
	});

	test("attribute labels derive from the rule aliases", () => {
		expect(coc7e.COC7E_ATTRIBUTE_LABELS.str).toEqual({
			label: "力量",
			abbr: "STR",
		});
		expect(coc7e.COC7E_ATTRIBUTE_LABELS.luck).toEqual({
			label: "幸运",
			abbr: "LUCK",
		});
	});
});

describe("coc7e skill target values", () => {
	test("sheet values win, then attributes, then catalog base", () => {
		expect(coc7e.coc7eSkillTargetValue(sheet, "侦查")).toBe(70);
		expect(coc7e.coc7eSkillTargetValue(sheet, "str")).toBe(60);
		expect(coc7e.coc7eSkillTargetValue(sheet, "图书馆")).toBe(20);
		expect(coc7e.coc7eSkillTargetValue(sheet, "not-a-skill")).toBeNull();
	});

	test("derived catalog skills use the rule formulas", () => {
		expect(coc7e.coc7eSkillTargetValue(sheet, "闪避")).toBe(35);
		expect(coc7e.coc7eSkillTargetValue(sheet, "母语")).toBe(80);
	});
});

describe("skill list shared by dice tray and character sheet", () => {
	const character = {
		characterId: "c1",
		name: "陈默",
		kind: "pc" as const,
		ruleId: "coc7e",
		currentExpressionKey: null,
		state: null,
		portraits: [],
		claim: null,
		sheet,
	};

	test("covers every attribute and catalog skill, plus sheet-only skills", () => {
		const keys = skillKeysFor({
			...character,
			sheet: { ...sheet, skills: { ...sheet.skills, 家传手艺: 40 } },
		});
		expect(keys.slice(0, 9)).toEqual([
			"str",
			"con",
			"siz",
			"dex",
			"app",
			"int",
			"pow",
			"edu",
			"luck",
		]);
		expect(keys).toContain("侦查");
		expect(keys).toContain("图书馆");
		expect(keys).toContain("家传手艺");
		expect(new Set(keys).size).toBe(keys.length);
	});

	test("values resolve through the rule system for sheet and catalog skills", () => {
		expect(skillValue(character, "str")).toBe(60);
		expect(skillValue(character, "侦查")).toBe(70);
		expect(skillValue(character, "图书馆")).toBe(20);
		expect(skillValue(character, "急救")).toBe(30);
	});
});

describe("check result display", () => {
	test("player-facing check messages use Chinese skill labels", () => {
		const message = mapActivityEvent(
			"check:resolved",
			{
				ruleId: "coc7e",
				characterId: "c1",
				characterName: "陈默",
				skillKey: "str",
				hidden: false,
				result: {
					roll: 18,
					targetValue: 60,
					difficulty: "hard",
					outcome: "hard_success",
				},
			},
			7,
			1_700_000_000_000,
		);
		expect(message?.body).toBe(
			"力量 18/60 · 困难成功（目标值 60 · 困难阈值 30）",
		);
	});

	test("SAN checks keep their dedicated wording", () => {
		const message = mapActivityEvent(
			"check:resolved",
			{
				ruleId: "coc7e",
				characterId: "c1",
				characterName: "陈默",
				skillKey: "san",
				hidden: false,
				result: { roll: 42, loss: 3, sanAfter: 45, success: true },
			},
			8,
			1_700_000_000_000,
		);
		expect(message?.body).toBe("理智检定 42 · 成功 · 损失 3 → SAN 45");
	});
});

describe("CoC check request formatting", () => {
	const base = {
		id: "r1",
		sessionId: "s1",
		characterId: "c1",
		skillKey: "str",
		hidden: false,
		status: "pending" as const,
		createdAt: 1,
	};

	test("reads the difficulty from options", () => {
		expect(
			coc7eComponent.formatCheckRequest({
				...base,
				options: { difficulty: "hard", bonusDice: 0, penaltyDice: 0 },
			}),
		).toBe("力量 · 困难");
	});

	test("still renders requests that carry the difficulty at the top level", () => {
		const legacy = {
			...base,
			difficulty: "extreme",
			bonusDice: 1,
			penaltyDice: 0,
			sanLossExpression: null,
		};
		expect(coc7eComponent.formatCheckRequest(legacy)).toBe("力量 · 极难");
		expect(coc7eComponent.formatCheckRequest(base)).toBe("力量 · 常规");
	});
});
