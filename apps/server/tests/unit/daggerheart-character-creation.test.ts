import { describe, expect, test } from "bun:test";
import { daggerheart } from "@cogm/shared";
import { validateGuidedCreation } from "../../src/rules/daggerheart/character-creation";

const ref = (entryId: string) => ({ packId: "fixture", entryId });
const feature = (id: string) => ({ id, name: id });
const rows = new Map<string, { type: string; data: unknown }>();
const add = (entryId: string, type: string, data: unknown) =>
	rows.set(entryId, { type, data });
const find = async (reference: daggerheart.EntryReference) =>
	reference.packId === "fixture" ? (rows.get(reference.entryId) ?? null) : null;
add("dawn", "domain", {});
add("mist", "domain", {});
add("river", "class", {
	startingEvasion: 10,
	startingHp: 7,
	domains: [ref("dawn"), ref("mist")],
});
add("oar", "subclass", { class: ref("river"), foundation: [feature("guide")] });
add("first", "ancestry", {
	features: [feature("first-one"), feature("first-two")],
});
add("second", "ancestry", {
	features: [feature("second-one"), feature("second-two")],
});
add("camp", "community", {});
add("pole", "weapon", {
	tier: 1,
	trait: "strength",
	range: "melee",
	damageDice: "d8",
	damageType: "physical",
	burden: "two-handed",
	slot: "primary",
});
add("knife", "weapon", {
	tier: 1,
	trait: "finesse",
	range: "melee",
	damageDice: "d4",
	damageType: "physical",
	burden: "one-handed",
	slot: "secondary",
});
add("cloak", "armor", {
	tier: 1,
	baseScore: 3,
	equippedModifiers: { evasion: -1, agility: -1 },
	baseThresholds: { major: 4, severe: 8 },
});
for (const [id, domain, level] of [
	["lamp", "dawn", 1],
	["path", "dawn", 1],
	["wave", "mist", 2],
	["shade", "other", 1],
] as const) {
	add(id, "domainCard", {
		domain: ref(domain),
		level,
		recallCost: 0,
		cardType: "ability",
	});
}
const valid = daggerheart.CharacterSheet.parse({
	class: ref("river"),
	subclass: ref("oar"),
	ancestry: [
		{ entry: ref("first"), featureId: "first-one" },
		{ entry: ref("second"), featureId: "second-two" },
	],
	community: ref("camp"),
	traits: { agility: 2, strength: 1, finesse: 1, instinct: -1 },
	primaryWeapon: ref("pole"),
	armor: ref("cloak"),
	domainCards: { loadout: [ref("lamp"), ref("path")] },
	experiences: [
		{ id: "runner", name: "信使", modifier: 2 },
		{ id: "pilot", name: "领航", modifier: 2 },
	],
});

describe("匕首之心引导建卡", () => {
	test("同领域的两张合法卡与混合血统可用，数值由服务端重新推导", async () => {
		const sheet = await validateGuidedCreation(
			{ ...valid, startingHope: 6, hpSlots: 99, level: 8 },
			find,
		);
		expect(sheet).toMatchObject({
			evasion: 9,
			traits: { agility: 1 },
			hpSlots: 7,
			stressSlots: 6,
			startingHope: 2,
			armorScore: 3,
			armorSlots: 3,
			damageThresholds: { major: 5, severe: 9 },
			proficiency: 1,
			level: 1,
		});
	});
	test("拒绝不合规则的特质、同位置的血统特性、双手配置和领域卡", async () => {
		const cases = [
			{ ...valid, traits: { ...valid.traits, strength: 2 } },
			{
				...valid,
				ancestry: [
					valid.ancestry[0]!,
					{ entry: ref("second"), featureId: "second-one" },
				],
			},
			{ ...valid, secondaryWeapon: ref("knife") },
			{
				...valid,
				domainCards: { loadout: [ref("lamp"), ref("wave")], vault: [] },
			},
			{
				...valid,
				domainCards: { loadout: [ref("lamp"), ref("shade")], vault: [] },
			},
			{ ...valid, community: { packId: "disabled", entryId: "camp" } },
		];
		for (const input of cases)
			await expect(validateGuidedCreation(input, find)).rejects.toThrow();
	});
});
