import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { dnd5e, dnd5r } from "@cogm/shared";
import { Dnd5eRuleSystem } from "@/rules/dnd5e";
import { Dnd5rRuleSystem } from "@/rules/dnd5r";
import type { RuleRuntime, RuntimeCharacter } from "@/rules/rule-system";
import { ScriptedRandomSource } from "../helpers/setup";

function loadSrdSpells<T extends { packId: string; entryId: string; name: string; type: string; data: unknown }>(
	packId: string,
	relativePath: string,
	names: Set<string>,
): T[] {
	const file = resolve(import.meta.dir, relativePath);
	const lines = readFileSync(file, "utf8").split("\n").filter(Boolean);
	const rows: T[] = [];
	for (const line of lines) {
		const entry = JSON.parse(line) as { id: string; type: string; name: string; data: unknown };
		if (names.has(entry.name)) {
			rows.push({
				packId,
				entryId: entry.id,
				name: entry.name,
				originalName: entry.name,
				type: entry.type,
				data: entry.data,
			} as unknown as T);
		}
	}
	return rows;
}

const SPELL_NAMES = new Set([
	"Magic Missile",
	"Scorching Ray",
	"Eldritch Blast",
	"Shield",
	"Fireball",
]);

const dnd5rRows = loadSrdSpells<dnd5r.CatalogRow>(
	dnd5r.SRD_PACK_ID,
	"../../content/dnd5r-srd/entries/spell.jsonl",
	SPELL_NAMES,
);

const dnd5eRows = loadSrdSpells<dnd5e.CatalogRow>(
	dnd5e.SRD_PACK_ID,
	"../../content/dnd5e-srd/entries/spell.jsonl",
	SPELL_NAMES,
);

const rulePayload = (events: { kind: string; payload?: unknown }[] | undefined) =>
	events?.find((event) => event.kind === "rule")?.payload;

describe("D&D 2024 (dnd5r) real SRD multi-projectile allocation & Shield", () => {
	const catalog = dnd5r.createCatalog(dnd5rRows);
	const rule = new Dnd5rRuleSystem(catalog);

	function findActivityId(entryId: string) {
		const row = catalog.entries.get(`${dnd5r.SRD_PACK_ID}/${entryId}`)!;
		return dnd5r.entryActivities(row)[0]!.id;
	}

	function makeActor(
		id: string,
		overrides: Partial<dnd5r.CharacterSheet> = {},
		kind: "pc" | "npc" = "pc",
	): RuntimeCharacter<dnd5r.CharacterSheet, dnd5r.SessionState> {
		const sheet = dnd5r.CharacterSheet.parse({
			...dnd5r.createBlankSheet(),
			level: 5,
			abilities: { str: 10, dex: 14, con: 14, int: 16, wis: 12, cha: 16 },
			armorId: null,
			shield: false,
			armorClassOverride: 14,
			maxHpOverride: 50,
			spellcastingAbility: "int",
			spellSlotsOverride: [4, 3, 2, 1, 1],
			spellIds: [
				"dnd5r-srd/phbsplMagicMissi",
				"dnd5r-srd/phbsplScorchingR",
				"dnd5r-srd/phbsplEldritchBl",
				"dnd5r-srd/phbsplShield0000",
				"dnd5r-srd/phbsplFireball00",
			],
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

	test("Magic Missile splits darts across targets with per-dart damage, enforces upcast cap, and rejects invalid allocations", async () => {
		const wizard = makeActor("wizard");
		const goblinA = makeActor("goblinA", { maxHpOverride: 30, spellIds: [] }, "npc");
		const goblinB = makeActor("goblinB", { maxHpOverride: 30, spellIds: [] }, "npc");
		const mmActivity = findActivityId("phbsplMagicMissi");
		const fbActivity = findActivityId("phbsplFireball00");

		// 1st level = 3 darts: 2 on goblinA (rolls 3+1=4, 2+1=3 => 7), 1 on goblinB (roll 4+1=5)
		const res = await rule.applyRuleAction(
			{
				action: "activity-use",
				characterId: wizard.id,
				input: {
					source: { packId: dnd5r.SRD_PACK_ID, entryId: "phbsplMagicMissi" },
					activityId: mmActivity,
					allocations: [
						{ characterId: goblinA.id, count: 2 },
						{ characterId: goblinB.id, count: 1 },
					],
				},
			},
			makeRuntime([wizard, goblinA, goblinB], [3, 2, 4], { automationLevel: "full" }),
		);
		const card = dnd5r.ActivityCard.parse(rulePayload(res.events));
		expect(card.projectiles?.kind).toBe("dart");
		expect(card.projectiles?.maxCount).toBe(3);
		expect(card.projectiles?.allocated).toBe(3);
		expect(card.projectiles?.items).toHaveLength(3);
		expect(card.projectiles?.items.map((i) => [i.characterId, i.totalDamage])).toEqual([
			[goblinA.id, 4],
			[goblinA.id, 3],
			[goblinB.id, 5],
		]);
		expect(card.resolved?.find((r) => r.characterId === goblinA.id)).toMatchObject({
			projectiles: 2,
			hits: 2,
			damage: 7,
		});
		expect(card.resolved?.find((r) => r.characterId === goblinB.id)).toMatchObject({
			projectiles: 1,
			hits: 1,
			damage: 5,
		});
		expect(res.mutations?.find((m) => m.characterId === goblinA.id)?.state.hp).toBe(23);
		expect(res.mutations?.find((m) => m.characterId === goblinB.id)?.state.hp).toBe(25);

		// Upcast to 3rd level = 5 darts: 3 + 2 succeeds
		const upcast = await rule.applyRuleAction(
			{
				action: "activity-use",
				characterId: wizard.id,
				input: {
					source: { packId: dnd5r.SRD_PACK_ID, entryId: "phbsplMagicMissi" },
					activityId: mmActivity,
					slotLevel: 3,
					allocations: [
						{ characterId: goblinA.id, count: 3 },
						{ characterId: goblinB.id, count: 2 },
					],
				},
			},
			makeRuntime([wizard, goblinA, goblinB], [1, 2, 3, 4, 1], { automationLevel: "full" }),
		);
		const upcastCard = dnd5r.ActivityCard.parse(rulePayload(upcast.events));
		expect(upcastCard.projectiles?.maxCount).toBe(5);
		expect(upcastCard.projectiles?.allocated).toBe(5);
		expect(upcastCard.resolved?.find((r) => r.characterId === goblinA.id)?.damage).toBe(9);
		expect(upcastCard.resolved?.find((r) => r.characterId === goblinB.id)?.damage).toBe(7);

		// Exceeding cap (6 darts at 3rd level) rejected
		await expect(
			rule.applyRuleAction(
				{
					action: "activity-use",
					characterId: wizard.id,
					input: {
						source: { packId: dnd5r.SRD_PACK_ID, entryId: "phbsplMagicMissi" },
						activityId: mmActivity,
						slotLevel: 3,
						allocations: [
							{ characterId: goblinA.id, count: 4 },
							{ characterId: goblinB.id, count: 2 },
						],
					},
				},
				makeRuntime([wizard, goblinA, goblinB], [1]),
			),
		).rejects.toThrow("Too many projectiles allocated");

		// Duplicate target rejected
		await expect(
			rule.applyRuleAction(
				{
					action: "activity-use",
					characterId: wizard.id,
					input: {
						source: { packId: dnd5r.SRD_PACK_ID, entryId: "phbsplMagicMissi" },
						activityId: mmActivity,
						allocations: [
							{ characterId: goblinA.id, count: 1 },
							{ characterId: goblinA.id, count: 1 },
						],
					},
				},
				makeRuntime([wizard, goblinA], [1]),
			),
		).rejects.toThrow("Duplicate target");

		// Non-projectile spell rejects allocations
		await expect(
			rule.applyRuleAction(
				{
					action: "activity-use",
					characterId: wizard.id,
					input: {
						source: { packId: dnd5r.SRD_PACK_ID, entryId: "phbsplFireball00" },
						activityId: fbActivity,
						allocations: [{ characterId: goblinA.id, count: 1 }],
					},
				},
				makeRuntime([wizard, goblinA], [1]),
			),
		).rejects.toThrow("does not support projectile allocations");
	});

	test("Magic Missile Shield compatibility: blocks all darts on shielded target while unshielded target still takes damage", async () => {
		const wizard = makeActor("wizard");
		const defender = makeActor("defender", { maxHpOverride: 30, spellSlotsOverride: [1] });
		const goblin = makeActor("goblin", { maxHpOverride: 30, spellIds: [] }, "npc");
		const mmActivity = findActivityId("phbsplMagicMissi");

		// 2 darts at defender (3+1=4, 4+1=5 => 9), 1 dart at goblin (2+1=3)
		const cast = await rule.applyRuleAction(
			{
				action: "activity-use",
				characterId: wizard.id,
				input: {
					source: { packId: dnd5r.SRD_PACK_ID, entryId: "phbsplMagicMissi" },
					activityId: mmActivity,
					allocations: [
						{ characterId: defender.id, count: 2 },
						{ characterId: goblin.id, count: 1 },
					],
				},
			},
			makeRuntime([wizard, defender, goblin], [3, 4, 2], { automationLevel: "full" }),
		);
		expect(cast.mutations?.find((m) => m.characterId === goblin.id)?.state.hp).toBe(27);
		expect(cast.automationWindows).toHaveLength(1);
		const window = cast.automationWindows![0]!;
		expect(window.characterId).toBe(defender.id);

		// Declining Shield applies both darts (9 damage)
		const declined = await rule.resolveAutomationWindow(
			window,
			false,
			makeRuntime([wizard, defender, goblin], [], { automationLevel: "full" }),
		);
		expect(declined.mutations?.[0]?.damageTaken).toBe(9);
		expect(declined.mutations?.[0]?.state.hp).toBe(21);

		// Accepting Shield blocks both darts (0 damage, spends 1st-level slot)
		const accepted = await rule.resolveAutomationWindow(
			window,
			true,
			makeRuntime([wizard, defender, goblin], [], { automationLevel: "full" }),
		);
		expect(accepted.mutations?.[0]?.damageTaken).toBe(0);
		expect(accepted.mutations?.[0]?.state.hp).toBe(30);
		expect(accepted.mutations?.[0]?.state.spellSlots[0]).toBe(0);
	});

	test("Scorching Ray rolls per-ray attacks/crits and Shield re-evaluates each non-critical ray", async () => {
		const wizard = makeActor("wizard"); // +6 spell attack (int 16 -> +3, prof +3)
		const defender = makeActor("defender", {
			armorClassOverride: 14,
			maxHpOverride: 50,
			spellSlotsOverride: [1],
		});
		const srActivity = findActivityId("phbsplScorchingR");

		// 2nd level = 3 rays all at defender (AC 14, Shield AC 19):
		// Ray 1: d20=10 -> 16 (hit, rescuable by Shield) -> dmg 2d6 = 4+5 = 9
		// Ray 2: d20=15 -> 21 (hit, beats Shield AC 19!) -> dmg 2d6 = 6+3 = 9
		// Ray 3: d20=3  -> 9  (miss, no damage rolled)
		const cast = await rule.applyRuleAction(
			{
				action: "activity-use",
				characterId: wizard.id,
				input: {
					source: { packId: dnd5r.SRD_PACK_ID, entryId: "phbsplScorchingR" },
					activityId: srActivity,
					allocations: [{ characterId: defender.id, count: 3 }],
				},
			},
			makeRuntime([wizard, defender], [10, 15, 3, 4, 5, 6, 3], {
				automationLevel: "full",
			}),
		);
		const card = dnd5r.ActivityCard.parse(rulePayload(cast.events));
		expect(card.projectiles?.kind).toBe("ray");
		expect(card.projectiles?.maxCount).toBe(3);
		expect(card.projectiles?.items.map((i) => [i.attack?.total, i.attack?.hit, i.totalDamage])).toEqual([
			[16, true, 9],
			[21, true, 9],
			[9, false, 0],
		]);
		expect(cast.automationWindows).toHaveLength(1);

		// Accepting Shield turns Ray 1 (16 < 19) into a miss, while Ray 2 (21 >= 19) still deals 9 damage!
		const accepted = await rule.resolveAutomationWindow(
			cast.automationWindows![0]!,
			true,
			makeRuntime([wizard, defender], [], { automationLevel: "full" }),
		);
		const resolvedCard = dnd5r.ActivityCard.parse(rulePayload(accepted.events));
		expect(resolvedCard.projectiles?.items.map((i) => i.attack?.hit)).toEqual([false, true, false]);
		expect(resolvedCard.resolved?.[0]).toMatchObject({
			projectiles: 3,
			hits: 1,
			damage: 9,
			reaction: "护盾术",
		});
		expect(accepted.mutations?.[0]?.damageTaken).toBe(9);
		expect(accepted.mutations?.[0]?.state.hp).toBe(41);
	});

	test("Eldritch Blast scales beam count by character level (1/2/3/4) and enforces visibility", async () => {
		const ebActivity = findActivityId("phbsplEldritchBl");
		const goblinA = makeActor("goblinA", { armorClassOverride: 12, maxHpOverride: 40, spellIds: [] }, "npc");
		const goblinB = makeActor("goblinB", { armorClassOverride: 12, maxHpOverride: 40, spellIds: [] }, "npc");

		// Level 11 Warlock -> 3 beams
		const warlock11 = makeActor("warlock11", { level: 11, spellcastingAbility: "cha" });
		const res11 = await rule.applyRuleAction(
			{
				action: "activity-use",
				characterId: warlock11.id,
				input: {
					source: { packId: dnd5r.SRD_PACK_ID, entryId: "phbsplEldritchBl" },
					activityId: ebActivity,
					allocations: [
						{ characterId: goblinA.id, count: 2 },
						{ characterId: goblinB.id, count: 1 },
					],
				},
			},
			// 3 attacks: 20 (crit!), 10 (hit), 2 (miss); damage: crit 2d10 (8+7=15), normal 1d10 (6)
			makeRuntime([warlock11, goblinA, goblinB], [20, 10, 2, 8, 7, 6], {
				automationLevel: "full",
			}),
		);
		const card11 = dnd5r.ActivityCard.parse(rulePayload(res11.events));
		expect(card11.projectiles?.kind).toBe("beam");
		expect(card11.projectiles?.maxCount).toBe(3);
		expect(card11.projectiles?.items[0]?.attack?.critical).toBe(true);
		expect(card11.projectiles?.items[0]?.totalDamage).toBe(15);
		expect(card11.projectiles?.items[1]?.totalDamage).toBe(6);
		expect(card11.resolved?.find((r) => r.characterId === goblinA.id)?.damage).toBe(21);
		expect(card11.resolved?.find((r) => r.characterId === goblinB.id)?.damage).toBe(0);

		// Level 5 Warlock -> max 2 beams; requesting 3 beams rejected
		const warlock5 = makeActor("warlock5", { level: 5, spellcastingAbility: "cha" });
		await expect(
			rule.applyRuleAction(
				{
					action: "activity-use",
					characterId: warlock5.id,
					input: {
						source: { packId: dnd5r.SRD_PACK_ID, entryId: "phbsplEldritchBl" },
						activityId: ebActivity,
						allocations: [{ characterId: goblinA.id, count: 3 }],
					},
				},
				makeRuntime([warlock5, goblinA], [10]),
			),
		).rejects.toThrow("Too many projectiles allocated");

		// Non-GM cannot target hidden/unlisted NPC via allocations
		await expect(
			rule.applyRuleAction(
				{
					action: "activity-use",
					characterId: warlock5.id,
					input: {
						source: { packId: dnd5r.SRD_PACK_ID, entryId: "phbsplEldritchBl" },
						activityId: ebActivity,
						allocations: [{ characterId: goblinA.id, count: 1 }],
					},
				},
				makeRuntime([warlock5, goblinA], [10], { isGm: false }),
			),
		).rejects.toThrow("target is unavailable");
	});
});

describe("D&D 2014 (dnd5e) real SRD multi-projectile allocation & Shield", () => {
	const rule = new Dnd5eRuleSystem();
	rule.loadCatalog(dnd5eRows);
	const catalog = dnd5e.createCatalog(dnd5eRows);

	function findActivityId(legacyKey: "magic-missile" | "scorching-ray" | "eldritch-blast") {
		const entryId = dnd5e.legacyCatalogIds.spellIds[legacyKey];
		const row = catalog.entries.get(`${dnd5e.SRD_PACK_ID}/${entryId}`)!;
		return (row.data as { activities: { id: string }[] }).activities[0]!.id;
	}

	function makeActor(
		id: string,
		overrides: Partial<dnd5e.CharacterSheet> = {},
		kind: "pc" | "npc" = "pc",
	): RuntimeCharacter<dnd5e.CharacterSheet, dnd5e.SessionState> {
		const sheet = dnd5e.CharacterSheet.parse({
			...dnd5e.createBlankSheet(),
			level: 5,
			abilities: { str: 10, dex: 14, con: 14, int: 16, wis: 12, cha: 16 },
			armorId: null,
			shield: false,
			armorClassOverride: 14,
			maxHpOverride: 50,
			spellcastingAbility: "int",
			spellSlotsOverride: [4, 3, 2, 1, 1],
			spellIds: ["magic-missile", "scorching-ray", "eldritch-blast", "shield"],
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

	test("2014 Magic Missile overrides SRD target.count=1, splits darts, and respects Shield", async () => {
		const wizard = makeActor("wizard");
		const goblinA = makeActor("goblinA", { maxHpOverride: 30, spellIds: [] }, "npc");
		const defender = makeActor("defender", { maxHpOverride: 30, spellSlotsOverride: [1] });
		const entryId = dnd5e.legacyCatalogIds.spellIds["magic-missile"];
		const activityId = findActivityId("magic-missile");

		const cast = await rule.applyRuleAction(
			{
				action: "activity-use",
				characterId: wizard.id,
				input: {
					source: { packId: dnd5e.SRD_PACK_ID, entryId },
					activityId,
					slotLevel: 2, // 4 darts!
					allocations: [
						{ characterId: goblinA.id, count: 2 },
						{ characterId: defender.id, count: 2 },
					],
				},
			},
			makeRuntime([wizard, goblinA, defender], [4, 3, 2, 2], { automationLevel: "full" }),
		);
		const card = dnd5e.ActivityCard.parse(rulePayload(cast.events));
		expect(card.projectiles?.maxCount).toBe(4);
		expect(card.projectiles?.allocated).toBe(4);
		// Goblin A takes 5 + 4 = 9 immediately
		expect(cast.mutations?.find((m) => m.characterId === goblinA.id)?.state.hp).toBe(21);
		// Defender gets Shield window for its 2 darts (3 + 3 = 6)
		expect(cast.automationWindows).toHaveLength(1);
		const accepted = await rule.resolveAutomationWindow(
			cast.automationWindows![0]!,
			true,
			makeRuntime([wizard, goblinA, defender], [], { automationLevel: "full" }),
		);
		expect(accepted.mutations?.[0]?.damageTaken).toBe(0);
		expect(accepted.mutations?.[0]?.state.hp).toBe(30);
	});

	test("2014 Scorching Ray upcast to 4th level allows 5 rays (overriding target.count=3) with per-ray Shield re-evaluation", async () => {
		const wizard = makeActor("wizard");
		const defender = makeActor("defender", {
			armorClassOverride: 14,
			maxHpOverride: 50,
			spellSlotsOverride: [1],
		});
		const goblin = makeActor("goblin", { armorClassOverride: 10, maxHpOverride: 30, spellIds: [] }, "npc");
		const entryId = dnd5e.legacyCatalogIds.spellIds["scorching-ray"];
		const activityId = findActivityId("scorching-ray");

		// 4th level = 5 rays: 3 at defender, 2 at goblin
		// Attacks:
		// Defender Ray 1: d20=10 -> 16 (hit, blocked by Shield) -> dmg 3+4 = 7
		// Defender Ray 2: d20=16 -> 22 (hit, beats Shield!) -> dmg 5+5 = 10
		// Defender Ray 3: d20=2  -> 8  (miss)
		// Goblin Ray 4:   d20=8  -> 14 (hit) -> dmg 2+3 = 5
		// Goblin Ray 5:   d20=9  -> 15 (hit) -> dmg 4+4 = 8
		const cast = await rule.applyRuleAction(
			{
				action: "activity-use",
				characterId: wizard.id,
				input: {
					source: { packId: dnd5e.SRD_PACK_ID, entryId },
					activityId,
					slotLevel: 4,
					allocations: [
						{ characterId: defender.id, count: 3 },
						{ characterId: goblin.id, count: 2 },
					],
				},
			},
			makeRuntime([wizard, defender, goblin], [10, 16, 2, 8, 9, 3, 4, 5, 5, 2, 3, 4, 4], {
				automationLevel: "full",
			}),
		);
		const card = dnd5e.ActivityCard.parse(rulePayload(cast.events));
		expect(card.projectiles?.maxCount).toBe(5);
		expect(cast.mutations?.find((m) => m.characterId === goblin.id)?.state.hp).toBe(17);
		expect(cast.automationWindows).toHaveLength(1);

		const accepted = await rule.resolveAutomationWindow(
			cast.automationWindows![0]!,
			true,
			makeRuntime([wizard, defender, goblin], [], { automationLevel: "full" }),
		);
		expect(accepted.mutations?.[0]?.damageTaken).toBe(10);
		expect(accepted.mutations?.[0]?.state.hp).toBe(40);
	});

	test("2014 Eldritch Blast level 17 allows 4 beams and rejects 5 beams", async () => {
		const warlock17 = makeActor("warlock17", { level: 17, spellcastingAbility: "cha" });
		const targetA = makeActor("targetA", { armorClassOverride: 10, maxHpOverride: 50, spellIds: [] }, "npc");
		const entryId = dnd5e.legacyCatalogIds.spellIds["eldritch-blast"];
		const activityId = findActivityId("eldritch-blast");

		const res = await rule.applyRuleAction(
			{
				action: "activity-use",
				characterId: warlock17.id,
				input: {
					source: { packId: dnd5e.SRD_PACK_ID, entryId },
					activityId,
					allocations: [{ characterId: targetA.id, count: 4 }],
				},
			},
			makeRuntime([warlock17, targetA], [10, 10, 10, 10, 5, 6, 7, 8], {
				automationLevel: "full",
			}),
		);
		const card = dnd5e.ActivityCard.parse(rulePayload(res.events));
		expect(card.projectiles?.maxCount).toBe(4);
		expect(card.resolved?.[0]).toMatchObject({ projectiles: 4, hits: 4, damage: 26 });

		await expect(
			rule.applyRuleAction(
				{
					action: "activity-use",
					characterId: warlock17.id,
					input: {
						source: { packId: dnd5e.SRD_PACK_ID, entryId },
						activityId,
						allocations: [{ characterId: targetA.id, count: 5 }],
					},
				},
				makeRuntime([warlock17, targetA], [10]),
			),
		).rejects.toThrow("Too many projectiles allocated");
	});
});
