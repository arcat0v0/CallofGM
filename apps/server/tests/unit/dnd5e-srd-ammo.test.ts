import { describe, expect, test } from "bun:test";
import { ContentEntry, dnd5e, dnd5r } from "@cogm/shared";
import { join } from "node:path";
import { readBundledContentPack } from "@/modules/content-packs";
import { Dnd5eRuleSystem } from "@/rules/dnd5e";
import { Dnd5rRuleSystem } from "@/rules/dnd5r";
import type { RuleRuntime, RuntimeCharacter } from "@/rules/rule-system";
import { ScriptedRandomSource } from "../helpers/setup";

const CONTENT_DIR = join(import.meta.dir, "../../content");

async function loadSrdRows(packId: string) {
	const pack = await readBundledContentPack(join(CONTENT_DIR, packId));
	return pack.entries.map(({ value }) => {
		const row = ContentEntry.parse(value);
		return { ...row, packId, entryId: row.id };
	});
}

describe("D&D 2014 (dnd5e) real SRD pack ammo fallback regression", async () => {
	const rows = await loadSrdRows(dnd5e.SRD_PACK_ID);
	const catalog = dnd5e.createCatalog(rows);
	const rule = new Dnd5eRuleSystem();
	rule.loadCatalog(rows);

	const baseSheet = {
		...dnd5e.createBlankSheet(),
		level: 5,
		abilities: { str: 14, dex: 16, con: 14, int: 12, wis: 12, cha: 10 },
		armorId: null,
		shield: false,
		maxHpOverride: 50,
		armorClassOverride: 14,
	};

	function makeActor(
		id: string,
		overrides: Partial<dnd5e.CharacterSheet> = {},
		kind: "pc" | "npc" = "pc",
	): RuntimeCharacter<dnd5e.CharacterSheet, dnd5e.SessionState> {
		const sheet = dnd5e.CharacterSheet.parse({ ...baseSheet, ...overrides });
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
			newId: () => `srd-ammo-${++serial}`,
			listCharacterIds: async () => actors.map(({ id }) => id),
			findCharacter: async (id) => actors.find((a) => a.id === id) ?? null,
			recentCheckEvents: async () => [],
			automationLevel: "full",
			...extra,
		};
	}

	test("inventory unarmed strike uses martial arts only while eligible", async () => {
		for (const shield of [false, true]) {
			const actor = makeActor("actor", {
				classId: "monk", shield, inventory: [{ name: "Unarmed Strike", quantity: 1 }],
			});
			const choice = dnd5e.sheetActivities(actor.sheet, catalog).find(
				({ row }) => row.entryId === dnd5e.legacyCatalogIds.weaponIds["unarmed-strike"],
			);
			if (!choice) throw Error("Missing SRD monk attack");
			const target = makeActor("target");
			const result = await rule.applyRuleAction({
				action: "activity-use", characterId: actor.id,
				input: {
					source: { packId: choice.row.packId, entryId: choice.row.entryId },
					activityId: choice.id, targetIds: [target.id],
				},
			}, makeRuntime([actor, target], [15, 6]));
			const card = dnd5e.ActivityCard.parse(result.events?.find(e => e.kind === "rule")?.payload);
			expect(card.rolls[0]?.dice).toEqual(shield ? [] : [6]);
			expect(card.rolls[0]?.total).toBe(shield ? 3 : 9);
		}
	});

	test("resolves all 4 legacy phbamo references in real dnd5e-srd catalog without modifying pack", () => {
		const arrows = dnd5e.resolveAmmo(
			catalog,
			{ entryId: "phbamoArrows0000" },
			dnd5e.SRD_PACK_ID,
		);
		const bolts = dnd5e.resolveAmmo(
			catalog,
			{ entryId: "phbamoBolts00000" },
			dnd5e.SRD_PACK_ID,
		);
		const bullets = dnd5e.resolveAmmo(
			catalog,
			{ entryId: "phbamoBulletsSli" },
			dnd5e.SRD_PACK_ID,
		);
		const needles = dnd5e.resolveAmmo(
			catalog,
			{ entryId: "phbamoNeedles000" },
			dnd5e.SRD_PACK_ID,
		);

		expect(arrows?.name).toBe("Arrow");
		expect(arrows?.key).toBe(`${dnd5e.SRD_PACK_ID}/3c7JXOzsv55gqJS5`);
		expect(bolts?.name).toBe("Crossbow Bolt");
		expect(bolts?.key).toBe(`${dnd5e.SRD_PACK_ID}/SItCnYBqhzqBoaWG`);
		expect(bullets?.name).toBe("Sling Bullets");
		expect(bullets?.key).toBe(`${dnd5e.SRD_PACK_ID}/phbamoBulletsSli`);
		expect(needles?.name).toBe("Blowgun Needles");
		expect(needles?.key).toBe(`${dnd5e.SRD_PACK_ID}/phbamoNeedles000`);

		// Unknown non-fallback entryId remains unresolved
		expect(
			dnd5e.resolveAmmo(
				catalog,
				{ entryId: "nonexistentAmmo999" },
				dnd5e.SRD_PACK_ID,
			),
		).toBeUndefined();
	});

	test("all 7 SRD 2014 ranged ammo weapons (28 variants) plus Sling +1 execute and spend ammo", async () => {
		const expectedWeapons = [
			"Longbow",
			"Shortbow",
			"Heavy Crossbow",
			"Light Crossbow",
			"Hand Crossbow",
			"Sling",
			"Blowgun",
		];
		let totalVariants = 0;

		for (const weaponName of expectedWeapons) {
			const row = rows.find(
				(entry) => entry.type === "weapon" && entry.name === weaponName,
			);
			expect(row).toBeDefined();
			const weaponKey = dnd5e.selectionId("weaponIds", {
				packId: row!.packId,
				entryId: row!.entryId,
			});
			const sheet = dnd5e.CharacterSheet.parse({
				...baseSheet,
				weaponIds: [weaponKey],
			});
			const choices = dnd5e
				.sheetActivities(sheet, catalog)
				.filter((choice) => choice.row.entryId === row!.entryId);
			expect(choices.length).toBeGreaterThan(0);

			for (const choice of choices) {
				const ammoCost = choice.activity.consumption?.find(
					(cost) => cost.type === "ammo",
				);
				expect(ammoCost?.item).toBeDefined();
				const resolved = dnd5e.resolveAmmo(
					catalog,
					ammoCost!.item!,
					row!.packId,
				);
				expect(resolved).toBeDefined();

				const range = dnd5e.rangeInFeet(choice.activity.range);
				const variants = [
					{},
					{ distanceFeet: range!.normal, cover: "half" as const },
					{ distanceFeet: 5, cover: "three-quarters" as const },
					{ distanceFeet: range!.long!, mode: "advantage" as const },
				];

				for (const extra of variants) {
					totalVariants++;
					const archer = makeActor("archer", {
						weaponIds: [weaponKey],
						inventory: [{ name: resolved!.name, quantity: 20 }],
					});
					const target = makeActor("target", {}, "npc");
					const res = await rule.applyRuleAction(
						{
							action: "activity-use",
							characterId: archer.id,
							input: {
								source: { packId: row!.packId, entryId: row!.entryId },
								activityId: choice.id,
								targetIds: [target.id],
								...extra,
							},
						},
						makeRuntime([archer, target], [15, 14, 5, 5]),
					);
					const card = dnd5e.ActivityCard.parse(
						res.events?.find((event) => event.kind === "rule")?.payload,
					);
					expect(card.ammoSpent).toEqual({
						name: resolved!.name,
						amount: 1,
						remaining: 19,
					});
				}
			}
		}

		expect(totalVariants).toBe(28);

		// Also verify Sling +1 carried in inventory
		const slingPlus1 = rows.find(
			(entry) => entry.type === "weapon" && entry.name === "Sling +1",
		)!;
		const slinger = makeActor("slinger", {
			inventory: [
				{ name: "Sling +1", quantity: 1 },
				{ name: "投石索弹丸", quantity: 4 },
			],
		});
		const target = makeActor("target", {}, "npc");
		const slingRes = await rule.applyRuleAction(
			{
				action: "activity-use",
				characterId: slinger.id,
				input: {
					source: { packId: slingPlus1.packId, entryId: slingPlus1.entryId },
					activityId: "dnd5eactivity000",
					targetIds: [target.id],
				},
			},
			makeRuntime([slinger, target], [14, 3]),
		);
		const slingCard = dnd5e.ActivityCard.parse(
			slingRes.events?.find((event) => event.kind === "rule")?.payload,
		);
		expect(slingCard.ammoSpent).toEqual({
			name: "Sling Bullets",
			amount: 1,
			remaining: 3,
		});
	});

	test("supports mixed English/Chinese names, multi-stack deduction, depletion rejection, and GM override permissions", async () => {
		const cases: {
			weaponName: string;
			inventory: { name: string; quantity: number }[];
			expectedAmmoName: string;
		}[] = [
			{
				weaponName: "Longbow",
				inventory: [
					{ name: "Arrow", quantity: 1 },
					{ name: "箭矢", quantity: 2 },
				],
				expectedAmmoName: "Arrow",
			},
			{
				weaponName: "Light Crossbow",
				inventory: [
					{ name: "Crossbow Bolt", quantity: 1 },
					{ name: "弩矢", quantity: 2 },
				],
				expectedAmmoName: "Crossbow Bolt",
			},
			{
				weaponName: "Sling",
				inventory: [
					{ name: "Sling Bullets", quantity: 1 },
					{ name: "投石索弹丸", quantity: 2 },
				],
				expectedAmmoName: "Sling Bullets",
			},
			{
				weaponName: "Blowgun",
				inventory: [
					{ name: "Blowgun Needles", quantity: 1 },
					{ name: "吹箭", quantity: 2 },
				],
				expectedAmmoName: "Blowgun Needles",
			},
		];

		for (const item of cases) {
			const row = rows.find(
				(entry) => entry.type === "weapon" && entry.name === item.weaponName,
			)!;
			const weaponKey = dnd5e.selectionId("weaponIds", {
				packId: row.packId,
				entryId: row.entryId,
			});
			const shooter = makeActor("shooter", {
				weaponIds: [weaponKey],
				inventory: item.inventory,
			});
			const targetA = makeActor("targetA", {}, "npc");
			const targetB = makeActor("targetB", {}, "npc");

			// Shot 1: 2 targets consume across stack 1 (qty 1 -> 0) and stack 2 (qty 2 -> 1)
			const shot1 = await rule.applyRuleAction(
				{
					action: "activity-use",
					characterId: shooter.id,
					input: {
						source: { packId: row.packId, entryId: row.entryId },
						activityId: "dnd5eactivity000",
						targetIds: [targetA.id, targetB.id],
					},
				},
				makeRuntime([shooter, targetA, targetB], [15, 15, 4, 4]),
			);
			const card1 = dnd5e.ActivityCard.parse(
				shot1.events?.find((event) => event.kind === "rule")?.payload,
			);
			expect(card1.ammoSpent).toEqual({
				name: item.expectedAmmoName,
				amount: 2,
				remaining: 1,
			});

			const nextState = shot1.mutations!.find(
				(m) => m.characterId === shooter.id,
			)!.state;
			const afterShot1 = dnd5e.remainingInventory(
				shooter.sheet,
				catalog,
				nextState.ammoSpent,
			);
			expect(afterShot1.map((entry) => entry.quantity)).toEqual([0, 1]);

			// Shot 2: requesting 2 targets with only 1 remaining fails
			const updatedShooter = { ...shooter, state: nextState };
			await expect(
				rule.applyRuleAction(
					{
						action: "activity-use",
						characterId: updatedShooter.id,
						input: {
							source: { packId: row.packId, entryId: row.entryId },
							activityId: "dnd5eactivity000",
							targetIds: [targetA.id, targetB.id],
						},
					},
					makeRuntime([updatedShooter, targetA, targetB], [15, 15, 4, 4]),
				),
			).rejects.toThrow("insufficient ammo");

			// Non-GM cannot override ammo cost
			await expect(
				rule.applyRuleAction(
					{
						action: "activity-use",
						characterId: updatedShooter.id,
						input: {
							source: { packId: row.packId, entryId: row.entryId },
							activityId: "dnd5eactivity000",
							targetIds: [targetA.id, targetB.id],
							overrideCosts: true,
						},
					},
					makeRuntime([updatedShooter, targetA, targetB], [15, 15, 4, 4], {
						isGm: false,
					}),
				),
			).rejects.toThrow("Only the GM may override");

			// GM override succeeds without changing ammoSpent
			const gmOverride = await rule.applyRuleAction(
				{
					action: "activity-use",
					characterId: updatedShooter.id,
					input: {
						source: { packId: row.packId, entryId: row.entryId },
						activityId: "dnd5eactivity000",
						targetIds: [targetA.id, targetB.id],
						overrideCosts: true,
					},
				},
				makeRuntime([updatedShooter, targetA, targetB], [15, 15, 4, 4], {
					isGm: true,
				}),
			);
			const overrideCard = dnd5e.ActivityCard.parse(
				gmOverride.events?.find((event) => event.kind === "rule")?.payload,
			);
			expect(overrideCard.ammoSpent).toBeUndefined();
		}
	});
});

describe("D&D 2024 (dnd5r) Oathbow verification", async () => {
	const rows = await loadSrdRows(dnd5r.SRD_PACK_ID);
	const catalog = dnd5r.createCatalog(rows);
	const rule = new Dnd5rRuleSystem(catalog);

	test("2024 Oathbow is a generic Longbow/Shortbow template without amm property or ammo cost", async () => {
		const oathbow = rows.find(
			(entry) => entry.type === "weapon" && entry.id === "dmgOathbow000000",
		);
		expect(oathbow).toBeDefined();
		const parsed = dnd5r.contentEntrySchemas.weapon.parse(oathbow!.data);
		expect(parsed.category).toBe("improvised");
		expect(parsed.properties ?? []).not.toContain("amm");
		expect(parsed.range).toBeUndefined();
		const attackActivity = parsed.activities?.find(
			(activity) => activity.type === "attack",
		);
		expect(attackActivity?.name).toBe("Attack Sworn Enemy");
		expect(
			attackActivity?.consumption?.some((cost) => cost.type === "ammo") ?? false,
		).toBe(false);

		// Executes cleanly without requiring ammo
		const sheet = dnd5r.CharacterSheet.parse({
			...dnd5r.createBlankSheet(),
			level: 5,
			armorId: null,
			shield: false,
			maxHpOverride: 40,
			armorClassOverride: 14,
			weaponIds: [`${dnd5r.SRD_PACK_ID}/${oathbow!.entryId}`],
		});
		const archer: RuntimeCharacter<dnd5r.CharacterSheet, dnd5r.SessionState> = {
			id: "archer",
			name: "Archer",
			kind: "pc",
			sheet,
			state: rule.initializeSessionState(sheet),
		};
		const foe: RuntimeCharacter<dnd5r.CharacterSheet, dnd5r.SessionState> = {
			id: "foe",
			name: "Foe",
			kind: "npc",
			sheet,
			state: rule.initializeSessionState(sheet),
		};
		const res = await rule.applyRuleAction(
			{
				action: "activity-use",
				characterId: archer.id,
				input: {
					source: { packId: oathbow!.packId, entryId: oathbow!.entryId },
					activityId: attackActivity!.id,
					targetIds: [foe.id],
				},
			},
			{
				isGm: true,
				requested: false,
				hidden: false,
				ruleState: null,
				now: 1_000_000,
				random: new ScriptedRandomSource([16, 4, 4, 4]),
				newId: () => "oath-1",
				listCharacterIds: async () => [archer.id, foe.id],
				findCharacter: async (id) =>
					id === archer.id ? archer : id === foe.id ? foe : null,
				recentCheckEvents: async () => [],
				automationLevel: "full",
			},
		);
		const card = dnd5r.ActivityCard.parse(
			res.events?.find((event) => event.kind === "rule")?.payload,
		);
		expect(card.ammoSpent).toBeUndefined();
		expect(card.attacks).toHaveLength(1);
	});
});
