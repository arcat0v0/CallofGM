import { describe, expect, test } from "bun:test";
import { coc7e } from "@cogm/shared";
import type { RandomSource } from "@/platform/ports";
import { Coc7eRuleSystem } from "@/rules/coc7e";
import type { RuleRuntime, RuntimeCharacter } from "@/rules/rule-system";

const rule = new Coc7eRuleSystem();

function scriptedRandom(values: number[]): RandomSource {
	let index = 0;
	return {
		random: () => 0.5,
		randomInt(min: number, max: number) {
			const next = values[index++];
			if (next === undefined) {
				throw new Error(`Ran out of scripted random values at ${index - 1} (${min}..${max})`);
			}
			return next;
		},
	};
}

function makeCharacter(
	id: string,
	name: string,
	kind: "pc" | "npc",
	options: {
		str?: number;
		siz?: number;
		con?: number;
		dex?: number;
		luck?: number;
		skills?: Record<string, number>;
		weapons?: coc7e.Coc7eWeapon[];
		armor?: number;
	} = {},
): RuntimeCharacter<coc7e.Coc7eCharacterSheet, coc7e.CharacterSessionState> {
	const sheet = coc7e.normalizeCoc7eSheet({
		attributes: {
			str: options.str ?? 60,
			con: options.con ?? 60,
			siz: options.siz ?? 60,
			dex: options.dex ?? 50,
			app: 50,
			int: 50,
			pow: 50,
			edu: 50,
			luck: options.luck ?? 60,
		},
		skills: options.skills ?? { "格斗(斗殴)": 75, 闪避: 60 },
		weapons: options.weapons ?? [
			{
				name: "训练短棍",
				skillKey: "格斗(斗殴)",
				damage: "1d6",
				range: "接触",
				attacks: "1",
				ammo: null,
				malfunction: null,
				impale: false,
				applyDamageBonus: false,
			},
			{
				name: "匕首",
				skillKey: "格斗(斗殴)",
				damage: "1d4",
				range: "接触",
				attacks: "1",
				ammo: null,
				malfunction: null,
				impale: true,
				applyDamageBonus: true,
			},
		],
		armor: {
			name: options.armor ? "皮夹克" : "",
			value: options.armor ?? 0,
			locations: "",
			penalty: 0,
		},
	});
	const state = rule.initializeSessionState(sheet, {
		sessionId: "sess-1",
		characterId: id,
	});
	return { id, name, kind, sheet, state };
}

let combatSeq = 1;
function makeRuntime(
	characters: RuntimeCharacter<coc7e.Coc7eCharacterSheet, coc7e.CharacterSessionState>[],
	options: {
		isGm: boolean;
		ruleState: unknown;
		random: RandomSource;
		mapVisible?: string[] | null;
	},
): RuleRuntime<coc7e.Coc7eCharacterSheet, coc7e.CharacterSessionState> {
	const byId = new Map(characters.map((c) => [c.id, c]));
	return {
		isGm: options.isGm,
		requested: false,
		hidden: false,
		random: options.random,
		ruleState: options.ruleState,
		now: 1_700_000_000_000,
		newId: () => `atk-${combatSeq++}`,
		findCharacter: async (id) => byId.get(id) ?? null,
		recentCheckEvents: async () => [],
		mapTargets:
			options.mapVisible === undefined
				? undefined
				: async () =>
						options.mapVisible == null
							? null
							: { visible: options.mapVisible, covered: [] },
	};
}

describe("CoC 7e multi-stage melee attack, fight-back, and luck linkage", () => {
	test("FVTT flow 1: roll 96 fail -> +1 bonus die (tens 60, units 6) -> 66 success -> reveal -> none -> roll damage -> apply with armor & duplicate guard", async () => {
		const attacker = makeCharacter("npc-1", "袭击者", "npc");
		const defender = makeCharacter("pc-1", "调查员", "pc", { armor: 2 });

		// Attack roll: units=6, tens=9 => 96 (fail vs 75)
		const startRes = await rule.applyRuleAction(
			{
				action: "attack-start",
				characterId: "npc-1",
				input: {
					mode: "melee",
					weaponIndex: 0,
					targetCharacterId: "pc-1",
					bonusDice: 0,
					penaltyDice: 0,
				},
			},
			makeRuntime([attacker, defender], {
				isGm: true,
				ruleState: null,
				random: scriptedRandom([6, 9]),
			}),
		);
		let ruleState = startRes.ruleState;
		const [card1] = coc7e.readCoc7eRuleState(ruleState).attacks;
		expect(card1?.phase).toBe("rolled");
		expect(card1?.attackRoll.roll).toBe(96);
		expect(card1?.attackRoll.outcome).toBe("failure");

		// Add +1 bonus die: new tens=6 => min(96, 66) = 66 (regular_success)
		const adjRes = await rule.applyRuleAction(
			{
				action: "attack-adjust-dice",
				characterId: "npc-1",
				input: { attackId: card1!.id, side: "attack", kind: "bonus" },
			},
			makeRuntime([attacker, defender], {
				isGm: true,
				ruleState,
				random: scriptedRandom([6]),
			}),
		);
		ruleState = adjRes.ruleState;
		const [card2] = coc7e.readCoc7eRuleState(ruleState).attacks;
		expect(card2?.attackRoll.roll).toBe(66);
		expect(card2?.attackRoll.outcome).toBe("regular_success");
		expect(card2?.attackRoll.tensCandidates).toEqual([9, 6]);

		// Reveal -> awaiting_defense
		const revRes = await rule.applyRuleAction(
			{
				action: "attack-reveal",
				characterId: "npc-1",
				input: { attackId: card1!.id },
			},
			makeRuntime([attacker, defender], {
				isGm: true,
				ruleState,
				random: scriptedRandom([]),
			}),
		);
		ruleState = revRes.ruleState;
		expect(coc7e.readCoc7eRuleState(ruleState).attacks[0]?.phase).toBe(
			"awaiting_defense",
		);

		// Defender chooses "none" -> damage_pending
		const defRes = await rule.applyRuleAction(
			{
				action: "attack-defend",
				characterId: "pc-1",
				input: { attackId: card1!.id, choice: "none" },
			},
			makeRuntime([attacker, defender], {
				isGm: false,
				ruleState,
				random: scriptedRandom([]),
			}),
		);
		ruleState = defRes.ruleState;
		expect(coc7e.readCoc7eRuleState(ruleState).attacks[0]?.winner).toBe(
			"attacker",
		);
		expect(coc7e.readCoc7eRuleState(ruleState).attacks[0]?.phase).toBe(
			"damage_pending",
		);

		// Roll damage (1d6 = 5): HP still untouched
		const dmgRes = await rule.applyRuleAction(
			{
				action: "attack-roll-damage",
				characterId: "npc-1",
				input: { attackId: card1!.id },
			},
			makeRuntime([attacker, defender], {
				isGm: true,
				ruleState,
				random: scriptedRandom([5]),
			}),
		);
		ruleState = dmgRes.ruleState;
		expect(dmgRes.mutations).toBeUndefined();
		const rolledCard = coc7e.readCoc7eRuleState(ruleState).attacks[0]!;
		expect(rolledCard.phase).toBe("damage_rolled");
		expect(rolledCard.damage?.rawTotal).toBe(5);
		expect(rolledCard.damage?.armorDefault).toBe(2);
		expect(rolledCard.damage?.applied).toBe(false);

		// Non-GM cannot apply damage
		await expect(
			rule.applyRuleAction(
				{
					action: "attack-apply-damage",
					characterId: "pc-1",
					input: { attackId: card1!.id },
				},
				makeRuntime([attacker, defender], {
					isGm: false,
					ruleState,
					random: scriptedRandom([]),
				}),
			),
		).rejects.toThrow("Only the GM can apply combat damage");

		// GM applies damage: 5 - 2 armor = 3 HP deducted (12 -> 9)
		const applyRes = await rule.applyRuleAction(
			{
				action: "attack-apply-damage",
				input: { attackId: card1!.id },
			},
			makeRuntime([attacker, defender], {
				isGm: true,
				ruleState,
				random: scriptedRandom([]),
			}),
		);
		ruleState = applyRes.ruleState;
		expect(applyRes.mutations?.[0]?.characterId).toBe("pc-1");
		expect(applyRes.mutations?.[0]?.state.hp).toBe(9);
		const appliedCard = coc7e.readCoc7eRuleState(ruleState).attacks[0]!;
		expect(appliedCard.phase).toBe("damage_applied");
		expect(appliedCard.damage?.applied).toBe(true);
		expect(appliedCard.damage?.effectiveArmor).toBe(2);
		expect(appliedCard.damage?.finalDamage).toBe(3);

		// Duplicate apply is rejected with 409
		await expect(
			rule.applyRuleAction(
				{
					action: "attack-apply-damage",
					input: { attackId: card1!.id },
				},
				makeRuntime([attacker, defender], {
					isGm: true,
					ruleState,
					random: scriptedRandom([]),
				}),
			),
		).rejects.toThrow("already been applied");
	});

	test("FVTT flow 2: failed dodge -> pending/rolled damage -> defender spends 20 luck -> dodge ties & wins -> unapplied damage invalidated", async () => {
		const attacker = makeCharacter("npc-1", "袭击者", "npc");
		const defender = makeCharacter("pc-1", "调查员", "pc", { luck: 27 });

		// Attack roll 66 vs 75 (regular_success)
		let res = await rule.applyRuleAction(
			{
				action: "attack-start",
				characterId: "npc-1",
				input: { mode: "melee", weaponIndex: 0, targetCharacterId: "pc-1" },
			},
			makeRuntime([attacker, defender], {
				isGm: true,
				ruleState: null,
				random: scriptedRandom([6, 6]),
			}),
		);
		let ruleState = res.ruleState;
		const attackId = coc7e.readCoc7eRuleState(ruleState).attacks[0]!.id;

		res = await rule.applyRuleAction(
			{ action: "attack-reveal", characterId: "npc-1", input: { attackId } },
			makeRuntime([attacker, defender], {
				isGm: true,
				ruleState,
				random: scriptedRandom([]),
			}),
		);
		ruleState = res.ruleState;

		// Defender dodges: 80 vs 60 (failure)
		res = await rule.applyRuleAction(
			{
				action: "attack-defend",
				characterId: "pc-1",
				input: { attackId, choice: "dodge" },
			},
			makeRuntime([attacker, defender], {
				isGm: false,
				ruleState,
				random: scriptedRandom([0, 8]),
			}),
		);
		ruleState = res.ruleState;
		expect(coc7e.readCoc7eRuleState(ruleState).attacks[0]?.phase).toBe(
			"damage_pending",
		);

		// Roll damage (not applied yet)
		res = await rule.applyRuleAction(
			{ action: "attack-roll-damage", characterId: "npc-1", input: { attackId } },
			makeRuntime([attacker, defender], {
				isGm: true,
				ruleState,
				random: scriptedRandom([4]),
			}),
		);
		ruleState = res.ruleState;
		expect(coc7e.readCoc7eRuleState(ruleState).attacks[0]?.phase).toBe(
			"damage_rolled",
		);

		// GM cannot spend PC's luck
		await expect(
			rule.applyRuleAction(
				{
					action: "attack-spend-luck",
					characterId: "pc-1",
					input: { attackId, side: "defense", points: 20 },
				},
				makeRuntime([attacker, defender], {
					isGm: true,
					ruleState,
					random: scriptedRandom([]),
				}),
			),
		).rejects.toThrow("GM cannot spend a player's luck");

		// Defender PC spends 20 luck: 80 -> 60 (regular_success), ties attacker -> dodge wins!
		res = await rule.applyRuleAction(
			{
				action: "attack-spend-luck",
				characterId: "pc-1",
				input: { attackId, side: "defense", points: 20 },
			},
			makeRuntime([attacker, defender], {
				isGm: false,
				ruleState,
				random: scriptedRandom([]),
			}),
		);
		ruleState = res.ruleState;
		expect(res.mutations?.[0]?.state.luck).toBe(7);
		const finalCard = coc7e.readCoc7eRuleState(ruleState).attacks[0]!;
		expect(finalCard.winner).toBe("defender_dodged");
		expect(finalCard.phase).toBe("resolved");
		expect(finalCard.damage).toBeNull();
	});

	test("fight-back counterattack: defender beats attacker success level -> defender rolls & GM applies damage to attacker", async () => {
		const attacker = makeCharacter("npc-1", "敌人", "npc");
		const defender = makeCharacter("pc-1", "调查员", "pc");

		// Attack roll 66 vs 75 (regular_success)
		let res = await rule.applyRuleAction(
			{
				action: "attack-start",
				characterId: "npc-1",
				input: { mode: "melee", weaponIndex: 0, targetCharacterId: "pc-1" },
			},
			makeRuntime([attacker, defender], {
				isGm: true,
				ruleState: null,
				random: scriptedRandom([6, 6]),
			}),
		);
		let ruleState = res.ruleState;
		const attackId = coc7e.readCoc7eRuleState(ruleState).attacks[0]!.id;

		res = await rule.applyRuleAction(
			{ action: "attack-reveal", characterId: "npc-1", input: { attackId } },
			makeRuntime([attacker, defender], {
				isGm: true,
				ruleState,
				random: scriptedRandom([]),
			}),
		);
		ruleState = res.ruleState;

		// Defender fights back with weapon 0: rolls 25 vs 75 (hard_success > regular_success)
		res = await rule.applyRuleAction(
			{
				action: "attack-defend",
				characterId: "pc-1",
				input: { attackId, choice: "fight_back", weaponIndex: 0 },
			},
			makeRuntime([attacker, defender], {
				isGm: false,
				ruleState,
				random: scriptedRandom([5, 2]),
			}),
		);
		ruleState = res.ruleState;
		const afterDef = coc7e.readCoc7eRuleState(ruleState).attacks[0]!;
		expect(afterDef.winner).toBe("defender_counter");
		expect(afterDef.phase).toBe("damage_pending");

		// Defender PC rolls counter damage (1d6 = 4) against attacker
		res = await rule.applyRuleAction(
			{ action: "attack-roll-damage", characterId: "pc-1", input: { attackId } },
			makeRuntime([attacker, defender], {
				isGm: false,
				ruleState,
				random: scriptedRandom([4]),
			}),
		);
		ruleState = res.ruleState;
		const rolled = coc7e.readCoc7eRuleState(ruleState).attacks[0]!;
		expect(rolled.damage?.dealerCharacterId).toBe("pc-1");
		expect(rolled.damage?.targetCharacterId).toBe("npc-1");
		expect(rolled.damage?.rawTotal).toBe(4);
		expect(rolled.damage?.extreme).toBe(false);

		// GM applies damage to attacker (12 -> 8)
		res = await rule.applyRuleAction(
			{ action: "attack-apply-damage", input: { attackId } },
			makeRuntime([attacker, defender], {
				isGm: true,
				ruleState,
				random: scriptedRandom([]),
			}),
		);
		expect(res.mutations?.[0]?.characterId).toBe("npc-1");
		expect(res.mutations?.[0]?.state.hp).toBe(8);

		// Non-GM projection must redact attacker NPC's hpBefore/hpAfter and armorDefault even on fight-back
		const playerView = rule.viewRuleState(res.ruleState, {
			isGm: false,
			characterIds: ["pc-1"],
		});
		const playerCard = coc7e.readCoc7eRuleState(playerView).attacks[0]!;
		expect(playerCard.damage?.hpBefore).toBeUndefined();
		expect(playerCard.damage?.hpAfter).toBeUndefined();
		expect(playerCard.damage?.armorDefault).toBeNull();
		expect(playerCard.damage?.finalDamage).toBe(4);
	});

	test("preserves encounter state alongside attacks and rejects reserved ranged mode cleanly", async () => {
		const pc = makeCharacter("pc-1", "调查员", "pc", { dex: 70 });
		const npc = makeCharacter("npc-1", "敌人", "npc", { dex: 40 });

		// Start encounter
		const encRes = await rule.applyRuleAction(
			{
				action: "encounter-start",
				input: { characterIds: ["pc-1", "npc-1"] },
			},
			makeRuntime([pc, npc], {
				isGm: true,
				ruleState: null,
				random: scriptedRandom([]),
			}),
		);
		let ruleState = encRes.ruleState;

		// Start an attack -> encounter preserved
		const atkRes = await rule.applyRuleAction(
			{
				action: "attack-start",
				characterId: "pc-1",
				input: { mode: "melee", weaponIndex: 0, targetCharacterId: "npc-1" },
			},
			makeRuntime([pc, npc], {
				isGm: false,
				ruleState,
				random: scriptedRandom([2, 3]),
			}),
		);
		ruleState = atkRes.ruleState;
		expect(coc7e.readCoc7eRuleState(ruleState).encounter?.round).toBe(1);
		expect(coc7e.readCoc7eRuleState(ruleState).attacks).toHaveLength(1);

		// End encounter -> attack card still preserved!
		const endRes = await rule.applyRuleAction(
			{ action: "encounter-end" },
			makeRuntime([pc, npc], {
				isGm: true,
				ruleState,
				random: scriptedRandom([]),
			}),
		);
		ruleState = endRes.ruleState;
		expect(coc7e.readCoc7eRuleState(ruleState).encounter).toBeNull();
		expect(coc7e.readCoc7eRuleState(ruleState).attacks).toHaveLength(1);

		// Ranged mode (thrown weapon) also preserves encounter state & works end-to-end
		const rangedRes = await rule.applyRuleAction(
			{
				action: "attack-start",
				characterId: "pc-1",
				input: {
					mode: "ranged",
					fireMode: "thrown",
					weaponIndex: 1,
					targetCharacterId: "npc-1",
				},
			},
			makeRuntime([pc, npc], {
				isGm: false,
				ruleState,
				random: scriptedRandom([2, 3]),
			}),
		);
		expect(coc7e.readCoc7eRuleState(rangedRes.ruleState).attacks).toHaveLength(2);
	});
});
