import { describe, expect, test } from "bun:test";
import { daggerheart as dh } from "@cogm/shared";
import { DaggerheartRuleSystem } from "@/rules/daggerheart";
import type { Character, Runtime } from "@/rules/daggerheart/roll";

const rule = new DaggerheartRuleSystem();
function character(
	id = "pc",
	sheet = {},
	state: Partial<dh.SessionState> = {},
	kind: Character["kind"] = "pc",
): Character {
	const card = dh.CharacterSheet.parse({
		hpSlots: 10,
		damageThresholds: { major: 5, severe: 10 },
		armorSlots: 2,
		...sheet,
	});
	return {
		id,
		name: id,
		kind,
		sheet: card,
		state: { ...rule.initializeSessionState(card), ...state },
	};
}
function runtime(
	characters: Character[],
	state?: unknown,
	dice: number[] = [],
	isGm = true,
): Runtime {
	return {
		isGm,
		ruleState: state ?? null,
		hidden: false,
		requested: false,
		findCharacter: async (id) =>
			characters.find((character) => character.id === id) ?? null,
		listPlayerCharacterIds: async () =>
			characters
				.filter((character) => character.kind === "pc")
				.map((character) => character.id),
		recentCheckEvents: async () => [],
		random: {
			random: () => 0,
			randomInt(min, max) {
				const die = dice.shift();
				if (die === undefined || die < min || die > max)
					throw new Error("Unexpected die");
				return die;
			},
		},
	};
}
const perform = (
	actor: Character,
	action: string,
	input: unknown,
	state?: unknown,
	dice: number[] = [],
	gm = true,
) =>
	rule.applyRuleAction(
		{ characterId: actor.id, action, input },
		runtime([actor], state, dice, gm),
	);
const damage = (
	actor: Character,
	amount: number,
	flags = {},
	state?: unknown,
) =>
	perform(actor, "apply-damage", { amount, type: "physical", ...flags }, state);

describe("Daggerheart resources", () => {
	test("marks zero, Minor, Major, Severe and Massive HP at the exact boundaries", async () => {
		const actor = character();
		for (const [amount, severity] of [
			[0, 0],
			[1, 1],
			[4, 1],
			[5, 2],
			[9, 2],
			[10, 3],
			[19, 3],
			[20, 4],
		] as const) {
			const resolved = await damage(actor, amount, {}, { massiveDamage: true });
			expect(resolved.events?.[0]).toMatchObject({
				payload: { severity, hpMarked: severity },
			});
		}
		expect((await damage(actor, 20)).mutations?.[0]?.state.hpMarked).toBe(3);
		const configured = await perform(actor, "set-damage-variant", {
			massiveDamage: true,
		});
		expect(configured.ruleState).toMatchObject({ massiveDamage: true });
		await expect(
			perform(
				actor,
				"set-damage-variant",
				{ massiveDamage: true },
				undefined,
				[],
				false,
			),
		).rejects.toMatchObject({ statusCode: 403 });
	});

	test("spends only one armor slot and permits reducing Minor to zero", async () => {
		const actor = character("pc", {}, { armorSlotsUsed: 1 });
		const result = await damage(
			actor,
			20,
			{ armor: true },
			{ massiveDamage: true },
		);
		expect(result.mutations?.[0]?.state).toMatchObject({
			armorSlotsUsed: 2,
			hpMarked: 3,
		});
		const minor = await damage(actor, 1, { armor: true });
		expect(minor.mutations?.[0]?.state).toMatchObject({
			armorSlotsUsed: 2,
			hpMarked: 0,
		});
		await expect(
			damage({ ...actor, state: result.mutations![0]!.state }, 10, {
				armor: true,
			}),
		).rejects.toThrow("Armor cannot");
		await expect(
			damage(actor, 10, { armor: true, direct: true }),
		).rejects.toThrow("Armor cannot");
	});

	test("rounds resistance up before thresholds, respects direct and immunity, and never consumes armor on zero", async () => {
		const actor = character(
			"pc",
			{},
			{ defenses: { physical: "resistant", magic: "immune" } },
		);
		const result = await damage(actor, 9, { direct: true });
		expect(result.events?.[0]).toMatchObject({
			payload: { effectiveDamage: 5, severity: 2 },
		});
		const immune = await damage(actor, 25, { type: "magic", armor: true });
		expect(immune.mutations?.[0]?.state).toMatchObject({
			armorSlotsUsed: 0,
			hpMarked: 0,
		});
	});

	test("adds only one overflow HP per Stress marking and projects Vulnerable while full", async () => {
		const actor = character("pc", {}, { stressMarked: 5 });
		const full = await perform(actor, "mark-stress", { amount: 1 });
		expect(full.events?.[0]).toMatchObject({
			payload: { delta: 1, overflowHp: 0, vulnerable: true },
		});
		const overflow = await perform(actor, "mark-stress", { amount: 5 });
		expect(overflow.events?.[0]).toMatchObject({
			payload: { delta: 1, overflowHp: 1, vulnerable: true },
		});
		const state = overflow.mutations![0]!.state;
		expect(rule.viewSessionState(state).conditions).toEqual(["vulnerable"]);
		const cleared = await perform({ ...actor, state }, "clear-stress", {
			amount: 1,
		});
		expect(
			rule.viewSessionState(cleared.mutations![0]!.state).conditions,
		).toEqual([]);
		const explicit = await perform(
			{ ...actor, state: { ...state, conditions: ["vulnerable"] } },
			"clear-stress",
			{ amount: 1 },
		);
		expect(
			rule.viewSessionState(explicit.mutations![0]!.state).conditions,
		).toEqual(["vulnerable"]);
	});

	test("applies and clears each category of condition or tag", async () => {
		for (const [kind, condition, key] of [
			["standard", "restrained", "conditions"],
			["temporary", "Test tag", "temporaryTags"],
			["custom", "Test effect", "customConditions"],
		] as const) {
			const actor = character();
			const applied = await perform(actor, "condition", {
				kind,
				condition,
				active: true,
			});
			const state = applied.mutations![0]!.state;
			expect(state[key]).toEqual([condition]);
			const cleared = await perform({ ...actor, state }, "condition", {
				kind,
				condition,
				active: false,
			});
			expect(cleared.mutations?.[0]?.state[key]).toEqual([]);
		}
	});

	test("uses NPC content thresholds, HP and Stress independently and handles absent severe thresholds", async () => {
		const statBlock = {
			tier: 1,
			role: "standard",
			difficulty: 12,
			thresholds: { major: 4, severe: null },
			hp: 4,
			stress: 2,
			attackModifier: 1,
		};
		const npc = character(
			"npc",
			{ adversary: { packId: "test-pack", entryId: "sentry" } },
			{},
			"npc",
		);
		const env = { ...runtime([npc]), findContentEntry: async () => statBlock };
		const hit = await rule.applyRuleAction(
			{
				action: "apply-damage",
				characterId: npc.id,
				input: { type: "physical", amount: 100 },
			},
			env,
		);
		expect(hit.mutations?.[0]?.state).toMatchObject({
			hpSlots: 4,
			hpMarked: 2,
			stressSlots: 2,
		});
		const stressed = { ...npc, state: hit.mutations![0]!.state };
		const stress = await rule.applyRuleAction(
			{ action: "mark-stress", characterId: npc.id, input: { amount: 3 } },
			{ ...env, findCharacter: async () => stressed },
		);
		expect(stress.mutations?.[0]?.state).toMatchObject({
			stressMarked: 2,
			hpMarked: 3,
		});
		const minion = character(
			"minion",
			{
				adversary: {
					custom: {
						name: "Paper minion",
						data: { ...statBlock, thresholds: null, hp: 1, stress: 0 },
					},
				},
			},
			{},
			"npc",
		);
		expect((await damage(minion, 100)).mutations?.[0]?.state).toMatchObject({
			hpMarked: 1,
			deathStatus: "dead",
			stressSlots: 0,
		});
	});
});

describe("Daggerheart downtime and death", () => {
	const resources = {
		quick: { current: 0, max: 3, reset: "shortRest" as const },
		camp: { current: 0, max: 2, reset: "longRest" as const },
		day: { current: 0, max: 1, reset: "daily" as const },
		manual: { current: 0, max: 1, reset: "manual" as const },
	};
	const cardStatus = {
		quick: { location: "loadout" as const, cooldown: "shortRest" as const },
		camp: { location: "vault" as const, cooldown: "longRest" as const },
	};
	const resolve = (
		actors: Character[],
		state: unknown,
		kind: string,
		dice: number[],
		interrupted = false,
	) =>
		rule.applyRuleAction(
			{ action: "rest-resolve", input: { kind, interrupted } },
			runtime(actors, state, dice),
		);

	test("short rests use the actor's tier, allow allied wound/armor recovery and reset per-rest counters", async () => {
		const actor = character(
			"scout",
			{ level: 5 },
			{ hpMarked: 6, stressMarked: 6, resources, domainCardStatus: cardStatus },
		);
		const ally = character("ally", {}, { hpMarked: 9, armorSlotsUsed: 2 });
		const plans = {
			scout: {
				kind: "short",
				loadout: ["camp"],
				moves: [{ move: "heal", targetId: ally.id }, { move: "clearStress" }],
			},
			ally: { kind: "short", moves: [{ move: "repair" }, { move: "prepare" }] },
		};
		const result = await resolve(
			[actor, ally],
			{ restPlans: plans },
			"short",
			[2, 1, 1, 4],
		);
		expect(result.ruleState).toMatchObject({
			fear: { current: 4 },
			shortRests: 1,
			restPlans: {},
		});
		expect(result.mutations?.[0]?.state).toMatchObject({
			hpMarked: 6,
			stressMarked: 2,
			resources: {
				quick: { current: 3 },
				camp: { current: 0 },
				day: { current: 0 },
			},
			domainCardStatus: {
				camp: { location: "loadout", cooldown: "longRest" },
				quick: { location: "vault", cooldown: null },
			},
		});
		expect(result.mutations?.[1]?.state).toMatchObject({
			hpMarked: 4,
			armorSlotsUsed: 0,
			hope: 3,
		});
		await expect(
			resolve([actor, ally], { restPlans: plans, shortRests: 3 }, "short", []),
		).rejects.toThrow("long rest");
	});

	test("long rests use roster count, clear full tracks, record projects, and refresh longer counters", async () => {
		const actor = character(
			"scout",
			{},
			{ hpMarked: 6, stressMarked: 6, resources, domainCardStatus: cardStatus },
		);
		const ally = character("ally", {}, { armorSlotsUsed: 2 });
		const result = await resolve(
			[actor, ally],
			{
				shortRests: 3,
				restPlans: {
					scout: {
						kind: "long",
						moves: [{ move: "heal" }, { move: "clearStress" }],
					},
					ally: {
						kind: "long",
						moves: [
							{ move: "repair" },
							{ move: "project", note: "Study a map" },
						],
					},
				},
			},
			"long",
			[3],
		);
		expect(result.ruleState).toMatchObject({
			shortRests: 0,
			fear: { current: 5 },
		});
		expect(result.mutations?.[0]?.state).toMatchObject({
			hpMarked: 0,
			stressMarked: 0,
			resources: {
				quick: { current: 3 },
				camp: { current: 2 },
				day: { current: 1 },
				manual: { current: 0 },
			},
			domainCardStatus: { camp: { cooldown: null } },
		});
		expect(result.mutations?.[1]?.state.armorSlotsUsed).toBe(0);
		expect(result.events?.[0]).toMatchObject({
			ruleKind: "rest-resolved",
			payload: {
				moves: [
					{ move: "heal" },
					{ move: "clearStress" },
					{ move: "repair" },
					{ move: "project", note: "Study a map" },
				],
			},
		});
	});

	test("applies joint preparation and interrupted rest rules", async () => {
		const actors = [character("one"), character("two")];
		const prepare = [{ move: "prepare", together: true }, { move: "prepare" }];
		const result = await resolve(
			actors,
			{
				restPlans: {
					one: { kind: "long", moves: prepare },
					two: { kind: "long", moves: prepare },
				},
			},
			"long",
			[2],
			true,
		);
		expect(result.mutations?.map(({ state }) => state.hope)).toEqual([5, 5]);
		expect(result.events?.[0]).toMatchObject({
			payload: {
				kind: "short",
				requested: "long",
				interrupted: true,
				fearGained: 2,
			},
		});
		const interrupted = await resolve(actors, {}, "short", [], true);
		expect(interrupted.mutations).toEqual([]);
		expect(interrupted.events?.[0]).toMatchObject({
			payload: { fearGained: 0 },
		});
	});

	const fallen = () =>
		character(
			"fallen",
			{ level: 3 },
			{ hpMarked: 10, stressMarked: 4, deathStatus: "fallen" },
		);
	test("Blaze of Glory requires GM approval and resolves its final action as critical", async () => {
		const actor = fallen();
		await expect(
			perform(
				actor,
				"death-move",
				{ move: "blazeOfGlory", note: "Final action" },
				undefined,
				[],
				false,
			),
		).rejects.toThrow("GM");
		const result = await perform(actor, "death-move", {
			move: "blazeOfGlory",
			note: "Final action",
		});
		expect(result.mutations?.[0]?.state).toMatchObject({
			deathStatus: "dead",
			deathMoves: [{ outcome: "critical-final-action" }],
		});
	});
	test("Avoid Death checks level, preserves scars on sync, retires at zero Hope slots, and wakes on a long rest", async () => {
		const actor = fallen();
		const scarred = await perform(
			actor,
			"death-move",
			{ move: "avoidDeath" },
			undefined,
			[3],
		);
		const unscarred = await perform(
			actor,
			"death-move",
			{ move: "avoidDeath" },
			undefined,
			[4],
		);
		const state = scarred.mutations![0]!.state;
		expect(state).toMatchObject({
			deathStatus: "unconscious",
			maxHope: 5,
			deathMoves: [{ scar: true }],
		});
		expect(unscarred.mutations?.[0]?.state).toMatchObject({
			deathStatus: "unconscious",
			maxHope: 6,
		});
		expect(rule.recalculateStateOnSync(state, actor.sheet).maxHope).toBe(5);
		const retired = await perform(
			{ ...actor, state: { ...actor.state, maxHope: 1, hope: 1 } },
			"death-move",
			{ move: "avoidDeath" },
			undefined,
			[1],
		);
		expect(retired.mutations?.[0]?.state).toMatchObject({
			deathStatus: "retired",
			maxHope: 0,
			hope: 0,
		});
		const long = await resolve([{ ...actor, state }], {}, "long", [1]);
		expect(long.mutations?.[0]?.state).toMatchObject({
			deathStatus: "active",
			hpMarked: 10,
		});
	});
	test("Risk It All handles death, critical recovery and an exact one-time split without generating Hope or Fear", async () => {
		const actor = fallen();
		const lose = await perform(
			actor,
			"death-move",
			{ move: "riskItAll" },
			undefined,
			[2, 5],
		);
		expect(lose.mutations?.[0]?.state.deathStatus).toBe("dead");
		const critical = await perform(
			actor,
			"death-move",
			{ move: "riskItAll" },
			undefined,
			[3, 3],
		);
		expect(critical.mutations?.[0]?.state).toMatchObject({
			deathStatus: "active",
			hpMarked: 0,
			stressMarked: 0,
			hope: 2,
		});
		const pending = await perform(
			actor,
			"death-move",
			{ move: "riskItAll" },
			undefined,
			[5, 3],
		);
		const pc = { ...actor, state: pending.mutations![0]!.state };
		await expect(
			perform(pc, "risk-recovery", { hp: 1, stress: 1 }),
		).rejects.toThrow("Allocate");
		const recovered = await perform(pc, "risk-recovery", { hp: 2, stress: 3 });
		expect(recovered.mutations?.[0]?.state).toMatchObject({
			deathStatus: "active",
			hpMarked: 8,
			stressMarked: 1,
		});
		expect(recovered.mutations?.[0]?.state.pendingRiskRecovery).toBeUndefined();
		expect(recovered.ruleState).toBeUndefined();
	});
});
