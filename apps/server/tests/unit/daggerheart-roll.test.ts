import { describe, expect, test } from "bun:test";
import { daggerheart as dh } from "@cogm/shared";
import { DaggerheartRuleSystem } from "@/rules/daggerheart";
import type { Character, Runtime } from "@/rules/daggerheart/roll";

const rule = new DaggerheartRuleSystem();
function pc(id = "lead", sheet = {}, state = {}): Character {
	const parsed = dh.CharacterSheet.parse(sheet);
	return {
		id,
		name: id,
		kind: "pc",
		sheet: parsed,
		state: { ...rule.initializeSessionState(parsed), ...state },
	};
}

function runtime(
	dice: number[],
	characters: Character[] = [],
	ruleState: unknown = null,
	isGm = true,
): Runtime {
	return {
		random: {
			random: () => 0,
			randomInt(min, max) {
				const face = dice.shift();
				if (face === undefined || face < min || face > max)
					throw new Error("Unexpected die");
				return face;
			},
		},
		isGm,
		ruleState,
		hidden: false,
		requested: false,
		findCharacter: async (id) =>
			characters.find((character) => character.id === id) ?? null,
		recentCheckEvents: async () => [],
	};
}

describe("Daggerheart rolls", () => {
	test("settles Hope and Fear on either result and caps the Fear pool", async () => {
		const lead = pc();
		const hope = await rule.resolveCheck(
			lead,
			"action",
			{ options: { difficulty: 18 } },
			runtime([9, 5]),
		);
		expect(hope.result).toMatchObject({
			outcome: "hope",
			success: false,
			hopeDelta: 1,
			fearDelta: 0,
			spotlightPass: false,
		});
		const fear = await rule.resolveCheck(
			lead,
			"action",
			{ options: { difficulty: 10 } },
			runtime([3, 8], [], { fear: { current: 11, visibility: "public" } }),
		);
		expect(fear.result).toMatchObject({
			outcome: "fear",
			success: true,
			hopeDelta: 0,
			fearDelta: 1,
			spotlightPass: true,
		});
		expect(fear.ruleState).toMatchObject({
			fear: { current: 12 },
			spotlightPass: null,
			spotlight: { side: "gm", cause: "fear" },
		});
		const capped = await rule.resolveCheck(
			lead,
			"action",
			undefined,
			runtime([3, 8], [], fear.ruleState),
		);
		expect(capped.result.fearDelta).toBe(0);
	});

	test("critical actions auto-succeed and clear stress while reactions omit metacurrency and stress effects", async () => {
		const lead = pc("lead", {}, { hope: 6, stressMarked: 3 });
		const check = { options: { difficulty: 100 } };
		const critical = await rule.resolveCheck(
			lead,
			"action",
			check,
			runtime([4, 4]),
		);
		expect(critical.result).toMatchObject({
			success: true,
			outcome: "critical",
			hopeDelta: 0,
			stressDelta: -1,
		});
		const reaction = await rule.resolveCheck(
			lead,
			"reaction",
			check,
			runtime([4, 4]),
		);
		expect(reaction.result).toMatchObject({
			success: true,
			outcome: "critical",
			hopeDelta: 0,
			stressDelta: 0,
		});
		const fear = await rule.resolveCheck(
			lead,
			"reaction",
			check,
			runtime([4, 8]),
		);
		expect(fear.result).toMatchObject({
			success: false,
			fearDelta: 0,
			spotlightPass: false,
		});
		expect(fear.ruleState).toBeUndefined();
	});

	test("cancels sources and pays each Experience before awarding Hope", async () => {
		const lead = pc("lead", {
			traits: { agility: 2 },
			experiences: [
				{ id: "a", name: "Surveyor", modifier: 2 },
				{ id: "b", name: "Night Watch", modifier: 1 },
			],
		});
		const roll = {
			options: {
				trait: "agility",
				experiences: ["a", "b"],
				advantage: 2,
				disadvantage: 1,
				modifier: -1,
				difficulty: 21,
			},
		};
		const dice = [8, 5, 4];
		const result = await rule.resolveCheck(lead, "action", roll, runtime(dice));
		expect(result.result).toMatchObject({
			total: 21,
			advantageDie: 4,
			hopeDelta: -1,
			experienceCost: 2,
			success: true,
		});
		expect(dice).toEqual([]);
		await expect(
			rule.resolveCheck(
				{ ...lead, state: { ...lead.state, hope: 1 } },
				"action",
				roll,
				runtime([]),
			),
		).rejects.toThrow("Insufficient Hope");
		const neutral = await rule.resolveCheck(
			lead,
			"action",
			{ options: { advantage: 2, disadvantage: 2 } },
			runtime([9, 2]),
		);
		expect(neutral.result.advantageDie).toBe(0);
	});

	test("uses equipped weapon data, rolls damage only on hit, and maximizes only the crit dice", async () => {
		const weapon = {
			tier: 1,
			trait: "agility",
			range: "melee",
			damageDice: "d8+1",
			damageType: "physical",
			burden: "one-handed",
			slot: "primary",
		};
		const lead = pc("lead", {
			proficiency: 2,
			primaryWeapon: { custom: { name: "Practice blade", data: weapon } },
		});
		const target = pc("target", { evasion: 15 });
		const check = { options: { targetId: "target", weapon: "primary" } };
		const miss = await rule.resolveCheck(
			lead,
			"attack",
			check,
			runtime([5, 7], [target]),
		);
		expect(miss.result.damage).toBeUndefined();
		const hit = await rule.resolveCheck(
			lead,
			"attack",
			check,
			runtime([10, 5, 2, 3], [target]),
		);
		expect(hit.result.damage).toMatchObject({ total: 6, criticalBonus: 0 });
		const critical = await rule.resolveCheck(
			lead,
			"attack",
			check,
			runtime([5, 5, 2, 3], [target]),
		);
		expect(critical.result.damage).toMatchObject({
			total: 22,
			criticalBonus: 16,
		});
	});

	test("uses only the best Help die and spends one Hope per helper", async () => {
		const characters = [pc(), pc("one"), pc("two")];
		const result = await rule.applyRuleAction(
			{
				action: "help-roll",
				characterId: "lead",
				input: { leader: { advantage: 1 }, helperIds: ["one", "two"] },
			},
			runtime([2, 6, 8, 2, 5], characters),
		);
		expect(
			result.mutations?.slice(0, 2).map(({ state }) => state.hope),
		).toEqual([1, 1]);
		expect(result.events?.[0]).toMatchObject({
			result: { total: 16, advantageDie: 6 },
		});
		await expect(
			rule.applyRuleAction(
				{
					action: "help-roll",
					characterId: "lead",
					input: { leader: {}, helperIds: ["one"] },
				},
				runtime([], characters, null, false),
			),
		).rejects.toMatchObject({ statusCode: 403 });
	});

	test("applies group reaction modifiers before the leader rolls", async () => {
		const characters = [pc(), pc("one"), pc("two"), pc("three")];
		const result = await rule.applyRuleAction(
			{
				action: "group-roll",
				characterId: "lead",
				input: {
					leader: { difficulty: 12 },
					participants: characters
						.slice(1)
						.map((character) => ({ characterId: character.id, options: {} })),
				},
			},
			runtime([6, 6, 10, 5, 2, 3, 7, 4], characters),
		);
		expect(result.events?.[3]).toMatchObject({
			result: { total: 12, success: true },
		});
		expect(
			result.mutations?.slice(0, 3).map(({ state }) => state.hope),
		).toEqual([2, 2, 2]);
	});

	test("starts Tag Team once and applies only the chosen outcome to both PCs", async () => {
		const lead = pc("lead", {}, { hope: 4 });
		const partner = pc("partner");
		const start = {
			action: "tag-team-start",
			characterId: lead.id,
			input: {
				partnerId: partner.id,
				initiator: { difficulty: 8 },
				partner: {},
			},
		};
		const pending = await rule.applyRuleAction(
			start,
			runtime([9, 2, 3, 8], [lead, partner]),
		);
		expect(pending.mutations?.[0]?.state.hope).toBe(1);
		await expect(
			rule.applyRuleAction(
				start,
				runtime([], [lead, partner], pending.ruleState),
			),
		).rejects.toThrow("already initiated");
		const settled = await rule.applyRuleAction(
			{
				action: "tag-team-choose",
				characterId: lead.id,
				input: { choice: "partner" },
			},
			runtime(
				[],
				[{ ...lead, state: pending.mutations![0]!.state }, partner],
				pending.ruleState,
				false,
			),
		);
		expect(settled.ruleState).toMatchObject({
			fear: { current: 2 },
			spotlightPass: null,
			spotlight: { side: "gm", cause: "fear" },
			pendingTagTeams: {},
		});
		expect(settled.events?.[0]).toMatchObject({
			ruleKind: "tag-team-resolved",
			payload: { result: { fearDelta: 2, outcome: "fear" } },
		});
	});

	test("adversaries roll d20 and check the PC's evasion without marking HP", async () => {
		const attacker = { ...pc("enemy"), kind: "npc" as const };
		const target = pc("target", { evasion: 10 });
		const result = await rule.applyRuleAction(
			{
				action: "adversary-attack",
				characterId: attacker.id,
				input: {
					targetId: target.id,
					bonus: 2,
					damage: { count: 1, faces: 6 },
				},
			},
			runtime([8, 5], [attacker, target]),
		);
		expect(result.events?.[0]).toMatchObject({
			payload: {
				die: 8,
				total: 10,
				target: 10,
				success: true,
				damage: { total: 5 },
			},
		});
		expect(result.mutations).toBeUndefined();
	});
});

test("automated damage applies thresholds and accepts or skips one armor slot", async () => {
	const weapon = {
		tier: 1, trait: "agility", range: "melee", damageDice: "d8", damageType: "physical",
		burden: "one-handed", slot: "primary",
	};
	const lead = pc("lead", { primaryWeapon: { custom: { name: "Blade", data: weapon } } });
	const target = pc("target", { evasion: 10, damageThresholds: { major: 4, severe: 9 } }, { armorSlots: 2, hpSlots: 6 });
	const context = runtime([8, 6, 6], [target]);
	context.automationLevel = "auto-damage";
	const result = await rule.resolveCheck(lead, "attack", { options: { targetId: target.id, weapon: "primary" } }, context);
	const window = result.automationWindows?.[0];
	expect(window?.label).toBe("消耗 1 格护甲");
	if (!window) throw new Error("Expected armor window");
	expect((await rule.resolveAutomationWindow(window, true, context)).mutations).toMatchObject([
		{ state: { hpMarked: 1, armorSlotsUsed: 1 } },
	]);
	expect((await rule.resolveAutomationWindow(window, false, context)).mutations).toMatchObject([
		{ state: { hpMarked: 2, armorSlotsUsed: 0 } },
	]);
});
