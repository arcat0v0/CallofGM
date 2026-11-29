import { expect, test } from "bun:test";
import { daggerheart as dh } from "@cogm/shared";
import { DaggerheartRuleSystem } from "@/rules/daggerheart";
import type { Character, Runtime } from "@/rules/daggerheart/roll";

const rule = new DaggerheartRuleSystem();
const card = {
	custom: {
		name: "Lantern Note",
		data: {
			domain: { packId: "test-pack", entryId: "test" },
			level: 1,
			cardType: "ability",
			recallCost: 2,
			activities: [
				{
					id: "test",
					name: "Signal",
					type: "action",
					cost: { hope: 1 },
					effects: [
						{
							type: "damage",
							dice: "d6",
							damageType: "magic",
							proficiency: true,
						},
						{ type: "heal", amount: 1 },
						{ type: "resource", resource: "stress", delta: 2 },
						{ type: "resource", resource: "hope", delta: 1 },
						{ type: "resource", resource: "fear", delta: 1 },
						{ type: "condition", condition: "hidden" },
						{
							type: "modifier",
							field: "agility",
							delta: 2,
							duration: { kind: "uses", remaining: 1 },
						},
					],
				},
			],
		},
	},
};
function actor(id: string, where: "vault" | "loadout" = "loadout"): Character {
	const sheet = dh.CharacterSheet.parse({
		proficiency: 2,
		hpSlots: 5,
		damageThresholds: { major: 3, severe: 6 },
		domainCards: { [where]: [card] },
	});
	return {
		id,
		name: id,
		kind: "pc",
		sheet,
		state: rule.initializeSessionState(sheet),
	};
}
function env(actors: Character[], dice: number[] = []): Runtime {
	return {
		isGm: false,
		requested: false,
		hidden: false,
		sceneId: "scene",
		ruleState: null,
		findCharacter: async (id) =>
			actors.find((actor) => actor.id === id) ?? null,
		recentCheckEvents: async () => [],
		random: {
			random: () => 0,
			randomInt(min, max) {
				const n = dice.shift();
				if (n === undefined || n < min || n > max)
					throw new Error("Invalid test die");
				return n;
			},
		},
	};
}
test("executes owned activity costs and typed effects on selected targets, then consumes the temporary trait modifier", async () => {
	const a = actor("a");
	const b = actor("b");
	const use = await rule.applyRuleAction(
		{
			action: "use-activity",
			characterId: "a",
			input: {
				source: { kind: "domainCard", key: "custom:Lantern Note" },
				activityId: "test",
				targetIds: ["b"],
			},
		},
		env([a, b], [2, 4]),
	);
	expect(use.ruleState).toMatchObject({ fear: { current: 1 } });
	expect(use.mutations?.[0]?.state.hope).toBe(1);
	const changed = use.mutations![1]!.state;
	expect(changed).toMatchObject({
		hpMarked: 2,
		stressMarked: 2,
		hope: 3,
		conditions: ["hidden"],
	});
	const rolled = await rule.resolveCheck(
		{ ...b, state: changed },
		"action",
		{ options: { trait: "agility" } },
		env([], [8, 3]),
	);
	expect(rolled.result.total).toBe(13);
	expect(rolled.mutations?.[0]?.state.modifiers).toEqual([]);
});
test("recall is authoritative and a card in the vault cannot be used without paying Stress", async () => {
	const a = actor("a", "vault");
	const key = "custom:Lantern Note";
	await expect(
		rule.applyRuleAction(
			{
				action: "use-activity",
				characterId: "a",
				input: { source: { kind: "domainCard", key }, activityId: "test" },
			},
			env([a]),
		),
	).rejects.toThrow("unavailable");
	const result = await rule.applyRuleAction(
		{ action: "recall-domain-card", characterId: "a", input: { key } },
		env([a]),
	);
	expect(result.mutations?.[0]?.state).toMatchObject({
		stressMarked: 2,
		domainCardStatus: { [key]: { location: "loadout" } },
	});
});

test("allows only earned subclass ranks and multiclass foundation features", async () => {
	const pc = actor("a");
	const primary = { packId: "test-pack", entryId: "primary" };
	const secondary = { packId: "test-pack", entryId: "secondary" };
	const classRef = { packId: "test-pack", entryId: "profession" };
	const domain = { packId: "test-pack", entryId: "shore" };
	const feature = (id: string) => ({ id, name: id, description: "辨认航线。" });
	pc.sheet = dh.CharacterSheet.parse({
		...pc.sheet, level: 8, subclass: primary,
		multiclass: { class: classRef, subclass: secondary, domain },
	});
	const runtime: Runtime = {
		...env([pc]),
		findContentEntry: async (_pack, id, type) => type === "class"
			? { startingEvasion: 8, startingHp: 5, features: [feature("training")], hopeFeature: feature("resolve") }
			: {
				class: classRef,
				foundation: [feature(`${id}-foundation`)],
				specialization: [feature(`${id}-specialization`)],
			},
	};
	const use = (source: unknown, featureId: string) => rule.applyRuleAction(
		{ action: "use-activity", characterId: "a", input: { source, featureId } },
		runtime,
	);
	await expect(use({ kind: "subclass" }, "primary-specialization")).rejects.toThrow("not available");
	pc.sheet.subclassRank = "specialization";
	expect(await use({ kind: "subclass" }, "primary-specialization")).toBeDefined();
	expect(await use({ kind: "subclass", multiclass: true }, "secondary-foundation")).toBeDefined();
	await expect(use({ kind: "subclass", multiclass: true }, "secondary-specialization")).rejects.toThrow("not available");
	expect(await use({ kind: "class", multiclass: true }, "training")).toBeDefined();
	await expect(use({ kind: "class", multiclass: true }, "resolve")).rejects.toThrow("not available");
});
