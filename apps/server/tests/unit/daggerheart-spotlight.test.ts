import { describe, expect, test } from "bun:test";
import { daggerheart as dh } from "@cogm/shared";
import { DaggerheartRuleSystem } from "@/rules/daggerheart";
import type { Character, Runtime } from "@/rules/daggerheart/roll";

const rule = new DaggerheartRuleSystem();
function actor(id: string, kind: Character["kind"] = "pc"): Character {
	const sheet = dh.CharacterSheet.parse({ evasion: 12, startingHope: 4 });
	return {
		id,
		name: id,
		kind,
		sheet,
		state: rule.initializeSessionState(sheet),
	};
}
const one = actor("one");
const two = actor("two");
const enemy = actor("enemy", "npc");
function runtime(
	ruleState: unknown,
	values: number[] = [],
	isGm = true,
): Runtime {
	return {
		ruleState,
		isGm,
		requested: false,
		hidden: false,
		findCharacter: async (id) =>
			[one, two, enemy].find((character) => character.id === id) ?? null,
		listPlayerCharacterIds: async () => [one.id, two.id],
		recentCheckEvents: async () => [],
		random: {
			random: () => 0,
			randomInt(min, max) {
				const die = values.shift();
				if (die === undefined || die < min || die > max)
					throw new Error("Unexpected die");
				return die;
			},
		},
	};
}
const act = (
	action: string,
	input: unknown,
	context = runtime({}),
	characterId?: string,
) => rule.applyRuleAction({ action, input, characterId }, context);

describe("Daggerheart spotlight", () => {
	test("hands the spotlight to several PC holders and uses their character IDs for the map", async () => {
		const set = await act("spotlight-set", {
			side: "pcs",
			holders: [{ characterId: one.id }, { characterId: two.id }],
		});
		expect(rule.viewTurnTracker(set.ruleState, { isGm: false })).toMatchObject({
			mode: "spotlight",
			active: true,
			combatants: [
				{ characterId: one.id, acting: true, tokenId: null },
				{ characterId: two.id, acting: true, tokenId: null },
			],
		});
		await expect(
			act("spotlight-set", { side: "gm" }, runtime({}, [], false)),
		).rejects.toMatchObject({ statusCode: 403 });
	});

	test("holds and filters GM-side NPCs and clears the view when ended", async () => {
		const hidden = await act("spotlight-set", {
			side: "gm",
			holders: [{ characterId: enemy.id }],
		});
		expect(
			rule.viewTurnTracker(hidden.ruleState, { isGm: true })?.combatants,
		).toMatchObject([{ acting: true, hidden: true }]);
		expect(
			rule.viewTurnTracker(hidden.ruleState, { isGm: false })?.combatants,
		).toEqual([]);
		const visible = await act(
			"spotlight-set",
			{ side: "gm", holders: [{ characterId: enemy.id, hidden: false }] },
			runtime(hidden.ruleState),
		);
		expect(
			rule.viewTurnTracker(visible.ruleState, { isGm: false })?.combatants,
		).toHaveLength(1);
		const ended = await act("spotlight-end", {}, runtime(visible.ruleState));
		expect(rule.viewTurnTracker(ended.ruleState, { isGm: false })).toBeNull();
	});

	test("consumes the Fear signal immediately and keeps the handoff notice until a manual pass", async () => {
		const { ruleState } = await act("spotlight-set", {
			side: "pcs",
			holders: [{ characterId: one.id }],
		});
		const reaction = await rule.resolveCheck(
			one,
			"reaction",
			undefined,
			runtime(ruleState, [3, 8]),
		);
		expect(reaction.ruleState).toBeUndefined();
		const outcome = await rule.resolveCheck(
			one,
			"action",
			{ options: { difficulty: 9 } },
			runtime(ruleState, [3, 8]),
		);
		expect(outcome.result.spotlightPass).toBe(true);
		expect(outcome.ruleState).toMatchObject({
			spotlightPass: null,
			spotlight: { side: "gm", cause: "fear", actingIds: [] },
			fear: { current: 1 },
		});
		expect(
			rule.viewTurnTracker(outcome.ruleState, { isGm: false })?.combatants,
		).toMatchObject([{ acting: false }]);
		const manual = await act(
			"spotlight-set",
			{ side: "pcs", holders: [{ characterId: two.id }] },
			runtime(outcome.ruleState),
		);
		expect(manual.ruleState).toMatchObject({
			spotlight: { cause: "manual", side: "pcs", actingIds: [two.id] },
		});
	});

	test("accounts for PC actions, reaction exemptions and explicit spending, then resets the round", async () => {
		const configured = await act("spotlight-configure", { enabled: true });
		expect(configured.ruleState).toMatchObject({
			actionTokens: {
				enabled: true,
				perRound: 3,
				remaining: { one: 3, two: 3 },
			},
		});
		const action = await rule.resolveCheck(
			one,
			"action",
			undefined,
			runtime(configured.ruleState, [8, 2]),
		);
		expect(action.ruleState).toMatchObject({
			actionTokens: { remaining: { one: 2, two: 3 } },
		});
		const reaction = await rule.resolveCheck(
			one,
			"reaction",
			undefined,
			runtime(action.ruleState, [2, 8]),
		);
		expect(reaction.ruleState).toBeUndefined();
		const first = await act(
			"spotlight-spend-token",
			{},
			runtime(action.ruleState, [], false),
			one.id,
		);
		const second = await act(
			"spotlight-spend-token",
			{},
			runtime(first.ruleState, [], false),
			one.id,
		);
		await expect(
			rule.resolveCheck(one, "action", undefined, runtime(second.ruleState)),
		).rejects.toThrow("No action tokens");
		const round = await act(
			"spotlight-next-round",
			{},
			runtime(second.ruleState),
		);
		expect(round.ruleState).toMatchObject({
			spotlight: { round: 1 },
			actionTokens: { remaining: { one: 3, two: 3 } },
		});
		const disable = await act(
			"spotlight-configure",
			{ enabled: false },
			runtime(round.ruleState),
		);
		expect(disable.ruleState).toMatchObject({
			actionTokens: { enabled: false, remaining: {} },
		});
	});

	test("gives a GM handoff one adversary action, spends Fear for more, and charges attacks", async () => {
		const configured = await act(
			"spotlight-configure",
			{ enabled: true },
			runtime({ fear: { current: 2, visibility: "gm" } }),
		);
		const set = await act(
			"spotlight-set",
			{ side: "gm" },
			runtime(configured.ruleState),
		);
		expect(set.ruleState).toMatchObject({ actionTokens: { gmActions: 1 } });
		const attack = await act(
			"adversary-attack",
			{ targetId: one.id, bonus: 1 },
			runtime(set.ruleState, [13]),
			enemy.id,
		);
		expect(attack.ruleState).toMatchObject({ actionTokens: { gmActions: 0 } });
		await expect(
			act(
				"adversary-attack",
				{ targetId: one.id, bonus: 1 },
				runtime(attack.ruleState),
				enemy.id,
			),
		).rejects.toThrow("No adversary actions");
		const buy = await act(
			"spotlight-buy-adversary-action",
			{},
			runtime(attack.ruleState),
		);
		expect(buy.ruleState).toMatchObject({
			fear: { current: 1 },
			actionTokens: { gmActions: 1 },
		});
		expect(
			rule.viewRuleState(buy.ruleState, { isGm: false }),
		).not.toHaveProperty("fear");
		const final = await act(
			"spotlight-spend-adversary-action",
			{},
			runtime(buy.ruleState),
		);
		expect(final.ruleState).toMatchObject({ actionTokens: { gmActions: 0 } });
	});

	test("group and tag team actions charge the initiating PC once", async () => {
		const configured = await act("spotlight-configure", {
			enabled: true,
			perRound: 2,
		});
		const help = await act(
			"help-roll",
			{ leader: {}, helperIds: [two.id] },
			runtime(configured.ruleState, [2, 8, 3]),
			one.id,
		);
		expect(help.ruleState).toMatchObject({
			actionTokens: { remaining: { one: 1, two: 2 } },
		});
		const started = await act(
			"tag-team-start",
			{ partnerId: two.id, initiator: {}, partner: {} },
			runtime(help.ruleState, [8, 4, 9, 6]),
			one.id,
		);
		expect(started.ruleState).toMatchObject({
			actionTokens: { remaining: { one: 0, two: 2 } },
		});
		const chosen = await act(
			"tag-team-choose",
			{ choice: "partner" },
			runtime(started.ruleState),
			one.id,
		);
		expect(chosen.ruleState).toMatchObject({
			actionTokens: { remaining: { one: 0, two: 2 } },
		});
	});
});
