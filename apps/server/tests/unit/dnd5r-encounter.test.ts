import { testDndCatalog } from "../helpers/dnd5r";
import { describe, expect, test } from "bun:test";
import { dnd5r, TurnTrackerView } from "@cogm/shared";
import { Dnd5rRuleSystem } from "@/rules/dnd5r";
import type { RuleRuntime, RuntimeCharacter } from "@/rules/rule-system";
import { ScriptedRandomSource } from "../helpers/setup";

const rule = new Dnd5rRuleSystem(await testDndCatalog());
type Sheet = dnd5r.CharacterSheet;
type State = dnd5r.SessionState;

function character(
	id: string,
	name: string,
	kind: "pc" | "npc",
	dex = 10,
): RuntimeCharacter<Sheet, State> {
	const sheet = {
		...dnd5r.createBlankSheet(),
		abilities: { ...dnd5r.createBlankSheet().abilities, dex },
	};
	return { id, name, kind, sheet, state: rule.initializeSessionState(sheet) };
}

const roster = [
	character("a", "Alice", "pc", 14),
	character("b", "Bruno", "pc", 16),
	character("c", "Cara", "pc", 14),
	character("g", "Goblin", "npc", 14),
];

function runtimeFor(
	ruleState: unknown,
	rolls: number[] = [],
	isGm = true,
): RuleRuntime<Sheet, State> {
	return {
		isGm,
		requested: false,
		hidden: false,
		random: new ScriptedRandomSource(rolls),
		ruleState,
		async findCharacter(id) {
			return roster.find((item) => item.id === id) ?? null;
		},
		async recentCheckEvents() {
			return [];
		},
	};
}

async function act(
	runtime: RuleRuntime<Sheet, State>,
	action: Record<string, unknown>,
) {
	const result = await rule.applyRuleAction(action as never, runtime);
	return result.ruleState === null
		? null
		: dnd5r.EncounterState.parse(result.ruleState);
}

async function started(initiatives: Record<string, number>, hidden: string[] = []) {
	const state = await act(runtimeFor(null), {
		action: "encounter-start",
		input: {
			characterIds: Object.keys(initiatives),
			initiatives,
			...(hidden.length > 0 ? { hiddenCharacterIds: hidden } : {}),
		},
	});
	if (!state) throw new Error("encounter did not start");
	return state;
}

const ids = (state: dnd5r.EncounterState) =>
	state.combatants.map((item) => item.characterId);

describe("D&D 5R encounter turn order", () => {
	test("equal initiative breaks ties by DEX, then by name", async () => {
		const state = await started({ a: 15, b: 15, c: 15, g: 15 });
		// Bruno DEX 16 first; Alice / Cara / Goblin share DEX 14 and fall back to name
		expect(ids(state)).toEqual(["b", "a", "c", "g"]);
		expect(state.combatants.map((item) => item.dex)).toEqual([16, 14, 14, 14]);
	});

	test("rolled initiative uses d20 plus the modifier and then sorts", async () => {
		const state = await act(runtimeFor(null, [3, 17]), {
			action: "encounter-start",
			input: { characterIds: ["a", "b"] },
		});
		const [first, second] = state!.combatants;
		expect(first?.characterId).toBe("b");
		expect(first!.initiative).toBeGreaterThan(second!.initiative);
	});

	test("old stored encounters without dex, hidden or delayed still work", async () => {
		const legacy = {
			round: 2,
			turnIndex: 1,
			combatants: [
				{ characterId: "a", name: "Alice", kind: "pc", initiative: 18 },
				{ characterId: "g", name: "Goblin", kind: "npc", initiative: 11 },
			],
		};
		const next = await act(runtimeFor(legacy), { action: "encounter-next" });
		expect(next).toMatchObject({ round: 3, turnIndex: 0 });
		expect(next!.combatants.every((item) => !item.hidden && !item.delayed)).toBe(
			true,
		);
		const view = rule.viewTurnTracker(legacy, { isGm: false, characterIds: [] });
		expect(TurnTrackerView.parse(view).combatants).toHaveLength(2);
	});

	test("next advances the round after the last combatant", async () => {
		let state = await started({ a: 20, b: 10 });
		state = (await act(runtimeFor(state), { action: "encounter-next" }))!;
		expect(state).toMatchObject({ round: 1, turnIndex: 1 });
		state = (await act(runtimeFor(state), { action: "encounter-next" }))!;
		expect(state).toMatchObject({ round: 2, turnIndex: 0 });
	});

	test("delayed combatants are skipped until resumed right after the active one", async () => {
		let state = await started({ a: 20, b: 15, c: 10 });
		state = (await act(runtimeFor(state), {
			action: "encounter-delay",
			characterId: "a",
		}))!;
		expect(state.turnIndex).toBe(1);
		expect(state.combatants[0]).toMatchObject({ characterId: "a", delayed: true });
		state = (await act(runtimeFor(state), { action: "encounter-next" }))!;
		expect(state).toMatchObject({ turnIndex: 2, round: 1 });
		// wrapping past the end skips the delayed combatant and starts round 2 at Bruno
		state = (await act(runtimeFor(state), { action: "encounter-next" }))!;
		expect(state).toMatchObject({ turnIndex: 1, round: 2 });
		state = (await act(runtimeFor(state), {
			action: "encounter-resume",
			characterId: "a",
		}))!;
		expect(ids(state)).toEqual(["b", "a", "c"]);
		expect(state.combatants[1]).toMatchObject({
			characterId: "a",
			delayed: false,
			initiative: 15,
		});
		expect(state.combatants[state.turnIndex]?.characterId).toBe("b");
		const view = rule.viewTurnTracker(state, { isGm: true, characterIds: [] })!;
		expect(view.combatants.find((item) => item.acting)?.id).toBe("b");
	});

	test("only the acting combatant can delay and a lone combatant cannot", async () => {
		const state = await started({ a: 20, b: 15 });
		await expect(
			act(runtimeFor(state), { action: "encounter-delay", characterId: "b" }),
		).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
		const alone = await started({ a: 20 });
		await expect(
			act(runtimeFor(alone), { action: "encounter-delay", characterId: "a" }),
		).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
		await expect(
			act(runtimeFor(state), { action: "encounter-resume", characterId: "a" }),
		).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
	});

	test("joining mid-encounter keeps the acting combatant and sorts by initiative", async () => {
		let state = await started({ a: 20, b: 10 });
		state = (await act(runtimeFor(state), { action: "encounter-next" }))!;
		expect(state.combatants[state.turnIndex]?.characterId).toBe("b");
		state = (await act(runtimeFor(state), {
			action: "encounter-add",
			characterId: "g",
			input: { initiative: 25, hidden: true },
		}))!;
		expect(ids(state)).toEqual(["g", "a", "b"]);
		expect(state.combatants[state.turnIndex]?.characterId).toBe("b");
		expect(state.combatants[0]).toMatchObject({ hidden: true, dex: 14 });
		await expect(
			act(runtimeFor(state), { action: "encounter-add", characterId: "g" }),
		).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
	});

	test("removing the acting combatant hands the turn to the next one; the last removal ends the encounter", async () => {
		let state = await started({ a: 20, b: 15, c: 10 });
		state = (await act(runtimeFor(state), {
			action: "encounter-remove",
			characterId: "a",
		}))!;
		expect(ids(state)).toEqual(["b", "c"]);
		expect(state).toMatchObject({ turnIndex: 0, round: 1 });
		state = (await act(runtimeFor(state), { action: "encounter-next" }))!;
		state = (await act(runtimeFor(state), {
			action: "encounter-remove",
			characterId: "c",
		}))!;
		// the acting last combatant left: the turn wraps to the first and a new round starts
		expect(state).toMatchObject({ turnIndex: 0, round: 2 });
		expect(
			await act(runtimeFor(state), {
				action: "encounter-remove",
				characterId: "b",
			}),
		).toBeNull();
	});

	test("re-ordering a combatant re-sorts without changing who acts", async () => {
		let state = await started({ a: 20, b: 15, c: 10 });
		state = (await act(runtimeFor(state), { action: "encounter-next" }))!;
		state = (await act(runtimeFor(state), {
			action: "encounter-set-order",
			characterId: "c",
			input: { initiative: 30 },
		}))!;
		expect(ids(state)).toEqual(["c", "a", "b"]);
		expect(state.combatants[state.turnIndex]?.characterId).toBe("b");
	});

	test("hidden combatants are filtered for players but kept for the GM", async () => {
		let state = await started({ a: 20, g: 15, b: 10 }, ["g"]);
		const gm = TurnTrackerView.parse(
			rule.viewTurnTracker(state, { isGm: true, characterIds: [] }),
		);
		const player = TurnTrackerView.parse(
			rule.viewTurnTracker(state, { isGm: false, characterIds: ["a"] }),
		);
		expect(gm.combatants.map((item) => [item.id, item.hidden])).toEqual([
			["a", false],
			["g", true],
			["b", false],
		]);
		expect(player.combatants.map((item) => item.id)).toEqual(["a", "b"]);
		expect(JSON.stringify(player)).not.toContain("Goblin");
		const playerState = rule.viewRuleState(state, {
			isGm: false,
			characterIds: ["a"],
		}) as dnd5r.EncounterState;
		expect(ids(playerState)).toEqual(["a", "b"]);

		// when the hidden combatant is up, players see nobody acting
		state = (await act(runtimeFor(state), { action: "encounter-next" }))!;
		const hiddenTurn = rule.viewTurnTracker(state, {
			isGm: false,
			characterIds: [],
		})!;
		expect(hiddenTurn.combatants.some((item) => item.acting)).toBe(false);
		expect(
			rule
				.viewTurnTracker(state, { isGm: true, characterIds: [] })!
				.combatants.find((item) => item.acting)?.id,
		).toBe("g");

		state = (await act(runtimeFor(state), {
			action: "encounter-hide",
			characterId: "g",
			input: { hidden: false },
		}))!;
		expect(
			rule.viewTurnTracker(state, { isGm: false, characterIds: [] })!
				.combatants,
		).toHaveLength(3);
		// everyone hidden: players get no tracker state at all
		expect(
			rule.viewRuleState(
				{ ...state, combatants: state.combatants.map((c) => ({ ...c, hidden: true })) },
				{ isGm: false, characterIds: [] },
			),
		).toBeNull();
	});

	test("badges mark delayed combatants and those who already acted this round", async () => {
		let state = await started({ a: 20, b: 15, c: 10 });
		state = (await act(runtimeFor(state), { action: "encounter-next" }))!;
		state = (await act(runtimeFor(state), {
			action: "encounter-delay",
			characterId: "b",
		}))!;
		const view = rule.viewTurnTracker(state, { isGm: true, characterIds: [] })!;
		expect(view.combatants.map((item) => item.badges)).toEqual([
			["已行动"],
			["延迟"],
			[],
		]);
	});

	test("only the GM manages encounters and reconcile drops removed characters", async () => {
		await expect(
			act(runtimeFor(null, [], false), {
				action: "encounter-start",
				input: { characterIds: ["a"] },
			}),
		).rejects.toMatchObject({ code: "FORBIDDEN" });
		await expect(
			act(runtimeFor(null, [], false), {
				action: "encounter-hide",
				characterId: "a",
				input: { hidden: true },
			}),
		).rejects.toMatchObject({ code: "FORBIDDEN" });

		const state = await started({ a: 20, g: 15, b: 10 });
		const reconciled = rule.reconcileRuleState(state, (id) => id !== "a");
		expect(ids(dnd5r.EncounterState.parse(reconciled))).toEqual(["g", "b"]);
		expect(rule.reconcileRuleState(state, () => true)).toBe(state);
		expect(rule.reconcileRuleState(state, () => false)).toBeNull();
	});
});


test("advancing removes effects across the roster and announces expiration", async () => {
	const caster = character("caster", "Caster", "pc");
	const target = character("target", "Target", "npc");
	target.state.effects = [dnd5r.RuntimeEffect.parse({
		id: "slow", name: "Slow", changes: [{ key: "speed", mode: "add", value: -10 }],
		originActorId: caster.id, startedAt: 0, duration: { special: ["endOfSourceTurn"] },
	})];
	const runtime = runtimeFor({
		round: 1, turnIndex: 0, combatants: [caster, target].map((actor) => ({
			characterId: actor.id, name: actor.name, kind: actor.kind, initiative: 10,
		})),
	});
	runtime.findCharacter = async (id) => [target, caster].find((actor) => actor.id === id) ?? null;
	const result = await rule.applyRuleAction({ action: "encounter-next" }, runtime);
	expect(result.mutations?.[0]).toMatchObject({ characterId: target.id, state: { effects: [] } });
	expect(result.events).toMatchObject([{ kind: "rule", ruleKind: "effect-expired", payload: { effectIds: ["slow"] } }]);
	const dead = await rule.applyRuleAction({ action: "condition", characterId: caster.id, input: {
		condition: "exhaustion", level: 6, active: true,
	} }, runtime);
	expect(dead.mutations?.[0]?.state).toMatchObject({ hp: 0, deathSaves: { dead: true } });
});
