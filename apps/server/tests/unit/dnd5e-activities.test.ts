import { expect, test } from "bun:test";
import { dnd5e } from "@cogm/shared";
import { Dnd5eRuleSystem } from "@/rules/dnd5e";
import type { RuleRuntime, RuntimeCharacter } from "@/rules/rule-system";
import { ScriptedRandomSource } from "../helpers/setup";

type Actor = RuntimeCharacter<dnd5e.CharacterSheet, dnd5e.SessionState>;
const source = {
	packId: "dnd5e-srd",
	entryId: dnd5e.legacyCatalogIds.spellIds.bless,
};
const catalog = dnd5e.createCatalog([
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
const rule = new Dnd5eRuleSystem();
rule.loadCatalog([...catalog.entries.values()]);
const actor = (id: string, ac: number, owns = false): Actor => {
	const sheet = dnd5e.CharacterSheet.parse({
		...dnd5e.createBlankSheet(),
		armorId: null,
		shield: false,
		armorClassOverride: ac,
		spellcastingAbility: "int",
		spellSlotsOverride: [1, 1],
		spellIds: owns ? ["bless"] : [],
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
): RuleRuntime<dnd5e.CharacterSheet, dnd5e.SessionState> {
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

test("activity attacks compare each target against its AC and spend a slot without applying damage", async () => {
	const result = await rule.applyRuleAction(
		command("hit", { targetIds: [low.id, high.id] }),
		runtime([13, 13, 4]),
	);
	const event = result.events?.[0];
	expect(event?.kind).toBe("rule");
	if (event?.kind !== "rule") throw new Error("Expected a rule event");
	const card = dnd5e.ActivityCard.parse(event.payload);
	expect(card.attacks).toMatchObject([
		{ name: "low", hit: true },
		{ name: "high", hit: false },
	]);
	expect(result.mutations).toMatchObject([
		{
			characterId: "caster",
			state: { spellSlots: [0, 1], hp: caster.state.hp },
		},
	]);
	expect(caster.state.spellSlots).toEqual([1, 1]);
});

test("an upcast critical doubles base and scaling dice but keeps the flat bonus once", async () => {
	const result = await rule.applyRuleAction(
		command("hit", { targetIds: [high.id], slotLevel: 2 }),
		runtime([20, 1, 2, 3, 4]),
	);
	const event = result.events?.[0];
	if (event?.kind !== "rule") throw new Error("Expected a rule event");
	expect(dnd5e.ActivityCard.parse(event.payload)).toMatchObject({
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
	expect(dnd5e.ActivityCard.parse(event.payload)).toMatchObject({
		requests: [{ id: "request-1" }, { id: "request-2" }],
		rolls: [{ type: "cold", total: 5 }],
	});
});

test("explicit priorities cross mode boundaries and custom assigns a literal value", () => {
	const effect = dnd5e.RuntimeEffect.parse({
		id: "effect",
		name: "Effect",
		originActorId: "caster",
		startedAt: 0,
		changes: [
			{ key: "armorClass", mode: "override", value: 12, priority: -1 },
			{ key: "armorClass", mode: "custom", value: 6 },
			{ key: "armorClass", mode: "add", value: 2, priority: 5 },
			{ key: "armorClass", mode: "multiply", value: 2 },
		],
	});
	expect(dnd5e.effectValues([effect]).number("armorClass", 10)).toBe(16);
});

test("typed damage observes defenses per type before temporary HP and can cause instant death", async () => {
	const target = actor("target", 13);
	target.state = {
		...target.state,
		hp: 10,
		maxHp: 10,
		tempHp: 3,
		effects: [
			{
				id: "defense",
				name: "Defense",
				originActorId: "target",
				startedAt: 0,
				changes: [
					{ key: "resistances.cold", mode: "override", value: true },
					{ key: "vulnerabilities.cold", mode: "override", value: true },
					{ key: "immunities.fire", mode: "override", value: true },
				],
			},
		],
	};
	const context = runtime([]);
	context.findCharacter = async () => target;
	const apply = async (mode: "full" | "half" | "double", amount: number) => {
		const result = await rule.applyRuleAction(
			{
				action: "apply-damage",
				characterId: target.id,
				input: {
					mode,
					parts: [
						{ type: "cold", amount },
						{ type: "fire", amount },
					],
				},
			},
			context,
		);
		return result.mutations?.[0]?.state;
	};
	expect(await apply("half", 7)).toMatchObject({ hp: 10, tempHp: 1 });
	expect(await apply("full", 7)).toMatchObject({ hp: 7, tempHp: 0 });
	expect(await apply("full", 13)).toMatchObject({ hp: 1, tempHp: 0 });
	expect(await apply("full", 15)).toMatchObject({
		hp: 0,
		conditions: ["unconscious"],
		deathSaves: { dead: false },
	});
	expect(await apply("double", 30)).toMatchObject({
		hp: 0,
		deathSaves: { dead: true },
	});
});

test("activity tracks class resources, linked ammunition and both charge pools atomically", async () => {
	const item = { packId: source.packId, entryId: "wand" };
	const ammo = { packId: source.packId, entryId: "dart" };
	const entries = dnd5e.createCatalog([
		{ ...ammo, name: "Dart", type: "loot", data: {} },
		{
			...item,
			name: "Wand",
			type: "equipment",
			data: {
				uses: { max: 3, recharge: { type: "longRest" } },
				activities: [
					{
						id: "fire",
						type: "utility",
						uses: { max: 2, recharge: { type: "shortRest", formula: "1d4" } },
						consumption: [
							{ type: "resource", resourceId: "focus", amount: 1 },
							{ type: "ammo", item: ammo, amount: 1 },
							{ type: "uses", pool: "item", amount: 1 },
							{ type: "uses", pool: "activity", amount: 1 },
						],
					},
				],
			},
		},
	]);
	const rules = new Dnd5eRuleSystem();
	rules.loadCatalog([...entries.entries.values()]);
	const target = actor("user", 12);
	target.sheet.inventory = [
		{ name: "Dart", quantity: 1 },
		{ name: "Wand", quantity: 1 },
	];
	target.state.resources.focus = {
		name: "Focus",
		current: 2,
		max: 2,
		recharge: "short",
	};
	const context = runtime([1]);
	context.findCharacter = async () => target;
	const action = {
		action: "activity-use",
		characterId: target.id,
		input: { source: item, activityId: "fire" },
	};
	const result = await rules.applyRuleAction(action, context);
	target.state = result.mutations![0]!.state;
	expect(target.state).toMatchObject({
		resources: { focus: { current: 1 } },
		ammoSpent: { "dnd5e-srd/dart": 1 },
		itemUses: { "dnd5e-srd/wand": 2, "dnd5e-srd/wand/fire": 1 },
	});
	await expect(rules.applyRuleAction(action, context)).rejects.toThrow(
		"insufficient ammo",
	);
	const override = {
		...action,
		input: { ...action.input, overrideCosts: true },
	};
	await expect(
		rules.applyRuleAction(override, { ...context, isGm: false }),
	).rejects.toThrow("Only the GM");
	expect(
		(await rules.applyRuleAction(override, context)).mutations,
	).toBeUndefined();
	const rest = await rules.applyRuleAction(
		{ action: "short-rest", characterId: target.id },
		context,
	);
	expect(rest.mutations![0]!.state).toMatchObject({
		resources: { focus: { current: 2 } },
		itemUses: { "dnd5e-srd/wand": 2, "dnd5e-srd/wand/fire": 2 },
	});
});

test("the GM starts a party short rest and each player can choose dice once", async () => {
	const target = actor("resting", 12);
	target.state.hp = 1;
	const context = runtime([4]);
	context.findCharacter = async () => target;
	context.listCharacterIds = async () => [target.id];
	const action = { action: "party-rest", input: { type: "short" } };
	await expect(
		rule.applyRuleAction(action, { ...context, isGm: false }),
	).rejects.toThrow("Only the GM");
	const pending = await rule.applyRuleAction(action, context);
	target.state = pending.mutations![0]!.state;
	expect(target.state.pendingRest).toBe("short");
	const confirm = {
		action: "rest-confirm",
		characterId: target.id,
		input: { hitDice: 1 },
	};
	const resolved = await rule.applyRuleAction(confirm, {
		...context,
		isGm: false,
	});
	target.state = resolved.mutations![0]!.state;
	expect(target.state.pendingRest).toBeUndefined();
	expect(target.state.hitDice).toBe(0);
	expect(resolved.events).toMatchObject([
		{ ruleKind: "rest-resolved", payload: { rolls: [4] } },
	]);
	await expect(rule.applyRuleAction(confirm, context)).rejects.toThrow(
		"No short rest",
	);
});

test("2014 party long rest restores half of Hit Dice", async () => {
	const target = actor("resting", 12);
	target.state = {
		...target.state,
		hp: 1,
		tempHp: 3,
		hitDice: 0,
		maxHitDice: 5,
		spellSlots: [0, 0],
		maxSpellSlots: [1, 1],
		exhaustion: 2,
		resources: {
			focus: { name: "Focus", current: 0, max: 2, recharge: "short" },
		},
	};
	const context = runtime([]);
	context.findCharacter = async () => target;
	context.listCharacterIds = async () => [target.id];
	const result = await rule.applyRuleAction(
		{ action: "party-rest", input: { type: "long" } },
		context,
	);
	expect(result.mutations![0]!.state).toMatchObject({
		hp: target.state.maxHp,
		tempHp: 0,
		hitDice: 2,
		spellSlots: [1, 1],
		exhaustion: 1,
		resources: { focus: { current: 2 } },
	});
});

test("damage applications may heal hit points or grant non-stacking temporary hit points", async () => {
	const target = actor("user", 12);
	target.sheet.maxHpOverride = 9;
	target.state = { ...target.state, hp: 4, maxHp: 9, tempHp: 7 };
	const context = runtime([]);
	context.findCharacter = async () => target;
	const apply = async (mode: "heal" | "temp-hp", amount: number) => {
		const result = await rule.applyRuleAction(
			{
				action: "apply-damage",
				characterId: target.id,
				input: { mode, parts: [{ amount }] },
			},
			context,
		);
		return result.mutations![0]!.state;
	};
	expect(await apply("heal", 10)).toMatchObject({ hp: 9, tempHp: 7 });
	expect(await apply("temp-hp", 3)).toMatchObject({ hp: 4, tempHp: 7 });
	expect(await apply("temp-hp", 8)).toMatchObject({ hp: 4, tempHp: 8 });
});

test("a spell learned in a second class uses that class's spellcasting modifier", async () => {
	const fireball = dnd5e.catalogRef("spellIds", "fireball");
	if (!("packId" in fireball))
		throw new Error("Missing fixture spell reference");
	const spell: dnd5e.CatalogRow = {
		...fireball,
		type: "spell",
		name: "Fireball",
		data: {
			level: 3,
			school: "evocation",
			activities: [{ id: "burst", type: "save", save: { abilities: ["dex"] } }],
		},
	};
	const rules = new Dnd5eRuleSystem();
	rules.loadCatalog([spell]);
	const actorSheet = dnd5e.CharacterSheet.parse({
		...dnd5e.createBlankSheet(),
		classId: "cleric",
		shield: false,
		armorId: null,
		level: 6,
		abilities: { str: 8, dex: 10, con: 10, int: 17, wis: 12, cha: 8 },
		levelHistory: Array.from({ length: 5 }, (_, i) => ({
			classId: "wizard",
			hp: 4,
			hpMethod: "average",
			spellIds: i === 4 ? ["fireball"] : [],
		})),
	});
	const caster: Actor = {
		...low,
		id: "multiclass",
		sheet: actorSheet,
		state: rules.initializeSessionState(actorSheet),
	};
	const context = runtime([]);
	context.findCharacter = async (id) =>
		id === caster.id ? caster : id === low.id ? low : null;
	const result = await rules.applyRuleAction(
		{
			action: "activity-use",
			characterId: caster.id,
			input: { source: fireball, activityId: "burst", targetIds: [low.id] },
		},
		context,
	);
	expect(result.checkRequests?.[0]?.options).toEqual({ dc: 15 });
});

for (const onSuccess of ["half", "none"] as const) {
	test(`full automation applies ${onSuccess} damage on a successful player save`, async () => {
		const entry = {
			...source,
			name: "Burning Burst",
			type: "spell",
			data: {
				level: 1,
				school: "evocation",
				activities: [
					{
						id: "burst",
						type: "save",
						save: { abilities: ["dex"], dc: 14, onSuccess },
						damage: [{ formula: "8", type: "fire" }],
					},
				],
			},
		};
		const system = new Dnd5eRuleSystem();
		system.loadCatalog([entry]);
		const resistant = {
			...low,
			sheet: { ...low.sheet, resistances: ["fire"] as dnd5e.DamageType[] },
			state: { ...low.state, hp: 24, maxHp: 24 },
		};
		const susceptible = {
			...high,
			state: { ...high.state, hp: 24, maxHp: 24 },
		};
		const context = runtime([18, 2]);
		context.automationLevel = "full";
		context.findCharacter = async (id) =>
			[caster, resistant, susceptible].find((actor) => actor.id === id) ?? null;
		const result = await system.applyRuleAction(
			command("burst", { targetIds: [low.id, high.id] }),
			context,
		);
		expect(result.checkRequests).toEqual([]);
		expect(result.mutations).toMatchObject([
			{
				characterId: low.id,
				damageTaken: onSuccess === "half" ? 2 : 0,
				state: { hp: onSuccess === "half" ? 22 : 24 },
			},
			{ characterId: high.id, damageTaken: 8, state: { hp: 16 } },
		]);
		const event = result.events?.[0];
		if (event?.kind !== "rule") throw new Error("Expected a rule event");
		expect(dnd5e.ActivityCard.parse(event.payload).resolved).toMatchObject([
			{ save: { success: true, dc: 14 }, damage: onSuccess === "half" ? 2 : 0 },
			{ save: { success: false, dc: 14 }, damage: 8 },
		]);
	});
}

test("full automation applies a natural 20 and skips a natural 1", async () => {
	const target = { ...low, state: { ...low.state, hp: 30, maxHp: 30 } };
	const context = (faces: number[]) => ({
		...runtime(faces),
		automationLevel: "full",
		findCharacter: async (id: string) => (id === caster.id ? caster : target),
	});
	const critical = await rule.applyRuleAction(
		command("hit", { targetIds: [target.id] }),
		context([20, 3, 4]),
	);
	expect(critical.mutations?.[1]).toMatchObject({
		characterId: target.id,
		damageTaken: 9,
		state: { hp: 21 },
	});
	const miss = await rule.applyRuleAction(
		command("hit", { targetIds: [target.id] }),
		context([1]),
	);
	expect(miss.mutations).toHaveLength(1);
	const event = miss.events?.[0];
	if (event?.kind !== "rule") throw new Error("Expected a rule event");
	expect(dnd5e.ActivityCard.parse(event.payload)).toMatchObject({
		attacks: [{ hit: false }],
		rolls: [],
	});
});
