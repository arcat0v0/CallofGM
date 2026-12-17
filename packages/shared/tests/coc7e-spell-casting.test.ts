import { describe, expect, test } from "bun:test";
import { coc7e } from "../src/index";

describe("CoC 7e spell casting schemas and helpers", () => {
	test("parses fixed, dice, empty, and manual-required cost expressions", () => {
		expect(coc7e.parseCoc7eSpellCostExpression("")).toEqual({
			kind: "none",
			raw: "",
		});
		expect(coc7e.parseCoc7eSpellCostExpression("0")).toEqual({
			kind: "none",
			raw: "0",
		});
		expect(coc7e.parseCoc7eSpellCostExpression("无")).toEqual({
			kind: "none",
			raw: "无",
		});
		expect(coc7e.parseCoc7eSpellCostExpression("4")).toEqual({
			kind: "fixed",
			amount: 4,
			raw: "4",
		});
		expect(coc7e.parseCoc7eSpellCostExpression("6 MP")).toEqual({
			kind: "fixed",
			amount: 6,
			raw: "6 MP",
		});
		expect(coc7e.parseCoc7eSpellCostExpression("1d6")).toEqual({
			kind: "dice",
			expression: "1d6",
			raw: "1d6",
		});
		expect(coc7e.parseCoc7eSpellCostExpression("2D4+1 SAN")).toEqual({
			kind: "dice",
			expression: "2d4+1",
			raw: "2D4+1 SAN",
		});
		expect(coc7e.parseCoc7eSpellCostExpression("视目标体型而定")).toEqual({
			kind: "manual",
			raw: "视目标体型而定",
		});
		expect(coc7e.parseCoc7eSpellCostExpression("1d6 + 每轮1点")).toEqual({
			kind: "manual",
			raw: "1d6 + 每轮1点",
		});
	});

	test("computes revert preview for safe, delta, and restore_before modes with scope", () => {
		const entry: coc7e.Coc7eSpellCastRecord = {
			id: "cast-1",
			spellIndex: 0,
			spellName: "枯萎术",
			castingTime: "即时",
			effect: "",
			mpCostRaw: "4",
			sanCostRaw: "1d6",
			hpCostRaw: "2",
			powCostRaw: "",
			status: "resolved",
			hidden: false,
			applied: { mp: 4, san: 5, hp: 2, pow: 0 },
			before: { hp: 12, mp: 12, san: 60, dailyLoss: 0, maxSan: 99 },
			after: { hp: 10, mp: 8, san: 55, dailyLoss: 5, maxSan: 99 },
		};

		// No drift -> safe works
		const safeOk = coc7e.previewCoc7eSpellRevert(
			{
				hp: 10,
				maxHp: 12,
				mp: 8,
				maxMp: 12,
				san: 55,
				maxSan: 99,
				dailyLoss: 5,
			},
			entry,
			"safe",
			{ mp: true, san: true, hp: true },
		);
		expect(safeOk.canApply).toBe(true);
		expect(safeOk.driftedFields).toEqual([]);
		expect(safeOk.after).toEqual({ hp: 12, mp: 12, san: 60, dailyLoss: 0 });

		// MP drifted (now 6 instead of 8) -> safe blocked, delta adds +4 to 10, restore_before requires confirm
		const driftedCurrent = {
			hp: 10,
			maxHp: 12,
			mp: 6,
			maxMp: 12,
			san: 55,
			maxSan: 99,
			dailyLoss: 5,
		};
		const safeBlocked = coc7e.previewCoc7eSpellRevert(
			driftedCurrent,
			entry,
			"safe",
			{ mp: true, san: true, hp: true },
		);
		expect(safeBlocked.canApply).toBe(false);
		expect(safeBlocked.driftedFields).toEqual(["mp"]);

		const deltaScoped = coc7e.previewCoc7eSpellRevert(
			driftedCurrent,
			entry,
			"delta",
			{ mp: true, san: false, hp: false },
		);
		expect(deltaScoped.canApply).toBe(true);
		expect(deltaScoped.after).toEqual({ hp: 10, mp: 10, san: 55, dailyLoss: 5 });

		const restore = coc7e.previewCoc7eSpellRevert(
			driftedCurrent,
			entry,
			"restore_before",
			{ mp: true, san: true, hp: true },
		);
		expect(restore.canApply).toBe(true);
		expect(restore.requiresOverwriteConfirm).toBe(true);
		expect(restore.after).toEqual({ hp: 12, mp: 12, san: 60, dailyLoss: 0 });
	});

	test("validates all spell-* actions in Coc7eRuleAction", () => {
		const actions = [
			{
				action: "spell-cast",
				characterId: "c1",
				input: { spellIndex: 0, hidden: true },
			},
			{
				action: "spell-resolve",
				characterId: "c1",
				input: { castId: "cast-1", mpOverride: 3, powCost: 1 },
			},
			{
				action: "spell-dismiss",
				characterId: "c1",
				input: { castId: "cast-1" },
			},
			{
				action: "spell-revert",
				characterId: "c1",
				input: {
					castId: "cast-1",
					mode: "delta",
					scope: { mp: true, san: true, hp: false },
				},
			},
		];
		for (const item of actions) {
			expect(coc7e.Coc7eRuleAction.safeParse(item).success).toBe(true);
			expect(coc7e.COC7E_ACTION_NAMES).toContain(item.action);
		}
	});
});
