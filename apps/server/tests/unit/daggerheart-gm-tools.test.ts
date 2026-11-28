import { describe, expect, test } from "bun:test";
import { daggerheart as dh } from "@cogm/shared";
import { DaggerheartRuleSystem } from "@/rules/daggerheart";
import type { Character, Runtime } from "@/rules/daggerheart/roll";

const rule = new DaggerheartRuleSystem();
const pc: Character = {
	id: "pc",
	kind: "pc",
	name: "Scout",
	sheet: dh.createBlankSheet(),
	state: rule.initializeSessionState(dh.createBlankSheet()),
};
const runtime = (
	state: unknown,
	{ gm = true, dice = [] as number[], data = null as unknown } = {},
): Runtime => ({
	isGm: gm,
	ruleState: state,
	hidden: false,
	requested: false,
	nextId: () => "clock-id",
	findCharacter: async (id) => (id === pc.id ? pc : null),
	findContentEntry: async () => data,
	recentCheckEvents: async () => [],
	random: {
		random: () => 0,
		randomInt(_min, _max) {
			const value = dice.shift();
			if (!value) throw new Error("Unexpected dice");
			return value;
		},
	},
});
const act = (action: string, input: unknown, env = runtime({})) =>
	rule.applyRuleAction({ action, input }, env);
const clock = (extra = {}) => ({
	name: "Alarm",
	type: "standard",
	current: 3,
	max: 3,
	...extra,
});

describe("Daggerheart GM tools", () => {
	test("caps Fear, requires a reason, prevents overspend and filters GM-only Fear events", async () => {
		const current = { fear: { current: 11, visibility: "public" } };
		const gain = await act(
			"fear-adjust",
			{ operation: "gain", amount: 5, reason: "Rising tension" },
			runtime(current),
		);
		expect(gain.ruleState).toMatchObject({ fear: { current: 12 } });
		expect(gain.events?.[0]).toMatchObject({
			ruleKind: "fear-adjusted",
			hidden: false,
			payload: { delta: 1 },
		});
		const hidden = await act(
			"fear-visibility",
			{ visibility: "gm" },
			runtime(gain.ruleState),
		);
		expect(
			rule.viewRuleState(hidden.ruleState, { isGm: false }),
		).not.toHaveProperty("fear");
		const spent = await act(
			"fear-adjust",
			{ operation: "spend", amount: 2, reason: "Test feature" },
			runtime(hidden.ruleState),
		);
		expect(spent.events?.[0]).toMatchObject({
			hidden: true,
			payload: { current: 10, delta: -2 },
		});
		await expect(
			act(
				"fear-adjust",
				{ operation: "spend", amount: 11, reason: "Test feature" },
				runtime(spent.ruleState),
			),
		).rejects.toThrow("Insufficient Fear");
		await expect(
			act("fear-adjust", { operation: "gain", amount: 1 }),
		).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
		await expect(
			act(
				"fear-visibility",
				{ visibility: "public" },
				runtime({}, { gm: false }),
			),
		).rejects.toMatchObject({ statusCode: 403 });
	});

	test("creates, edits, ticks and deletes private countdowns; looping completions wrap", async () => {
		const created = await act(
			"countdown-create",
			clock({ type: "looping", visibility: "gm" }),
		);
		expect(created.replyPayload).toEqual({ id: "clock-id" });
		expect(
			rule.viewRuleState(created.ruleState, { isGm: false }),
		).toMatchObject({ countdowns: [] });
		const edited = await act(
			"countdown-edit",
			{
				...clock({ type: "looping", visibility: "gm", current: 2 }),
				id: "clock-id",
			},
			runtime(created.ruleState),
		);
		const tick = await act(
			"countdown-tick",
			{ id: "clock-id", amount: 8 },
			runtime(edited.ruleState),
		);
		expect(tick.ruleState).toMatchObject({ countdowns: [{ current: 3 }] });
		expect(tick.events?.[0]).toMatchObject({
			ruleKind: "countdown-completed",
			hidden: true,
			payload: { completions: 3 },
		});
		const deleted = await act(
			"countdown-delete",
			{ id: "clock-id" },
			runtime(tick.ruleState),
		);
		expect(deleted.ruleState).toMatchObject({ countdowns: [] });
	});

	test("ticks standard and dynamic clocks on action rolls with SRD or custom steps", async () => {
		const state = {
			countdowns: [
				{ ...clock({ current: 1 }), id: "standard" },
				{
					...clock({
						type: "dynamic",
						visibility: "gm",
						dynamic: { preset: "consequence" },
					}),
					id: "consequence",
				},
				{
					...clock({
						type: "dynamic",
						dynamic: { preset: "progress", steps: { failureFear: 1 } },
					}),
					id: "custom",
				},
			],
		};
		const reaction = await rule.resolveCheck(
			pc,
			"reaction",
			undefined,
			runtime(state, { dice: [2, 8] }),
		);
		expect(reaction.ruleState).toBeUndefined();
		const action = await rule.resolveCheck(
			pc,
			"action",
			{ options: { difficulty: 15 } },
			runtime(state, { dice: [2, 8] }),
		);
		expect(action.ruleState).toMatchObject({
			countdowns: [{ current: 0 }, { current: 0 }, { current: 2 }],
		});
		expect(action.events).toMatchObject([
			{
				ruleKind: "countdown-completed",
				hidden: false,
				payload: { id: "standard" },
			},
			{
				ruleKind: "countdown-completed",
				hidden: true,
				payload: { id: "consequence" },
			},
		]);
	});

	test("reads installed adversary/environment feature costs server-side and publishes no Fear count", async () => {
		const feature = {
			id: "rattle",
			name: "Rattle",
			fearCost: 2,
			description: "Signal the guard.",
		};
		const env = {
			tier: 1,
			environmentType: "event",
			difficulty: null,
			features: [feature],
		};
		const enemy = {
			tier: 1,
			role: "standard",
			difficulty: 12,
			thresholds: null,
			hp: 3,
			stress: 2,
			attackModifier: 1,
			features: [feature],
		};
		for (const [type, data] of [
			["adversary", enemy],
			["environment", env],
		] as const) {
			const input = {
				entry: { packId: "fixture-pack", entryId: "card" },
				type,
				featureId: feature.id,
			};
			const result = await act(
				"use-gm-feature",
				input,
				runtime({ fear: { current: 3, visibility: "gm" } }, { data }),
			);
			expect(result.ruleState).toMatchObject({ fear: { current: 1 } });
			expect(result.events?.[0]).toMatchObject({
				ruleKind: "gm-feature-used",
				payload: { name: "Rattle", description: feature.description },
			});
			expect(result.events?.[0]).not.toHaveProperty("payload.current");
			await expect(
				act("use-gm-feature", input, runtime({}, { data })),
			).rejects.toThrow("Insufficient Fear");
		}
	});

	test("requires a structured activity selection so its Fear cost cannot be bypassed", async () => {
		const input = {
			entry: { packId: "fixture-pack", entryId: "card" },
			type: "environment",
			featureId: "feature",
		};
		const data = {
			tier: 1,
			environmentType: "event",
			difficulty: null,
			features: [
				{
					id: "feature",
					name: "Alert",
					activities: [
						{ id: "signal", name: "Signal", type: "action", cost: { fear: 2 } },
					],
				},
			],
		};
		const env = runtime(
			{ fear: { current: 3, visibility: "public" } },
			{ data },
		);
		await expect(act("use-gm-feature", input, env)).rejects.toThrow(
			"Choose a feature activity",
		);
		const resolved = await act(
			"use-gm-feature",
			{ ...input, activityId: "signal" },
			env,
		);
		expect(resolved.ruleState).toMatchObject({ fear: { current: 1 } });
	});
});
