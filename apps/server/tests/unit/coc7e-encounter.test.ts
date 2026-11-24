import { describe, expect, test } from "bun:test";
import { coc7e, TurnTrackerView } from "@cogm/shared";
import { Coc7eRuleSystem } from "@/rules/coc7e";
import type { RuleRuntime, RuntimeCharacter } from "@/rules/rule-system";
import { ScriptedRandomSource } from "../helpers/setup";

const rule = new Coc7eRuleSystem();
type Sheet = coc7e.Coc7eCharacterSheet;
type State = coc7e.CharacterSessionState;

function character(
	id: string,
	name: string,
	kind: "pc" | "npc",
	dex: number,
): RuntimeCharacter<Sheet, State> {
	const sheet = rule.createEmptySheet();
	sheet.attributes.dex = dex;
	return { id, name, kind, sheet, state: rule.initializeSessionState(sheet) };
}

const roster = [
	character("a", "Alice", "pc", 60),
	character("b", "Bruno", "pc", 70),
	character("c", "Cara", "pc", 60),
	character("g", "Gunman", "npc", 45),
];

function runtimeFor(
	ruleState: unknown,
	isGm = true,
): RuleRuntime<Sheet, State> {
	return {
		isGm,
		requested: false,
		hidden: false,
		random: new ScriptedRandomSource([]),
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
		: coc7e.Coc7eEncounterState.parse(result.ruleState);
}

async function started(
	characterIds: string[],
	extra: Record<string, unknown> = {},
) {
	const state = await act(runtimeFor(null), {
		action: "encounter-start",
		input: { characterIds, ...extra },
	});
	if (!state) throw new Error("encounter did not start");
	return state;
}

const ids = (state: coc7e.Coc7eEncounterState) =>
	state.combatants.map((item) => item.characterId);

describe("CoC 7e DEX-order encounter", () => {
	test("starts in descending DEX with ties broken by name", async () => {
		const state = await started(["g", "c", "a", "b"]);
		expect(ids(state)).toEqual(["b", "a", "c", "g"]);
		expect(state).toMatchObject({ round: 1, turnIndex: 0 });
		expect(state.combatants.map((item) => item.dex)).toEqual([70, 60, 60, 45]);
	});

	test("a readied firearm adds 50 to DEX for ordering", async () => {
		const state = await started(["a", "b", "g"], { readiedFirearmIds: ["g"] });
		expect(ids(state)).toEqual(["g", "b", "a"]);
		const view = TurnTrackerView.parse(
			rule.viewTurnTracker(state, { isGm: true, characterIds: [] }),
		);
		expect(view.mode).toBe("dex-order");
		expect(view.combatants[0]).toMatchObject({
			id: "g",
			order: 95,
			acting: true,
			badges: ["持枪就绪"],
		});
		expect(view.combatants[1]).toMatchObject({ id: "b", order: 70, badges: [] });
	});

	test("rounds advance like an initiative order", async () => {
		let state = await started(["a", "b"]);
		state = (await act(runtimeFor(state), { action: "encounter-next" }))!;
		expect(state).toMatchObject({ turnIndex: 1, round: 1 });
		const view = rule.viewTurnTracker(state, { isGm: true, characterIds: [] })!;
		expect(view.combatants.map((item) => item.badges)).toEqual([["已行动"], []]);
		state = (await act(runtimeFor(state), { action: "encounter-next" }))!;
		expect(state).toMatchObject({ turnIndex: 0, round: 2 });
		expect(await act(runtimeFor(state), { action: "encounter-end" })).toBeNull();
	});

	test("readying a firearm mid-fight re-sorts without changing the acting combatant", async () => {
		let state = await started(["a", "b", "g"]);
		state = (await act(runtimeFor(state), { action: "encounter-next" }))!;
		expect(state.combatants[state.turnIndex]?.characterId).toBe("a");
		state = (await act(runtimeFor(state), {
			action: "encounter-set-firearm",
			characterId: "g",
			input: { ready: true },
		}))!;
		expect(ids(state)).toEqual(["g", "b", "a"]);
		expect(state.combatants[state.turnIndex]?.characterId).toBe("a");
		state = (await act(runtimeFor(state), {
			action: "encounter-set-firearm",
			characterId: "g",
			input: { ready: false },
		}))!;
		expect(ids(state)).toEqual(["b", "a", "g"]);
	});

	test("joining and leaving mid-encounter", async () => {
		let state = await started(["a", "b"]);
		state = (await act(runtimeFor(state), {
			action: "encounter-add",
			characterId: "g",
			input: { firearmReady: true, hidden: true },
		}))!;
		expect(ids(state)).toEqual(["g", "b", "a"]);
		expect(state.combatants[0]).toMatchObject({
			firearmReady: true,
			hidden: true,
			dex: 45,
		});
		// the newcomer slots into the order but does not steal the current turn
		expect(state.combatants[state.turnIndex]?.characterId).toBe("b");
		await expect(
			act(runtimeFor(state), { action: "encounter-add", characterId: "g" }),
		).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
		state = (await act(runtimeFor(state), {
			action: "encounter-remove",
			characterId: "g",
		}))!;
		expect(ids(state)).toEqual(["b", "a"]);
		expect(state).toMatchObject({ turnIndex: 0, round: 1 });
		// removing the acting combatant passes the turn to the next one
		state = (await act(runtimeFor(state), {
			action: "encounter-remove",
			characterId: "b",
		}))!;
		expect(ids(state)).toEqual(["a"]);
		expect(state).toMatchObject({ turnIndex: 0, round: 1 });
		expect(
			await act(runtimeFor(state), {
				action: "encounter-remove",
				characterId: "a",
			}),
		).toBeNull();
	});

	test("hidden combatants never reach the player view", async () => {
		const state = await started(["a", "g", "b"], { hiddenCharacterIds: ["g"] });
		const player = TurnTrackerView.parse(
			rule.viewTurnTracker(state, { isGm: false, characterIds: ["a"] }),
		);
		expect(player.combatants.map((item) => item.id)).toEqual(["b", "a"]);
		expect(JSON.stringify(player)).not.toContain("Gunman");
		const gm = rule.viewTurnTracker(state, { isGm: true, characterIds: [] })!;
		expect(gm.combatants.find((item) => item.id === "g")?.hidden).toBe(true);
		const playerState = rule.viewRuleState(state, {
			isGm: false,
			characterIds: [],
		}) as coc7e.Coc7eEncounterState;
		expect(ids(playerState)).toEqual(["b", "a"]);
		expect(JSON.stringify(playerState)).not.toContain("Gunman");

		const toggled = (await act(runtimeFor(state), {
			action: "encounter-hide",
			characterId: "g",
			input: { hidden: false },
		}))!;
		expect(
			rule.viewTurnTracker(toggled, { isGm: false, characterIds: [] })!
				.combatants,
		).toHaveLength(3);
	});

	test("only the GM manages encounters; stale or foreign actions are rejected", async () => {
		await expect(
			act(runtimeFor(null, false), {
				action: "encounter-start",
				input: { characterIds: ["a"] },
			}),
		).rejects.toMatchObject({ code: "FORBIDDEN" });
		await expect(
			act(runtimeFor(null), { action: "encounter-next" }),
		).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
		await expect(
			rule.applyRuleAction(
				{ action: "encounter-delay", characterId: "a" } as never,
				runtimeFor(null),
			),
		).rejects.toMatchObject({ code: "RULE_ACTION_UNSUPPORTED" });
	});

	test("reconcile drops characters that left the session", async () => {
		const state = await started(["a", "b", "g"]);
		const reconciled = rule.reconcileRuleState(state, (id) => id !== "b");
		expect(ids(coc7e.Coc7eEncounterState.parse(reconciled))).toEqual(["a", "g"]);
		expect(rule.reconcileRuleState(state, () => true)).toBe(state);
		expect(rule.reconcileRuleState(state, () => false)).toBeNull();
	});
});
