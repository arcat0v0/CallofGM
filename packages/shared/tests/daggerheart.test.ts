import { describe, expect, test } from "bun:test";
import { daggerheart, MapConfig, RuleId } from "../src";

const ref = { packId: "fixture-pack", entryId: "paper-heritage" };

test("parses rule dice commands and rejects malformed recognized commands", () => {
	expect(
		daggerheart.parseDiceCommand(
			"/dh trait=agility exp=a,b adv=2 dis=1 dc=14 mod=-1",
		),
	).toMatchObject({
		kind: "check",
		skillKey: "action",
		options: {
			trait: "agility",
			experiences: ["a", "b"],
			advantage: 2,
			disadvantage: 1,
			difficulty: 14,
			modifier: -1,
		},
	});
	expect(daggerheart.parseDiceCommand("/rx")).toMatchObject({
		kind: "check",
		skillKey: "reaction",
	});
	expect(daggerheart.parseDiceCommand("/dmg 2d8+1")).toEqual({
		kind: "action",
		action: "damage-roll",
		input: { count: 2, faces: 8, modifier: 1 },
	});
	expect(daggerheart.parseDiceCommand("/another")).toBeNull();
	for (const command of [
		"/dh trait=unknown",
		"/dh adv=1e0",
		"/dh adv=1 adv=2",
		"/rx exp=a,a",
		"/dmg 51d6",
		"/dmg 1d100",
		"/dmg 2d8 extra",
	]) {
		expect(() => daggerheart.parseDiceCommand(command)).toThrow();
	}
});

describe("Daggerheart schemas", () => {
	test("accepts pack and custom choices and derives tier from level", () => {
		expect(RuleId.parse("daggerheart")).toBe("daggerheart");
		const sheet = daggerheart.CharacterSheet.parse({
			level: 8,
			ancestry: [
				{ entry: ref, featureId: "a" },
				{ entry: { custom: { name: "Paper Folk", data: {} } }, featureId: "b" },
			],
			domainCards: { loadout: [ref], vault: [ref] },
		});
		expect(daggerheart.deriveCharacter(sheet).tier).toBe(4);
		expect(sheet.stressSlots).toBe(6);
		expect(sheet.maxHope).toBe(6);
		expect(daggerheart.CharacterSheet.safeParse({ level: 11 }).success).toBe(
			false,
		);
		expect(daggerheart.CharacterSheet.safeParse({ maxHope: 7 }).success).toBe(
			false,
		);
		expect(
			daggerheart.CharacterSheet.safeParse({
				domainCards: { loadout: Array(6).fill(ref) },
			}).success,
		).toBe(false);
	});

	test("accepts structured content and rejects unknown automation", () => {
		const fixture = {
			domain: ref,
			level: 1,
			cardType: "ability",
			recallCost: 0,
			description: "A feature for testing.",
			activities: [
				{
					id: "exercise",
					name: "Exercise",
					type: "action",
					effects: [{ type: "heal", amount: 1 }],
				},
			],
		};
		expect(
			daggerheart.DomainCardEntry.parse(fixture).activities[0]?.effects,
		).toEqual([{ type: "heal", amount: 1 }]);
		expect(
			daggerheart.Activity.safeParse({
				...fixture.activities[0],
				effects: [{ type: "script" }],
			}).success,
		).toBe(false);
	});

	test("keeps weapon mechanics on custom inventory entries", () => {
		const weapon = {
			tier: 1,
			trait: "agility",
			range: "melee",
			damageDice: "d6",
			damageType: "physical",
			burden: "one-handed",
			slot: "primary",
		};
		const sheet = daggerheart.CharacterSheet.parse({
			inventory: [
				{
					item: {
						type: "weapon",
						entry: { custom: { name: "Training Stick", data: weapon } },
					},
				},
			],
		});
		expect(sheet.inventory[0]?.item).toMatchObject({
			type: "weapon",
			entry: { custom: { name: "Training Stick", data: weapon } },
		});
	});

	test("bounds runtime fear and countdowns and persists range profiles", () => {
		expect(daggerheart.RuleState.parse({}).fear.visibility).toBe("public");
		expect(
			daggerheart.RuleState.safeParse({
				fear: { current: 13, visibility: "gm" },
			}).success,
		).toBe(false);
		expect(
			daggerheart.Countdown.safeParse({
				id: "clock",
				name: "Clock",
				current: 4,
				max: 3,
				type: "looping",
			}).success,
		).toBe(false);
		expect(
			MapConfig.parse({ measurement: { rangeProfile: "foundry-feet" } })
				.measurement.rangeProfile,
		).toBe("foundry-feet");
	});
});
