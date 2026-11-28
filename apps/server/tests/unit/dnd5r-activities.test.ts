import { expect, test } from "bun:test";
import { dnd5r } from "@cogm/shared";
import { Dnd5rRuleSystem } from "@/rules/dnd5r";
import type { RuleRuntime, RuntimeCharacter } from "@/rules/rule-system";
import { ScriptedRandomSource } from "../helpers/setup";

type Actor = RuntimeCharacter<dnd5r.CharacterSheet, dnd5r.SessionState>;
const source = { packId: "dnd5r-srd", entryId: "fixture" };
const catalog = dnd5r.createCatalog([
	{
		...source,
		name: "Frost Dart",
		type: "spell",
		data: {
			level: 1,
			school: "evocation",
			activities: [
				{
					id: "hit",
					type: "attack",
					attack: { type: "ranged", source: "spell" },
					damage: [
						{
							formula: "1d6 + 2",
							type: "cold",
							scaling: { type: "spellLevel", formula: "1d6" },
						},
					],
					consumption: [{ type: "spellSlot", amount: 1 }],
				},
				{
					id: "burst",
					type: "save",
					save: { abilities: ["dex"], dc: 14 },
					target: { template: { shape: "sphere", size: 10, unit: "foot" } },
					damage: [{ formula: "1d6", type: "cold" }],
				},
			],
		},
	},
]);
const rule = new Dnd5rRuleSystem(catalog);
const actor = (id: string, ac: number, owns = false): Actor => {
	const sheet = dnd5r.CharacterSheet.parse({
		...dnd5r.createBlankSheet(),
		armorId: null,
		shield: false,
		armorClassOverride: ac,
		spellcastingAbility: "int",
		spellSlotsOverride: [1, 1],
		spellIds: owns ? ["dnd5r-srd/fixture"] : [],
	});
	return {
		id,
		name: id,
		kind: id === "high" ? "npc" : "pc",
		sheet,
		state: rule.initializeSessionState(sheet),
	};
};
const caster = actor("caster", 13, true);
const low = actor("low", 11);
const high = actor("high", 24);

function runtime(
	rolls: number[],
): RuleRuntime<dnd5r.CharacterSheet, dnd5r.SessionState> {
	let serial = 0;
	return {
		isGm: true,
		requested: false,
		hidden: false,
		ruleState: null,
		random: new ScriptedRandomSource(rolls),
		newId: () => "request-" + ++serial,
		async findCharacter(id) {
			return [caster, low, high].find((result) => result.id === id) ?? null;
		},
		async recentCheckEvents() {
			return [];
		},
	};
}
const command = (
	activityId: string,
	options: object = {},
	characterId = caster.id,
) => ({
	action: "activity-use",
	characterId,
	input: { source, activityId, ...options },
});

test("activity attacks compare each target against its AC and leave HP and slots alone", async () => {
	const result = await rule.applyRuleAction(
		command("hit", { targetIds: [low.id, high.id] }),
		runtime([13, 13, 4]),
	);
	const event = result.events?.[0];
	expect(event?.kind).toBe("rule");
	if (event?.kind !== "rule") throw new Error("Expected a rule event");
	const card = dnd5r.ActivityCard.parse(event.payload);
	expect(card.attacks).toMatchObject([
		{ name: "low", hit: true },
		{ name: "high", hit: false },
	]);
	expect(result.mutations).toBeUndefined();
	expect(caster.state.spellSlots).toEqual([1, 1]);
});

test("an upcast critical doubles base and scaling dice but keeps the flat bonus once", async () => {
	const result = await rule.applyRuleAction(
		command("hit", { targetIds: [high.id], slotLevel: 2 }),
		runtime([20, 1, 2, 3, 4]),
	);
	const event = result.events?.[0];
	if (event?.kind !== "rule") throw new Error("Expected a rule event");
	expect(dnd5r.ActivityCard.parse(event.payload)).toMatchObject({
		slotLevel: 2,
		attacks: [{ hit: true, critical: true }],
		rolls: [{ dice: [1, 2, 3, 4], total: 12, type: "cold" }],
	});
	await expect(
		rule.applyRuleAction(command("hit", { slotLevel: 3 }), runtime([])),
	).rejects.toThrow("insufficient");
	await expect(
		rule.applyRuleAction(command("hit", {}, low.id), runtime([])),
	).rejects.toThrow("does not belong");
});

test("a verified template selects its covered targets and shares their requests with the damage roll", async () => {
	const context = runtime([5]);
	context.mapTargets = async ({ templateId, expected }) => {
		expect(templateId).toBe("placed");
		expect(expected).toMatchObject({ shape: "circle", distance: 10 });
		return { visible: [low.id, high.id], covered: [low.id, high.id] };
	};
	const result = await rule.applyRuleAction(
		command("burst", { templateId: "placed", targetIds: [caster.id] }),
		context,
	);
	const event = result.events?.[0];
	if (event?.kind !== "rule") throw new Error("Expected a rule event");
	expect(result.checkRequests).toMatchObject([
		{
			characterId: "low",
			id: "request-1",
			skillKey: "save:dex",
			options: { dc: 14 },
		},
		{
			characterId: "high",
			id: "request-2",
			skillKey: "save:dex",
			options: { dc: 14 },
		},
	]);
	expect(dnd5r.ActivityCard.parse(event.payload)).toMatchObject({
		requests: [{ id: "request-1" }, { id: "request-2" }],
		rolls: [{ type: "cold", total: 5 }],
	});
});
