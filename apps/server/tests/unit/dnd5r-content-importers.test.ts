import { expect, test } from "bun:test";
import { ContentPackManifest, dnd5r } from "@cogm/shared";
import { ContentImporterRegistry } from "@/modules/content-packs";
import {
	FiveEBitsDnd5rImporter,
	FoundryDnd5rImporter,
} from "@/rules/dnd5r/content-import";

const fvtt = new FoundryDnd5rImporter();
const bits = new FiveEBitsDnd5rImporter();
const file = (name: string, value: unknown) => ({
	name,
	data: new TextEncoder().encode(
		typeof value === "string" ? value : JSON.stringify(value),
	),
});

const spell = {
	_id: "spell",
	type: "spell",
	name: "Ice Flare",
	system: {
		level: 2,
		school: "evo",
		unknown: "drop me",
		description: { value: "<p>A flare of frozen light.</p>" },
		activation: { type: "action" },
		range: { units: "ft", value: 60 },
		duration: { units: "minute", value: 1, concentration: true },
		activities: {
			save: {
				type: "save",
				save: { ability: ["dex"], dc: { formula: 15 } },
				effects: [{ _id: "chilled" }],
			},
			damage: {
				type: "damage",
				damage: { parts: [{ number: 2, denomination: 6, types: ["cold"] }] },
			},
			enchant: {
				type: "enchant",
				name: "Manual chill",
				description: { chatFlavor: "Apply a frost mark." },
			},
		},
	},
	effects: [
		{
			_id: "chilled",
			name: "Chilled",
			changes: [{ key: "movement.walk", mode: 1, value: 0.5 }],
			duration: { rounds: 2 },
		},
	],
};

const attack = {
	type: "attack",
	attack: { type: { value: "melee", classification: "weapon" } },
	damage: { includeBase: true, parts: [] },
	activation: { type: "action", value: 1 },
};
const weapon = {
	_id: "weapon",
	type: "weapon",
	name: "Claw",
	system: {
		type: { value: "natural" },
		damage: { base: { number: 1, denomination: 6, types: ["slashing"] } },
		activities: { hit: attack },
	},
};

const monster = {
	_id: "monster",
	name: "Marsh Crusher",
	type: "npc",
	system: {
		abilities: Object.fromEntries(
			dnd5r.ABILITIES.map((key) => [key, { value: 12 }]),
		),
		attributes: {
			ac: { flat: 13 },
			hp: { max: 26, formula: "4d8 + 8" },
			movement: { walk: 30 },
		},
		details: { type: { value: "beast" }, cr: 0.5, alignment: "Unaligned" },
		traits: { size: "lg" },
	},
	items: [
		weapon,
		{
			_id: "multi",
			name: "Multiattack",
			type: "feat",
			system: {
				activation: { type: "action" },
				description: { value: "The crusher makes two [[/item Claw]] attacks." },
			},
		},
	],
};

const cls = {
	_id: "class",
	name: "Frostkeeper",
	type: "class",
	system: {
		hd: { denomination: "d8" },
		spellcasting: { progression: "half", ability: "wis" },
		advancement: [
			{
				type: "ItemGrant",
				level: 1,
				configuration: { items: [{ uuid: "Compendium.test.Item.stance" }] },
			},
			{ type: "Trait", configuration: { grants: ["saves:wis", "armor:lgt"] } },
		],
	},
};

test("Foundry registry accepts YAML and LevelDB extracts and maps strict entries", async () => {
	const inputs = [
		file("packs/_source/spells/chill.yml", Bun.YAML.stringify(spell)),
		file("weapons.json", [
			{ key: "!items!weapon", value: JSON.stringify(weapon) },
		]),
		file("actors.jsonl", JSON.stringify(monster) + "\n" + JSON.stringify(cls)),
	];
	const registry = new ContentImporterRegistry();
	registry.register(fvtt);
	registry.register(bits);
	expect(registry.find(inputs, "dnd5r")).toBe(fvtt);
	const result = await fvtt.convert(inputs);
	expect(ContentPackManifest.parse(result.manifest).ruleId).toBe("dnd5r");
	expect(result.coverage).toEqual({
		countsByType: { spell: 1, weapon: 1, monster: 1, class: 1 },
		failures: [],
		skipped: 0,
	});
	const [spellEntry, weaponEntry, monsterEntry, classEntry] =
		result.entries.map(({ value }) => value);
	const parsedSpell = dnd5r.SpellEntryData.parse(
		(spellEntry as { data: unknown }).data,
	);
	expect(parsedSpell.body).toContain("Apply a frost mark.");
	expect(parsedSpell.body).toContain("A flare of frozen light.");
	expect(parsedSpell).not.toHaveProperty("unknown");
	expect(parsedSpell.effects?.[0]).toMatchObject({
		concentration: true,
		changes: [{ mode: "multiply", value: 0.5 }],
	});
	expect(parsedSpell.activities).toMatchObject([
		{
			type: "save",
			save: { abilities: ["dex"], dc: 15 },
			effectIds: ["chilled"],
		},
		{ type: "damage", damage: [{ formula: "2d6", type: "cold" }] },
	]);
	expect(
		dnd5r.WeaponEntryData.parse((weaponEntry as { data: unknown }).data)
			.activities?.[0],
	).toMatchObject({
		attack: { type: "melee" },
		damage: [{ formula: "1d6", type: "slashing" }],
	});
	expect(
		dnd5r.MonsterEntryData.parse((monsterEntry as { data: unknown }).data)
			.multiattack?.options,
	).toEqual([{ attacks: [{ actionId: "weapon", count: 2 }] }]);
	const classData = dnd5r.ClassEntryData.parse(
		(classEntry as { data: unknown }).data,
	);
	expect(classData.levels).toHaveLength(20);
	expect(classData.levels[0]?.features).toEqual([{ entryId: "stance" }]);
	expect(classData.saves).toEqual(["wis"]);
});

test("Foundry importer reports invalid YAML, unsupported types, strict rejection and legacy skips", async () => {
	const result = await fvtt.convert([
		file("broken.yml", "[unclosed"),
		file("export.json", [
			weapon,
			weapon,
			{ ...spell, _id: "wrong-level", system: { level: 10, school: "evo" } },
			{ _id: "journal", type: "journal", name: "Journal", system: {} },
			{ ...weapon, system: { source: { rules: "2014" } } },
			{ _key: "!folders!one", type: "Item", name: "Folder" },
		]),
	]);
	expect(result.coverage).toMatchObject({
		countsByType: { weapon: 1 },
		skipped: 2,
	});
	expect(
		result.failures.map((failure) => [failure.entryId, failure.line]),
	).toEqual([
		[null, 1],
		["weapon", 2],
		["wrong-level", 3],
		["journal", 4],
	]);
	expect(result.failures[2]?.issues.join(" ")).toContain("level");
	expect(result.coverage?.failures).toEqual(result.failures);
	await expect(fvtt.convert([])).rejects.toMatchObject({
		code: "CONTENT_PACK_INVALID",
	});
});

const bitsWeapon = {
	index: "hook-blade",
	name: "Hook Blade",
	url: "/api/2024/equipment/hook-blade",
	equipment_categories: [{ index: "martial-melee-weapons" }],
	cost: { quantity: 30, unit: "sp" },
	mastery: { index: "sap" },
	damage: { damage_dice: "1d8", damage_type: { index: "slashing" } },
};
const bitsSpell = {
	index: "frost-flare",
	name: "Frost Flare",
	url: "/api/2024/spells/frost-flare",
	level: 2,
	school: { index: "evocation" },
	casting_time: "1 Action",
	range: "60 feet",
	duration: "Instantaneous",
	dc: { dc_type: { index: "dex" }, success_type: "half" },
	damage: {
		damage_type: { index: "cold" },
		damage_at_slot_level: { 2: "2d8" },
	},
};
const bitsMonster = {
	index: "crab",
	name: "Iron Crab",
	url: "/api/2024/monsters/crab",
	size: "Large",
	type: "construct",
	challenge_rating: 2,
	strength: 15,
	dexterity: 10,
	constitution: 15,
	intelligence: 3,
	wisdom: 12,
	charisma: 5,
	armor_class: [{ value: 17 }],
	hit_points: 39,
	speed: { walk: "20 ft." },
	actions: [
		{
			name: "Multiattack",
			desc: "The crab makes two Pincer attacks.",
			actions: [{ action_name: "Pincer", count: 2 }],
		},
		{
			name: "Pincer",
			attack_type: "melee",
			attack_bonus: 4,
			damage: [
				{ damage_dice: "1d8 + 2", damage_type: { index: "bludgeoning" } },
			],
		},
	],
};

test("5e-bits registry joins companion levels and converts weapon, spell and multiattack", async () => {
	const inputs = [
		file("5e-SRD-Spells.json", [bitsSpell]),
		file("5e-SRD-Equipment.json", [bitsWeapon]),
		file("5e-SRD-Monsters.json", [bitsMonster]),
		file("5e-SRD-Classes.json", [
			{
				index: "keeper",
				name: "Keeper",
				hit_die: 8,
				saving_throws: [{ index: "wis" }],
			},
		]),
		file("5e-SRD-Levels.json", [
			{
				url: "/api/2024/classes/keeper/levels/1",
				class: { index: "keeper" },
				level: 1,
				prof_bonus: 2,
				features: [{ index: "frost-mark" }],
			},
			{
				url: "/api/2024/classes/keeper/levels/2",
				class: { index: "keeper" },
				level: 2,
				prof_bonus: 2,
			},
		]),
	];
	const registry = new ContentImporterRegistry();
	registry.register(fvtt);
	registry.register(bits);
	expect(registry.find(inputs, "dnd5r")).toBe(bits);
	const result = await bits.convert(inputs);
	expect(result.coverage).toEqual({
		countsByType: { spell: 1, weapon: 1, monster: 1, class: 1 },
		failures: [],
		skipped: 2,
	});
	const data = result.entries.map(
		({ value }) => (value as { data: unknown }).data,
	);
	expect(dnd5r.SpellEntryData.parse(data[0]).activities).toMatchObject([
		{
			type: "save",
			activation: { type: "action" },
			save: { abilities: ["dex"], onSuccess: "half" },
		},
		{ type: "damage", damage: [{ formula: "2d8", type: "cold" }] },
	]);
	expect(dnd5r.WeaponEntryData.parse(data[1])).toMatchObject({
		priceGp: 3,
		mastery: "sap",
		category: "martial",
	});
	expect(dnd5r.MonsterEntryData.parse(data[2]).multiattack?.options).toEqual([
		{ attacks: [{ actionId: "action-2-pincer", count: 2 }] },
	]);
	expect(dnd5r.ClassEntryData.parse(data[3]).levels).toMatchObject([
		{ level: 1, features: [{ entryId: "frost-mark" }] },
		{ level: 2 },
	]);
});

test("5e-bits reports missing companion levels, legacy URLs and malformed datasets", async () => {
	const result = await bits.convert([
		file("5e-SRD-Classes.json", [
			{ index: "keeper", name: "Keeper", hit_die: 8 },
		]),
		file("5e-SRD-Spells.json", [
			{ ...bitsSpell, url: "/api/2014/spells/frost-flare" },
			bitsSpell,
		]),
		file("syntax.json", "{broken"),
	]);
	expect(result.coverage?.countsByType).toEqual({ spell: 1 });
	expect(result.failures.map(({ entryId }) => entryId)).toEqual([
		null,
		"keeper",
		"frost-flare",
	]);
	expect(result.failures[1]?.issues.join(" ")).toContain("Missing level table");
	expect(result.failures[2]?.issues.join(" ")).toContain("2024 API");
	await expect(
		bits.convert([file("5e-SRD-Levels.json", [])]),
	).rejects.toMatchObject({ code: "CONTENT_PACK_INVALID" });
});
