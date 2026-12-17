import { describe, expect, test } from "bun:test";
import { coc7e } from "@cogm/shared";
import { AppError } from "@/platform/errors/app-error";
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
		if (next === undefined) {
			throw new Error("QueueRandom exhausted");
		}
		return next;
	}
}

const rule = new Coc7eRuleSystem();

const baseSheet = coc7e.normalizeCoc7eSheet({
	attributes: {
		str: 50,
		con: 60,
		siz: 70,
		dex: 50,
		app: 50,
		int: 60,
		pow: 60,
		edu: 50,
		luck: 50,
	},
	skills: { 侦查: 60 },
});

function makeCharacter(
	overrides?: Partial<coc7e.CharacterSessionState>,
): RuntimeCharacter<coc7e.Coc7eCharacterSheet, coc7e.CharacterSessionState> {
	const initial = rule.initializeSessionState(baseSheet, {
		sessionId: "s1",
		characterId: "c1",
	});
	return {
		id: "c1",
		name: "阿葵",
		kind: "pc",
		sheet: baseSheet,
		state: coc7e.CharacterSessionState.parse({ ...initial, ...overrides }),
	};
}

function makeRuntime(
	character: RuntimeCharacter<
		coc7e.Coc7eCharacterSheet,
		coc7e.CharacterSessionState
	>,
	opts: {
		isGm?: boolean;
		hidden?: boolean;
		random?: RandomSource;
		id?: string;
		now?: number;
	} = {},
): RuleRuntime<coc7e.Coc7eCharacterSheet, coc7e.CharacterSessionState> {
	return {
		isGm: opts.isGm ?? true,
		requested: false,
		hidden: opts.hidden ?? false,
		random: opts.random ?? new QueueRandom([]),
		ruleState: null,
		now: opts.now ?? 1_700_000_000_000,
		newId: () => opts.id ?? "flow-1",
		findCharacter: async (id) => (id === character.id ? character : null),
		recentCheckEvents: async () => [],
	};
}

describe("CoC 7e sanity-to-madness unit workflow", () => {
	test("initializes daily sanity tracker from initial SAN with 1/5 threshold", () => {
		const state = rule.initializeSessionState(baseSheet, {
			sessionId: "s1",
			characterId: "c1",
		});
		expect(state.san).toBe(60);
		expect(state.sanity).toEqual({
			dailyStartSan: 60,
			dailyLoss: 0,
			dailyThresholdOverride: null,
			mythosGain: 0,
			firstMythosInsanityDone: false,
			activeFlow: null,
			history: [],
		});
		expect(coc7e.coc7eEffectiveDailyThreshold(state.sanity!)).toBe(12);
	});

	test("minor SAN loss records history without triggering madness and leaves ruleState untouched", async () => {
		const character = makeCharacter();
		const res = await rule.applyRuleAction(
			{
				action: "san-check",
				characterId: "c1",
				input: { sanLossExpression: "1/1d6", reason: "目睹血迹" },
			},
			makeRuntime(character, { random: new QueueRandom([55]) }),
		);
		expect(res.ruleState).toBeUndefined();
		const next = res.mutations![0]!.state;
		expect(next.san).toBe(59);
		expect(next.statuses).toEqual([]);
		expect(next.sanity?.dailyLoss).toBe(1);
		expect(next.sanity?.activeFlow).toBeNull();
		expect(next.sanity?.history).toHaveLength(1);
		expect(next.sanity?.history[0]).toMatchObject({
			reason: "目睹血迹",
			loss: 1,
			outcome: "none",
		});
	});

	test("single loss >= 5 enters pending_int; failed INT represses horror without madness", async () => {
		const character = makeCharacter();
		const checkRes = await rule.applyRuleAction(
			{
				action: "san-check",
				characterId: "c1",
				input: { sanLossExpression: "1/1d6", reason: "古神雕像" },
			},
			makeRuntime(character, { random: new QueueRandom([80, 5]), id: "f-rep" }),
		);
		const afterCheck = checkRes.mutations![0]!.state;
		expect(afterCheck.san).toBe(55);
		expect(afterCheck.sanity?.activeFlow?.phase).toBe("pending_int");
		expect(afterCheck.statuses).toEqual([]);

		character.state = afterCheck;
		// Player rolls INT (target 60) -> 75 fails -> repressed
		const intRes = await rule.applyRuleAction(
			{ action: "san-int-check", characterId: "c1", input: { flowId: "f-rep" } },
			makeRuntime(character, {
				isGm: false,
				random: new QueueRandom([75]),
			}),
		);
		const afterInt = intRes.mutations![0]!.state;
		expect(afterInt.statuses).toEqual([]);
		expect(afterInt.sanity?.activeFlow).toBeNull();
		expect(afterInt.sanity?.history[0]).toMatchObject({
			id: "f-rep",
			outcome: "repressed",
			intCheck: { roll: 75, target: 60, success: false },
		});
	});

	test("single loss >= 5 -> INT success -> temporary insanity -> realtime bout -> end bout -> mythos +5 & history", async () => {
		const character = makeCharacter();
		const checkRes = await rule.applyRuleAction(
			{
				action: "san-check",
				characterId: "c1",
				input: { sanLossExpression: "1/1d6", reason: "深潜者现身" },
			},
			makeRuntime(character, { random: new QueueRandom([88, 6]), id: "f-tmp" }),
		);
		character.state = checkRes.mutations![0]!.state;
		expect(character.state.san).toBe(54);
		expect(character.state.sanity?.dailyLoss).toBe(6);

		// INT check succeeds (roll 40 <= 60)
		const intRes = await rule.applyRuleAction(
			{ action: "san-int-check", characterId: "c1", input: { flowId: "f-tmp" } },
			makeRuntime(character, { random: new QueueRandom([40]) }),
		);
		character.state = intRes.mutations![0]!.state;
		expect(character.state.statuses).toContain("temp_insanity");
		expect(character.state.sanity?.activeFlow?.phase).toBe("madness_pending");
		expect(character.state.sanity?.activeFlow?.insanityKind).toBe("temporary");

		// Duplicate INT check is rejected (409)
		await expect(
			rule.applyRuleAction(
				{ action: "san-int-check", characterId: "c1", input: { flowId: "f-tmp" } },
				makeRuntime(character, { random: new QueueRandom([20]) }),
			),
		).rejects.toMatchObject({ code: "SANITY_FLOW_CONFLICT", statusCode: 409 });

		// Start realtime bout (1d10 -> 4 rounds)
		const boutRes = await rule.applyRuleAction(
			{
				action: "san-start-bout",
				characterId: "c1",
				input: { flowId: "f-tmp", mode: "realtime", symptom: "失控逃跑" },
			},
			makeRuntime(character, { random: new QueueRandom([4]) }),
		);
		character.state = boutRes.mutations![0]!.state;
		expect(character.state.sanity?.activeFlow?.phase).toBe("bout_active");
		expect(character.state.sanity?.activeFlow?.bout).toMatchObject({
			mode: "realtime",
			duration: 4,
			unit: "rounds",
			symptom: "失控逃跑",
		});

		// End bout -> removes temp_insanity, moves to mythos_pending
		const endRes = await rule.applyRuleAction(
			{ action: "san-end-bout", characterId: "c1", input: { flowId: "f-tmp" } },
			makeRuntime(character),
		);
		character.state = endRes.mutations![0]!.state;
		expect(character.state.statuses).not.toContain("temp_insanity");
		expect(character.state.sanity?.activeFlow?.phase).toBe("mythos_pending");

		// Finalize with +5 mythos and keep history
		const mythosRes = await rule.applyRuleAction(
			{
				action: "san-resolve-mythos",
				characterId: "c1",
				input: { flowId: "f-tmp", gain: 5, keepHistory: true },
			},
			makeRuntime(character),
		);
		character.state = mythosRes.mutations![0]!.state;
		expect(character.state.maxSan).toBe(94);
		expect(character.state.sanity?.mythosGain).toBe(5);
		expect(character.state.sanity?.firstMythosInsanityDone).toBe(true);
		expect(character.state.sanity?.activeFlow).toBeNull();
		expect(character.state.sanity?.history[0]).toMatchObject({
			id: "f-tmp",
			outcome: "temporary",
			mythosGain: 5,
			bout: { mode: "realtime", duration: 4, unit: "rounds", symptom: "失控逃跑" },
		});

		// Duplicate finalize rejected
		await expect(
			rule.applyRuleAction(
				{
					action: "san-resolve-mythos",
					characterId: "c1",
					input: { flowId: "f-tmp", gain: 5, keepHistory: true },
				},
				makeRuntime(character),
			),
		).rejects.toMatchObject({ code: "SANITY_FLOW_CONFLICT", statusCode: 409 });
	});

	test("cumulative daily loss >= 1/5 triggers indefinite insanity; ending bout removes temp but preserves indefinite", async () => {
		const character = makeCharacter();
		// Pre-accumulate 10 daily loss (threshold is 12)
		character.state.sanity!.dailyLoss = 10;
		character.state.san = 50;

		const checkRes = await rule.applyRuleAction(
			{
				action: "san-check",
				characterId: "c1",
				input: { sanLossExpression: "2/1d6", reason: "低语回响" },
			},
			makeRuntime(character, { random: new QueueRandom([20]), id: "f-indef" }),
		);
		character.state = checkRes.mutations![0]!.state;
		expect(character.state.san).toBe(48);
		expect(character.state.sanity?.dailyLoss).toBe(12);
		expect(character.state.statuses).toContain("indefinite_insanity");
		expect(character.state.sanity?.activeFlow?.phase).toBe("madness_pending");
		expect(character.state.sanity?.activeFlow?.insanityKind).toBe("indefinite");

		// Start realtime bout -> adds temp_insanity while keeping indefinite_insanity
		const boutRes = await rule.applyRuleAction(
			{
				action: "san-start-bout",
				characterId: "c1",
				input: { flowId: "f-indef", mode: "realtime", duration: 4 },
			},
			makeRuntime(character),
		);
		character.state = boutRes.mutations![0]!.state;
		expect(character.state.statuses).toContain("temp_insanity");
		expect(character.state.statuses).toContain("indefinite_insanity");

		// End bout -> removes temp_insanity, retains indefinite_insanity
		const endRes = await rule.applyRuleAction(
			{ action: "san-end-bout", characterId: "c1", input: { flowId: "f-indef" } },
			makeRuntime(character),
		);
		character.state = endRes.mutations![0]!.state;
		expect(character.state.statuses).not.toContain("temp_insanity");
		expect(character.state.statuses).toContain("indefinite_insanity");

		// Finalize with 0 mythos and keep history
		const finRes = await rule.applyRuleAction(
			{
				action: "san-resolve-mythos",
				characterId: "c1",
				input: { flowId: "f-indef", gain: 0, keepHistory: true },
			},
			makeRuntime(character),
		);
		character.state = finRes.mutations![0]!.state;
		expect(character.state.maxSan).toBe(99);
		expect(character.state.statuses).toContain("indefinite_insanity");
		expect(character.state.sanity?.history[0]?.outcome).toBe("indefinite");

		// Clear history does NOT change SAN or dailyLoss
		const clearRes = await rule.applyRuleAction(
			{ action: "san-clear-history", characterId: "c1" },
			makeRuntime(character),
		);
		character.state = clearRes.mutations![0]!.state;
		expect(character.state.sanity?.history).toHaveLength(0);
		expect(character.state.san).toBe(48);
		expect(character.state.sanity?.dailyLoss).toBe(12);

		// Reset daily tracking does NOT change SAN
		const resetRes = await rule.applyRuleAction(
			{ action: "san-reset-daily", characterId: "c1" },
			makeRuntime(character),
		);
		character.state = resetRes.mutations![0]!.state;
		expect(character.state.san).toBe(48);
		expect(character.state.sanity?.dailyStartSan).toBe(48);
		expect(character.state.sanity?.dailyLoss).toBe(0);
		expect(coc7e.coc7eEffectiveDailyThreshold(character.state.sanity!)).toBe(9);
	});

	test("enforces GM permissions and hides blind sanity flow/history from players", async () => {
		const character = makeCharacter();
		const hiddenCheck = await rule.applyRuleAction(
			{
				action: "san-check",
				characterId: "c1",
				input: { sanLossExpression: "1/1d6", reason: "暗中真相", hidden: true },
			},
			makeRuntime(character, { random: new QueueRandom([90, 5]), id: "f-hid" }),
		);
		character.state = hiddenCheck.mutations![0]!.state;

		// Player view masks hidden activeFlow
		const playerView = rule.viewSessionState(character.state, { hidden: false });
		expect(playerView.sanity?.activeFlow).toBeNull();
		// GM view sees hidden activeFlow
		const gmView = rule.viewSessionState(character.state, { hidden: true });
		expect(gmView.sanity?.activeFlow?.id).toBe("f-hid");

		// Non-GM cannot roll INT on hidden flow or run GM-only sanity actions
		await expect(
			rule.applyRuleAction(
				{ action: "san-int-check", characterId: "c1", input: { flowId: "f-hid" } },
				makeRuntime(character, { isGm: false, random: new QueueRandom([30]) }),
			),
		).rejects.toBeInstanceOf(AppError);

		for (const action of [
			{ action: "san-reset-daily", characterId: "c1" },
			{ action: "san-clear-history", characterId: "c1" },
			{ action: "san-clear-insanity", characterId: "c1" },
		] as const) {
			await expect(
				rule.applyRuleAction(action, makeRuntime(character, { isGm: false })),
			).rejects.toMatchObject({ code: "FORBIDDEN", statusCode: 403 });
		}
	});
});
