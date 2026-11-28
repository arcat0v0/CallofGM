import { expect, test } from "bun:test";
import { ContentEntry, dnd5r } from "../src";

const { contentEntrySchemas: schemas } = dnd5r;
const spell = {
	level: 2,
	school: "conjuration",
	duration: { unit: "minute", value: 1, concentration: true },
	activities: [
		{
			id: "cast",
			type: "save",
			save: { abilities: ["dex"], onSuccess: "none" },
			activation: { type: "action" },
			consumption: [{ type: "spellSlot", level: 2, amount: 1 }],
			target: {
				type: "creature",
				template: { shape: "sphere", size: 10, unit: "foot" },
			},
			range: { type: "distance", value: 60, unit: "foot" },
			effectIds: ["slow"],
		},
		{
			id: "damage",
			type: "damage",
			damage: [
				{
					formula: "2d6",
					type: "cold",
					scaling: { type: "spellLevel", formula: "1d6" },
				},
			],
		},
	],
	effects: [
		{
			id: "slow",
			name: "Clinging Frost",
			changes: [{ key: "movement.walk", mode: "multiply", value: 0.5 }],
			duration: { rounds: 10, seconds: 60, special: ["concentrationEnd"] },
			concentration: true,
			origin: { packId: "dnd5r-samples", entryId: "clinging-frost" },
			icon: "assets/frost.png",
		},
	],
} satisfies dnd5r.SpellEntryData;

const monster = {
	size: "large",
	creatureType: "beast",
	cr: "2",
	abilities: { str: 17, dex: 12, con: 15, int: 3, wis: 12, cha: 6 },
	armorClass: 13,
	hp: { average: 45, formula: "6d10 + 12" },
	movement: { walk: 30, swim: 20 },
	saves: { con: 4 },
	skills: { perception: 3 },
	senses: { passivePerception: 13 },
	actions: [
		{
			id: "bite",
			name: "Bite",
			activities: [
				{
					id: "bite-attack",
					type: "attack",
					attack: { type: "melee", source: "weapon", bonus: 5 },
					damage: [{ formula: "1d10 + 3", type: "piercing" }],
				},
			],
		},
		{ id: "claw", name: "Claw" },
	],
	bonusActions: [{ id: "dive", name: "Dive" }],
	reactions: [{ id: "snap", name: "Snap" }],
	legendaryActions: [{ id: "swim", name: "Swim", cost: 1 }],
	lairActions: [{ id: "flood", name: "Flood" }],
	multiattack: {
		options: [
			{
				attacks: [
					{ actionId: "bite", count: 1 },
					{ actionId: "claw", count: 2 },
				],
			},
			{
				attacks: [{ actionId: "bite", count: 2 }],
				condition: "While underwater",
			},
		],
	},
} satisfies dnd5r.MonsterEntryData;

const spellEntry = ContentEntry.parse({
	id: "clinging-frost",
	type: "spell",
	name: "Clinging Frost",
	data: spell,
});

test("a content pack spell round-trips save and damage activities and a concentration effect", () => {
	const stored = ContentEntry.parse(JSON.parse(JSON.stringify(spellEntry)));
	expect(schemas.spell.parse(stored.data)).toEqual(spell);
});

test("a monster round-trips ordered multiattack options and all action groups", () => {
	const parsed = schemas.monster.parse(monster);
	expect(schemas.monster.parse(JSON.parse(JSON.stringify(parsed)))).toEqual(
		monster,
	);
});

const fixtures = {
	reference: { summary: "Rules note", fields: { examples: 1 } },
	class: {
		hitDie: 8,
		saves: ["wis", "cha"],
		proficiencies: {
			armor: ["light"],
			skillChoices: { count: 1, from: ["arcana", "history"] },
		},
		levels: [
			{ level: 1, features: [{ entryId: "spellcraft" }], slots: { "1": 2 } },
		],
		spellcasting: { progression: "full", ability: "wis" },
	},
	subclass: {
		class: { entryId: "sage" },
		levels: [{ level: 3, features: [{ entryId: "deep-lore" }] }],
	},
	species: { sizes: ["small", "medium"], movement: { walk: 30 } },
	background: {
		abilities: ["int", "wis", "cha"],
		proficiencies: {},
		feat: { entryId: "well-read" },
	},
	feat: { category: "origin" },
	spell,
	weapon: { category: "martial", attackType: "ranged", mastery: "slow" },
	equipment: { category: "shield", armorClass: 2 },
	consumable: {
		category: "potion",
		uses: { max: 1 },
		destroyOnDepletion: true,
	},
	tool: { category: "artisan", ability: "int" },
	loot: { category: "gem", priceGp: 10 },
	container: {
		capacity: { weightLb: 30 },
		contents: [{ item: { entryId: "chalk" }, quantity: 1 }],
	},
	monster,
} satisfies {
	[Type in keyof typeof schemas]: import("zod").input<(typeof schemas)[Type]>;
};

for (const type of Object.keys(fixtures) as (keyof typeof fixtures)[]) {
	test(`the ${type} entry accepts its own payload and rejects non-objects`, () => {
		expect(schemas[type].parse(fixtures[type])).toEqual(fixtures[type]);
		expect(schemas[type].safeParse([]).success).toBe(false);
	});
}

test("rejects duplicate level rows, invalid hit dice and out-of-range spell levels", () => {
	expect(
		schemas.class.safeParse({
			...fixtures.class,
			levels: [{ level: 1 }, { level: 1 }],
		}).success,
	).toBe(false);
	expect(
		schemas.class.safeParse({ ...fixtures.class, hitDie: 20 }).success,
	).toBe(false);
	expect(schemas.spell.safeParse({ ...spell, level: 10 }).success).toBe(false);
});

test("validates resource, ammo and item uses as independent consumption targets", () => {
	const activity = {
		id: "prepared-shot",
		type: "utility",
		consumption: [
			{ type: "resource", resourceId: "focus", amount: 1 },
			{ type: "ammo", item: { entryId: "arrow" }, amount: 1 },
			{ type: "uses", pool: "item", amount: 1 },
		],
	} satisfies dnd5r.Activity;
	expect(dnd5r.Activity.parse(activity)).toEqual(activity);
	expect(
		dnd5r.Consumption.safeParse({ type: "resource", amount: 1 }).success,
	).toBe(false);
	expect(
		dnd5r.Consumption.safeParse({ type: "spellSlot", level: 0, amount: 1 })
			.success,
	).toBe(false);
});

test("supports heal, check and summon and validates type-specific activity payloads", () => {
	expect(
		dnd5r.Activity.safeParse({
			id: "heal",
			type: "heal",
			healing: { type: "hp", formula: "1d8" },
		}).success,
	).toBe(true);
	expect(
		dnd5r.Activity.safeParse({
			id: "check",
			type: "check",
			check: { abilities: ["str"], skills: ["athletics"] },
		}).success,
	).toBe(true);
	expect(
		dnd5r.Activity.safeParse({
			id: "summon",
			type: "summon",
			summons: [{ creature: { entryId: "owl" }, count: 1 }],
		}).success,
	).toBe(true);
	expect(
		dnd5r.Activity.safeParse({
			id: "save",
			type: "save",
			save: { abilities: [] },
		}).success,
	).toBe(false);
	expect(
		dnd5r.Activity.safeParse({
			id: "damage",
			type: "damage",
			healing: { type: "hp", formula: "1d8" },
		}).success,
	).toBe(false);
	expect(
		dnd5r.Activity.safeParse({ id: "enchant", type: "enchant" }).success,
	).toBe(false);
});

test("rejects invalid range, template size, duration and duplicate activity ids", () => {
	expect(
		dnd5r.ActivityRange.safeParse({
			type: "distance",
			value: 60,
			long: 30,
			unit: "foot",
		}).success,
	).toBe(false);
	expect(
		dnd5r.ActivityTarget.safeParse({
			template: { shape: "cone", size: 0, unit: "foot" },
		}).success,
	).toBe(false);
	expect(dnd5r.ActivityDuration.safeParse({ unit: "round" }).success).toBe(
		false,
	);
	expect(
		dnd5r.ActiveEffect.safeParse({
			id: "bad",
			name: "Bad",
			changes: [],
			duration: { turns: -1 },
		}).success,
	).toBe(false);
	expect(
		schemas.spell.safeParse({
			...spell,
			activities: [spell.activities[0], spell.activities[0]],
		}).success,
	).toBe(false);
});

test("accepts all six effect change modes and rejects unknown modes and expiry events", () => {
	for (const mode of [
		"add",
		"multiply",
		"override",
		"upgrade",
		"downgrade",
		"custom",
	]) {
		expect(
			dnd5r.EffectChange.safeParse({ key: "armorClass", mode, value: 2 })
				.success,
		).toBe(true);
	}
	expect(
		dnd5r.EffectChange.safeParse({ key: "armorClass", mode: "set", value: 2 })
			.success,
	).toBe(false);
	expect(
		dnd5r.EffectDuration.safeParse({ special: ["nextSession"] }).success,
	).toBe(false);
});

test("rejects multiattacks with nonpositive counts or nonexistent actions", () => {
	const multiattack = (actionId: string, count: number) => ({
		options: [{ attacks: [{ actionId, count }] }],
	});
	expect(
		schemas.monster.safeParse({
			...monster,
			multiattack: multiattack("bite", 0),
		}).success,
	).toBe(false);
	expect(
		schemas.monster.safeParse({
			...monster,
			multiattack: multiattack("unknown", 1),
		}).success,
	).toBe(false);
});


test("summoned objects allow absent CR and formula-only hit points", () => {
	const summon = {
		size: "small",
		armorClass: 13,
		movement: { fly: 20 },
		abilities: { str: 0 },
		hp: { formula: "50 + 10 per spell level above 5" },
	};
	expect(schemas.monster.parse(summon)).toEqual(summon);
	expect(schemas.monster.safeParse({ ...summon, cr: "2" }).success).toBe(false);
	expect(schemas.monster.safeParse({ ...summon, hp: {} }).success).toBe(false);
});
