import { expect, test } from "bun:test";
import { dnd5e } from "@cogm/shared";
import { Dnd5eRuleSystem } from "@/rules/dnd5e";
import { concentrationDC } from "@/rules/dnd5e/concentration";
import type {
	RuleActionResult,
	RuleRuntime,
	RuntimeCharacter,
} from "@/rules/rule-system";
import { ScriptedRandomSource } from "../helpers/setup";

type State = dnd5e.SessionState;
type Actor = RuntimeCharacter<dnd5e.CharacterSheet, State>;
const source = {
	packId: "dnd5e-srd",
	entryId: dnd5e.legacyCatalogIds.spellIds.bless,
};
const catalog = dnd5e.createCatalog([
	{
		...source,
		name: "Ward",
		type: "spell",
		data: {
			level: 1,
			school: "abjuration",
			duration: { unit: "minute", value: 1, concentration: true },
			effects: [
				{
					id: "warding",
					name: "Warding",
					changes: [{ key: "armorClass", mode: "add", value: 2 }],
				},
			],
			activities: [
				{
					id: "cast",
					type: "utility",
					effectIds: ["warding"],
					consumption: [{ type: "spellSlot", amount: 1 }],
				},
			],
		},
	},
]);
const rules = new Dnd5eRuleSystem();
rules.loadCatalog([...catalog.entries.values()]);

function setup(rolls: number[] = []) {
	const actors = new Map<string, Actor>();
	for (const id of ["caster", "one", "two"]) {
		const sheet = dnd5e.CharacterSheet.parse({
			...dnd5e.createBlankSheet(),
			armorId: null,
			shield: false,
			maxHpOverride: 100,
			spellSlotsOverride: [2],
			spellIds: id === "caster" ? ["bless"] : [],
		});
		actors.set(id, {
			id,
			name: id,
			kind: "pc",
			sheet,
			state: rules.initializeSessionState(sheet),
		});
	}
	let seq = 0;
	const runtime: RuleRuntime<dnd5e.CharacterSheet, State> = {
		isGm: true,
		requested: false,
		hidden: false,
		ruleState: null,
		now: 10,
		random: new ScriptedRandomSource(rolls),
		newId: () => "effect-" + ++seq,
		listCharacterIds: async () => [...actors.keys()],
		findCharacter: async (id) => actors.get(id) ?? null,
		recentCheckEvents: async () => [],
	};
	const persist = (result: RuleActionResult<State>) => {
		for (const mutation of result.mutations ?? [])
			actors.get(mutation.characterId)!.state = mutation.state;
	};
	const caster = actors.get("caster")!;
	const cast = (replaceConcentration = false) =>
		rules.applyRuleAction(
			{
				action: "activity-use",
				characterId: caster.id,
				input: {
					source,
					activityId: "cast",
					targetIds: ["one", "two"],
					replaceConcentration,
				},
			},
			runtime,
		);
	return { actors, caster, runtime, persist, cast };
}

test("concentration DC uses damage after defenses, rounded down, with a floor of 10 and no cap", () => {
	expect([1, 21, 23, 59, 60, 100, 9999].map(concentrationDC)).toEqual([
		10, 10, 11, 29, 30, 50, 4999,
	]);
});

test("replacing concentration requires confirmation and removes all linked effects", async () => {
	const { caster, actors, runtime, persist, cast } = setup();
	persist(await cast());
	const first = caster.state.concentration!.id;
	expect(caster.state.spellSlots).toEqual([1]);
	for (const id of ["one", "two"])
		expect(actors.get(id)?.state.effects).toMatchObject([
			{ concentrationId: first },
		]);
	await expect(cast()).rejects.toThrow("Confirm replacing");
	expect(caster.state.spellSlots).toEqual([1]);
	persist(await cast(true));
	const second = caster.state.concentration!.id;
	expect(first).not.toBe(second);
	for (const id of ["one", "two"])
		expect(actors.get(id)?.state.effects).toMatchObject([
			{ concentrationId: second },
		]);
	persist(
		await rules.applyRuleAction(
			{ action: "concentration-end", characterId: caster.id },
			runtime,
		),
	);
	for (const { state } of actors.values()) expect(state.effects).toEqual([]);
	expect(caster.state.concentration).toBeUndefined();
});

test("damage starts one Constitution save and failure clears concentration across targets", async () => {
	const { caster, actors, runtime, persist, cast } = setup([1]);
	persist(await cast());
	caster.state.tempHp = 24;
	const damage = await rules.applyRuleAction(
		{
			action: "apply-damage",
			characterId: caster.id,
			input: {
				mode: "full",
				parts: [
					{ amount: 12, type: "cold" },
					{ amount: 11, type: "fire" },
				],
			},
		},
		runtime,
	);
	const settlement = await rules.settleRuleMutations(
		damage.mutations!,
		runtime,
	);
	persist(settlement);
	expect(caster.state).toMatchObject({ hp: 100, tempHp: 1 });
	expect(settlement.checkRequests).toMatchObject([
		{ skillKey: "save:con", options: { dc: 11 } },
	]);
	const requestId = settlement.checkRequests![0]!.id;
	const failure = await rules.resolveCheck(
		caster,
		"save:con",
		{ options: { dc: 11 } },
		{ ...runtime, requested: true, resolvingRequestId: requestId },
	);
	expect(failure.events).toContainEqual(
		expect.objectContaining({ ruleKind: "concentration-ended" }),
	);
	persist(failure);
	for (const { state } of actors.values()) expect(state.effects).toEqual([]);
});

for (const reason of ["stunned", "zero-hp"] as const) {
	test(
		reason + " immediately ends concentration without a save request",
		async () => {
			const { caster, actors, runtime, persist, cast } = setup();
			persist(await cast());
			const update = await rules.applyRuleAction(
				reason === "stunned"
					? {
							action: "condition",
							characterId: caster.id,
							input: { condition: "stunned", active: true },
						}
					: {
							action: "damage",
							characterId: caster.id,
							input: { amount: 100 },
						},
				runtime,
			);
			const settlement = await rules.settleRuleMutations(
				update.mutations!,
				runtime,
			);
			expect(settlement.checkRequests).toEqual([]);
			expect(settlement.events).toContainEqual(
				expect.objectContaining({
					ruleKind: "concentration-ended",
					payload: expect.objectContaining({ reason: "incapacitated" }),
				}),
			);
			persist(settlement);
			expect(caster.state.concentration).toBeUndefined();
			for (const id of ["one", "two"])
				expect(actors.get(id)?.state.effects).toEqual([]);
		},
	);
}

test("full automation rolls concentration at its uncapped 2014 DC", async () => {
	const { caster, actors, runtime, persist, cast } = setup([1]);
	runtime.automationLevel = "full";
	persist(await cast());
	const damage = await rules.applyRuleAction(
		{
			action: "damage",
			characterId: caster.id,
			input: { amount: 80 },
		},
		runtime,
	);
	const settled = await rules.settleRuleMutations(damage.mutations!, runtime);
	persist(settled);
	expect(settled.checkRequests).toEqual([]);
	expect(settled.events).toContainEqual(
		expect.objectContaining({
			kind: "check",
			skillKey: "save:con",
			result: expect.objectContaining({ success: false, dc: 40 }),
		}),
	);
	for (const { state } of actors.values()) expect(state.effects).toEqual([]);
});
