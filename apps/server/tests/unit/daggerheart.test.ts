import { describe, expect, test } from "bun:test";
import { daggerheart } from "@cogm/shared";
import { DaggerheartRuleSystem } from "@/rules/daggerheart";
import { RuleRegistry } from "@/rules/registry";

const rule = new DaggerheartRuleSystem();

describe("Daggerheart rule system", () => {
	test("registers as a compatible system and parses character sheets", () => {
		const registry = new RuleRegistry();
		registry.register(rule);
		expect(registry.get("daggerheart")).toBe(rule);
		expect(registry.listCompatible().map(({ id }) => id)).toEqual([
			"daggerheart",
		]);
		expect(rule.characterSheetSchema.safeParse({ level: 0 }).success).toBe(
			false,
		);
		expect(rule.createEmptySheet()).toEqual(daggerheart.createBlankSheet());
		expect(rule.contentEntrySchemas).toBe(daggerheart.contentEntrySchemas);
	});

	test("preserves spent slots and applies new maxima when the sheet syncs", () => {
		const sheet = rule.characterSheetSchema.parse({
			hpSlots: 5,
			armorSlots: 3,
		});
		const starting = rule.initializeSessionState(sheet);
		expect(starting).toMatchObject({
			hpMarked: 0,
			hpSlots: 5,
			stressSlots: 6,
			hope: 2,
			armorSlots: 3,
		});
		const { state } = rule.applyGmStateEdit(starting, {
			hpMarked: 4,
			stressMarked: 9,
			hope: 6,
			armorSlotsUsed: 2,
			conditions: ["hidden"],
		});
		const synced = rule.recalculateStateOnSync(state, {
			...sheet,
			hpSlots: 3,
			armorSlots: 1,
			maxHope: 5,
		});
		expect(synced).toMatchObject({
			hpMarked: 3,
			stressMarked: 6,
			armorSlotsUsed: 1,
			hope: 5,
			conditions: ["hidden"],
		});
		expect(rule.projectPublicSessionState(synced, ["hope"])).toEqual({
			hope: 5,
			maxHope: 5,
		});
	});

	test("filters hidden fear, countdowns, and spotlight holders from players", () => {
		const state = {
			fear: { current: 4, visibility: "gm" },
			countdowns: [
				{
					id: "clock",
					name: "Clock",
					current: 1,
					max: 2,
					type: "standard",
					visibility: "gm",
				},
			],
			spotlight: {
				combatants: [
					{
						id: "one",
						name: "Scout",
						characterId: "c1",
						tokenId: null,
						kind: "pc",
						hidden: false,
					},
					{
						id: "two",
						name: "Guard",
						characterId: "c2",
						tokenId: null,
						kind: "npc",
						hidden: true,
					},
				],
				actingIds: ["one", "two"],
			},
			actionTokens: { remaining: { c1: 1, c2: 2 } },
		};
		expect(rule.viewRuleState(state, { isGm: false })).toMatchObject({
			countdowns: [],
			spotlight: { actingIds: ["one"] },
			actionTokens: { remaining: { c1: 1 } },
		});
		expect(rule.viewRuleState(state, { isGm: false })).not.toHaveProperty(
			"fear",
		);
		expect(
			rule.viewTurnTracker(state, { isGm: true })?.combatants,
		).toHaveLength(2);
		expect(rule.viewTurnTracker(state, { isGm: false })).toMatchObject({
			mode: "spotlight",
			combatants: [{ id: "one", acting: true }],
		});
	});

	test("measures each boundary in cells or on a Foundry feet scale", () => {
		const distances = [1, 3, 6, 12, 13];
		const expected = ["melee", "veryClose", "close", "far", "veryFar"].map(
			(band) => `daggerheart.range.${band}`,
		);
		expect(
			distances.map((cells) =>
				rule.measurement.rangeBand?.(cells * 10, { gridDistance: 10 }),
			),
		).toEqual(expected);
		expect(
			[5, 15, 30, 60, 61].map((feet) =>
				rule.measurement.rangeBand?.(feet, {
					gridDistance: 10,
					rangeProfile: "foundry-feet",
				}),
			),
		).toEqual(expected);
	});

	test("reports pending rolls through the normal rule action error", async () => {
		await expect(rule.validateCheckOptions()).rejects.toMatchObject({
			code: "RULE_ACTION_UNSUPPORTED",
		});
		await expect(rule.resolveCheck()).rejects.toMatchObject({
			code: "RULE_ACTION_UNSUPPORTED",
		});
	});
});
