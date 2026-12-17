import { describe, expect, test } from "bun:test";
import { ContentEntry, dnd5e, dnd5r } from "@cogm/shared";
import { readBundledContentPack } from "@/modules/content-packs";
import type { RandomSource } from "@/platform/ports";
import { Dnd5eRuleSystem } from "@/rules/dnd5e";
import { Dnd5rRuleSystem } from "@/rules/dnd5r";

const fixedRandom: RandomSource = {
	random: () => 0.5,
	randomInt: (lo, hi) => Math.round((lo + hi) / 2),
};

async function load5r() {
	const pack = await readBundledContentPack(`./content/${dnd5r.SRD_PACK_ID}/`);
	const rows = pack.entries.map(({ value }) => {
		const row = ContentEntry.parse(value);
		return { ...row, packId: dnd5r.SRD_PACK_ID, entryId: row.id };
	});
	const catalog = dnd5r.createCatalog(rows);
	const rule = new Dnd5rRuleSystem(catalog);
	return { rows, catalog, rule };
}

async function load5e() {
	const pack = await readBundledContentPack(`./content/${dnd5e.SRD_PACK_ID}/`);
	const rows = pack.entries.map(({ value }) => {
		const row = ContentEntry.parse(value);
		return { ...row, packId: dnd5e.SRD_PACK_ID, entryId: row.id };
	});
	const catalog = dnd5e.createCatalog(rows);
	const rule = new Dnd5eRuleSystem();
	rule.loadCatalog(rows);
	return { rows, catalog, rule };
}

describe("D&D 2024 (dnd5r) summon and GM-adjudication casting flow", () => {
	test("Animate Dead & Animate Objects verify catalog candidates, counts, range, slots, concentration, and permissions", async () => {
		const { rows, catalog, rule } = await load5r();
		const animateDead = rows.find((r) => r.type === "spell" && r.name === "Animate Dead")!;
		const animateObjects = rows.find((r) => r.type === "spell" && r.name === "Animate Objects")!;
		const sheet = dnd5r.CharacterSheet.parse({
			...dnd5r.createBlankSheet(),
			level: 17,
			abilities: { str: 10, dex: 10, con: 14, int: 18, wis: 10, cha: 10 },
			spellcastingAbility: "int",
			maxHpOverride: 100,
			armorClassOverride: 14,
			spellSlotsOverride: [4, 3, 3, 3, 3, 2, 1, 1, 1],
			spellIds: [
				`${animateDead.packId}/${animateDead.entryId}`,
				`${animateObjects.packId}/${animateObjects.entryId}`,
			],
		});
		const actor = {
			id: "wizard",
			name: "Wizard",
			kind: "pc" as const,
			sheet,
			state: rule.initializeSessionState(sheet),
		};
		let serial = 0;
		const makeRuntime = (isGm = false) => ({
			isGm,
			requested: false,
			hidden: false,
			ruleState: null,
			now: 10_000,
			random: fixedRandom,
			newId: () => `id-${++serial}`,
			listCharacterIds: async () => [actor.id],
			findCharacter: async (id: string) => (id === actor.id ? actor : null),
			recentCheckEvents: async () => [],
			automationLevel: "full" as const,
		});

		const deadChoice = dnd5r
			.sheetActivities(sheet, catalog)
			.find((c) => c.row.entryId === animateDead.entryId)!;
		expect(deadChoice.activity.type).toBe("summon");

		// Non-GM cannot override costs
		await expect(
			rule.applyRuleAction(
				{
					action: "activity-use",
					characterId: actor.id,
					input: {
						source: { packId: animateDead.packId, entryId: animateDead.entryId },
						activityId: deadChoice.id,
						targetIds: [],
						overrideCosts: true,
					},
				},
				makeRuntime(false),
			),
		).rejects.toThrow("Only the GM may override activity costs");

		// Out of range (Animate Dead is 10 ft)
		await expect(
			rule.applyRuleAction(
				{
					action: "activity-use",
					characterId: actor.id,
					input: {
						source: { packId: animateDead.packId, entryId: animateDead.entryId },
						activityId: deadChoice.id,
						targetIds: [],
						distanceFeet: 15,
					},
				},
				makeRuntime(false),
			),
		).rejects.toThrow("Target is out of activity range");

		// Valid cast consumes 3rd-level slot and verifies Skeleton & Zombie in catalog
		const deadResult = await rule.applyRuleAction(
			{
				action: "activity-use",
				characterId: actor.id,
				input: {
					source: { packId: animateDead.packId, entryId: animateDead.entryId },
					activityId: deadChoice.id,
					targetIds: [],
					distanceFeet: 10,
				},
			},
			makeRuntime(false),
		);
		const deadEvent = deadResult.events?.find(
			(e): e is Extract<typeof e, { kind: "rule" }> =>
				e.kind === "rule" && e.ruleKind === "activity-used",
		);
		const deadCard = dnd5r.ActivityCard.parse(deadEvent?.payload);
		expect(deadCard.type).toBe("summon");
		expect(deadCard.slotLevel).toBe(3);
		expect(deadCard.manualResolution).toEqual({
			kind: "summon",
			requiresGmPlacement: true,
		});
		expect(deadCard.rolls).toEqual([]);
		expect(deadCard.attacks).toEqual([]);
		expect(deadCard.summons).toHaveLength(2);
		expect(deadCard.summons?.every((s) => s.availableInCatalog && s.count === 1)).toBe(true);
		actor.state = deadResult.mutations?.[0]?.state ?? actor.state;
		expect(actor.state.spellSlots[2]).toBe(2);

		// Animate Objects evaluates @attributes.spell.mod (+4 => 1/2/4/4/4) and starts concentration
		const objChoice = dnd5r
			.sheetActivities(sheet, catalog)
			.find((c) => c.row.entryId === animateObjects.entryId)!;
		const objResult = await rule.applyRuleAction(
			{
				action: "activity-use",
				characterId: actor.id,
				input: {
					source: { packId: animateObjects.packId, entryId: animateObjects.entryId },
					activityId: objChoice.id,
					targetIds: [],
				},
			},
			makeRuntime(false),
		);
		const objEvent = objResult.events?.find(
			(e): e is Extract<typeof e, { kind: "rule" }> =>
				e.kind === "rule" && e.ruleKind === "activity-used",
		);
		const objCard = dnd5r.ActivityCard.parse(objEvent?.payload);
		expect(objCard.manualResolution).toEqual({
			kind: "summon",
			requiresGmPlacement: true,
		});
		expect(objCard.summons?.map((s) => s.count)).toEqual([1, 2, 4, 4, 4]);
		expect(objCard.summons?.some((s) => !s.availableInCatalog)).toBe(true);
		actor.state = objResult.mutations?.[0]?.state ?? actor.state;
		expect(actor.state.concentration?.source.entryId).toBe(animateObjects.entryId);

		// Recasting while concentrating requires replaceConcentration
		await expect(
			rule.applyRuleAction(
				{
					action: "activity-use",
					characterId: actor.id,
					input: {
						source: { packId: animateObjects.packId, entryId: animateObjects.entryId },
						activityId: objChoice.id,
						targetIds: [],
					},
				},
				makeRuntime(false),
			),
		).rejects.toThrow("Confirm replacing the existing concentration");
	});

	test("empty built-in SRD spells synthesize GM-adjudication cast card, while non-SRD custom empty spells do not", async () => {
		const { rows, catalog, rule } = await load5r();
		const maze = rows.find((r) => r.type === "spell" && r.name === "Maze")!;
		const revivify = rows.find((r) => r.type === "spell" && r.name === "Revivify")!;
		const customEmptyRow: dnd5r.CatalogRow = {
			...maze,
			packId: "custom-homebrew",
			entryId: "custom-empty-spell",
			name: "Custom Empty",
		};
		expect(dnd5r.entryActivities(customEmptyRow)).toEqual([]);

		const sheet = dnd5r.CharacterSheet.parse({
			...dnd5r.createBlankSheet(),
			level: 17,
			spellcastingAbility: "int",
			maxHpOverride: 100,
			armorClassOverride: 14,
			spellSlotsOverride: [4, 3, 3, 3, 3, 2, 1, 1, 1],
			spellIds: [
				`${maze.packId}/${maze.entryId}`,
				`${revivify.packId}/${revivify.entryId}`,
			],
		});
		const actor = {
			id: "wizard",
			name: "Wizard",
			kind: "pc" as const,
			sheet,
			state: rule.initializeSessionState(sheet),
		};
		let serial = 0;
		const rt = {
			isGm: false,
			requested: false,
			hidden: false,
			ruleState: null,
			now: 10_000,
			random: fixedRandom,
			newId: () => `id-${++serial}`,
			listCharacterIds: async () => [actor.id],
			findCharacter: async (id: string) => (id === actor.id ? actor : null),
			recentCheckEvents: async () => [],
			automationLevel: "full" as const,
		};

		const mazeChoice = dnd5r
			.sheetActivities(sheet, catalog)
			.find((c) => c.row.entryId === maze.entryId)!;
		expect(mazeChoice.id).toBe("srd-gm-adjudicate");

		// Maze range (60 ft) enforced
		await expect(
			rule.applyRuleAction(
				{
					action: "activity-use",
					characterId: actor.id,
					input: {
						source: { packId: maze.packId, entryId: maze.entryId },
						activityId: mazeChoice.id,
						targetIds: [],
						distanceFeet: 70,
					},
				},
				rt,
			),
		).rejects.toThrow("Target is out of activity range");

		const mazeRes = await rule.applyRuleAction(
			{
				action: "activity-use",
				characterId: actor.id,
				input: {
					source: { packId: maze.packId, entryId: maze.entryId },
					activityId: mazeChoice.id,
					targetIds: [],
					distanceFeet: 60,
				},
			},
			rt,
		);
		const mazeEvent = mazeRes.events?.find(
			(e): e is Extract<typeof e, { kind: "rule" }> =>
				e.kind === "rule" && e.ruleKind === "activity-used",
		);
		const mazeCard = dnd5r.ActivityCard.parse(mazeEvent?.payload);
		expect(mazeCard.manualResolution).toEqual({ kind: "gm-adjudication" });
		expect(mazeCard.slotLevel).toBe(8);
		expect(mazeCard.rolls).toEqual([]);
		actor.state = mazeRes.mutations?.[0]?.state ?? actor.state;
		expect(actor.state.spellSlots[7]).toBe(0);
		expect(actor.state.concentration?.source.entryId).toBe(maze.entryId);

		// Revivify touch range (5 ft) enforced
		const revChoice = dnd5r
			.sheetActivities(sheet, catalog)
			.find((c) => c.row.entryId === revivify.entryId)!;
		await expect(
			rule.applyRuleAction(
				{
					action: "activity-use",
					characterId: actor.id,
					input: {
						source: { packId: revivify.packId, entryId: revivify.entryId },
						activityId: revChoice.id,
						targetIds: [],
						distanceFeet: 10,
					},
				},
				rt,
			),
		).rejects.toThrow("Target is out of activity range");
	});
});

describe("D&D 2014 (dnd5e) summon and GM-adjudication casting flow", () => {
	test("Create Undead filters candidates by slot level and verifies catalog entries; Dancing Lights enforces concentration and range", async () => {
		const { rows, catalog, rule } = await load5e();
		const createUndead = rows.find((r) => r.type === "spell" && r.name === "Create Undead")!;
		const dancingLights = rows.find((r) => r.type === "spell" && r.name === "Dancing Lights")!;
		const sheet = dnd5e.CharacterSheet.parse({
			...dnd5e.createBlankSheet(),
			level: 17,
			spellcastingAbility: "int",
			maxHpOverride: 100,
			armorClassOverride: 14,
			spellSlotsOverride: [4, 3, 3, 3, 3, 2, 1, 1, 1],
			spellIds: [
				dnd5e.selectionId("spellIds", createUndead),
				dnd5e.selectionId("spellIds", dancingLights),
			],
		});
		const actor = {
			id: "necromancer",
			name: "Necromancer",
			kind: "pc" as const,
			sheet,
			state: rule.initializeSessionState(sheet),
		};
		let serial = 0;
		const rt = {
			isGm: false,
			requested: false,
			hidden: false,
			ruleState: null,
			now: 10_000,
			random: fixedRandom,
			newId: () => `id-${++serial}`,
			listCharacterIds: async () => [actor.id],
			findCharacter: async (id: string) => (id === actor.id ? actor : null),
			recentCheckEvents: async () => [],
			automationLevel: "full" as const,
		};

		const undeadChoice = dnd5e
			.sheetActivities(sheet, catalog)
			.find((c) => c.row.entryId === createUndead.entryId)!;
		expect(undeadChoice.activity.type).toBe("summon");

		// 6th-level slot: only Ghoul x 3 (Ghast/Wight/Mummy counts <= 0 are excluded)
		const cast6 = await rule.applyRuleAction(
			{
				action: "activity-use",
				characterId: actor.id,
				input: {
					source: { packId: undeadChoice.row.packId, entryId: undeadChoice.row.entryId },
					activityId: undeadChoice.id,
					targetIds: [],
					slotLevel: 6,
				},
			},
			rt,
		);
		const ev6 = cast6.events?.find(
			(e): e is Extract<typeof e, { kind: "rule" }> =>
				e.kind === "rule" && e.ruleKind === "activity-used",
		);
		const card6 = dnd5e.ActivityCard.parse(ev6?.payload);
		expect(card6.manualResolution).toEqual({
			kind: "summon",
			requiresGmPlacement: true,
		});
		expect(card6.summons).toHaveLength(1);
		expect(card6.summons?.[0]?.count).toBe(3);
		expect(card6.summons?.[0]?.availableInCatalog).toBe(true);
		actor.state = cast6.mutations?.[0]?.state ?? actor.state;
		expect(actor.state.spellSlots[5]).toBe(1);

		// 8th-level upcast: unlocks Ghast (2), Wight (2), Mummy (1), plus Ghoul (5)
		const cast8 = await rule.applyRuleAction(
			{
				action: "activity-use",
				characterId: actor.id,
				input: {
					source: { packId: undeadChoice.row.packId, entryId: undeadChoice.row.entryId },
					activityId: undeadChoice.id,
					targetIds: [],
					slotLevel: 8,
				},
			},
			rt,
		);
		const ev8 = cast8.events?.find(
			(e): e is Extract<typeof e, { kind: "rule" }> =>
				e.kind === "rule" && e.ruleKind === "activity-used",
		);
		const card8 = dnd5e.ActivityCard.parse(ev8?.payload);
		expect(card8.summons?.map((s) => s.count).sort((a, b) => a - b)).toEqual([1, 2, 2, 5]);
		actor.state = cast8.mutations?.[0]?.state ?? actor.state;
		expect(actor.state.spellSlots[7]).toBe(0);

		// Dancing Lights: cantrip, starts concentration, enforces 120 ft range
		const lightsChoice = dnd5e
			.sheetActivities(sheet, catalog)
			.find((c) => c.row.entryId === dancingLights.entryId)!;
		await expect(
			rule.applyRuleAction(
				{
					action: "activity-use",
					characterId: actor.id,
					input: {
						source: { packId: lightsChoice.row.packId, entryId: lightsChoice.row.entryId },
						activityId: lightsChoice.id,
						targetIds: [],
						distanceFeet: 125,
					},
				},
				rt,
			),
		).rejects.toThrow("Target is out of activity range");

		const lightsRes = await rule.applyRuleAction(
			{
				action: "activity-use",
				characterId: actor.id,
				input: {
					source: { packId: lightsChoice.row.packId, entryId: lightsChoice.row.entryId },
					activityId: lightsChoice.id,
					targetIds: [],
					distanceFeet: 120,
				},
			},
			rt,
		);
		actor.state = lightsRes.mutations?.[0]?.state ?? actor.state;
		expect(actor.state.concentration?.source.entryId).toBe(dancingLights.entryId);
	});

	test("empty built-in 2014 SRD spells (Hunter's Mark, Spare the Dying) get GM-adjudication cast card, non-SRD empty spells do not", async () => {
		const { rows, catalog, rule } = await load5e();
		const huntersMark = rows.find((r) => r.type === "spell" && r.name === "Hunter's Mark")!;
		const spareTheDying = rows.find((r) => r.type === "spell" && r.name === "Spare the Dying")!;

		// Non-SRD empty spell must NOT synthesize fallback
		const customRef = { packId: "custom-homebrew", entryId: "custom-empty-5e" };
		const customCatalog = dnd5e.createCatalog([
			{
				...huntersMark,
				packId: customRef.packId,
				entryId: customRef.entryId,
				name: "Custom Empty 5e",
			},
		]);
		const customSheet: dnd5e.CharacterSheet = {
			...dnd5e.createBlankSheet(),
			spellIds: [`${customRef.packId}/${customRef.entryId}`],
		};
		expect(dnd5e.sheetActivities(customSheet, customCatalog)).toEqual([]);

		const sheet = dnd5e.CharacterSheet.parse({
			...dnd5e.createBlankSheet(),
			level: 5,
			spellcastingAbility: "wis",
			maxHpOverride: 50,
			armorClassOverride: 14,
			spellSlotsOverride: [4, 2, 0, 0, 0, 0, 0, 0, 0],
			spellIds: [
				dnd5e.selectionId("spellIds", huntersMark),
				dnd5e.selectionId("spellIds", spareTheDying),
			],
		});
		const actor = {
			id: "ranger",
			name: "Ranger",
			kind: "pc" as const,
			sheet,
			state: rule.initializeSessionState(sheet),
		};
		let serial = 0;
		const rt = {
			isGm: false,
			requested: false,
			hidden: false,
			ruleState: null,
			now: 10_000,
			random: fixedRandom,
			newId: () => `id-${++serial}`,
			listCharacterIds: async () => [actor.id],
			findCharacter: async (id: string) => (id === actor.id ? actor : null),
			recentCheckEvents: async () => [],
			automationLevel: "full" as const,
		};

		// Hunter's Mark: consumes 1st-level slot, starts concentration, enforces 90 ft range
		const markChoice = dnd5e
			.sheetActivities(sheet, catalog)
			.find((c) => c.row.entryId === huntersMark.entryId)!;
		expect(markChoice.id).toBe("srd-gm-adjudicate");
		const markRes = await rule.applyRuleAction(
			{
				action: "activity-use",
				characterId: actor.id,
				input: {
					source: { packId: markChoice.row.packId, entryId: markChoice.row.entryId },
					activityId: markChoice.id,
					targetIds: [],
					distanceFeet: 90,
				},
			},
			rt,
		);
		const markEvent = markRes.events?.find(
			(e): e is Extract<typeof e, { kind: "rule" }> =>
				e.kind === "rule" && e.ruleKind === "activity-used",
		);
		const markCard = dnd5e.ActivityCard.parse(markEvent?.payload);
		expect(markCard.manualResolution).toEqual({ kind: "gm-adjudication" });
		expect(markCard.slotLevel).toBe(1);
		expect(markCard.rolls).toEqual([]);
		actor.state = markRes.mutations?.[0]?.state ?? actor.state;
		expect(actor.state.spellSlots[0]).toBe(3);
		expect(actor.state.concentration?.source.entryId).toBe(huntersMark.entryId);

		// Spare the Dying: cantrip (no slot), touch range (5 ft) enforced
		const spareChoice = dnd5e
			.sheetActivities(sheet, catalog)
			.find((c) => c.row.entryId === spareTheDying.entryId)!;
		await expect(
			rule.applyRuleAction(
				{
					action: "activity-use",
					characterId: actor.id,
					input: {
						source: { packId: spareChoice.row.packId, entryId: spareChoice.row.entryId },
						activityId: spareChoice.id,
						targetIds: [],
						distanceFeet: 10,
					},
				},
				rt,
			),
		).rejects.toThrow("Target is out of activity range");

		const spareRes = await rule.applyRuleAction(
			{
				action: "activity-use",
				characterId: actor.id,
				input: {
					source: { packId: spareChoice.row.packId, entryId: spareChoice.row.entryId },
					activityId: spareChoice.id,
					targetIds: [],
					distanceFeet: 5,
				},
			},
			rt,
		);
		const spareEvent = spareRes.events?.find(
			(e): e is Extract<typeof e, { kind: "rule" }> =>
				e.kind === "rule" && e.ruleKind === "activity-used",
		);
		const spareCard = dnd5e.ActivityCard.parse(spareEvent?.payload);
		expect(spareCard.manualResolution).toEqual({ kind: "gm-adjudication" });
		expect(spareCard.slotLevel).toBeUndefined();
		expect(actor.state.spellSlots[0]).toBe(3);
	});
});
