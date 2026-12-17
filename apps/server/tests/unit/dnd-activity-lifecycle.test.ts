import { describe, expect, test } from "bun:test";
import { dnd5e, dnd5r } from "@cogm/shared";
import { Dnd5eRuleSystem } from "@/rules/dnd5e";
import { Dnd5rRuleSystem } from "@/rules/dnd5r";
import type { RuleRuntime, RuntimeCharacter } from "@/rules/rule-system";
import { ScriptedRandomSource } from "../helpers/setup";

const dnd5rRows: dnd5r.CatalogRow[] = [
	{
		packId: dnd5r.SRD_PACK_ID,
		entryId: "phbamoArrows0000",
		name: "Arrows",
		originalName: "Arrows",
		type: "consumable",
		data: {},
	},
	{
		packId: dnd5r.SRD_PACK_ID,
		entryId: "phbwepLongbow000",
		name: "Longbow",
		originalName: "Longbow",
		type: "weapon",
		data: {
			category: "martial",
			attackType: "ranged",
			properties: ["amm", "hvy", "two"],
			range: { type: "distance", value: 150, long: 600, unit: "foot" },
			activities: [
				{
					id: "shoot",
					type: "attack",
					attack: { type: "ranged", source: "weapon" },
					range: { type: "distance", value: 150, long: 600, unit: "foot" },
					consumption: [
						{
							type: "ammo",
							item: { entryId: "phbamoArrows0000" },
							amount: 1,
						},
					],
					damage: [{ formula: "1d8", type: "piercing" }],
				},
			],
		},
	},
	{
		packId: dnd5r.SRD_PACK_ID,
		entryId: "phbsplShield0000",
		name: "Shield",
		originalName: "Shield",
		type: "spell",
		data: {
			level: 1,
			school: "abj",
			castingTime: "reaction",
			activities: [
				{
					id: "cast",
					type: "utility",
					activation: { type: "reaction" },
					consumption: [{ type: "spellSlot", amount: 1 }],
				},
			],
		},
	},
];

const dnd5eRows: dnd5e.CatalogRow[] = [
	{
		packId: dnd5e.SRD_PACK_ID,
		entryId: "arrows",
		name: "Arrows",
		type: "consumable",
		data: {},
	},
	{
		packId: dnd5e.SRD_PACK_ID,
		entryId: dnd5e.legacyCatalogIds.weaponIds.longbow,
		name: "Longbow",
		type: "weapon",
		data: {
			category: "martial",
			attackType: "ranged",
			properties: ["amm", "hvy", "two"],
			range: { type: "distance", value: 150, long: 600, unit: "foot" },
			activities: [
				{
					id: "shoot",
					type: "attack",
					attack: { type: "ranged", source: "weapon" },
					range: { type: "distance", value: 150, long: 600, unit: "foot" },
					consumption: [
						{
							type: "ammo",
							item: { entryId: "arrows" },
							amount: 1,
						},
					],
					damage: [{ formula: "1d8", type: "piercing" }],
				},
			],
		},
	},
	{
		packId: dnd5e.SRD_PACK_ID,
		entryId: dnd5e.legacyCatalogIds.spellIds.shield,
		name: "Shield",
		type: "spell",
		data: {
			level: 1,
			school: "abj",
			castingTime: "reaction",
			activities: [
				{
					id: "cast",
					type: "utility",
					activation: { type: "reaction" },
					consumption: [{ type: "spellSlot", amount: 1 }],
				},
			],
		},
	},
];

function makeRuntime<S, T>(
	characters: RuntimeCharacter<S, T>[],
	rolls: number[],
): RuleRuntime<S, T> {
	let seq = 0;
	return {
		isGm: true,
		requested: false,
		hidden: false,
		ruleState: null,
		automationLevel: "full",
		now: 1000,
		newId: () => `win-${++seq}`,
		random: new ScriptedRandomSource(rolls),
		findCharacter: async (id) => characters.find((c) => c.id === id) ?? null,
		listCharacterIds: async () => characters.map((c) => c.id),
		recentCheckEvents: async () => [],
	};
}

function rulePayload(
	events: { kind: string; ruleKind?: string; payload?: unknown }[] | undefined,
) {
	return events?.find((e) => e.kind === "rule" && e.ruleKind === "activity-used")
		?.payload;
}

describe("D&D server reaction lifecycle payloads", () => {
	test("dnd5r tags initial pending windowId and strips costs on resolution card", async () => {
		const rule = new Dnd5rRuleSystem(dnd5r.createCatalog(dnd5rRows));
		const archerSheet = dnd5r.CharacterSheet.parse({
			...dnd5r.createBlankSheet(),
			level: 5,
			abilities: { str: 10, dex: 16, con: 14, int: 10, wis: 12, cha: 10 },
			armorId: null,
			shield: false,
			armorClassOverride: 14,
			maxHpOverride: 40,
			weaponIds: ["longbow"],
			inventory: [{ name: "Arrows", quantity: 20 }],
		});
		const mageSheet = dnd5r.CharacterSheet.parse({
			...dnd5r.createBlankSheet(),
			level: 5,
			abilities: { str: 8, dex: 14, con: 12, int: 16, wis: 10, cha: 10 },
			armorId: null,
			shield: false,
			armorClassOverride: 14,
			maxHpOverride: 40,
			spellcastingAbility: "int",
			spellSlotsOverride: [2, 2],
			spellIds: ["dnd5r-srd/phbsplShield0000"],
		});
		const archer: RuntimeCharacter<dnd5r.CharacterSheet, dnd5r.SessionState> = {
			id: "archer",
			name: "Archer",
			kind: "pc",
			sheet: archerSheet,
			state: rule.initializeSessionState(archerSheet),
		};
		const mage: RuntimeCharacter<dnd5r.CharacterSheet, dnd5r.SessionState> = {
			id: "mage",
			name: "Mage",
			kind: "pc",
			sheet: mageSheet,
			state: rule.initializeSessionState(mageSheet),
		};
		// Attack roll 11 + 6 = 17 (hits AC 14, within Shield +5 -> 19); damage 4
		const rt = makeRuntime([archer, mage], [11, 4]);

		const initial = await rule.applyRuleAction(
			{
				action: "activity-use",
				characterId: archer.id,
				input: {
					source: { packId: dnd5r.SRD_PACK_ID, entryId: "phbwepLongbow000" },
					activityId: "shoot",
					targetIds: [mage.id],
				},
			},
			rt,
		);
		expect(initial.automationWindows).toHaveLength(1);
		const window = initial.automationWindows![0]!;
		const initialCard = dnd5r.ActivityCard.parse(rulePayload(initial.events));
		expect(initialCard.stage).toBe("initial");
		expect(initialCard.ammoSpent).toEqual({ name: "Arrows", amount: 1, remaining: 19 });
		expect(initialCard.resolved?.[0]).toMatchObject({
			characterId: mage.id,
			pending: true,
			windowId: window.id,
		});

		const settled = await rule.resolveAutomationWindow(window, true, rt);
		const resolutionCard = dnd5r.ActivityCard.parse(rulePayload(settled.events));
		expect(resolutionCard.stage).toBe("resolution");
		expect(resolutionCard.reactionWindowId).toBe(window.id);
		expect(resolutionCard.ammoSpent).toBeUndefined();
		expect(resolutionCard.slotLevel).toBeUndefined();
		expect(resolutionCard.attacks[0]?.hit).toBe(false);
		expect(resolutionCard.resolved?.[0]).toMatchObject({
			characterId: mage.id,
			damage: 0,
			windowId: window.id,
			reaction: "护盾术",
		});
	});

	test("dnd5e tags initial pending windowId and strips costs on resolution card", async () => {
		const rule = new Dnd5eRuleSystem();
		rule.loadCatalog(dnd5eRows);
		const archerSheet = dnd5e.CharacterSheet.parse({
			...dnd5e.createBlankSheet(),
			level: 5,
			abilities: { str: 10, dex: 16, con: 14, int: 10, wis: 12, cha: 10 },
			armorId: null,
			shield: false,
			armorClassOverride: 14,
			maxHpOverride: 40,
			weaponIds: ["longbow"],
			inventory: [{ name: "Arrows", quantity: 20 }],
		});
		const mageSheet = dnd5e.CharacterSheet.parse({
			...dnd5e.createBlankSheet(),
			level: 5,
			abilities: { str: 8, dex: 14, con: 12, int: 16, wis: 10, cha: 10 },
			armorId: null,
			shield: false,
			armorClassOverride: 14,
			maxHpOverride: 40,
			spellcastingAbility: "int",
			spellSlotsOverride: [2, 2],
			spellIds: ["shield"],
		});
		const archer: RuntimeCharacter<dnd5e.CharacterSheet, dnd5e.SessionState> = {
			id: "archer",
			name: "Archer",
			kind: "pc",
			sheet: archerSheet,
			state: rule.initializeSessionState(archerSheet),
		};
		const mage: RuntimeCharacter<dnd5e.CharacterSheet, dnd5e.SessionState> = {
			id: "mage",
			name: "Mage",
			kind: "pc",
			sheet: mageSheet,
			state: rule.initializeSessionState(mageSheet),
		};
		const rt = makeRuntime([archer, mage], [11, 4]);

		const initial = await rule.applyRuleAction(
			{
				action: "activity-use",
				characterId: archer.id,
				input: {
					source: {
						packId: dnd5e.SRD_PACK_ID,
						entryId: dnd5e.legacyCatalogIds.weaponIds.longbow,
					},
					activityId: "shoot",
					targetIds: [mage.id],
				},
			},
			rt,
		);
		expect(initial.automationWindows).toHaveLength(1);
		const window = initial.automationWindows![0]!;
		const initialCard = dnd5e.ActivityCard.parse(rulePayload(initial.events));
		expect(initialCard.stage).toBe("initial");
		expect(initialCard.ammoSpent).toEqual({ name: "Arrows", amount: 1, remaining: 19 });
		expect(initialCard.resolved?.[0]).toMatchObject({
			characterId: mage.id,
			pending: true,
			windowId: window.id,
		});

		const settled = await rule.resolveAutomationWindow(window, true, rt);
		const resolutionCard = dnd5e.ActivityCard.parse(rulePayload(settled.events));
		expect(resolutionCard.stage).toBe("resolution");
		expect(resolutionCard.reactionWindowId).toBe(window.id);
		expect(resolutionCard.ammoSpent).toBeUndefined();
		expect(resolutionCard.slotLevel).toBeUndefined();
		expect(resolutionCard.attacks[0]?.hit).toBe(false);
		expect(resolutionCard.resolved?.[0]).toMatchObject({
			characterId: mage.id,
			damage: 0,
			windowId: window.id,
			reaction: "护盾术",
		});
	});
});
