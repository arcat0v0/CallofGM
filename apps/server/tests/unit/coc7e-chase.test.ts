import { describe, expect, test } from "bun:test";
import { coc7e } from "@cogm/shared";
import { Coc7eRuleSystem } from "@/rules/coc7e";
import type { RuleRuntime, RuntimeCharacter } from "@/rules/rule-system";
import { ScriptedRandomSource } from "../helpers/setup";

type Actor = RuntimeCharacter<
	coc7e.Coc7eCharacterSheet,
	coc7e.CharacterSessionState
>;

function makeActor(
	id: string,
	name: string,
	kind: "pc" | "npc",
	attrs: { str: number; siz: number; dex: number; con: number; age?: number },
): Actor {
	const rule = new Coc7eRuleSystem();
	const blank = rule.createEmptySheet();
	const sheet = coc7e.Coc7eCharacterSheet.parse({
		...blank,
		profile: {
			...blank.profile,
			age: attrs.age ?? 25,
		},
		attributes: {
			...blank.attributes,
			str: attrs.str,
			siz: attrs.siz,
			dex: attrs.dex,
			con: attrs.con,
		},
		skills: {
			...blank.skills,
			dodge: 40,
			"drive-auto": 55,
			brawl: 60,
		},
		weapons: [
			{
				name: "短棍",
				skillKey: "brawl",
				damage: "1d6",
				range: "近战",
				attacksPerRound: "1",
				ammo: null,
				malfunction: 100,
			},
		],
	});
	return {
		id,
		name,
		kind,
		sheet,
		state: rule.initializeSessionState(sheet),
	};
}

function makeRuntime(
	actors: Actor[],
	rolls: number[],
	extra: Partial<
		RuleRuntime<coc7e.Coc7eCharacterSheet, coc7e.CharacterSessionState>
	> = {},
): RuleRuntime<coc7e.Coc7eCharacterSheet, coc7e.CharacterSessionState> {
	let serial = 0;
	return {
		isGm: true,
		requested: false,
		hidden: false,
		ruleState: null,
		now: 1_000_000,
		random: new ScriptedRandomSource(rolls),
		newId: () => `chase-${++serial}`,
		findCharacter: async (id) => actors.find((a) => a.id === id) ?? null,
		recentCheckEvents: async () => [],
		...extra,
	};
}

describe("CoC 7e chase full-stack rules", () => {
	const rule = new Coc7eRuleSystem();

	// Pursuer: STR 70 > SIZ 50 and DEX 80 > SIZ 50 => base MOV 9, DEX 80, CON 60
	const pursuer = makeActor("pursuer-1", "追逐者", "npc", {
		str: 70,
		siz: 50,
		dex: 80,
		con: 60,
	});
	// Prey: STR 60 >= SIZ 60 and DEX 60 >= SIZ 60 => base MOV 8, DEX 60, CON 60
	const prey = makeActor("prey-1", "逃者", "pc", {
		str: 60,
		siz: 60,
		dex: 60,
		con: 60,
	});

	test("init CON checks adjust MOV, eligibility flags, 9-slot track, DEX order, actions, cautious cross-round bonus, and next-round confirmation", async () => {
		expect(coc7e.deriveCoc7eSheetStats(pursuer.sheet).mov).toBe(9);
		expect(coc7e.deriveCoc7eSheetStats(prey.sheet).mov).toBe(8);

		// 1) Default (allowFasterPrey=false): pursuer CON 60 rolls 88 (fail -> MOV 8), prey CON 60 rolls 02 (extreme -> MOV 9)
		const strictInit = await rule.applyRuleAction(
			{
				action: "chase-init",
				input: {
					mode: "foot",
					startingGap: 2,
					startIndex: 0,
					locationCount: 7,
					allowFasterPrey: false,
					allowSlowerPursuer: false,
					participants: [
						{ characterId: pursuer.id, role: "pursuer" },
						{ characterId: prey.id, role: "prey" },
					],
				},
			},
			makeRuntime([pursuer, prey], [88, 2]),
		);
		const strictChase = coc7e.readCoc7eRuleState(strictInit.ruleState).chase!;
		expect(strictChase.locations).toHaveLength(9); // 0 + 2 + 7 = 9
		expect(strictChase.participants.find((p) => p.characterId === pursuer.id)?.adjustedMov).toBe(8);
		expect(strictChase.participants.find((p) => p.characterId === prey.id)?.adjustedMov).toBe(9);
		expect(strictChase.participants.find((p) => p.characterId === prey.id)?.status).toBe("escaped");

		// 2) With allowFasterPrey=true & allowSlowerPursuer=true: both participate!
		const initRes = await rule.applyRuleAction(
			{
				action: "chase-init",
				input: {
					name: "码头夜追",
					mode: "foot",
					startingGap: 2,
					startIndex: 0,
					locationCount: 7,
					allowFasterPrey: true,
					allowSlowerPursuer: true,
					participants: [
						{ characterId: pursuer.id, role: "pursuer" },
						{ characterId: prey.id, role: "prey" },
					],
				},
			},
			makeRuntime([pursuer, prey], [88, 2]),
		);
		let ruleState = initRes.ruleState;
		let chase = coc7e.readCoc7eRuleState(ruleState).chase!;
		expect(chase.phase).toBe("setup");
		expect(chase.locations).toHaveLength(9);
		// DEX order: pursuer (80) before prey (60)
		expect(chase.participants.map((p) => p.characterId)).toEqual([
			pursuer.id,
			prey.id,
		]);
		expect(chase.participants[0]).toMatchObject({
			position: 0,
			baseMov: 9,
			adjustedMov: 8,
			actionsPerRound: 1, // 1 + 8 - 8
			status: "active",
		});
		expect(chase.participants[1]).toMatchObject({
			position: 2,
			baseMov: 8,
			adjustedMov: 9,
			actionsPerRound: 2, // 1 + 9 - 8
			status: "active",
		});

		// 3) Confirm start
		const startRes = await rule.applyRuleAction(
			{ action: "chase-start" },
			makeRuntime([pursuer, prey], [], { ruleState }),
		);
		ruleState = startRes.ruleState;
		chase = coc7e.readCoc7eRuleState(ruleState).chase!;
		expect(chase.phase).toBe("active");
		expect(chase.round).toBe(1);
		expect(chase.turnIndex).toBe(0);

		// 4) Non-acting player cannot move out of turn
		await expect(
			rule.applyRuleAction(
				{
					action: "chase-move",
					characterId: prey.id,
					input: { direction: "forward" },
				},
				makeRuntime([pursuer, prey], [], { isGm: false, ruleState }),
			),
		).rejects.toThrow("not this character's turn");

		// 5) Pursuer moves forward (1 -> 0 actions) -> auto-switches to prey (turnIndex 1)
		const moveRes = await rule.applyRuleAction(
			{
				action: "chase-move",
				characterId: pursuer.id,
				input: { direction: "forward" },
			},
			makeRuntime([pursuer, prey], [], { ruleState }),
		);
		ruleState = moveRes.ruleState;
		chase = coc7e.readCoc7eRuleState(ruleState).chase!;
		expect(chase.participants[0]?.position).toBe(1);
		expect(chase.participants[0]?.actionsRemaining).toBe(0);
		expect(chase.turnIndex).toBe(1);

		// 6) Prey (player authorized on own turn) uses cautious approach -> spends 1 action, banks +1 bonus die
		const cautiousRes = await rule.applyRuleAction(
			{
				action: "chase-cautious",
				characterId: prey.id,
				input: { advance: false },
			},
			makeRuntime([pursuer, prey], [], { isGm: false, ruleState }),
		);
		ruleState = cautiousRes.ruleState;
		chase = coc7e.readCoc7eRuleState(ruleState).chase!;
		expect(chase.participants[1]?.actionsRemaining).toBe(1);
		expect(chase.participants[1]?.cautiousBonusDice).toBe(1);

		// 7) Next round without force rejected when prey still has 1 unspent action
		await expect(
			rule.applyRuleAction(
				{ action: "chase-next-round", input: { force: false } },
				makeRuntime([pursuer, prey], [], { ruleState }),
			),
		).rejects.toThrow("unspent actions");

		// 8) Next round with force=true resets actions and preserves cautiousBonusDice across rounds!
		const nextRoundRes = await rule.applyRuleAction(
			{ action: "chase-next-round", input: { force: true } },
			makeRuntime([pursuer, prey], [], { ruleState }),
		);
		ruleState = nextRoundRes.ruleState;
		chase = coc7e.readCoc7eRuleState(ruleState).chase!;
		expect(chase.round).toBe(2);
		expect(chase.turnIndex).toBe(0);
		expect(chase.participants[0]?.actionsRemaining).toBe(1);
		expect(chase.participants[1]?.actionsRemaining).toBe(2);
		expect(chase.participants[1]?.cautiousBonusDice).toBe(1);
	});

	test("obstacle/hazard check consumes cautious bonus die, applies failure action cost and HP damage, and hides secret hazards from players", async () => {
		const initRes = await rule.applyRuleAction(
			{
				action: "chase-init",
				input: {
					mode: "vehicle",
					startingGap: 1,
					startIndex: 0,
					locationCount: 4,
					allowFasterPrey: true,
					allowSlowerPursuer: true,
					participants: [
						{ characterId: pursuer.id, role: "pursuer", vehicleMov: 10, hidden: true },
						{ characterId: prey.id, role: "prey", vehicleMov: 10 },
					],
				},
			},
			makeRuntime([pursuer, prey], [30, 30]),
		);
		let ruleState = initRes.ruleState;

		// Configure location #1 as a hidden hazard with 1d4 damage and 1 extra action cost
		const setLocRes = await rule.applyRuleAction(
			{
				action: "chase-set-location",
				input: {
					index: 1,
					name: "油渍急弯",
					kind: "hazard",
					skillKey: "skill:drive-auto",
					difficulty: "regular",
					extraActionCost: 1,
					damageFormula: "1d4",
					hidden: true,
				},
			},
			makeRuntime([pursuer, prey], [], { ruleState }),
		);
		ruleState = setLocRes.ruleState;

		// Non-GM view filters hidden participant & masks hidden hazard!
		const playerState = rule.viewRuleState(ruleState, {
			isGm: false,
			characterIds: [prey.id],
		});
		const playerChase = coc7e.readCoc7eRuleState(playerState).chase!;
		expect(playerChase.participants).toHaveLength(1);
		expect(playerChase.participants[0]?.characterId).toBe(prey.id);
		expect(playerChase.locations[1]?.kind).toBe("normal");
		expect(playerChase.locations[1]?.damageFormula).toBeUndefined();

		// Start chase & bank cautious bonus die for prey, then fail hazard check
		const startRes = await rule.applyRuleAction(
			{ action: "chase-start" },
			makeRuntime([pursuer, prey], [], { ruleState }),
		);
		ruleState = startRes.ruleState;

		// GM updates prey to have 2 actions and 1 cautious bonus die at location #1
		const patchRes = await rule.applyRuleAction(
			{
				action: "chase-update-participant",
				characterId: prey.id,
				input: { actionsRemaining: 2, cautiousBonusDice: 1 },
			},
			makeRuntime([pursuer, prey], [], { ruleState }),
		);
		ruleState = patchRes.ruleState;

		// Roll hazard check: units=9, tens=[8, 7] -> bonus picks 79 > 55 (failure!), damage 1d4 -> 3
		const hazardRes = await rule.applyRuleAction(
			{
				action: "chase-hazard-check",
				characterId: prey.id,
				input: { locationIndex: 1, useCautiousBonus: true },
			},
			makeRuntime([pursuer, prey], [9, 8, 7, 3], { ruleState }),
		);
		const afterChase = coc7e.readCoc7eRuleState(hazardRes.ruleState).chase!;
		const preyAfter = afterChase.participants.find((p) => p.characterId === prey.id)!;
		expect(preyAfter.cautiousBonusDice).toBe(0); // consumed
		expect(preyAfter.actionsRemaining).toBe(1); // 2 - 1 extraActionCost
		expect(hazardRes.mutations?.[0]?.characterId).toBe(prey.id);
		expect(hazardRes.mutations?.[0]?.state.hp).toBe(prey.state.hp - 3);
	});

	test("encounter, attack card, and chase coexist across actions and reconnect projection", async () => {
		// 1) Start combat encounter
		const encRes = await rule.applyRuleAction(
			{
				action: "encounter-start",
				input: { characterIds: [pursuer.id, prey.id] },
			},
			makeRuntime([pursuer, prey], []),
		);
		let ruleState = encRes.ruleState;

		// 2) Start melee attack (persists into ruleState.attacks)
		const atkRes = await rule.applyRuleAction(
			{
				action: "attack-start",
				characterId: pursuer.id,
				input: {
					mode: "melee",
					weaponIndex: 0,
					targetCharacterId: prey.id,
				},
			},
			makeRuntime([pursuer, prey], [3, 5], { ruleState }),
		);
		ruleState = atkRes.ruleState;

		// 3) Init and start chase alongside active encounter and attack!
		const chaseInit = await rule.applyRuleAction(
			{
				action: "chase-init",
				input: {
					mode: "foot",
					startingGap: 2,
					startIndex: 0,
					locationCount: 5,
					allowFasterPrey: true,
					allowSlowerPursuer: true,
					participants: [
						{ characterId: pursuer.id, role: "pursuer" },
						{ characterId: prey.id, role: "prey" },
					],
				},
			},
			makeRuntime([pursuer, prey], [50, 50], { ruleState }),
		);
		ruleState = chaseInit.ruleState;

		const chaseStart = await rule.applyRuleAction(
			{ action: "chase-start" },
			makeRuntime([pursuer, prey], [], { ruleState }),
		);
		ruleState = chaseStart.ruleState;

		// 4) Advance encounter turn -> must preserve both attacks AND chase!
		const encNext = await rule.applyRuleAction(
			{ action: "encounter-next" },
			makeRuntime([pursuer, prey], [], { ruleState }),
		);
		ruleState = encNext.ruleState;

		// 5) Reveal attack -> must preserve both encounter AND chase!
		const attackId = coc7e.readCoc7eRuleState(ruleState).attacks[0]!.id;
		const revealRes = await rule.applyRuleAction(
			{ action: "attack-reveal", characterId: pursuer.id, input: { attackId } },
			makeRuntime([pursuer, prey], [], { ruleState }),
		);
		ruleState = revealRes.ruleState;

		// 6) Verify all three coexist in raw state and in reconnect viewRuleState
		const combined = coc7e.readCoc7eRuleState(ruleState);
		expect(combined.encounter?.combatants).toHaveLength(2);
		expect(combined.attacks).toHaveLength(1);
		expect(combined.chase?.phase).toBe("active");

		const reconnected = coc7e.readCoc7eRuleState(
			rule.viewRuleState(ruleState, {
				isGm: false,
				characterIds: [prey.id],
			}),
		);
		expect(reconnected.encounter?.combatants).toHaveLength(2);
		expect(reconnected.attacks).toHaveLength(1);
		expect(reconnected.chase?.phase).toBe("active");

		// 7) End chase -> encounter and attacks remain intact
		const endChase = await rule.applyRuleAction(
			{ action: "chase-end" },
			makeRuntime([pursuer, prey], [], { ruleState }),
		);
		const afterEnd = coc7e.readCoc7eRuleState(endChase.ruleState);
		expect(afterEnd.chase).toBeNull();
		expect(afterEnd.encounter?.combatants).toHaveLength(2);
		expect(afterEnd.attacks).toHaveLength(1);
	});

	test("regression: sheet-derived MOV without overrides produces finite CON check, MOV, actions, and survives JSON roundtrip", async () => {
		// Build realistic sheets with no baseMovOverride / no vehicleMov, including null age and movementModifier
		const blank = rule.createEmptySheet();
		const fastNpcSheet = coc7e.Coc7eCharacterSheet.parse({
			...blank,
			age: null,
			movementModifier: 0,
			attributes: { ...blank.attributes, str: 70, siz: 50, dex: 80, con: 60 },
		});
		const elderPcSheet = coc7e.Coc7eCharacterSheet.parse({
			...blank,
			age: 45, // -1 age penalty: base 8 - 1 + 0 = 7
			movementModifier: 0,
			attributes: { ...blank.attributes, str: 60, siz: 60, dex: 65, con: 50 },
		});
		const npc: Actor = {
			id: "rt-pursuer",
			name: "无年龄NPC",
			kind: "npc",
			sheet: fastNpcSheet,
			state: rule.initializeSessionState(fastNpcSheet),
		};
		const pc: Actor = {
			id: "rt-prey",
			name: "中年调查员",
			kind: "pc",
			sheet: elderPcSheet,
			state: rule.initializeSessionState(elderPcSheet),
		};

		// No baseMovOverride, no vehicleMov
		const initRes = await rule.applyRuleAction(
			{
				action: "chase-init",
				input: {
					mode: "foot",
					startingGap: 2,
					startIndex: 0,
					locationCount: 7,
					allowFasterPrey: true,
					allowSlowerPursuer: true,
					participants: [
						{ characterId: npc.id, role: "pursuer" },
						{ characterId: pc.id, role: "prey" },
					],
				},
			},
			// NPC CON 60 rolls 55 (regular success -> +0 => MOV 9)
			// PC CON 50 rolls 08 (extreme success <= 10 -> +1 => MOV 7 + 1 = 8)
			makeRuntime([npc, pc], [55, 8]),
		);

		// Simulate SQLite JSON persistence roundtrip
		const afterInitJson = JSON.parse(JSON.stringify(initRes.ruleState));
		const afterInit = coc7e.readCoc7eRuleState(afterInitJson);
		expect(afterInit.chase).not.toBeNull();
		const parsedInitChase = coc7e.Coc7eChaseState.parse(afterInit.chase);

		const npcInit = parsedInitChase.participants.find((p) => p.characterId === npc.id)!;
		const pcInit = parsedInitChase.participants.find((p) => p.characterId === pc.id)!;
		expect(npcInit.baseMov).toBe(9);
		expect(npcInit.adjustedMov).toBe(9);
		expect(npcInit.setupCheck).toEqual({
			skillKey: "con",
			target: 60,
			roll: 55,
			outcome: "regular_success",
			movDelta: 0,
		});
		expect(npcInit.actionsPerRound).toBe(2); // 1 + 9 - 8
		expect(npcInit.actionsRemaining).toBe(2);

		expect(pcInit.baseMov).toBe(7);
		expect(pcInit.adjustedMov).toBe(8);
		expect(pcInit.setupCheck).toEqual({
			skillKey: "con",
			target: 50,
			roll: 8,
			outcome: "extreme_success",
			movDelta: 1,
		});
		expect(pcInit.actionsPerRound).toBe(1); // 1 + 8 - 8
		expect(pcInit.actionsRemaining).toBe(1);

		// Confirm start from roundtripped JSON state, then roundtrip again
		const startRes = await rule.applyRuleAction(
			{ action: "chase-start" },
			makeRuntime([npc, pc], [], { ruleState: afterInitJson }),
		);
		const afterStartJson = JSON.parse(JSON.stringify(startRes.ruleState));
		const afterStart = coc7e.readCoc7eRuleState(afterStartJson);
		expect(afterStart.chase?.phase).toBe("active");
		expect(afterStart.chase?.round).toBe(1);

		// Player reconnect snapshot projection + JSON roundtrip preserves chase & finite numbers
		const playerSnapJson = JSON.parse(
			JSON.stringify(
				rule.viewRuleState(afterStartJson, {
					isGm: false,
					characterIds: [pc.id],
				}),
			),
		);
		const playerRead = coc7e.readCoc7eRuleState(playerSnapJson);
		expect(playerRead.chase).not.toBeNull();
		expect(playerRead.chase?.participants.every((p) => Number.isInteger(p.baseMov) && Number.isInteger(p.actionsPerRound))).toBe(true);
	});
});
