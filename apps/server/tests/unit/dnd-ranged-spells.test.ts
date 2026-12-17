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
		name: "箭矢",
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
		entryId: "phbwepLongsword0",
		name: "Longsword",
		originalName: "Longsword",
		type: "weapon",
		data: {
			category: "martial",
			attackType: "melee",
			properties: ["ver"],
			versatileDamage: { formula: "1d10", type: "slashing" },
			activities: [
				{
					id: "slash",
					type: "attack",
					attack: { type: "melee", source: "weapon" },
					damage: [{ formula: "1d8", type: "slashing" }],
				},
			],
		},
	},
	{
		packId: dnd5r.SRD_PACK_ID,
		entryId: "phbwepJavelin000",
		name: "Javelin",
		originalName: "Javelin",
		type: "weapon",
		data: {
			category: "simple",
			attackType: "melee",
			properties: ["thr"],
			range: { type: "distance", value: 30, long: 120, unit: "foot" },
			activities: [
				{
					id: "throw",
					type: "attack",
					attack: { type: "melee", source: "weapon" },
					range: { type: "distance", value: 30, long: 120, unit: "foot" },
					damage: [{ formula: "1d6", type: "piercing" }],
				},
			],
		},
	},
	{
		packId: dnd5r.SRD_PACK_ID,
		entryId: "phbsplFireBolt00",
		name: "Fire Bolt",
		originalName: "Fire Bolt",
		type: "spell",
		data: {
			level: 0,
			school: "evocation",
			range: { type: "distance", value: 120, unit: "foot" },
			activities: [
				{
					id: "bolt",
					type: "attack",
					attack: { type: "ranged", source: "spell" },
					range: { type: "distance", value: 120, unit: "foot" },
					damage: [
						{
							formula: "1d10",
							type: "fire",
							scaling: { type: "characterLevel", formula: "1d10" },
						},
					],
				},
			],
		},
	},
	{
		packId: dnd5r.SRD_PACK_ID,
		entryId: "phbsplFireball00",
		name: "Fireball",
		originalName: "Fireball",
		type: "spell",
		data: {
			level: 3,
			school: "evocation",
			range: { type: "distance", value: 150, unit: "foot" },
			activities: [
				{
					id: "blast",
					type: "save",
					save: { abilities: ["dex"], onSuccess: "half" },
					consumption: [{ type: "spellSlot", amount: 1 }],
					damage: [
						{
							formula: "8d6",
							type: "fire",
							scaling: { type: "spellLevel", formula: "1d6" },
						},
					],
				},
			],
		},
	},
	{
		packId: dnd5r.SRD_PACK_ID,
		entryId: "phbsplMagicMissi",
		name: "Magic Missile",
		originalName: "Magic Missile",
		type: "spell",
		data: {
			level: 1,
			school: "evocation",
			range: { type: "distance", value: 120, unit: "foot" },
			activities: [
				{
					id: "dart",
					type: "damage",
					consumption: [{ type: "spellSlot", amount: 1 }],
					damage: [{ formula: "1d4 + 1", type: "force" }],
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
			school: "abjuration",
			range: { type: "self" },
			target: { type: "self" },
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
	{
		packId: dnd5r.SRD_PACK_ID,
		entryId: "phbsplCureWounds",
		name: "Cure Wounds",
		originalName: "Cure Wounds",
		type: "spell",
		data: {
			level: 1,
			school: "abjuration",
			range: { type: "touch" },
			activities: [
				{
					id: "heal",
					type: "heal",
					consumption: [{ type: "spellSlot", amount: 1 }],
					healing: { type: "hp", formula: "2d8 + @mod" },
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
		entryId: "longbow",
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
						{ type: "ammo", item: { entryId: "arrows" }, amount: 1 },
					],
					damage: [{ formula: "1d8", type: "piercing" }],
				},
			],
		},
	},
	{
		packId: dnd5e.SRD_PACK_ID,
		entryId: dnd5e.legacyCatalogIds.spellIds["fire-bolt"],
		name: "Fire Bolt",
		type: "spell",
		data: {
			level: 0,
			school: "evocation",
			range: { type: "distance", value: 120, unit: "foot" },
			activities: [
				{
					id: "bolt",
					type: "attack",
					attack: { type: "ranged", source: "spell" },
					range: { type: "distance", value: 120, unit: "foot" },
					damage: [
						{
							formula: "1d10",
							type: "fire",
							scaling: { type: "characterLevel", formula: "1d10" },
						},
					],
				},
			],
		},
	},
	{
		packId: dnd5e.SRD_PACK_ID,
		entryId: dnd5e.legacyCatalogIds.spellIds["fireball"],
		name: "Fireball",
		type: "spell",
		data: {
			level: 3,
			school: "evocation",
			range: { type: "distance", value: 150, unit: "foot" },
			activities: [
				{
					id: "blast",
					type: "save",
					save: { abilities: ["dex"], onSuccess: "half" },
					consumption: [{ type: "spellSlot", amount: 1 }],
					damage: [
						{
							formula: "8d6",
							type: "fire",
							scaling: { type: "spellLevel", formula: "1d6" },
						},
					],
				},
			],
		},
	},
	{
		packId: dnd5e.SRD_PACK_ID,
		entryId: dnd5e.legacyCatalogIds.spellIds["magic-missile"],
		name: "Magic Missile",
		type: "spell",
		data: {
			level: 1,
			school: "evocation",
			range: { type: "distance", value: 120, unit: "foot" },
			activities: [
				{
					id: "dart",
					type: "damage",
					consumption: [{ type: "spellSlot", amount: 1 }],
					damage: [{ formula: "1d4 + 1", type: "force" }],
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
			school: "abjuration",
			range: { type: "self" },
			target: { type: "self" },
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

describe("D&D 2024 (dnd5r) ranged weapons and spell combinations", () => {
	const catalog = dnd5r.createCatalog(dnd5rRows);
	const rule = new Dnd5rRuleSystem(catalog);

	const rulePayload = (events: { kind: string; payload?: unknown }[] | undefined) =>
		events?.find((event) => event.kind === "rule")?.payload;

	function makeActor(
		id: string,
		overrides: Partial<dnd5r.CharacterSheet> = {},
		kind: "pc" | "npc" = "pc",
	): RuntimeCharacter<dnd5r.CharacterSheet, dnd5r.SessionState> {
		const sheet = dnd5r.CharacterSheet.parse({
			...dnd5r.createBlankSheet(),
			level: 5,
			abilities: { str: 14, dex: 16, con: 14, int: 16, wis: 12, cha: 10 },
			armorId: null,
			shield: false,
			armorClassOverride: 14,
			maxHpOverride: 40,
			spellcastingAbility: "int",
			spellSlotsOverride: [2, 2, 2, 1, 1],
			weaponIds: ["longbow", "longsword", "javelin"],
			spellIds: [
				"dnd5r-srd/phbsplFireBolt00",
				"dnd5r-srd/phbsplFireball00",
				"dnd5r-srd/phbsplMagicMissi",
				"dnd5r-srd/phbsplShield0000",
				"dnd5r-srd/phbsplCureWounds",
			],
			inventory: [{ name: "Arrows", quantity: 3 }],
			...overrides,
		});
		return {
			id,
			name: id,
			kind,
			sheet,
			state: rule.initializeSessionState(sheet),
		};
	}

	function makeRuntime(
		actors: RuntimeCharacter<dnd5r.CharacterSheet, dnd5r.SessionState>[],
		rolls: number[],
		extra: Partial<RuleRuntime<dnd5r.CharacterSheet, dnd5r.SessionState>> = {},
	): RuleRuntime<dnd5r.CharacterSheet, dnd5r.SessionState> {
		let serial = 0;
		return {
			isGm: true,
			requested: false,
			hidden: false,
			ruleState: null,
			now: 1_000_000,
			random: new ScriptedRandomSource(rolls),
			newId: () => `id-${++serial}`,
			listCharacterIds: async () => actors.map(({ id }) => id),
			findCharacter: async (id) => actors.find((a) => a.id === id) ?? null,
			recentCheckEvents: async () => [],
			...extra,
		};
	}

	test("longbow check enforces weapon range, long-range disadvantage, close-range disadvantage, and cover", async () => {
		const archer = makeActor("archer");
		const goblin = makeActor("goblin", { armorClassOverride: 15 }, "npc");
		const rt = makeRuntime([archer, goblin], [18, 4, 6]);

		// Out of max range (650 ft > 600 ft) rejected
		await expect(
			rule.resolveCheck(
				archer,
				"attack:longbow",
				{ options: { targetId: goblin.id, distanceFeet: 650 } },
				rt,
			),
		).rejects.toThrow("out of weapon range");

		// Total cover rejected
		await expect(
			rule.resolveCheck(
				archer,
				"attack:longbow",
				{ options: { targetId: goblin.id, distanceFeet: 80, cover: "total" } },
				rt,
			),
		).rejects.toThrow("Total cover");

		// Long range (200 ft > 150 ft) imposes disadvantage
		const longShot = await rule.resolveCheck(
			archer,
			"attack:longbow",
			{ options: { targetId: goblin.id, distanceFeet: 200 } },
			makeRuntime([archer, goblin], [18, 5, 4]),
		);
		const longResult = longShot.result as dnd5r.CheckResult;
		expect(longResult.mode).toBe("disadvantage");
		expect(longResult.rangeBand).toBe("long");
		expect(longResult.roll).toBe(5);
		expect(longResult.dc).toBeNull(); // Target AC never leaked

		// Half cover (+2 AC -> effective AC 17) turns total 16 into a miss
		const covered = await rule.resolveCheck(
			archer,
			"attack:longbow",
			{ options: { targetId: goblin.id, distanceFeet: 80, cover: "half" } },
			makeRuntime([archer, goblin], [10]), // 10 + 3 (dex) + 3 (prof) = 16 < 17
		);
		const coveredResult = covered.result as dnd5r.CheckResult;
		expect(coveredResult.outcome).toBe("miss");
		expect(coveredResult.cover).toBe("half");
		expect(coveredResult.dc).toBeNull();

		// Close-range ranged attack (5 ft) imposes disadvantage against non-incapacitated target
		const closeShot = await rule.resolveCheck(
			archer,
			"attack:longbow",
			{ options: { targetId: goblin.id, distanceFeet: 5 } },
			makeRuntime([archer, goblin], [17, 6]),
		);
		const closeResult = closeShot.result as dnd5r.CheckResult;
		expect(closeResult.mode).toBe("disadvantage");
		expect(closeResult.rangeBand).toBe("close");

		// Pure melee out of reach rejected; thrown javelin allowed up to 120 ft
		await expect(
			rule.resolveCheck(
				archer,
				"attack:longsword",
				{ options: { targetId: goblin.id, distanceFeet: 10 } },
				makeRuntime([archer, goblin], [15]),
			),
		).rejects.toThrow("out of melee reach");

		const thrown = await rule.resolveCheck(
			archer,
			"attack:javelin",
			{ options: { targetId: goblin.id, distanceFeet: 60 } },
			makeRuntime([archer, goblin], [16, 8, 5]),
		);
		expect((thrown.result as dnd5r.CheckResult).rangeBand).toBe("long");
		expect((thrown.result as dnd5r.CheckResult).mode).toBe("disadvantage");
	});

	test("localized ammo inventory matches originalName and multi-target bow activity spends ammo atomically", async () => {
		const archer = makeActor("archer", {
			inventory: [{ name: "Arrows", quantity: 2 }],
		});
		const targetA = makeActor("targetA", { armorClassOverride: 10 }, "npc");
		const targetB = makeActor("targetB", { armorClassOverride: 10 }, "npc");
		const targetC = makeActor("targetC", { armorClassOverride: 10 }, "npc");

		// 3 targets require 3 arrows, but only 2 remain -> rejected
		await expect(
			rule.applyRuleAction(
				{
					action: "activity-use",
					characterId: archer.id,
					input: {
						source: { packId: dnd5r.SRD_PACK_ID, entryId: "phbwepLongbow000" },
						activityId: "shoot",
						targetIds: [targetA.id, targetB.id, targetC.id],
					},
				},
				makeRuntime([archer, targetA, targetB, targetC], [12, 12, 12, 5]),
			),
		).rejects.toThrow("insufficient ammo");

		// 2 targets spend 2 arrows, matching English inventory against Chinese catalog name "箭矢"
		const res = await rule.applyRuleAction(
			{
				action: "activity-use",
				characterId: archer.id,
				input: {
					source: { packId: dnd5r.SRD_PACK_ID, entryId: "phbwepLongbow000" },
					activityId: "shoot",
					targetIds: [targetA.id, targetB.id],
					distanceFeet: 200,
					mode: "advantage", // cancels long-range disadvantage -> normal
				},
			},
			makeRuntime([archer, targetA, targetB], [14, 15, 6]),
		);
		const card = dnd5r.ActivityCard.parse(rulePayload(res.events));
		expect(card.ammoSpent).toEqual({ name: "箭矢", amount: 2, remaining: 0 });
		expect(card.rangeBand).toBe("long");
		expect(card.attacks).toHaveLength(2);
		expect(card.attacks[0]?.rolls).toHaveLength(1); // advantage cancelled long-range disadvantage
		expect(res.mutations?.[0]?.state.ammoSpent?.["dnd5r-srd/phbamoArrows0000"]).toBe(2);

		// Non-GM cannot overrideCosts
		await expect(
			rule.applyRuleAction(
				{
					action: "activity-use",
					characterId: archer.id,
					input: {
						source: { packId: dnd5r.SRD_PACK_ID, entryId: "phbwepLongbow000" },
						activityId: "shoot",
						targetIds: [targetA.id],
						overrideCosts: true,
					},
				},
				makeRuntime([archer, targetA], [12, 4], { isGm: false }),
			),
		).rejects.toThrow("Only the GM may override");
	});

	test("Fireball upcast with per-target cover adds DEX save bonus in full automation", async () => {
		const wizard = makeActor("wizard");
		const openTarget = makeActor("open", { abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } }, "npc");
		const coveredTarget = makeActor("covered", { abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } }, "npc");

		// Spell save DC = 8 + 3 (prof) + 3 (int) = 14
		// Upcast to level 5: 8d6 + 2d6 = 10d6 (all rolled as 3 => 30 fire damage)
		// openTarget rolls 12 (+0 = 12 < 14 -> fail -> 30 dmg)
		// coveredTarget rolls 12 (+0 + 2 half cover = 14 >= 14 -> success -> 15 dmg)
		const res = await rule.applyRuleAction(
			{
				action: "activity-use",
				characterId: wizard.id,
				input: {
					source: { packId: dnd5r.SRD_PACK_ID, entryId: "phbsplFireball00" },
					activityId: "blast",
					targetIds: [openTarget.id, coveredTarget.id],
					slotLevel: 5,
					targetCover: { [coveredTarget.id]: "half" },
				},
			},
			makeRuntime(
				[wizard, openTarget, coveredTarget],
				[3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 12, 12],
				{ automationLevel: "full" },
			),
		);
		const card = dnd5r.ActivityCard.parse(rulePayload(res.events));
		expect(card.slotLevel).toBe(5);
		expect(card.rolls[0]?.total).toBe(30);
		const openResolved = card.resolved?.find((r) => r.characterId === openTarget.id);
		const coveredResolved = card.resolved?.find((r) => r.characterId === coveredTarget.id);
		expect(openResolved?.save?.success).toBe(false);
		expect(openResolved?.damage).toBe(30);
		expect(coveredResolved?.cover).toBe("half");
		expect(coveredResolved?.save?.total).toBe(14);
		expect(coveredResolved?.save?.success).toBe(true);
		expect(coveredResolved?.damage).toBe(15);
		// Spent 5th-level slot (index 4: 1 -> 0)
		expect(res.mutations?.find((m) => m.characterId === wizard.id)?.state.spellSlots[4]).toBe(0);
	});

	test("Shield reaction in dnd5r uses higher-level slot when 1st-level slots are empty and blocks Magic Missile", async () => {
		const attacker = makeActor("attacker");
		const defender = makeActor("defender", {
			armorClassOverride: 14,
			spellSlotsOverride: [0, 1], // 0 first-level, 1 second-level!
		});
		const rt = makeRuntime([attacker, defender], [11, 5, 5], {
			automationLevel: "full",
		});

		// Fire Bolt (level 5 cantrip -> 2d10): roll 11 + 6 = 17 hits AC 14, within +5 Shield range (14..18)
		const attackRes = await rule.applyRuleAction(
			{
				action: "activity-use",
				characterId: attacker.id,
				input: {
					source: { packId: dnd5r.SRD_PACK_ID, entryId: "phbsplFireBolt00" },
					activityId: "bolt",
					targetIds: [defender.id],
				},
			},
			rt,
		);
		expect(attackRes.automationWindows).toHaveLength(1);
		const window = attackRes.automationWindows![0]!;

		// Accept Shield -> spends 2nd-level slot, AC becomes 19, attack 17 misses -> 0 damage!
		const resolved = await rule.resolveAutomationWindow(window, true, rt);
		const defMutation = resolved.mutations?.find((m) => m.characterId === defender.id);
		expect(defMutation?.damageTaken).toBe(0);
		expect(defMutation?.state.spellSlots[1]).toBe(0);

		// Magic Missile against defender who now has active Shield -> 0 damage automatically!
		const shieldedDefender = { ...defender, state: defMutation!.state };
		const mmBlocked = await rule.applyRuleAction(
			{
				action: "activity-use",
				characterId: attacker.id,
				input: {
					source: { packId: dnd5r.SRD_PACK_ID, entryId: "phbsplMagicMissi" },
					activityId: "dart",
					targetIds: [shieldedDefender.id],
				},
			},
			makeRuntime([attacker, shieldedDefender], [4], { automationLevel: "full" }),
		);
		const mmCard = dnd5r.ActivityCard.parse(rulePayload(mmBlocked.events));
		expect(mmCard.resolved?.[0]?.damage).toBe(0);
		expect(mmCard.resolved?.[0]?.reaction).toBe("护盾术");

		// Magic Missile against unshielded defender with Shield prepared -> opens Shield reaction window!
		const mmPending = await rule.applyRuleAction(
			{
				action: "activity-use",
				characterId: attacker.id,
				input: {
					source: { packId: dnd5r.SRD_PACK_ID, entryId: "phbsplMagicMissi" },
					activityId: "dart",
					targetIds: [defender.id],
				},
			},
			makeRuntime([attacker, defender], [4], { automationLevel: "full" }),
		);
		expect(mmPending.automationWindows).toHaveLength(1);
		const mmWindow = mmPending.automationWindows![0]!;
		const mmAccepted = await rule.resolveAutomationWindow(
			mmWindow,
			true,
			makeRuntime([attacker, defender], [], { automationLevel: "full" }),
		);
		expect(mmAccepted.mutations?.[0]?.damageTaken).toBe(0);
	});

	test("full automation applies Cure Wounds healing and respects touch range", async () => {
		const cleric = makeActor("cleric");
		const injured = makeActor("injured");
		injured.state = { ...injured.state, hp: 10 };

		await expect(
			rule.applyRuleAction(
				{
					action: "activity-use",
					characterId: cleric.id,
					input: {
						source: { packId: dnd5r.SRD_PACK_ID, entryId: "phbsplCureWounds" },
						activityId: "heal",
						targetIds: [injured.id],
						distanceFeet: 15,
					},
				},
				makeRuntime([cleric, injured], [6, 5], { automationLevel: "full" }),
			),
		).rejects.toThrow("out of activity range");

		const healed = await rule.applyRuleAction(
			{
				action: "activity-use",
				characterId: cleric.id,
				input: {
					source: { packId: dnd5r.SRD_PACK_ID, entryId: "phbsplCureWounds" },
					activityId: "heal",
					targetIds: [injured.id],
					distanceFeet: 5,
				},
			},
			makeRuntime([cleric, injured], [6, 5], { automationLevel: "full" }),
		);
		const card = dnd5r.ActivityCard.parse(rulePayload(healed.events));
		// 6 + 5 + 3 (int mod) = 14
		expect(card.resolved?.[0]?.heal).toBe(14);
		expect(healed.mutations?.find((m) => m.characterId === injured.id)?.state.hp).toBe(24);
	});
});

describe("D&D 2014 (dnd5e) ranged weapons and spell combinations", () => {
	const catalog = dnd5e.createCatalog(dnd5eRows);
	const rule = new Dnd5eRuleSystem();
	rule.loadCatalog(dnd5eRows);

	const rulePayload = (events: { kind: string; payload?: unknown }[] | undefined) =>
		events?.find((event) => event.kind === "rule")?.payload;

	function makeActor(
		id: string,
		overrides: Partial<dnd5e.CharacterSheet> = {},
		kind: "pc" | "npc" = "pc",
	): RuntimeCharacter<dnd5e.CharacterSheet, dnd5e.SessionState> {
		const sheet = dnd5e.CharacterSheet.parse({
			...dnd5e.createBlankSheet(),
			level: 5,
			abilities: { str: 14, dex: 16, con: 14, int: 16, wis: 12, cha: 10 },
			armorId: null,
			shield: false,
			armorClassOverride: 14,
			maxHpOverride: 40,
			spellcastingAbility: "int",
			spellSlotsOverride: [2, 2, 2, 1, 1],
			weaponIds: ["longbow", "longsword", "javelin"],
			spellIds: [
				"fire-bolt",
				"fireball",
				"magic-missile",
				"shield",
			],
			inventory: [{ name: "Arrows", quantity: 3 }],
			...overrides,
		});
		return {
			id,
			name: id,
			kind,
			sheet,
			state: rule.initializeSessionState(sheet),
		};
	}

	function makeRuntime(
		actors: RuntimeCharacter<dnd5e.CharacterSheet, dnd5e.SessionState>[],
		rolls: number[],
		extra: Partial<RuleRuntime<dnd5e.CharacterSheet, dnd5e.SessionState>> = {},
	): RuleRuntime<dnd5e.CharacterSheet, dnd5e.SessionState> {
		let serial = 0;
		return {
			isGm: true,
			requested: false,
			hidden: false,
			ruleState: null,
			now: 1_000_000,
			random: new ScriptedRandomSource(rolls),
			newId: () => `id-${++serial}`,
			listCharacterIds: async () => actors.map(({ id }) => id),
			findCharacter: async (id) => actors.find((a) => a.id === id) ?? null,
			recentCheckEvents: async () => [],
			...extra,
		};
	}

	test("2014 ranged weapon enforces range, long-range disadvantage, cover, and encounter targeting permissions", async () => {
		const archer = makeActor("archer");
		const goblin = makeActor("goblin", { armorClassOverride: 15 }, "npc");

		// Non-GM targeting outside encounter is forbidden
		await expect(
			rule.resolveCheck(
				archer,
				"attack:longbow",
				{ options: { targetId: goblin.id } },
				makeRuntime([archer, goblin], [15], { isGm: false }),
			),
		).rejects.toThrow("encounter membership");

		// Non-GM targeting visible encounter combatant succeeds
		const encounter: dnd5e.EncounterState = {
			round: 1,
			turnIndex: 0,
			combatants: [
				{ characterId: archer.id, name: "archer", kind: "pc", initiative: 15, dex: 16, hidden: false, delayed: false },
				{ characterId: goblin.id, name: "goblin", kind: "npc", initiative: 10, dex: 12, hidden: false, delayed: false },
			],
		};
		const hit = await rule.resolveCheck(
			archer,
			"attack:longbow",
			{ options: { targetId: goblin.id, distanceFeet: 200, cover: "half" } },
			makeRuntime([archer, goblin], [18, 12, 6], { isGm: false, ruleState: encounter }),
		);
		const result = hit.result as dnd5e.CheckResult;
		expect(result.mode).toBe("disadvantage");
		expect(result.rangeBand).toBe("long");
		expect(result.cover).toBe("half");
		expect(result.roll).toBe(12);
		expect(result.total).toBe(18); // 12 + 3 + 3 = 18 >= 15 + 2 (half cover)
		expect(result.outcome).toBe("hit");

		// Out of range rejected
		await expect(
			rule.resolveCheck(
				archer,
				"attack:longbow",
				{ options: { targetId: goblin.id, distanceFeet: 605 } },
				makeRuntime([archer, goblin], [15]),
			),
		).rejects.toThrow("out of weapon range");
	});

	test("2014 DEX save benefits from three-quarters cover and Shield blocks Magic Missile in full automation", async () => {
		const wizard = makeActor("wizard");
		const defender = makeActor("defender", {
			abilities: { str: 10, dex: 10, con: 10, int: 16, wis: 10, cha: 10 },
		});

		// Direct DEX save with three-quarters cover (+5)
		const saveRes = await rule.resolveCheck(
			defender,
			"save:dex",
			{ options: { dc: 15, cover: "three-quarters" } },
			makeRuntime([defender], [10]),
		);
		const saveCheck = saveRes.result as dnd5e.CheckResult;
		expect(saveCheck.modifier).toBe(5);
		expect(saveCheck.total).toBe(15);
		expect(saveCheck.success).toBe(true);
		expect(saveCheck.cover).toBe("three-quarters");

		// Magic Missile vs Shield reaction window
		const mmRes = await rule.applyRuleAction(
			{
				action: "activity-use",
				characterId: wizard.id,
				input: {
					source: {
						packId: dnd5e.SRD_PACK_ID,
						entryId: dnd5e.legacyCatalogIds.spellIds["magic-missile"],
					},
					activityId: "dart",
					targetIds: [defender.id],
					distanceFeet: 60,
				},
			},
			makeRuntime([wizard, defender], [4], { automationLevel: "full" }),
		);
		expect(mmRes.automationWindows).toHaveLength(1);
		// Skip Shield -> takes 5 force damage (4 + 1)
		const skipped = await rule.resolveAutomationWindow(
			mmRes.automationWindows![0]!,
			false,
			makeRuntime([wizard, defender], [], { automationLevel: "full" }),
		);
		expect(skipped.mutations?.[0]?.damageTaken).toBe(5);

		// Accept Shield -> takes 0 force damage
		const accepted = await rule.resolveAutomationWindow(
			mmRes.automationWindows![0]!,
			true,
			makeRuntime([wizard, defender], [], { automationLevel: "full" }),
		);
		expect(accepted.mutations?.[0]?.damageTaken).toBe(0);
	});
});
