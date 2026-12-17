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
				throw new Error(
					`Ran out of scripted random values at ${index - 1} (${min}..${max})`,
				);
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
		dex?: number;
		luck?: number;
		skills?: Record<string, number>;
		weapons?: coc7e.Coc7eWeapon[];
		armor?: number;
		weaponAmmo?: Record<string, number>;
	} = {},
): RuntimeCharacter<coc7e.Coc7eCharacterSheet, coc7e.CharacterSessionState> {
	const sheet = coc7e.normalizeCoc7eSheet({
		attributes: {
			str: options.str ?? 60,
			con: 60,
			siz: 60,
			dex: options.dex ?? 50,
			app: 50,
			int: 50,
			pow: 50,
			edu: 50,
			luck: options.luck ?? 60,
		},
		skills: options.skills ?? {
			"射击(手枪)": 75,
			"射击(步枪/霰弹枪)": 75,
			"射击(冲锋枪)": 75,
			投掷: 60,
		},
		weapons: options.weapons ?? [
			{
				name: "短管手枪",
				skillKey: "射击(手枪)",
				damage: "1d8",
				range: "6m",
				attacks: "1(3)",
				ammo: 6,
				malfunction: 98,
				impale: true,
				applyDamageBonus: false,
			},
			{
				name: "双管霰弹枪",
				skillKey: "射击(步枪/霰弹枪)",
				damage: "4d6/2d6/1d6",
				range: "10/20/50m",
				attacks: "1或2",
				ammo: 2,
				malfunction: 100,
				impale: false,
				applyDamageBonus: false,
			},
			{
				name: "冲锋枪",
				skillKey: "射击(冲锋枪)",
				damage: "1d10",
				range: "20m",
				attacks: "1或全自动",
				ammo: 30,
				malfunction: 96,
				impale: true,
				applyDamageBonus: false,
			},
			{
				name: "飞刀",
				skillKey: "投掷",
				damage: "1d4",
				range: "STR/5米",
				attacks: "1",
				ammo: null,
				malfunction: null,
				impale: true,
				applyDamageBonus: true,
			},
		],
		armor: {
			name: options.armor ? "防弹衣" : "",
			value: options.armor ?? 0,
			locations: "",
			penalty: 0,
		},
	});
	const state = {
		...rule.initializeSessionState(sheet, {
			sessionId: "sess-1",
			characterId: id,
		}),
		...(options.weaponAmmo ? { weaponAmmo: options.weaponAmmo } : {}),
	};
	return { id, name, kind, sheet, state };
}

let rangedSeq = 1;
function makeRuntime(
	characters: RuntimeCharacter<
		coc7e.Coc7eCharacterSheet,
		coc7e.CharacterSessionState
	>[],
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
		newId: () => `ratk-${rangedSeq++}`,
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

describe("CoC 7e ranged combat end-to-end", () => {
	test("FVTT playtest: skill 75 at 1m grants +1 point-blank bonus, +2 with aiming; ammo deducted", async () => {
		const shooter = makeCharacter("pc-1", "侦察员", "pc");
		const target = makeCharacter("npc-1", "目标", "npc");

		// Point-blank 1m without aiming => +1 bonus die (2 tens digits)
		const r1 = await rule.applyRuleAction(
			{
				action: "attack-start",
				characterId: "pc-1",
				input: {
					mode: "ranged",
					fireMode: "single",
					weaponIndex: 0,
					targetCharacterId: "npc-1",
					distanceMeters: 1,
				},
			},
			makeRuntime([shooter, target], {
				isGm: false,
				ruleState: null,
				random: scriptedRandom([5, 8, 3]), // units=5, tens=[8,3] => min=35
			}),
		);
		const card1 = coc7e.readCoc7eRuleState(r1.ruleState).attacks[0]!;
		expect(card1.ranged?.shots[0]?.rangeBand).toBe("point_blank");
		expect(card1.ranged?.shots[0]?.roll.bonusDice).toBe(1);
		expect(card1.ranged?.shots[0]?.roll.roll).toBe(35);
		expect(r1.mutations?.[0]?.state.weaponAmmo?.["0"]).toBe(5);

		// Point-blank 1m WITH aiming => +2 bonus dice (3 tens digits)
		const r2 = await rule.applyRuleAction(
			{
				action: "attack-start",
				characterId: "pc-1",
				input: {
					mode: "ranged",
					fireMode: "single",
					weaponIndex: 0,
					targetCharacterId: "npc-1",
					distanceMeters: 1,
					modifiers: { aiming: true },
				},
			},
			makeRuntime([shooter, target], {
				isGm: false,
				ruleState: null,
				random: scriptedRandom([4, 9, 7, 2]), // units=4, tens=[9,7,2] => min=24
			}),
		);
		const card2 = coc7e.readCoc7eRuleState(r2.ruleState).attacks[0]!;
		expect(card2.ranged?.shots[0]?.roll.bonusDice).toBe(2);
		expect(card2.ranged?.shots[0]?.roll.roll).toBe(24);
	});

	test("FVTT playtest: 12.17m vs base 6m => extreme difficulty, cover => -1 penalty; spend 23 luck (38 -> 15) unlocks damage", async () => {
		const shooter = makeCharacter("pc-1", "枪手", "pc", { luck: 60 });
		const target = makeCharacter("npc-1", "敌人", "npc", { armor: 1 });

		// 12.17m vs 6m => extreme (threshold 15), cover => 1 penalty die; units=8, tens=[1,3] => max=38 (fail extreme!)
		const startRes = await rule.applyRuleAction(
			{
				action: "attack-start",
				characterId: "pc-1",
				input: {
					mode: "ranged",
					fireMode: "single",
					weaponIndex: 0,
					targetCharacterId: "npc-1",
					distanceMeters: 12.17,
					modifiers: { cover: true },
				},
			},
			makeRuntime([shooter, target], {
				isGm: false,
				ruleState: null,
				random: scriptedRandom([8, 1, 3]),
			}),
		);
		let ruleState = startRes.ruleState;
		const card = coc7e.readCoc7eRuleState(ruleState).attacks[0]!;
		const shot = card.ranged!.shots[0]!;
		expect(shot.rangeBand).toBe("extreme");
		expect(shot.difficulty).toBe("extreme");
		expect(shot.roll.penaltyDice).toBe(1);
		expect(shot.roll.roll).toBe(38);
		expect(shot.roll.success).toBe(false);
		expect(shot.phase).toBe("missed");

		// Spend 23 luck: 38 -> 15 (extreme_success), unlocks damage!
		const luckRes = await rule.applyRuleAction(
			{
				action: "attack-spend-luck",
				characterId: "pc-1",
				input: {
					attackId: card.id,
					side: "attack",
					shotId: shot.shotId,
					points: 23,
				},
			},
			makeRuntime([shooter, target], {
				isGm: false,
				ruleState,
				random: scriptedRandom([]),
			}),
		);
		ruleState = luckRes.ruleState;
		expect(luckRes.mutations?.[0]?.state.luck).toBe(37);
		const updatedShot =
			coc7e.readCoc7eRuleState(ruleState).attacks[0]!.ranged!.shots[0]!;
		expect(updatedShot.roll.roll).toBe(15);
		expect(updatedShot.roll.outcome).toBe("extreme_success");
		expect(updatedShot.roll.success).toBe(true);
		expect(updatedShot.phase).toBe("damage_pending");

		// Roll extreme impale damage (1d8 impale => max 8 + extra roll 5 = 13)
		const dmgRes = await rule.applyRuleAction(
			{
				action: "attack-roll-damage",
				characterId: "pc-1",
				input: { attackId: card.id, shotId: shot.shotId },
			},
			makeRuntime([shooter, target], {
				isGm: false,
				ruleState,
				random: scriptedRandom([5]),
			}),
		);
		ruleState = dmgRes.ruleState;
		const dmgShot =
			coc7e.readCoc7eRuleState(ruleState).attacks[0]!.ranged!.shots[0]!;
		expect(dmgShot.damage?.rawTotal).toBe(13);
		expect(dmgShot.damage?.impale).toBe(true);

		// GM applies damage with armor 1 => final 12, HP 12 -> 0
		const applyRes = await rule.applyRuleAction(
			{
				action: "attack-apply-damage",
				input: { attackId: card.id, shotId: shot.shotId },
			},
			makeRuntime([shooter, target], {
				isGm: true,
				ruleState,
				random: scriptedRandom([]),
			}),
		);
		expect(applyRes.mutations?.[0]?.state.hp).toBe(0);
	});

	test("FVTT playtest: regular miss 86 spend 11 luck -> 75 updates original attack and unlocks damage", async () => {
		const shooter = makeCharacter("pc-1", "枪手", "pc", { luck: 50 });
		const target = makeCharacter("npc-1", "敌人", "npc");

		const startRes = await rule.applyRuleAction(
			{
				action: "attack-start",
				characterId: "pc-1",
				input: {
					mode: "ranged",
					fireMode: "single",
					weaponIndex: 0,
					targetCharacterId: "npc-1",
					distanceMeters: 4,
				},
			},
			makeRuntime([shooter, target], {
				isGm: false,
				ruleState: null,
				random: scriptedRandom([6, 8]), // 86 > 75 fail
			}),
		);
		const card = coc7e.readCoc7eRuleState(startRes.ruleState).attacks[0]!;
		expect(card.ranged?.shots[0]?.phase).toBe("missed");

		const luckRes = await rule.applyRuleAction(
			{
				action: "attack-spend-luck",
				characterId: "pc-1",
				input: { attackId: card.id, side: "attack", points: 11 },
			},
			makeRuntime([shooter, target], {
				isGm: false,
				ruleState: startRes.ruleState,
				random: scriptedRandom([]),
			}),
		);
		const shot =
			coc7e.readCoc7eRuleState(luckRes.ruleState).attacks[0]!.ranged!.shots[0]!;
		expect(shot.roll.roll).toBe(75);
		expect(shot.roll.outcome).toBe("regular_success");
		expect(shot.phase).toBe("damage_pending");
		expect(luckRes.mutations?.[0]?.state.luck).toBe(39);
	});

	test("burst 3 consumes 3 ammo, full-auto (skill 75) consumes 7 ammo, reload refills, multi-hit armor per bullet", async () => {
		const shooter = makeCharacter("pc-1", "冲锋手", "pc");
		const target = makeCharacter("npc-1", "重甲敌人", "npc", { armor: 2 });

		// Burst 3 => spends 3 ammo (30 -> 27)
		const burstRes = await rule.applyRuleAction(
			{
				action: "attack-start",
				characterId: "pc-1",
				input: {
					mode: "ranged",
					fireMode: "burst",
					burstRounds: 3,
					weaponIndex: 2,
					targetCharacterId: "npc-1",
				},
			},
			makeRuntime([shooter, target], {
				isGm: false,
				ruleState: null,
				random: scriptedRandom([0, 4]), // 40 regular_success => 1 hit
			}),
		);
		expect(burstRes.mutations?.[0]?.state.weaponAmmo?.["2"]).toBe(27);
		shooter.state = burstRes.mutations![0]!.state;

		// Full auto (skill 75 => volley size 7) => spends 7 ammo (27 -> 20), regular hit => 3 hits
		const autoRes = await rule.applyRuleAction(
			{
				action: "attack-start",
				characterId: "pc-1",
				input: {
					mode: "ranged",
					fireMode: "full_auto",
					weaponIndex: 2,
					targetCharacterId: "npc-1",
				},
			},
			makeRuntime([shooter, target], {
				isGm: false,
				ruleState: burstRes.ruleState,
				random: scriptedRandom([0, 5]), // 50 regular_success => floor(7/2)=3 hits
			}),
		);
		expect(autoRes.mutations?.[0]?.state.weaponAmmo?.["2"]).toBe(20);
		const autoCard = coc7e.readCoc7eRuleState(autoRes.ruleState).attacks[1]!;
		expect(autoCard.ranged?.ammoSpent).toBe(7);
		expect(autoCard.ranged?.shots[0]?.roundsFired).toBe(7);
		expect(autoCard.ranged?.shots[0]?.hitsCount).toBe(3);

		// Roll 3 hits: 4, 1, 5 => with armor 2 per bullet: (4-2)+(0)+(5-2) = 5 final damage!
		const dmgRes = await rule.applyRuleAction(
			{
				action: "attack-roll-damage",
				characterId: "pc-1",
				input: { attackId: autoCard.id },
			},
			makeRuntime([shooter, target], {
				isGm: false,
				ruleState: autoRes.ruleState,
				random: scriptedRandom([4, 1, 5]),
			}),
		);
		const applyRes = await rule.applyRuleAction(
			{
				action: "attack-apply-damage",
				input: { attackId: autoCard.id },
			},
			makeRuntime([shooter, target], {
				isGm: true,
				ruleState: dmgRes.ruleState,
				random: scriptedRandom([]),
			}),
		);
		expect(applyRes.replyPayload).toMatchObject({ finalDamage: 5 });
		expect(applyRes.mutations?.[0]?.state.hp).toBe(7);

		// Reload weapon 2 => 20 -> 30
		shooter.state = autoRes.mutations![0]!.state;
		const reloadRes = await rule.applyRuleAction(
			{
				action: "attack-reload",
				characterId: "pc-1",
				input: { weaponIndex: 2 },
			},
			makeRuntime([shooter, target], {
				isGm: false,
				ruleState: applyRes.ruleState,
				random: scriptedRandom([]),
			}),
		);
		expect(reloadRes.mutations?.[0]?.state.weaponAmmo?.["2"]).toBe(30);
	});

	test("shotgun multi-shot (2 independent rolls) + tiered damage + out-of-range + malfunction + extras preservation", async () => {
		const shooter = makeCharacter("pc-1", "猎人", "pc");
		const target1 = makeCharacter("npc-1", "敌人A", "npc");
		const target2 = makeCharacter("npc-2", "敌人B", "npc");

		// Shotgun 10/20/50m (4d6/2d6/1d6), multi_shot 2 against 2 targets at 15m (long => 2d6) and 35m (extreme => 1d6)
		// Note: multi_shot adds 1 penalty die per shot, so each shot rolls 2 tens digits (taking max)
		const extraState = { customModule: { round: 2, track: [1, 2, 3] } };
		const startRes = await rule.applyRuleAction(
			{
				action: "attack-start",
				characterId: "pc-1",
				input: {
					mode: "ranged",
					fireMode: "multi_shot",
					shotCount: 2,
					weaponIndex: 1,
					targetCharacterIds: ["npc-1", "npc-2"],
					targetDistances: { "npc-1": 15, "npc-2": 35 },
				},
			},
			makeRuntime([shooter, target1, target2], {
				isGm: false,
				ruleState: extraState,
				random: scriptedRandom([0, 2, 4, 5, 3, 5]), // shot1: max(20,40)=40; shot2: max(35,55)=55
			}),
		);
		const parsedState = coc7e.readCoc7eRuleState(startRes.ruleState);
		// Other module fields preserved!
		expect(parsedState.extras).toEqual(extraState);
		const card = parsedState.attacks[0]!;
		expect(card.ranged?.shots).toHaveLength(2);
		expect(card.ranged?.shots[0]?.damageExpression).toBe("2d6");
		expect(card.ranged?.shots[1]?.damageExpression).toBe("1d6");
		expect(startRes.mutations?.[0]?.state.weaponAmmo?.["1"]).toBe(0);

		// Insufficient ammo when trying to fire again with 0 ammo
		shooter.state = startRes.mutations![0]!.state;
		await expect(
			rule.applyRuleAction(
				{
					action: "attack-start",
					characterId: "pc-1",
					input: {
						mode: "ranged",
						fireMode: "single",
						weaponIndex: 1,
						targetCharacterId: "npc-1",
					},
				},
				makeRuntime([shooter, target1], {
					isGm: false,
					ruleState: startRes.ruleState,
					random: scriptedRandom([1, 1]),
				}),
			),
		).rejects.toThrow("Insufficient ammo");

		// Out of range (> 50m for shotgun) rejected
		const freshShooter = makeCharacter("pc-2", "猎人二", "pc");
		await expect(
			rule.applyRuleAction(
				{
					action: "attack-start",
					characterId: "pc-2",
					input: {
						mode: "ranged",
						fireMode: "single",
						weaponIndex: 1,
						targetCharacterId: "npc-1",
						distanceMeters: 60,
					},
				},
				makeRuntime([freshShooter, target1], {
					isGm: false,
					ruleState: null,
					random: scriptedRandom([1, 1]),
				}),
			),
		).rejects.toThrow("out of weapon range");

		// Malfunction on weapon 0 (malfunction: 98, rolls 99)
		const jamRes = await rule.applyRuleAction(
			{
				action: "attack-start",
				characterId: "pc-2",
				input: {
					mode: "ranged",
					fireMode: "single",
					weaponIndex: 0,
					targetCharacterId: "npc-1",
				},
			},
			makeRuntime([freshShooter, target1], {
				isGm: false,
				ruleState: null,
				random: scriptedRandom([9, 9]), // 99 >= 98 malfunction!
			}),
		);
		const jamShot =
			coc7e.readCoc7eRuleState(jamRes.ruleState).attacks[0]!.ranged!.shots[0]!;
		expect(jamShot.malfunctioned).toBe(true);
		expect(jamShot.hitsCount).toBe(0);
		expect(jamShot.phase).toBe("missed");
	});

	test("FVTT ranged-chase.md: multi_shot at 1m cancels point-blank bonus; full-auto 7 extreme => 3 max + 4 random = 21", async () => {
		const shooter = makeCharacter("pc-1", "甲", "pc", {
			weapons: [
				{
					name: "测试全自动",
					skillKey: "射击(冲锋枪)",
					damage: "1d4",
					range: "6m",
					attacks: "1(2)or全自动",
					ammo: 12,
					malfunction: 100,
					impale: false,
					applyDamageBonus: false,
				},
			],
		});
		const target = makeCharacter("npc-1", "乙", "npc");

		// Multi-shot at 1m: +1 point-blank cancelled by -1 multi_shot => net 0 (1 tens digit each)
		const multiRes = await rule.applyRuleAction(
			{
				action: "attack-start",
				characterId: "pc-1",
				input: {
					mode: "ranged",
					fireMode: "multi_shot",
					shotCount: 2,
					weaponIndex: 0,
					targetCharacterId: "npc-1",
					distanceMeters: 1,
				},
			},
			makeRuntime([shooter, target], {
				isGm: false,
				ruleState: null,
				random: scriptedRandom([2, 0, 6, 8]), // shot1: 2, shot2: 86
			}),
		);
		const multiCard = coc7e.readCoc7eRuleState(multiRes.ruleState).attacks[0]!;
		expect(multiCard.ranged?.shots[0]?.roll.bonusDice).toBe(0);
		expect(multiCard.ranged?.shots[0]?.roll.penaltyDice).toBe(0);
		expect(multiCard.ranged?.shots[0]?.roll.roll).toBe(2);
		expect(multiCard.ranged?.shots[1]?.roll.roll).toBe(86);

		// Full-auto 7 rounds, roll 10 extreme => 3 max (4,4,4) + 4 random (4,1,2,2) = 21
		const autoRes = await rule.applyRuleAction(
			{
				action: "attack-start",
				characterId: "pc-1",
				input: {
					mode: "ranged",
					fireMode: "full_auto",
					weaponIndex: 0,
					targetCharacterId: "npc-1",
					distanceMeters: 1,
				},
			},
			makeRuntime([shooter, target], {
				isGm: false,
				ruleState: null,
				random: scriptedRandom([0, 1, 5]), // point-blank +1 bonus => min(10, 50) = 10 extreme!
			}),
		);
		const autoCard = coc7e.readCoc7eRuleState(autoRes.ruleState).attacks[0]!;
		expect(autoCard.ranged?.shots[0]?.hitsCount).toBe(7);
		expect(autoCard.ranged?.shots[0]?.extremeHits).toBe(3);

		const dmgRes = await rule.applyRuleAction(
			{ action: "attack-roll-damage", characterId: "pc-1", input: { attackId: autoCard.id } },
			makeRuntime([shooter, target], {
				isGm: false,
				ruleState: autoRes.ruleState,
				random: scriptedRandom([4, 1, 2, 2]), // 4 random rolls
			}),
		);
		const rolledShot =
			coc7e.readCoc7eRuleState(dmgRes.ruleState).attacks[0]!.ranged!.shots[0]!;
		expect(rolledShot.damage?.hitTotals).toEqual([4, 4, 4, 4, 1, 2, 2]);
		expect(rolledShot.damage?.rawTotal).toBe(21);
	});

	test("privacy projection strips luckBefore/luckAfter, hpBefore/hpAfter, armorDefault, ammoAfter for non-GM; blocks dice fishing and ammo bypass", async () => {
		const pc = makeCharacter("pc-1", "调查员", "pc", { luck: 60 });
		const npc = makeCharacter("npc-1", "敌人", "npc", { armor: 3, luck: 40 });

		// Firearm without weaponIndex is rejected (cannot bypass ammo)
		await expect(
			rule.applyRuleAction(
				{
					action: "attack-start",
					characterId: "pc-1",
					input: {
						mode: "ranged",
						fireMode: "single",
						weaponIndex: null,
						targetCharacterId: "npc-1",
					},
				},
				makeRuntime([pc, npc], {
					isGm: false,
					ruleState: null,
					random: scriptedRandom([1, 1]),
				}),
			),
		).rejects.toThrow("A ranged weapon must be selected");

		// Roll 86 fail -> adjust bonus die once -> second adjust blocked (anti-fishing)
		const startRes = await rule.applyRuleAction(
			{
				action: "attack-start",
				characterId: "pc-1",
				input: {
					mode: "ranged",
					fireMode: "single",
					weaponIndex: 0,
					targetCharacterId: "npc-1",
					distanceMeters: 4,
				},
			},
			makeRuntime([pc, npc], {
				isGm: false,
				ruleState: null,
				random: scriptedRandom([6, 8]), // 86 fail
			}),
		);
		const card = coc7e.readCoc7eRuleState(startRes.ruleState).attacks[0]!;
		const adj1 = await rule.applyRuleAction(
			{
				action: "attack-adjust-dice",
				characterId: "pc-1",
				input: { attackId: card.id, side: "attack", kind: "bonus" },
			},
			makeRuntime([pc, npc], {
				isGm: false,
				ruleState: startRes.ruleState,
				random: scriptedRandom([8]), // still 86
			}),
		);
		await expect(
			rule.applyRuleAction(
				{
					action: "attack-adjust-dice",
					characterId: "pc-1",
					input: { attackId: card.id, side: "attack", kind: "penalty" },
				},
				makeRuntime([pc, npc], {
					isGm: false,
					ruleState: adj1.ruleState,
					random: scriptedRandom([]),
				}),
			),
		).rejects.toThrow("already been adjusted");

		// Spend luck 11 (86 -> 75), roll damage, GM applies damage -> verify non-GM projection redacts private fields
		const luckRes = await rule.applyRuleAction(
			{
				action: "attack-spend-luck",
				characterId: "pc-1",
				input: { attackId: card.id, side: "attack", points: 11 },
			},
			makeRuntime([pc, npc], {
				isGm: false,
				ruleState: adj1.ruleState,
				random: scriptedRandom([]),
			}),
		);
		const dmgRes = await rule.applyRuleAction(
			{ action: "attack-roll-damage", characterId: "pc-1", input: { attackId: card.id } },
			makeRuntime([pc, npc], {
				isGm: false,
				ruleState: luckRes.ruleState,
				random: scriptedRandom([6]),
			}),
		);
		const applyRes = await rule.applyRuleAction(
			{ action: "attack-apply-damage", input: { attackId: card.id } },
			makeRuntime([pc, npc], {
				isGm: true,
				ruleState: dmgRes.ruleState,
				random: scriptedRandom([]),
			}),
		);

		const gmView = rule.viewRuleState(applyRes.ruleState, {
			isGm: true,
			characterIds: [],
		});
		const playerView = rule.viewRuleState(applyRes.ruleState, {
			isGm: false,
			characterIds: ["pc-1"],
		});
		const gmCard = coc7e.readCoc7eRuleState(gmView).attacks[0]!;
		const plCard = coc7e.readCoc7eRuleState(playerView).attacks[0]!;

		// GM sees full resource values
		expect(gmCard.ranged?.shots[0]?.roll.luckAfter).toBe(49);
		expect(gmCard.ranged?.shots[0]?.damage?.hpAfter).toBe(9);
		expect(gmCard.ranged?.ammoAfter).toBe(5);

		// Non-GM view redacts luckBefore/luckAfter, hpBefore/hpAfter, armorDefault, ammoAfter
		expect(plCard.attackRoll.luckBefore).toBeUndefined();
		expect(plCard.attackRoll.luckAfter).toBeUndefined();
		expect(plCard.ranged?.shots[0]?.roll.luckBefore).toBeUndefined();
		expect(plCard.ranged?.shots[0]?.roll.luckAfter).toBeUndefined();
		expect(plCard.ranged?.shots[0]?.damage?.hpBefore).toBeUndefined();
		expect(plCard.ranged?.shots[0]?.damage?.hpAfter).toBeUndefined();
		expect(plCard.ranged?.shots[0]?.damage?.armorDefault).toBeNull();
		expect(plCard.ranged?.ammoBefore).toBeUndefined();
		expect(plCard.ranged?.ammoAfter).toBeUndefined();
		// Public settlement values remain visible
		expect(plCard.ranged?.shots[0]?.roll.luckSpent).toBe(11);
		expect(plCard.ranged?.shots[0]?.damage?.finalDamage).toBe(3);
	});

	test("weapon capability validation blocks impossible combos, single multi-target abuse, preserves custom fallback, and redacts reload event", async () => {
		const actor = makeCharacter("pc-1", "调查员", "pc", {
			skills: {
				"格斗(斗殴)": 70,
				"射击(手枪)": 75,
				"射击(步枪/霰弹枪)": 75,
				"射击(冲锋枪)": 75,
				外星射线: 60,
			},
			weapons: [
				{
					name: "练习棍",
					skillKey: "格斗(斗殴)",
					damage: "1d6",
					range: "接触",
					attacks: "1",
					ammo: null,
					malfunction: null,
					impale: false,
					applyDamageBonus: true,
				},
				{
					name: ".38左轮手枪",
					skillKey: "射击(手枪)",
					damage: "1d10",
					range: "15m",
					attacks: "1(3)",
					ammo: 6,
					malfunction: 100,
					impale: true,
					applyDamageBonus: false,
				},
				{
					name: "栓动步枪",
					skillKey: "射击(步枪/霰弹枪)",
					damage: "2d6+4",
					range: "110m",
					attacks: "1",
					ammo: 5,
					malfunction: 100,
					impale: true,
					applyDamageBonus: false,
				},
				{
					name: "自定义神秘武器",
					skillKey: "外星射线",
					damage: "2d6",
					range: "30m",
					attacks: "",
					ammo: null,
					malfunction: null,
					impale: false,
					applyDamageBonus: false,
				},
			],
		});
		const target1 = makeCharacter("npc-1", "敌人甲", "npc");
		const target2 = makeCharacter("npc-2", "敌人乙", "npc");

		// 1. Melee club cannot fire full_auto or single firearm mode
		await expect(
			rule.applyRuleAction(
				{
					action: "attack-start",
					characterId: "pc-1",
					input: {
						mode: "ranged",
						fireMode: "full_auto",
						weaponIndex: 0,
						targetCharacterId: "npc-1",
					},
				},
				makeRuntime([actor, target1], {
					isGm: false,
					ruleState: null,
					random: scriptedRandom([1, 1]),
				}),
			),
		).rejects.toThrow("does not support fire mode");

		// 2. 1(3) handgun cannot fire full_auto or burst, and multi_shot > 3 is rejected
		await expect(
			rule.applyRuleAction(
				{
					action: "attack-start",
					characterId: "pc-1",
					input: {
						mode: "ranged",
						fireMode: "full_auto",
						weaponIndex: 1,
						targetCharacterId: "npc-1",
					},
				},
				makeRuntime([actor, target1], {
					isGm: false,
					ruleState: null,
					random: scriptedRandom([1, 1]),
				}),
			),
		).rejects.toThrow("does not support fire mode");

		await expect(
			rule.applyRuleAction(
				{
					action: "attack-start",
					characterId: "pc-1",
					input: {
						mode: "ranged",
						fireMode: "multi_shot",
						shotCount: 4,
						weaponIndex: 1,
						targetCharacterId: "npc-1",
					},
				},
				makeRuntime([actor, target1], {
					isGm: false,
					ruleState: null,
					random: scriptedRandom([1, 1]),
				}),
			),
		).rejects.toThrow("exceeds weapon limit (3)");

		// 3. Bolt-action rifle ("1") cannot use multi_shot
		await expect(
			rule.applyRuleAction(
				{
					action: "attack-start",
					characterId: "pc-1",
					input: {
						mode: "ranged",
						fireMode: "multi_shot",
						shotCount: 2,
						weaponIndex: 2,
						targetCharacterId: "npc-1",
					},
				},
				makeRuntime([actor, target1], {
					isGm: false,
					ruleState: null,
					random: scriptedRandom([1, 1]),
				}),
			),
		).rejects.toThrow("does not support fire mode");

		// 4. Single shot cannot select multiple targets to bypass fire rate
		await expect(
			rule.applyRuleAction(
				{
					action: "attack-start",
					characterId: "pc-1",
					input: {
						mode: "ranged",
						fireMode: "single",
						weaponIndex: 1,
						targetCharacterIds: ["npc-1", "npc-2"],
					},
				},
				makeRuntime([actor, target1, target2], {
					isGm: false,
					ruleState: null,
					random: scriptedRandom([1, 1]),
				}),
			),
		).rejects.toThrow("only target one character");

		// 5. Custom weapon with unrecognized/empty attacks keeps custom adjudication
		const customRes = await rule.applyRuleAction(
			{
				action: "attack-start",
				characterId: "pc-1",
				input: {
					mode: "ranged",
					fireMode: "burst",
					weaponIndex: 3,
					targetCharacterId: "npc-1",
				},
			},
			makeRuntime([actor, target1], {
				isGm: false,
				ruleState: null,
				random: scriptedRandom([2, 3]),
			}),
		);
		expect(coc7e.readCoc7eRuleState(customRes.ruleState).attacks).toHaveLength(1);

		// 6. Reload public rule:event does NOT expose ammo numbers
		actor.state = { ...actor.state, weaponAmmo: { "1": 2 } };
		const reloadRes = await rule.applyRuleAction(
			{ action: "attack-reload", characterId: "pc-1", input: { weaponIndex: 1 } },
			makeRuntime([actor, target1], {
				isGm: false,
				ruleState: null,
				random: scriptedRandom([]),
			}),
		);
		const reloadEventPayload = reloadRes.events?.[0]?.kind === "rule"
			? (reloadRes.events[0].payload as Record<string, unknown>)
			: {};
		expect(reloadEventPayload.weaponName).toBe(".38左轮手枪");
		expect(reloadEventPayload.ammoBefore).toBeUndefined();
		expect(reloadEventPayload.ammoAfter).toBeUndefined();
		expect(reloadEventPayload.capacity).toBeUndefined();
	});
});
