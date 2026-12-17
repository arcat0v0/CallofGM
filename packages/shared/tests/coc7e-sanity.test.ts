import { describe, expect, test } from "bun:test";
import { coc7e } from "../src/index";

describe("CoC 7e sanity schemas and helpers", () => {
	test("computes default daily indefinite threshold safely without zero-threshold bug", () => {
		expect(coc7e.coc7eDefaultDailyThreshold(60)).toBe(12);
		expect(coc7e.coc7eDefaultDailyThreshold(64)).toBe(12);
		expect(coc7e.coc7eDefaultDailyThreshold(5)).toBe(1);
		expect(coc7e.coc7eDefaultDailyThreshold(4)).toBe(1);
		expect(coc7e.coc7eDefaultDailyThreshold(1)).toBe(1);
		expect(coc7e.coc7eDefaultDailyThreshold(0)).toBe(0);
	});

	test("uses explicit threshold override when configured", () => {
		const tracker = coc7e.createInitialCoc7eSanityTracker(60);
		expect(coc7e.coc7eEffectiveDailyThreshold(tracker)).toBe(12);
		expect(
			coc7e.coc7eEffectiveDailyThreshold({
				...tracker,
				dailyThresholdOverride: 8,
			}),
		).toBe(8);
		expect(
			coc7e.coc7eEffectiveDailyThreshold({
				...tracker,
				dailyThresholdOverride: 0,
			}),
		).toBe(0);
	});

	test("recommends +5 mythos on first insanity and +1 afterwards", () => {
		expect(
			coc7e.coc7eRecommendedMythosGain({ firstMythosInsanityDone: false }),
		).toBe(5);
		expect(
			coc7e.coc7eRecommendedMythosGain({ firstMythosInsanityDone: true }),
		).toBe(1);
	});

	test("remains backward compatible with legacy CharacterSessionState without sanity", () => {
		const legacy = coc7e.CharacterSessionState.parse({
			sessionId: "s1",
			characterId: "c1",
			hp: 10,
			maxHp: 10,
			mp: 10,
			maxMp: 10,
			san: 50,
			maxSan: 99,
			statuses: [],
			tags: [],
			growthMarks: [],
		});
		expect(legacy.sanity).toBeUndefined();
	});

	test("validates all san-* actions in Coc7eRuleAction", () => {
		const actions = [
			{
				action: "san-check",
				characterId: "c1",
				input: { sanLossExpression: "1/1d6", reason: "目睹深潜者", hidden: false },
			},
			{ action: "san-int-check", characterId: "c1", input: { flowId: "f1" } },
			{
				action: "san-start-bout",
				characterId: "c1",
				input: { flowId: "f1", mode: "realtime", duration: 4, symptom: "惊恐奔逃" },
			},
			{
				action: "san-end-bout",
				characterId: "c1",
				input: { flowId: "f1", keepTempInsanity: false },
			},
			{
				action: "san-resolve-mythos",
				characterId: "c1",
				input: { flowId: "f1", gain: 5, keepHistory: true },
			},
			{
				action: "san-reset-daily",
				characterId: "c1",
				input: { startSan: 55, threshold: 11 },
			},
			{ action: "san-clear-history", characterId: "c1" },
			{
				action: "san-clear-insanity",
				characterId: "c1",
				input: { kind: "all" },
			},
		];
		for (const item of actions) {
			expect(coc7e.Coc7eRuleAction.safeParse(item).success).toBe(true);
			expect(coc7e.COC7E_ACTION_NAMES).toContain(item.action);
		}
	});
});
