import { describe, expect, test } from "bun:test";
import { ContentEntry, dnd5e, dnd5r } from "@cogm/shared";
import { readBundledContentPack } from "@/modules/content-packs";
import type { RandomSource } from "@/platform/ports";
import { Dnd5eRuleSystem } from "@/rules/dnd5e";
import { rollActivityFormula as roll5eFormula } from "@/rules/dnd5e/activities";
import { Dnd5rRuleSystem } from "@/rules/dnd5r";
import { rollActivityFormula as roll5rFormula } from "@/rules/dnd5r/activities";

function scriptedRandom(rolls: number[], fallback = 3): RandomSource {
	let index = 0;
	return {
		random: () => 0.5,
		randomInt: (lo, hi) => {
			const next = index < rolls.length ? rolls[index++]! : fallback;
			return Math.min(hi, Math.max(lo, next));
		},
	};
}

function fixedRandom(value: number): RandomSource {
	return {
		random: () => 0.5,
		randomInt: (lo, hi) => Math.min(hi, Math.max(lo, value)),
	};
}

async function loadSrd5r() {
	const pack = await readBundledContentPack(
		`./content/${dnd5r.SRD_PACK_ID}/`,
	);
	const rows = pack.entries.map(({ value }) => {
		const row = ContentEntry.parse(value);
		return { ...row, packId: dnd5r.SRD_PACK_ID, entryId: row.id };
	});
	const catalog = dnd5r.createCatalog(rows);
	return { rows, catalog, rule: new Dnd5rRuleSystem(catalog) };
}

async function loadSrd5e() {
	const pack = await readBundledContentPack(
		`./content/${dnd5e.SRD_PACK_ID}/`,
	);
	const rows = pack.entries.map(({ value }) => {
		const row = ContentEntry.parse(value);
		return { ...row, packId: dnd5e.SRD_PACK_ID, entryId: row.id };
	});
	const catalog = dnd5e.createCatalog(rows);
	const rule = new Dnd5eRuleSystem();
	rule.loadCatalog(rows);
	return { rows, catalog, rule };
}

function makeRuntime5r(
	actors: Array<{
		id: string;
		name: string;
		kind: "pc" | "npc";
		sheet: dnd5r.CharacterSheet;
		state: dnd5r.SessionState;
	}>,
	random: RandomSource,
) {
	let serial = 0;
	return {
		isGm: true,
		requested: false,
		hidden: false,
		ruleState: null,
		now: 10000,
		random,
		newId: () => `id-${++serial}`,
		listCharacterIds: async () => actors.map((a) => a.id),
		findCharacter: async (id: string) =>
			actors.find((a) => a.id === id) ?? null,
		recentCheckEvents: async () => [],
		automationLevel: "none" as const,
	};
}

function makeRuntime5e(
	actors: Array<{
		id: string;
		name: string;
		kind: "pc" | "npc";
		sheet: dnd5e.CharacterSheet;
		state: dnd5e.SessionState;
	}>,
	random: RandomSource,
) {
	let serial = 0;
	return {
		isGm: true,
		requested: false,
		hidden: false,
		ruleState: null,
		now: 10000,
		random,
		newId: () => `id-${++serial}`,
		listCharacterIds: async () => actors.map((a) => a.id),
		findCharacter: async (id: string) =>
			actors.find((a) => a.id === id) ?? null,
		recentCheckEvents: async () => [],
		automationLevel: "none" as const,
	};
}

describe("D&D activity formula engine (safe parser & limits)", () => {
	for (const [label, rollFormula] of [
		["dnd5r", roll5rFormula],
		["dnd5e", roll5eFormula],
	] as const) {
		test(`${label}: supports cs, [unit], arithmetic, functions, parenthesized dice, kh/kl, and bounded explode`, () => {
			expect(rollFormula("1d6cs>3", fixedRandom(4))).toEqual({
				dice: [4],
				total: 1,
			});
			expect(rollFormula("1d6cs>3", fixedRandom(3))).toEqual({
				dice: [3],
				total: 0,
			});
			expect(rollFormula("1d100cs<26", fixedRandom(25))).toEqual({
				dice: [25],
				total: 1,
			});
			expect(rollFormula("10 * 1d4[minutes]", fixedRandom(3))).toEqual({
				dice: [3],
				total: 30,
			});
			expect(rollFormula("2d4[days]", fixedRandom(2))).toEqual({
				dice: [2, 2],
				total: 4,
			});
			expect(rollFormula("2d6 + -3", fixedRandom(4))).toEqual({
				dice: [4, 4],
				total: 5,
			});
			expect(
				rollFormula("(2 * @item.level + 2)d4", fixedRandom(3), {
					"@item.level": 4,
				}),
			).toEqual({
				dice: Array(10).fill(3),
				total: 30,
			});
			expect(
				rollFormula("(floor(2 + @item.level / 2))d6", fixedRandom(4), {
					"@item.level": 3,
				}),
			).toEqual({
				dice: [4, 4, 4],
				total: 12,
			});
			expect(
				rollFormula("(@item.uses.value)d6", fixedRandom(4), {
					"@item.uses.value": 0,
				}),
			).toEqual({
				dice: [],
				total: 0,
			});
			expect(
				rollFormula("3d6kh", scriptedRandom([2, 6, 4])),
			).toEqual({
				dice: [2, 6, 4],
				total: 6,
			});
			expect(
				rollFormula("3d6kl2", scriptedRandom([2, 6, 4])),
			).toEqual({
				dice: [2, 6, 4],
				total: 6,
			});
			expect(
				rollFormula("1d8x@mod=8", scriptedRandom([8, 8, 8, 8]), { "@mod": 2 }),
			).toEqual({
				dice: [8, 8, 8],
				total: 24,
			});
			expect(
				rollFormula("1d8x@mod=8", scriptedRandom([8, 8]), { "@mod": -1 }),
			).toEqual({
				dice: [8],
				total: 8,
			});
			expect(
				rollFormula("1d2x=2", fixedRandom(2)),
			).toEqual({
				dice: Array(21).fill(2),
				total: 42,
			});
		});

		test(`${label}: rejects code injection, division by zero, excessive dice, and over-deep nesting`, () => {
			expect(() => rollFormula("process.exit(1)", fixedRandom(1))).toThrow();
			expect(() => rollFormula("1d6; 2", fixedRandom(1))).toThrow();
			expect(() => rollFormula("10 / 0", fixedRandom(1))).toThrow();
			expect(() => rollFormula("101d6", fixedRandom(1))).toThrow(
				"Too many dice in activity formula",
			);
			expect(() =>
				rollFormula("((((((((((((((((((1))))))))))))))))))", fixedRandom(1)),
			).toThrow();
			expect(() =>
				rollFormula("(@flags.dnd-players-handbook.mirrorImages)d6kh", fixedRandom(3)),
			).toThrow("Activity formula needs manual resolution");
		});
	}
});

describe("D&D 2024 (dnd5r) real SRD formulas, variables, and healing upcast", () => {
	test("evaluates previously failing 2024 SRD spell formulas and avoids double scaling", async () => {
		const { rows, catalog, rule } = await loadSrd5r();
		const spellByName = (name: string) => {
			const row = rows.find((r) => r.type === "spell" && r.name === name);
			if (!row) throw new Error(`Missing 2024 SRD spell: ${name}`);
			return row;
		};

		const castSpell = async (
			name: string,
			options: {
				slotLevel?: number;
				random?: RandomSource;
				activityName?: string;
				targetIds?: string[];
				abilities?: Partial<dnd5r.CharacterSheet["abilities"]>;
			} = {},
		) => {
			const row = spellByName(name);
			const key = `${row.packId}/${row.entryId}`;
			const sheet = dnd5r.CharacterSheet.parse({
				...dnd5r.createBlankSheet(),
				level: 17,
				abilities: {
					str: 10,
					dex: 10,
					con: 14,
					int: 18,
					wis: 18,
					cha: 18,
					...options.abilities,
				},
				spellcastingAbility: "int",
				maxHpOverride: 120,
				armorClassOverride: 15,
				spellSlotsOverride: [4, 3, 3, 3, 3, 2, 1, 1, 1],
				spellIds: [key],
			});
			const choices = dnd5r
				.sheetActivities(sheet, catalog)
				.filter((c) => c.row.entryId === row.entryId);
			const choice = options.activityName
				? choices.find((c) => c.activity.name === options.activityName)
				: choices[0];
			if (!choice) throw new Error(`Missing activity for ${name}`);
			const actor = {
				id: "caster",
				name: "Caster",
				kind: "pc" as const,
				sheet,
				state: rule.initializeSessionState(sheet),
			};
			const target = {
				id: "target",
				name: "Target",
				kind: "pc" as const,
				sheet,
				state: rule.initializeSessionState(sheet),
			};
			const result = await rule.applyRuleAction(
				{
					action: "activity-use",
					characterId: actor.id,
					input: {
						source: { entryId: row.entryId, packId: row.packId },
						activityId: choice.id,
						targetIds: options.targetIds ?? [target.id],
						...(options.slotLevel !== undefined
							? { slotLevel: options.slotLevel }
							: {}),
					},
				},
				makeRuntime5r([actor, target], options.random ?? fixedRandom(4)),
			);
			return dnd5r.ActivityCard.parse(
				result.events?.find((e) => e.kind === "rule")?.payload,
			);
		};

		// Blink: 1d6cs>3
		expect((await castSpell("Blink", { random: fixedRandom(5) })).rolls[0]).toEqual({
			type: "utility",
			dice: [5],
			total: 1,
		});
		expect((await castSpell("Blink", { random: fixedRandom(2) })).rolls[0]).toEqual({
			type: "utility",
			dice: [2],
			total: 0,
		});

		// Control Water: 1d100cs<26
		expect(
			(
				await castSpell("Control Water", {
					activityName: "Flood, Part, or Redirect",
					random: fixedRandom(20),
				})
			).rolls[0],
		).toEqual({ type: "utility", dice: [20], total: 1 });

		// Control Weather: 10 * 1d4[minutes]
		expect(
			(await castSpell("Control Weather", { random: fixedRandom(3) })).rolls[0],
		).toEqual({ type: "utility", dice: [3], total: 30 });

		// Create or Destroy Water: 10 * @item.level
		expect(
			(await castSpell("Create or Destroy Water", { slotLevel: 3 })).rolls[0],
		).toEqual({ type: "utility", dice: [], total: 30 });

		// Sending: 1d20cs>1
		expect((await castSpell("Sending", { random: fixedRandom(1) })).rolls[0]).toEqual({
			type: "utility",
			dice: [1],
			total: 0,
		});

		// Wish: 2d4[days]
		expect((await castSpell("Wish", { random: fixedRandom(3) })).rolls[0]).toEqual({
			type: "utility",
			dice: [3, 3],
			total: 6,
		});

		// Sorcerous Burst: 1d8x@mod=8 (INT 18 => @mod = 4)
		const burst = await castSpell("Sorcerous Burst", {
			random: scriptedRandom([15, 8, 8, 8, 8, 8, 8]),
		});
		expect(burst.rolls[0]?.dice).toEqual([8, 8, 8, 8, 8]);
		expect(burst.rolls[0]?.total).toBe(40);

		// Flame Strike: (@item.level)d6 fire + (@item.level)d6 radiant — NO double scaling at 6th level
		const flameStrike6 = await castSpell("Flame Strike", {
			slotLevel: 6,
			random: fixedRandom(3),
		});
		expect(flameStrike6.rolls[0]?.dice).toHaveLength(6);
		expect(flameStrike6.rolls[0]?.total).toBe(18);
		expect(flameStrike6.rolls[1]?.dice).toHaveLength(6);
		expect(flameStrike6.rolls[1]?.total).toBe(18);

		// Vitriolic Sphere: (2 * @item.level + 2)d4 — NO double scaling at 5th level (12d4, not 14d4)
		const vitriolic5 = await castSpell("Vitriolic Sphere", {
			slotLevel: 5,
			random: fixedRandom(2),
		});
		expect(vitriolic5.rolls[0]?.dice).toHaveLength(12);
		expect(vitriolic5.rolls[0]?.total).toBe(24);

		// Ice Storm: (@item.level - 2)d10 + 4d6 at 6th level => 4d10 + 4d6
		const iceStorm6 = await castSpell("Ice Storm", {
			slotLevel: 6,
			random: fixedRandom(4),
		});
		expect(iceStorm6.rolls[0]?.dice).toHaveLength(4);
		expect(iceStorm6.rolls[0]?.total).toBe(16);
		expect(iceStorm6.rolls[1]?.dice).toHaveLength(4);
		expect(iceStorm6.rolls[1]?.total).toBe(16);

		// Delayed Blast Fireball (Trigger Explosion) requires Create Bead first; Mirror Image cast initializes 3 duplicates
		await expect(
			castSpell("Delayed Blast Fireball", { activityName: "Trigger Explosion" }),
		).rejects.toThrow("Cast the spell first before using this activity");
		const mirrorCast = await castSpell("Mirror Image", {
			random: scriptedRandom([2, 5, 4]),
		});
		expect(mirrorCast.rolls[0]).toEqual({
			type: "utility",
			dice: [2, 5, 4],
			total: 5,
		});
	});

	test("resolves @item.uses.value and @scaling for 2024 SRD staves", async () => {
		const { rows, catalog, rule } = await loadSrd5r();
		const weaponByName = (name: string) => {
			const row = rows.find((r) => r.type === "weapon" && r.name === name);
			if (!row) throw new Error(`Missing 2024 SRD weapon: ${name}`);
			return row;
		};

		const staffPower = weaponByName("Staff of Power");
		const staffKey = `${staffPower.packId}/${staffPower.entryId}`;
		const sheet = dnd5r.CharacterSheet.parse({
			...dnd5r.createBlankSheet(),
			level: 17,
			maxHpOverride: 120,
			armorClassOverride: 15,
			weaponIds: [staffKey],
		});
		const retributive = dnd5r
			.sheetActivities(sheet, catalog)
			.find(
				(c) =>
					c.row.entryId === staffPower.entryId &&
					c.activity.name === "Retributive Strike",
			);
		expect(retributive).toBeDefined();
		const baseState = rule.initializeSessionState(sheet);
		const actor = {
			id: "mage",
			name: "Mage",
			kind: "pc" as const,
			sheet,
			state: { ...baseState, itemUses: { [staffKey]: 12 } },
		};
		const result = await rule.applyRuleAction(
			{
				action: "activity-use",
				characterId: actor.id,
				input: {
					source: { entryId: staffPower.entryId, packId: staffPower.packId },
					activityId: retributive!.id,
					targetIds: [actor.id],
				},
			},
			makeRuntime5r([actor], fixedRandom(3)),
		);
		const card = dnd5r.ActivityCard.parse(
			result.events?.find((e) => e.kind === "rule")?.payload,
		);
		expect(card.rolls[0]?.total).toBe(192); // 16 * 12

		// Staff of Striking: (@scaling)d6 with 1 charge consumed
		const striking = weaponByName("Staff of Striking");
		const strikingKey = `${striking.packId}/${striking.entryId}`;
		const sheet2 = dnd5r.CharacterSheet.parse({
			...dnd5r.createBlankSheet(),
			level: 17,
			maxHpOverride: 120,
			armorClassOverride: 15,
			weaponIds: [strikingKey],
		});
		const chargeDamage = dnd5r
			.sheetActivities(sheet2, catalog)
			.find(
				(c) =>
					c.row.entryId === striking.entryId &&
					c.activity.name === "Charge Damage",
			);
		expect(chargeDamage).toBeDefined();
		const actor2 = {
			id: "fighter",
			name: "Fighter",
			kind: "pc" as const,
			sheet: sheet2,
			state: rule.initializeSessionState(sheet2),
		};
		const result2 = await rule.applyRuleAction(
			{
				action: "activity-use",
				characterId: actor2.id,
				input: {
					source: { entryId: striking.entryId, packId: striking.packId },
					activityId: chargeDamage!.id,
					targetIds: [actor2.id],
				},
			},
			makeRuntime5r([actor2], fixedRandom(5)),
		);
		const card2 = dnd5r.ActivityCard.parse(
			result2.events?.find((e) => e.kind === "rule")?.payload,
		);
		expect(card2.rolls[0]?.dice).toEqual([5]);
		expect(card2.rolls[0]?.total).toBe(5);
	});

	test("upcasts 2024 SRD healing spells with 2024 rules", async () => {
		const { rows, catalog, rule } = await loadSrd5r();
		const castHeal = async (name: string, slotLevel: number, dieRoll: number) => {
			const row = rows.find((r) => r.type === "spell" && r.name === name);
			if (!row) throw new Error(`Missing 2024 SRD spell: ${name}`);
			const key = `${row.packId}/${row.entryId}`;
			const sheet = dnd5r.CharacterSheet.parse({
				...dnd5r.createBlankSheet(),
				level: 17,
				abilities: { str: 10, dex: 10, con: 14, int: 10, wis: 18, cha: 10 },
				spellcastingAbility: "wis",
				maxHpOverride: 120,
				armorClassOverride: 15,
				spellSlotsOverride: [4, 3, 3, 3, 3, 2, 1, 1, 1],
				spellIds: [key],
			});
			const choice = dnd5r
				.sheetActivities(sheet, catalog)
				.find((c) => c.row.entryId === row.entryId && c.activity.type === "heal");
			if (!choice) throw new Error(`Missing heal activity for ${name}`);
			const actor = {
				id: "cleric",
				name: "Cleric",
				kind: "pc" as const,
				sheet,
				state: rule.initializeSessionState(sheet),
			};
			const result = await rule.applyRuleAction(
				{
					action: "activity-use",
					characterId: actor.id,
					input: {
						source: { entryId: choice.row.entryId, packId: choice.row.packId },
						activityId: choice.id,
						targetIds: [actor.id],
						slotLevel,
					},
				},
				makeRuntime5r([actor], fixedRandom(dieRoll)),
			);
			return dnd5r.ActivityCard.parse(
				result.events?.find((e) => e.kind === "rule")?.payload,
			).rolls[0]!;
		};

		// Cure Wounds (2024): 2d8 + @mod (+4), +2d8 per slot above 1st
		expect(await castHeal("Cure Wounds", 1, 5)).toEqual({
			type: "hp",
			dice: [5, 5],
			total: 14,
		});
		expect(await castHeal("Cure Wounds", 3, 5)).toEqual({
			type: "hp",
			dice: [5, 5, 5, 5, 5, 5],
			total: 34,
		});

		// Healing Word (2024): 2d4 + @mod (+4), +2d4 per slot above 1st
		expect(await castHeal("Healing Word", 3, 3)).toEqual({
			type: "hp",
			dice: [3, 3, 3, 3, 3, 3],
			total: 22,
		});

		// False Life (2024): 2d4 + 4 tempHp, +5 per slot above 1st
		expect(await castHeal("False Life", 3, 2)).toEqual({
			type: "tempHp",
			dice: [2, 2],
			total: 18,
		});

		// Aid: 5 HP, +5 per slot above 2nd
		expect(await castHeal("Aid", 4, 1)).toEqual({
			type: "hp",
			dice: [],
			total: 15,
		});

		// Heal: 70 HP, +10 per slot above 6th
		expect(await castHeal("Heal", 8, 1)).toEqual({
			type: "hp",
			dice: [],
			total: 90,
		});

		// Mass Cure Wounds (2024): 5d8 + @mod (+4), +1d8 per slot above 5th
		expect(await castHeal("Mass Cure Wounds", 7, 4)).toEqual({
			type: "hp",
			dice: Array(7).fill(4),
			total: 32,
		});

		// Mass Healing Word (2024): 2d4 + @mod (+4), +1d4 per slot above 3rd
		expect(await castHeal("Mass Healing Word", 5, 2)).toEqual({
			type: "hp",
			dice: [2, 2, 2, 2],
			total: 12,
		});

		// Prayer of Healing (2024): 2d8, +1d8 per slot above 2nd
		expect(await castHeal("Prayer of Healing", 4, 5)).toEqual({
			type: "hp",
			dice: [5, 5, 5, 5],
			total: 20,
		});

		// Heroism: upcasting adds targets, not tempHp amount
		expect(await castHeal("Heroism", 3, 1)).toEqual({
			type: "tempHp",
			dice: [],
			total: 4,
		});
	});
});

describe("D&D 2014 (dnd5e) real SRD formulas, variables, and healing upcast", () => {
	test("evaluates Flame Blade, Spiritual Weapon, Web, and Staff of Power from 2014 SRD", async () => {
		const { rows, catalog, rule } = await loadSrd5e();
		const castSpell = async (name: string, slotLevel: number, dieRoll: number) => {
			const row = rows.find((r) => r.type === "spell" && r.name === name);
			if (!row) throw new Error(`Missing 2014 SRD spell: ${name}`);
			const key = dnd5e.selectionId("spellIds", row);
			const sheet = dnd5e.CharacterSheet.parse({
				...dnd5e.createBlankSheet(),
				level: 17,
				abilities: { str: 10, dex: 10, con: 14, int: 10, wis: 18, cha: 10 },
				spellcastingAbility: "wis",
				maxHpOverride: 120,
				armorClassOverride: 15,
				spellSlotsOverride: [4, 3, 3, 3, 3, 2, 1, 1, 1],
				spellIds: [key],
			});
			const choices = dnd5e
				.sheetActivities(sheet, catalog)
				.filter((c) => c.row.entryId === row.entryId);
			const choice =
				name === "Web"
					? choices.find((c) => c.activity.type === "utility")
					: choices[0];
			if (!choice) throw new Error(`Missing activity for ${name}`);
			const actor = {
				id: "caster",
				name: "Caster",
				kind: "pc" as const,
				sheet,
				state: rule.initializeSessionState(sheet),
			};
			const target = {
				id: "target",
				name: "Target",
				kind: "pc" as const,
				sheet,
				state: rule.initializeSessionState(sheet),
			};
			const result = await rule.applyRuleAction(
				{
					action: "activity-use",
					characterId: actor.id,
					input: {
						source: { entryId: choice.row.entryId, packId: choice.row.packId },
						activityId: choice.id,
						targetIds: [target.id],
						slotLevel,
					},
				},
				makeRuntime5e([actor, target], scriptedRandom([15, dieRoll, dieRoll, dieRoll, dieRoll], dieRoll)),
			);
			return dnd5e.ActivityCard.parse(
				result.events?.find((e) => e.kind === "rule")?.payload,
			);
		};

		// Flame Blade: (floor(2 + @item.level / 2))d6 => 3d6 at 2nd/3rd, 4d6 at 4th
		expect((await castSpell("Flame Blade", 2, 4)).rolls[0]?.dice).toHaveLength(3);
		expect((await castSpell("Flame Blade", 3, 4)).rolls[0]?.dice).toHaveLength(3);
		expect((await castSpell("Flame Blade", 4, 4)).rolls[0]?.dice).toHaveLength(4);

		// Spiritual Weapon: (floor(@item.level / 2))d8 + @mod => 1d8+4 at 2nd, 2d8+4 at 4th
		const sw2 = await castSpell("Spiritual Weapon", 2, 5);
		expect(sw2.rolls[0]?.dice).toEqual([5]);
		expect(sw2.rolls[0]?.total).toBe(9);
		const sw4 = await castSpell("Spiritual Weapon", 4, 5);
		expect(sw4.rolls[0]?.dice).toEqual([5, 5]);
		expect(sw4.rolls[0]?.total).toBe(14);

		// Web: 2d4[fire]
		const web = await castSpell("Web", 2, 3);
		expect(web.rolls[0]).toEqual({ type: "utility", dice: [4, 3], total: 7 });

		// Staff of Power (2014): 16 * @item.uses.value
		const staffPower = rows.find(
			(r) => r.type === "weapon" && r.name === "Staff of Power",
		);
		expect(staffPower).toBeDefined();
		const staffSheet = dnd5e.CharacterSheet.parse({
			...dnd5e.createBlankSheet(),
			level: 17,
			maxHpOverride: 120,
			armorClassOverride: 15,
			inventory: [{ name: "Staff of Power", quantity: 1 }],
		});
		const retributive = dnd5e
			.sheetActivities(staffSheet, catalog)
			.find(
				(c) =>
					c.row.entryId === staffPower!.entryId &&
					c.activity.name === "Retributive Strike",
			);
		expect(retributive).toBeDefined();
		const staffActor = {
			id: "mage",
			name: "Mage",
			kind: "pc" as const,
			sheet: staffSheet,
			state: {
				...rule.initializeSessionState(staffSheet),
				itemUses: { [`${staffPower!.packId}/${staffPower!.entryId}`]: 15 },
			},
		};
		const staffResult = await rule.applyRuleAction(
			{
				action: "activity-use",
				characterId: staffActor.id,
				input: {
					source: {
						entryId: retributive!.row.entryId,
						packId: retributive!.row.packId,
					},
					activityId: retributive!.id,
					targetIds: [staffActor.id],
				},
			},
			makeRuntime5e([staffActor], fixedRandom(3)),
		);
		const staffCard = dnd5e.ActivityCard.parse(
			staffResult.events?.find((e) => e.kind === "rule")?.payload,
		);
		expect(staffCard.rolls[0]?.total).toBe(240); // 16 * 15
	});

	test("upcasts 2014 SRD healing spells with 2014 rules", async () => {
		const { rows, catalog, rule } = await loadSrd5e();
		const castHeal = async (name: string, slotLevel: number, dieRoll: number) => {
			const row = rows.find((r) => r.type === "spell" && r.name === name);
			if (!row) throw new Error(`Missing 2014 SRD spell: ${name}`);
			const key = dnd5e.selectionId("spellIds", row);
			const sheet = dnd5e.CharacterSheet.parse({
				...dnd5e.createBlankSheet(),
				level: 17,
				abilities: { str: 10, dex: 10, con: 14, int: 10, wis: 18, cha: 10 },
				spellcastingAbility: "wis",
				maxHpOverride: 120,
				armorClassOverride: 15,
				spellSlotsOverride: [4, 3, 3, 3, 3, 2, 1, 1, 1],
				spellIds: [key],
			});
			const choice = dnd5e
				.sheetActivities(sheet, catalog)
				.find((c) => c.row.entryId === row.entryId && c.activity.type === "heal");
			if (!choice) throw new Error(`Missing heal activity for ${name}`);
			const actor = {
				id: "cleric",
				name: "Cleric",
				kind: "pc" as const,
				sheet,
				state: rule.initializeSessionState(sheet),
			};
			const result = await rule.applyRuleAction(
				{
					action: "activity-use",
					characterId: actor.id,
					input: {
						source: { entryId: choice.row.entryId, packId: choice.row.packId },
						activityId: choice.id,
						targetIds: [actor.id],
						slotLevel,
					},
				},
				makeRuntime5e([actor], fixedRandom(dieRoll)),
			);
			return dnd5e.ActivityCard.parse(
				result.events?.find((e) => e.kind === "rule")?.payload,
			).rolls[0]!;
		};

		// Cure Wounds (2014): 1d8 + @mod (+4), +1d8 per slot above 1st
		expect(await castHeal("Cure Wounds", 1, 5)).toEqual({
			type: "hp",
			dice: [5],
			total: 9,
		});
		expect(await castHeal("Cure Wounds", 3, 5)).toEqual({
			type: "hp",
			dice: [5, 5, 5],
			total: 19,
		});

		// Healing Word (2014): 1d4 + @mod (+4), +1d4 per slot above 1st
		expect(await castHeal("Healing Word", 3, 3)).toEqual({
			type: "hp",
			dice: [3, 3, 3],
			total: 13,
		});

		// False Life (2014): 1d4 + 4 tempHp, +5 per slot above 1st
		expect(await castHeal("False Life", 3, 2)).toEqual({
			type: "tempHp",
			dice: [2],
			total: 16,
		});

		// Aid: 5 HP, +5 per slot above 2nd
		expect(await castHeal("Aid", 4, 1)).toEqual({
			type: "hp",
			dice: [],
			total: 15,
		});

		// Heal: 70 HP, +10 per slot above 6th
		expect(await castHeal("Heal", 8, 1)).toEqual({
			type: "hp",
			dice: [],
			total: 90,
		});

		// Mass Cure Wounds (2014): 3d8 + @mod (+4), +1d8 per slot above 5th
		expect(await castHeal("Mass Cure Wounds", 7, 4)).toEqual({
			type: "hp",
			dice: [4, 4, 4, 4, 4],
			total: 24,
		});

		// Mass Healing Word (2014): 1d4 + @mod (+4), +1d4 per slot above 3rd
		expect(await castHeal("Mass Healing Word", 5, 2)).toEqual({
			type: "hp",
			dice: [2, 2, 2],
			total: 10,
		});

		// Prayer of Healing (2014): 2d8 + @mod (+4), +1d8 per slot above 2nd
		expect(await castHeal("Prayer of Healing", 4, 5)).toEqual({
			type: "hp",
			dice: [5, 5, 5, 5],
			total: 24,
		});

		// Heroism: no healing amount scaling
		expect(await castHeal("Heroism", 3, 1)).toEqual({
			type: "tempHp",
			dice: [],
			total: 4,
		});
	});
});
