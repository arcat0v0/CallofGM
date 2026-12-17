import { describe, expect, test } from "bun:test";
import { coc7e } from "@cogm/shared";
import type { RandomSource } from "@/platform/ports";
import type { RuleRuntime, RuntimeCharacter } from "@/rules/rule-system";
import { Coc7eRuleSystem } from "@/rules/coc7e";

class QueueRandom implements RandomSource {
	private values: number[];
	constructor(values: number[]) {
		this.values = [...values];
	}
	random(): number {
		return 0.5;
	}
	randomInt(_min: number, _max: number): number {
		const next = this.values.shift();
		if (next === undefined) throw new Error("QueueRandom exhausted");
		return next;
	}
}

const rule = new Coc7eRuleSystem();

const baseSheet = coc7e.normalizeCoc7eSheet({
	attributes: {
		str: 50,
		con: 60,
		siz: 60,
		dex: 50,
		app: 50,
		int: 60,
		pow: 60,
		edu: 50,
		luck: 50,
	},
	skills: {},
	spells: [
		{
			name: "测试护盾术",
			mpCost: "4",
			sanCost: "1d6",
			castingTime: "1 轮",
			effect: "自定义测试效果",
		},
		{
			name: "测试仪式",
			mpCost: "视仪式规模而定",
			sanCost: "2",
			castingTime: "10 分钟",
			effect: "不可自动解析代价测试",
		},
	],
});

function makeCharacter(): RuntimeCharacter<
	coc7e.Coc7eCharacterSheet,
	coc7e.CharacterSessionState
> {
	return {
		id: "c1",
		name: "阿葵",
		kind: "pc",
		sheet: baseSheet,
		state: rule.initializeSessionState(baseSheet, {
			sessionId: "s1",
			characterId: "c1",
		}),
	};
}

function makeRuntime(
	character: RuntimeCharacter<
		coc7e.Coc7eCharacterSheet,
		coc7e.CharacterSessionState
	>,
	opts: {
		isGm?: boolean;
		random?: RandomSource;
		ids?: string[];
		now?: number;
	} = {},
): RuleRuntime<coc7e.Coc7eCharacterSheet, coc7e.CharacterSessionState> {
	const ids = [...(opts.ids ?? ["cast-1", "san-1", "cast-2"])];
	return {
		isGm: opts.isGm ?? true,
		requested: false,
		hidden: false,
		random: opts.random ?? new QueueRandom([]),
		ruleState: null,
		now: opts.now ?? 1_700_000_000_000,
		newId: () => ids.shift() ?? "auto-id",
		findCharacter: async (id) => (id === character.id ? character : null),
		recentCheckEvents: async () => [],
	};
}

describe("CoC 7e spell casting & recoverable history unit workflow", () => {
	test("casting emits pending card without deducting MP/SAN/HP; GM resolves, triggers sanity, and prevents double-settle", async () => {
		const character = makeCharacter();
		// Player casts learned spell #0 (public)
		const castRes = await rule.applyRuleAction(
			{
				action: "spell-cast",
				characterId: "c1",
				input: { spellIndex: 0, hpCostRaw: "2" },
			},
			makeRuntime(character, { isGm: false, ids: ["cast-1"] }),
		);
		expect(castRes.ruleState).toBeUndefined();
		character.state = castRes.mutations![0]!.state;
		// Resources NOT deducted on cast
		expect(character.state.mp).toBe(12);
		expect(character.state.san).toBe(60);
		expect(character.state.hp).toBe(12);
		expect(character.state.spellState?.history[0]).toMatchObject({
			id: "cast-1",
			spellName: "测试护盾术",
			status: "pending",
		});

		// Player cannot resolve
		await expect(
			rule.applyRuleAction(
				{
					action: "spell-resolve",
					characterId: "c1",
					input: { castId: "cast-1" },
				},
				makeRuntime(character, { isGm: false }),
			),
		).rejects.toMatchObject({ code: "FORBIDDEN", statusCode: 403 });

		// GM resolves: MP 4 (fixed), SAN 1d6 -> 5 (triggers pending_int!), HP 2 (fixed), POW 1 (recorded)
		const resolveRes = await rule.applyRuleAction(
			{
				action: "spell-resolve",
				characterId: "c1",
				input: { castId: "cast-1", powCost: 1 },
			},
			makeRuntime(character, {
				isGm: true,
				random: new QueueRandom([5]),
				ids: ["san-flow-1"],
			}),
		);
		character.state = resolveRes.mutations![0]!.state;
		expect(character.state.mp).toBe(8);
		expect(character.state.hp).toBe(10);
		expect(character.state.san).toBe(55);
		expect(character.state.sanity?.dailyLoss).toBe(5);
		expect(character.state.sanity?.activeFlow?.phase).toBe("pending_int");
		expect(character.state.spellState?.history[0]).toMatchObject({
			id: "cast-1",
			status: "resolved",
			applied: {
				mp: 4,
				san: 5,
				hp: 2,
				pow: 1,
				sanityTriggeredPhase: "pending_int",
			},
		});

		// Double resolve rejected
		await expect(
			rule.applyRuleAction(
				{
					action: "spell-resolve",
					characterId: "c1",
					input: { castId: "cast-1" },
				},
				makeRuntime(character, { isGm: true }),
			),
		).rejects.toMatchObject({ code: "SPELL_CAST_CONFLICT", statusCode: 409 });
	});

	test("unparseable manual cost requires GM override and succeeds once provided", async () => {
		const character = makeCharacter();
		const castRes = await rule.applyRuleAction(
			{
				action: "spell-cast",
				characterId: "c1",
				input: { spellName: "测试仪式" },
			},
			makeRuntime(character, { isGm: true, ids: ["cast-m1"] }),
		);
		character.state = castRes.mutations![0]!.state;

		await expect(
			rule.applyRuleAction(
				{
					action: "spell-resolve",
					characterId: "c1",
					input: { castId: "cast-m1" },
				},
				makeRuntime(character, { isGm: true }),
			),
		).rejects.toMatchObject({
			code: "SPELL_COST_MANUAL_REQUIRED",
			statusCode: 400,
		});

		const resolved = await rule.applyRuleAction(
			{
				action: "spell-resolve",
				characterId: "c1",
				input: { castId: "cast-m1", mpOverride: 6 },
			},
			makeRuntime(character, { isGm: true, ids: ["san-m1"] }),
		);
		character.state = resolved.mutations![0]!.state;
		expect(character.state.mp).toBe(6);
		expect(character.state.san).toBe(58);
	});

	test("supports safe revert, drift guard, delta revert with scope, and restore_before overwrite protection", async () => {
		const character = makeCharacter();
		const c1 = await rule.applyRuleAction(
			{ action: "spell-cast", characterId: "c1", input: { spellIndex: 0 } },
			makeRuntime(character, { isGm: true, ids: ["c-safe"] }),
		);
		character.state = c1.mutations![0]!.state;
		const r1 = await rule.applyRuleAction(
			{
				action: "spell-resolve",
				characterId: "c1",
				input: { castId: "c-safe", sanOverride: 2 },
			},
			makeRuntime(character, { isGm: true, ids: ["san-s1"] }),
		);
		character.state = r1.mutations![0]!.state;
		expect(character.state.mp).toBe(8);
		expect(character.state.san).toBe(58);

		// Simulate subsequent MP drift
		character.state.mp = 5;

		// Safe revert blocked by drift
		await expect(
			rule.applyRuleAction(
				{
					action: "spell-revert",
					characterId: "c1",
					input: {
						castId: "c-safe",
						mode: "safe",
						scope: { mp: true, san: true, hp: true },
					},
				},
				makeRuntime(character, { isGm: true }),
			),
		).rejects.toMatchObject({ code: "SPELL_REVERT_DRIFT", statusCode: 409 });

		// restore_before without confirmOverwrite blocked
		await expect(
			rule.applyRuleAction(
				{
					action: "spell-revert",
					characterId: "c1",
					input: {
						castId: "c-safe",
						mode: "restore_before",
						scope: { mp: true, san: true, hp: true },
					},
				},
				makeRuntime(character, { isGm: true }),
			),
		).rejects.toMatchObject({
			code: "SPELL_REVERT_OVERWRITE_REQUIRED",
			statusCode: 409,
		});

		// Delta revert with selective scope (MP only) adds +4 -> 9, leaving SAN at 58
		const deltaRes = await rule.applyRuleAction(
			{
				action: "spell-revert",
				characterId: "c1",
				input: {
					castId: "c-safe",
					mode: "delta",
					scope: { mp: true, san: false, hp: false },
				},
			},
			makeRuntime(character, { isGm: true }),
		);
		character.state = deltaRes.mutations![0]!.state;
		expect(character.state.mp).toBe(9);
		expect(character.state.san).toBe(58);
		expect(character.state.spellState?.history[0]?.revertedAt).toBeDefined();

		// Double revert rejected
		await expect(
			rule.applyRuleAction(
				{
					action: "spell-revert",
					characterId: "c1",
					input: {
						castId: "c-safe",
						mode: "delta",
						scope: { mp: true, san: false, hp: false },
					},
				},
				makeRuntime(character, { isGm: true }),
			),
		).rejects.toMatchObject({ code: "SPELL_CAST_CONFLICT", statusCode: 409 });
	});

	test("enforces hidden cast permissions, viewSessionState isolation, and 50-entry history cap", async () => {
		const character = makeCharacter();
		await expect(
			rule.applyRuleAction(
				{
					action: "spell-cast",
					characterId: "c1",
					input: { spellIndex: 0, hidden: true },
				},
				makeRuntime(character, { isGm: false }),
			),
		).rejects.toMatchObject({ code: "FORBIDDEN", statusCode: 403 });

		const hiddenCast = await rule.applyRuleAction(
			{
				action: "spell-cast",
				characterId: "c1",
				input: { spellIndex: 0, hidden: true },
			},
			makeRuntime(character, { isGm: true, ids: ["h-1"] }),
		);
		character.state = hiddenCast.mutations![0]!.state;
		expect(
			rule.viewSessionState(character.state, { hidden: false }).spellState
				?.history,
		).toEqual([]);
		expect(
			rule.viewSessionState(character.state, { hidden: true }).spellState
				?.history,
		).toHaveLength(1);

		// Cap at 50 entries
		for (let i = 0; i < 55; i++) {
			const res = await rule.applyRuleAction(
				{ action: "spell-cast", characterId: "c1", input: { spellIndex: 0 } },
				makeRuntime(character, { isGm: true, ids: [`cap-${i}`] }),
			);
			character.state = res.mutations![0]!.state;
		}
		expect(character.state.spellState?.history).toHaveLength(50);
	});
});
