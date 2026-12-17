import { describe, expect, test } from "bun:test";
import { ContentEntry, dnd5r } from "@cogm/shared";
import { readBundledContentPack } from "@/modules/content-packs";
import type { RandomSource } from "@/platform/ports";
import { Dnd5rRuleSystem } from "@/rules/dnd5r";

function fixedRandom(value: number): RandomSource {
	return {
		random: () => 0.5,
		randomInt: (lo, hi) => Math.min(hi, Math.max(lo, value)),
	};
}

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

async function setupSpellHarness(spellName: string) {
	const pack = await readBundledContentPack(`./content/${dnd5r.SRD_PACK_ID}/`);
	const rows = pack.entries.map(({ value }) => {
		const row = ContentEntry.parse(value);
		return { ...row, packId: dnd5r.SRD_PACK_ID, entryId: row.id };
	});
	const catalog = dnd5r.createCatalog(rows);
	const rule = new Dnd5rRuleSystem(catalog);
	const row = rows.find((r) => r.type === "spell" && r.name === spellName);
	if (!row) throw new Error(`Missing 2024 SRD spell: ${spellName}`);
	const key = `${row.packId}/${row.entryId}`;
	const sheet = dnd5r.CharacterSheet.parse({
		...dnd5r.createBlankSheet(),
		level: 17,
		abilities: { str: 10, dex: 12, con: 14, int: 18, wis: 18, cha: 18 },
		spellcastingAbility: "int",
		maxHpOverride: 120,
		armorClassOverride: 15,
		spellSlotsOverride: [4, 4, 4, 4, 4, 20, 4, 4, 4],
		spellIds: [key],
	});
	const choices = dnd5r
		.sheetActivities(sheet, catalog)
		.filter((c) => c.row.entryId === row.entryId);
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

	let serial = 0;
	const run = async (
		activityId: string,
		options: {
			slotLevel?: number;
			random?: RandomSource;
			targetIds?: string[];
			replaceConcentration?: boolean;
		} = {},
	) => {
		const rt = {
			isGm: true,
			requested: false,
			hidden: false,
			ruleState: null,
			now: 10000,
			random: options.random ?? fixedRandom(4),
			newId: () => `id-${++serial}`,
			listCharacterIds: async () => [actor.id, target.id],
			findCharacter: async (id: string) =>
				id === actor.id ? actor : id === target.id ? target : null,
			recentCheckEvents: async () => [],
			automationLevel: "none" as const,
		};
		const result = await rule.applyRuleAction(
			{
				action: "activity-use",
				characterId: actor.id,
				input: {
					source: { entryId: row.entryId, packId: row.packId },
					activityId,
					targetIds: options.targetIds ?? [target.id],
					...(options.slotLevel !== undefined
						? { slotLevel: options.slotLevel }
						: {}),
					...(options.replaceConcentration
						? { replaceConcentration: true }
						: {}),
				},
			},
			rt,
		);
		for (const mutation of result.mutations ?? []) {
			if (mutation.characterId === actor.id) actor.state = mutation.state;
			if (mutation.characterId === target.id) target.state = mutation.state;
		}
		const ruleEvent = result.events?.find(
			(e): e is Extract<typeof e, { kind: "rule" }> =>
				e.kind === "rule" && e.ruleKind === "activity-used",
		);
		const card = dnd5r.ActivityCard.parse(ruleEvent?.payload);
		return { result, card };
	};

	const endConcentration = async () => {
		const rt = {
			isGm: true,
			requested: false,
			hidden: false,
			ruleState: null,
			now: 10000,
			random: fixedRandom(4),
			newId: () => `id-${++serial}`,
			listCharacterIds: async () => [actor.id, target.id],
			findCharacter: async (id: string) =>
				id === actor.id ? actor : id === target.id ? target : null,
			recentCheckEvents: async () => [],
			automationLevel: "none" as const,
		};
		const result = await rule.applyRuleAction(
			{ action: "concentration-end", characterId: actor.id },
			rt,
		);
		for (const mutation of result.mutations ?? []) {
			if (mutation.characterId === actor.id) actor.state = mutation.state;
		}
		return result;
	};

	return { row, key, choices, actor, target, run, endConcentration };
}

describe("D&D 2024 (dnd5r) 6-spell authoritative lifecycle preconditions and settlement", () => {
	test("Instant Summons: rejects Recall before Inscribe, accumulates up to 20, consumes to 0, then rejects", async () => {
		const { key, actor, run } = await setupSpellHarness("Instant Summons");
		const { setupActivityId, consumeActivityId, maxUses } =
			dnd5r.DND5R_LIFECYCLE_SPELLS.instantSummons;

		// Uncast precondition rejects Recall Object
		await expect(run(consumeActivityId)).rejects.toThrow(
			"Cast the spell first before using this activity",
		);

		// Cast Inscribe Mark twice => 2 marks
		await run(setupActivityId);
		expect(actor.state.itemUses?.[key]).toBe(1);
		await run(setupActivityId);
		expect(actor.state.itemUses?.[key]).toBe(2);

		// Recall twice => 2 -> 1 -> 0
		await run(consumeActivityId);
		expect(actor.state.itemUses?.[key]).toBe(1);
		await run(consumeActivityId);
		expect(actor.state.itemUses?.[key]).toBe(0);

		// Exhausted => rejects 3rd Recall
		await expect(run(consumeActivityId)).rejects.toThrow(
			"Activity has no remaining uses",
		);

		// Repeated Inscribe caps at maxUses (20)
		actor.state = {
			...actor.state,
			spellSlots: [4, 4, 4, 4, 4, 20, 4, 4, 4],
			itemUses: { [key]: maxUses - 1 },
		};
		await run(setupActivityId);
		expect(actor.state.itemUses?.[key]).toBe(maxUses);
		await run(setupActivityId);
		expect(actor.state.itemUses?.[key]).toBe(maxUses);
	});

	test("Heroes' Feast: rejects Consume before Conjure, grants 12 portions, consumes 12 times, rejects 13th", async () => {
		const { key, actor, run } = await setupSpellHarness("Heroes' Feast");
		const { setupActivityId, consumeActivityId, maxUses } =
			dnd5r.DND5R_LIFECYCLE_SPELLS.heroesFeast;

		await expect(run(consumeActivityId)).rejects.toThrow(
			"Cast the spell first before using this activity",
		);

		await run(setupActivityId);
		expect(actor.state.itemUses?.[key]).toBe(maxUses);

		for (let i = 1; i <= maxUses; i++) {
			const { card } = await run(consumeActivityId, { random: fixedRandom(5) });
			expect(card.rolls[0]).toEqual({ type: "hp", dice: [5, 5], total: 10 });
			expect(actor.state.itemUses?.[key]).toBe(maxUses - i);
		}

		await expect(run(consumeActivityId)).rejects.toThrow(
			"Activity has no remaining uses",
		);

		// Recasting Conjure Feast replenishes to 12 (not > 12)
		await run(setupActivityId);
		expect(actor.state.itemUses?.[key]).toBe(maxUses);
	});

	test("Freezing Sphere: Cast and Fire does not grant held globe; Cast and Hold grants 1, Throw consumes it, 2nd Throw rejected", async () => {
		const { key, actor, run } = await setupSpellHarness("Freezing Sphere");
		const { setupActivityId, consumeActivityId } =
			dnd5r.DND5R_LIFECYCLE_SPELLS.freezingSphere;

		await expect(run(consumeActivityId)).rejects.toThrow(
			"Cast the spell first before using this activity",
		);

		// Cast and Fire does NOT create a held globe
		await run("adCBWrctRmLQmb8M");
		expect(actor.state.itemUses?.[key]).toBeUndefined();
		await expect(run(consumeActivityId)).rejects.toThrow(
			"Cast the spell first before using this activity",
		);

		// Cast and Hold creates 1 held globe (repeated Cast and Hold caps at 1)
		await run(setupActivityId);
		expect(actor.state.itemUses?.[key]).toBe(1);
		await run(setupActivityId);
		expect(actor.state.itemUses?.[key]).toBe(1);

		// Throw Held Globe consumes it 1 -> 0
		await run(consumeActivityId);
		expect(actor.state.itemUses?.[key]).toBe(0);

		// 2nd Throw is rejected
		await expect(run(consumeActivityId)).rejects.toThrow(
			"Activity has no remaining uses",
		);
	});

	test("Tsunami: rejects Start of Turn before Create, decrements 6 -> 0 with 5d10..0d10 damage, rejects 7th and clears on concentration end", async () => {
		const { key, actor, run, endConcentration } =
			await setupSpellHarness("Tsunami");
		const { setupActivityId, consumeActivityId } =
			dnd5r.DND5R_LIFECYCLE_SPELLS.tsunami;

		await expect(run(consumeActivityId)).rejects.toThrow(
			"Cast the spell first before using this activity",
		);

		// Create Tsunami: 6d10 and sets 6 rounds
		const created = await run(setupActivityId, { random: fixedRandom(5) });
		expect(created.card.rolls[0]?.dice).toHaveLength(6);
		expect(created.card.rolls[0]?.total).toBe(30);
		expect(actor.state.itemUses?.[key]).toBe(6);

		// 6 Start of Turn triggers: 5d10, 4d10, 3d10, 2d10, 1d10, 0d10
		for (const expectedDice of [5, 4, 3, 2, 1, 0]) {
			const turn = await run(consumeActivityId, { random: fixedRandom(6) });
			expect(turn.card.rolls[0]?.dice).toHaveLength(expectedDice);
			expect(turn.card.rolls[0]?.total).toBe(expectedDice * 6);
			expect(actor.state.itemUses?.[key]).toBe(expectedDice);
		}

		// 7th trigger rejected
		await expect(run(consumeActivityId)).rejects.toThrow(
			"Activity has no remaining uses",
		);

		// Recast and drop concentration => clears remaining Tsunami rounds
		await run(setupActivityId, { replaceConcentration: true });
		expect(actor.state.itemUses?.[key]).toBe(6);
		await endConcentration();
		expect(actor.state.itemUses?.[key]).toBe(0);
		await expect(run(consumeActivityId)).rejects.toThrow(
			"Activity has no remaining uses",
		);
	});

	test("Delayed Blast Fireball: rejects follow-ups before Create Bead, increments up to 10 rounds, explodes with upcast + rounds, clears bead & concentration", async () => {
		const { actor, run, endConcentration } = await setupSpellHarness(
			"Delayed Blast Fireball",
		);
		const {
			createActivityId,
			touchActivityId,
			increaseActivityId,
			explodeActivityId,
			maxRounds,
		} = dnd5r.DND5R_LIFECYCLE_SPELLS.delayedBlastFireball;

		// All follow-ups rejected before casting Create Bead
		await expect(run(touchActivityId)).rejects.toThrow(
			"Cast the spell first before using this activity",
		);
		await expect(run(increaseActivityId)).rejects.toThrow(
			"Cast the spell first before using this activity",
		);
		await expect(run(explodeActivityId)).rejects.toThrow(
			"Cast the spell first before using this activity",
		);

		// Create Bead at 8th level (+1d6 upcast)
		await run(createActivityId, { slotLevel: 8 });
		expect(actor.state.spellTrackers?.delayedBlastFireball).toEqual({
			rounds: 0,
			slotLevel: 8,
		});
		expect(actor.state.concentration?.source.entryId).toBe("phbsplDelayedBla");

		// Touch Bead allowed while active
		await run(touchActivityId);

		// Increase damage up to 10 rounds; 11th rejected
		for (let r = 1; r <= maxRounds; r++) {
			await run(increaseActivityId);
			expect(actor.state.spellTrackers?.delayedBlastFireball?.rounds).toBe(r);
		}
		await expect(run(increaseActivityId)).rejects.toThrow(
			"Delayed Blast Fireball has reached its maximum duration",
		);

		// Trigger Explosion: 12d6 base + 10d6 accumulated + 1d6 upcast (8th level) = 23d6
		const exploded = await run(explodeActivityId, { random: fixedRandom(3) });
		expect(exploded.card.rolls[0]?.dice).toHaveLength(23);
		expect(exploded.card.rolls[0]?.total).toBe(69);
		expect(actor.state.spellTrackers?.delayedBlastFireball).toBeUndefined();
		expect(actor.state.concentration).toBeUndefined();

		// Repeat explosion or increment after detonation is rejected
		await expect(run(explodeActivityId)).rejects.toThrow(
			"Cast the spell first before using this activity",
		);
		await expect(run(increaseActivityId)).rejects.toThrow(
			"Cast the spell first before using this activity",
		);

		// Creating bead and dropping concentration clears bead
		await run(createActivityId, { slotLevel: 7 });
		expect(actor.state.spellTrackers?.delayedBlastFireball?.rounds).toBe(0);
		await endConcentration();
		expect(actor.state.spellTrackers?.delayedBlastFireball).toBeUndefined();
	});

	test("Mirror Image: rejects Deflect before cast, tracks 3 duplicates, preserves on roll < 3, destroys on roll >= 3, rejects at 0", async () => {
		const { choices, actor, run } = await setupSpellHarness("Mirror Image");
		const { castActivityId, deflectActivityId } =
			dnd5r.DND5R_LIFECYCLE_SPELLS.mirrorImage;

		// Synthesized Deflect Attack activity is available without modifying bundled pack
		expect(choices.some((c) => c.id === deflectActivityId)).toBe(true);

		// Deflect rejected before casting Mirror Image
		await expect(run(deflectActivityId)).rejects.toThrow(
			"No illusory duplicates remain",
		);

		// Cast Mirror Image: sets 3 duplicates and evaluates safely
		const cast = await run(castActivityId, { random: scriptedRandom([2, 4, 5]) });
		expect(cast.card.rolls[0]).toEqual({
			type: "utility",
			dice: [2, 4, 5],
			total: 5,
		});
		expect(actor.state.spellTrackers?.mirrorImages).toBe(3);

		// Deflect with all dice < 3 => attack hits caster, still 3 duplicates
		const miss = await run(deflectActivityId, {
			random: scriptedRandom([1, 2, 2]),
		});
		expect(miss.card.rolls[0]).toEqual({
			type: "utility",
			dice: [1, 2, 2],
			total: 2,
		});
		expect(actor.state.spellTrackers?.mirrorImages).toBe(3);

		// Deflect with roll >= 3 => destroys 1 duplicate (3 -> 2)
		const hit1 = await run(deflectActivityId, {
			random: scriptedRandom([1, 3, 2]),
		});
		expect(hit1.card.rolls[0]).toEqual({
			type: "utility",
			dice: [1, 3, 2],
			total: 3,
		});
		expect(actor.state.spellTrackers?.mirrorImages).toBe(2);

		// Deflect again (2 dice) => destroys 2nd duplicate (2 -> 1)
		const hit2 = await run(deflectActivityId, {
			random: scriptedRandom([2, 6]),
		});
		expect(hit2.card.rolls[0]).toEqual({
			type: "utility",
			dice: [2, 6],
			total: 6,
		});
		expect(actor.state.spellTrackers?.mirrorImages).toBe(1);

		// Deflect final duplicate (1 die) => destroys 3rd duplicate (1 -> undefined)
		const hit3 = await run(deflectActivityId, { random: fixedRandom(4) });
		expect(hit3.card.rolls[0]).toEqual({
			type: "utility",
			dice: [4],
			total: 4,
		});
		expect(actor.state.spellTrackers?.mirrorImages).toBeUndefined();

		// Further Deflect rejected when 0 duplicates remain
		await expect(run(deflectActivityId)).rejects.toThrow(
			"No illusory duplicates remain",
		);

		// Recasting Mirror Image resets duplicates to 3 (cap 3)
		await run(castActivityId, { random: fixedRandom(3) });
		expect(actor.state.spellTrackers?.mirrorImages).toBe(3);
	});
});
