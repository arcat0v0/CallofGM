import { coc7e } from "@cogm/shared";
import { AppError } from "@/platform/errors/app-error";
import type { RandomSource } from "@/platform/ports";
import type {
	RuleActionResult,
	RuleRuntime,
	RuntimeCharacter,
} from "@/rules/rule-system";
import type { Coc7eCombatHelpers } from "./combat";
import { resolveRelationDistanceMeters } from "./map-spatial";
import {
	appendCombatDie,
	applyLuckToCombatRoll,
	projectAttackCardForViewer,
	resolveCombatSkillTarget,
	resolveWeaponSnapshot,
	rollCoc7eWeaponDamage,
	rollCombatD100,
	upsertAttack,
} from "./combat";

type Character = RuntimeCharacter<
	coc7e.Coc7eCharacterSheet,
	coc7e.CharacterSessionState
>;
type Runtime = RuleRuntime<
	coc7e.Coc7eCharacterSheet,
	coc7e.CharacterSessionState
>;

function forbidden(message: string): never {
	throw new AppError("FORBIDDEN", message, 403);
}

function badRequest(message: string, code = "VALIDATION_FAILED"): never {
	throw new AppError(code, message, 400);
}

function conflict(message: string, code = "CONFLICT"): never {
	throw new AppError(code, message, 409);
}

function defaultThrownWeapon(): coc7e.Coc7eAttackWeaponSnapshot {
	return {
		weaponIndex: null,
		name: "投掷物",
		skillKey: "投掷",
		damage: "1d3",
		impale: false,
		applyDamageBonus: true,
		damageBonusMode: "half",
		range: "STR/5米",
		malfunction: null,
	};
}

function aggregateRangedCardPhase(
	hidden: boolean,
	shots: readonly coc7e.Coc7eRangedShot[],
): coc7e.Coc7eAttackPhase {
	if (hidden) return "rolled";
	if (shots.some((s) => s.phase === "damage_pending")) return "damage_pending";
	if (shots.some((s) => s.phase === "damage_rolled")) return "damage_rolled";
	if (shots.some((s) => s.phase === "damage_applied")) return "damage_applied";
	return "resolved";
}

function findShot(
	card: coc7e.Coc7eAttackCard,
	shotId?: string,
): coc7e.Coc7eRangedShot {
	const shots = card.ranged?.shots ?? [];
	const found = shotId
		? shots.find((s) => s.shotId === shotId)
		: shots[0];
	if (!found) {
		badRequest("Ranged shot not found on attack card");
	}
	return found;
}

function replaceShot(
	card: coc7e.Coc7eAttackCard,
	updatedShot: coc7e.Coc7eRangedShot,
	now: number,
): coc7e.Coc7eAttackCard {
	const shots = (card.ranged?.shots ?? []).map((s) =>
		s.shotId === updatedShot.shotId ? updatedShot : s,
	);
	const phase = aggregateRangedCardPhase(card.hidden, shots);
	const primaryShot = shots[0];
	return {
		...card,
		phase,
		attackRoll: primaryShot ? primaryShot.roll : card.attackRoll,
		winner: shots.some((s) => s.hitsCount > 0) ? "attacker" : "none",
		damage: shots.length === 1 ? (primaryShot?.damage ?? null) : card.damage,
		ranged: card.ranged ? { ...card.ranged, shots } : card.ranged,
		updatedAt: now,
	};
}

export async function startRangedAttack(
	action: Extract<coc7e.Coc7eRuleAction, { action: "attack-start" }>,
	runtime: Runtime,
	helpers: Coc7eCombatHelpers,
	encounter: coc7e.Coc7eEncounterState | null,
	attacks: readonly coc7e.Coc7eAttackCard[],
	extras: Record<string, unknown>,
	now: number,
): Promise<RuleActionResult<coc7e.CharacterSessionState>> {
	const hidden = action.input.hidden === true;
	if (hidden && !runtime.isGm) {
		forbidden("Only the GM can initiate hidden attacks");
	}
	const attacker = await helpers.requireCharacter(runtime, action.characterId);
	if (
		action.input.weaponIndex == null &&
		action.input.fireMode !== "thrown"
	) {
		badRequest(
			"A ranged weapon must be selected for firearm attacks",
			"WEAPON_REQUIRED",
		);
	}
	const weapon =
		action.input.weaponIndex == null && action.input.fireMode === "thrown"
			? defaultThrownWeapon()
			: resolveWeaponSnapshot(attacker, action.input.weaponIndex);
	const sheetWeapon =
		weapon.weaponIndex !== null
			? (attacker.sheet.weapons[weapon.weaponIndex] ?? null)
			: null;
	const caps = coc7e.coc7eWeaponCapabilities(sheetWeapon);
	const fireMode: coc7e.Coc7eFireMode =
		action.input.fireMode ?? caps.defaultFireMode;
	if (!caps.allowedFireModes.includes(fireMode)) {
		badRequest(
			`Weapon "${weapon.name}" does not support fire mode "${fireMode}"`,
			"FIRE_MODE_NOT_ALLOWED",
		);
	}

	const rawTargetIds = action.input.targetCharacterIds?.length
		? action.input.targetCharacterIds
		: action.input.targetCharacterId
			? [action.input.targetCharacterId]
			: [];

	const mapInfo =
		!runtime.isGm && runtime.mapTargets ? await runtime.mapTargets({}) : null;
	const targets: Character[] = [];
	for (const tid of rawTargetIds) {
		if (tid === attacker.id) {
			badRequest("Cannot target self with a ranged attack");
		}
		const target = await helpers.requireCharacter(runtime, tid);
		if (
			mapInfo !== null &&
			target.kind === "npc" &&
			!mapInfo.visible.includes(target.id)
		) {
			forbidden("Target is not visible on the current map");
		}
		targets.push(target);
	}

	const skillTarget = resolveCombatSkillTarget(attacker, weapon.skillKey);
	const ammoCapacity = sheetWeapon?.ammo ?? null;
	const ammoBefore = coc7e.readWeaponAmmo(
		attacker.state.weaponAmmo,
		weapon.weaponIndex,
		ammoCapacity,
	);

	// 构造每次检定计划（严格校验武器射速与目标数，禁止单发多目标变相连射）
	interface ShotPlan {
		target: Character | null;
		roundsFired: number;
		extraPenalty: number;
	}
	const plans: ShotPlan[] = [];
	if (fireMode === "single" || fireMode === "thrown") {
		if (targets.length > 1) {
			badRequest(
				"Single shot or thrown attacks may only target one character",
				"TOO_MANY_TARGETS",
			);
		}
		plans.push({
			target: targets[0] ?? null,
			roundsFired: 1,
			extraPenalty: 0,
		});
	} else if (fireMode === "multi_shot") {
		const requestedCount =
			action.input.shotCount ??
			Math.min(caps.maxMultiShot, Math.max(2, targets.length));
		if (requestedCount < 2) {
			badRequest("Multi-shot requires at least 2 shots", "FIRE_RATE_EXCEEDED");
		}
		if (requestedCount > caps.maxMultiShot) {
			badRequest(
				`Shot count ${requestedCount} exceeds weapon limit (${caps.maxMultiShot})`,
				"FIRE_RATE_EXCEEDED",
			);
		}
		if (targets.length > requestedCount) {
			badRequest(
				"Target count exceeds multi-shot count",
				"TOO_MANY_TARGETS",
			);
		}
		for (let i = 0; i < requestedCount; i++) {
			plans.push({
				target:
					targets.length > 0 ? (targets[i % targets.length] ?? null) : null,
				roundsFired: 1,
				// CoC 7e 多次射击每发附带 1 颗惩罚骰（可抵消贴身奖励骰）
				extraPenalty: 1,
			});
		}
	} else if (fireMode === "burst") {
		if (targets.length > 1) {
			badRequest(
				"Burst fire may only target one character",
				"TOO_MANY_TARGETS",
			);
		}
		const rounds = action.input.burstRounds ?? caps.defaultBurstRounds;
		if (caps.fixedBurstRounds !== undefined && rounds !== caps.fixedBurstRounds) {
			badRequest("Burst size does not match the weapon", "FIRE_RATE_EXCEEDED");
		}
		if (rounds < 2 || rounds > 3) {
			badRequest("Burst rounds must be between 2 and 3", "FIRE_RATE_EXCEEDED");
		}
		plans.push({
			target: targets[0] ?? null,
			roundsFired: rounds,
			extraPenalty: 0,
		});
	} else {
		// full_auto
		const roundsPerVolley = Math.max(
			3,
			Math.min(
				30,
				action.input.burstRounds ?? coc7e.coc7eFullAutoVolleySize(skillTarget),
			),
		);
		const volleyCount = Math.max(
			1,
			Math.min(coc7e.MAX_ATTACK_SHOTS, action.input.shotCount ?? Math.max(1, targets.length)),
		);
		if (targets.length > volleyCount) {
			badRequest(
				"Target count exceeds full-auto volley count",
				"TOO_MANY_TARGETS",
			);
		}
		for (let i = 0; i < volleyCount; i++) {
			plans.push({
				target:
					targets.length > 0 ? (targets[i % targets.length] ?? null) : null,
				roundsFired: roundsPerVolley,
				extraPenalty: i,
			});
		}
	}

	const plannedAmmo = plans.reduce((sum, p) => sum + p.roundsFired, 0);
	if (ammoBefore !== null && ammoBefore < plannedAmmo) {
		badRequest(
			`Insufficient ammo: need ${plannedAmmo}, remaining ${ammoBefore}`,
			"INSUFFICIENT_AMMO",
		);
	}

	const mods = coc7e.Coc7eRangedModifiers.parse(action.input.modifiers ?? {});
	const mapSpatial =
		targets.length > 0 && runtime.mapSpatial
			? await runtime.mapSpatial({
					originCharacterId: attacker.id,
					targetCharacterIds: targets.map((t) => t.id),
				})
			: null;
	const shots: coc7e.Coc7eRangedShot[] = [];
	let ammoSpent = 0;

	for (let i = 0; i < plans.length; i++) {
		const plan = plans[i]!;
		const measuredMeters = plan.target
			? resolveRelationDistanceMeters(mapSpatial?.targets[plan.target.id])
			: undefined;
		const distanceMeters =
			measuredMeters !== undefined
				? measuredMeters
				: plan.target && action.input.targetDistances?.[plan.target.id] !== undefined
					? action.input.targetDistances[plan.target.id]!
					: (action.input.distanceMeters ?? null);

		const bandInfo = coc7e.evaluateCoc7eRangedBand({
			distanceMeters,
			rangeBandOverride:
				measuredMeters !== undefined ? null : (action.input.rangeBand ?? null),
			weaponRange: weapon.range,
			weaponDamage: weapon.damage,
			fireMode,
			attackerStr: attacker.sheet.attributes.str,
			attackerDex: attacker.sheet.attributes.dex,
		});
		if (bandInfo.outOfRange) {
			badRequest("Target is out of weapon range", "OUT_OF_RANGE");
		}

		const pointBlankApplied =
			measuredMeters !== undefined
				? bandInfo.pointBlankBonus
				: bandInfo.pointBlankBonus || (mods.pointBlank && fireMode !== "thrown");
		const bonusRaw =
			action.input.bonusDice +
			(pointBlankApplied ? 1 : 0) +
			(mods.aiming ? 1 : 0) +
			(mods.largeTarget ? 1 : 0);
		const penaltyRaw =
			action.input.penaltyDice +
			(mods.cover ? 1 : 0) +
			(mods.movingTarget ? 1 : 0) +
			(mods.firingIntoMelee ? 1 : 0) +
			plan.extraPenalty;
		const net = Math.max(-2, Math.min(2, bonusRaw - penaltyRaw));
		const effectiveBonus = net > 0 ? net : 0;
		const effectivePenalty = net < 0 ? -net : 0;

		const roll = rollCombatD100(
			attacker.id,
			weapon.skillKey,
			skillTarget,
			effectiveBonus,
			effectivePenalty,
			runtime.random,
			bandInfo.difficulty,
		);
		const malfunctioned =
			weapon.malfunction !== null && roll.roll >= weapon.malfunction;
		const { hitsCount, extremeHits } = coc7e.coc7eRangedHitsForRoll(
			fireMode,
			plan.roundsFired,
			roll.outcome,
			roll.success,
			malfunctioned,
		);

		ammoSpent += plan.roundsFired;
		shots.push({
			shotId: `shot-${i + 1}`,
			index: i + 1,
			target: plan.target
				? {
						characterId: plan.target.id,
						name: plan.target.name,
						kind: plan.target.kind,
					}
				: null,
			distanceMeters,
			rangeBand: bandInfo.rangeBand,
			difficulty: bandInfo.difficulty,
			roundsFired: plan.roundsFired,
			malfunctioned,
			damageExpression: bandInfo.damageExpression,
			roll,
			hitsCount,
			extremeHits,
			phase: hidden
				? "rolled"
				: hitsCount > 0
					? "damage_pending"
					: "missed",
			damage: null,
		});

		if (malfunctioned) {
			break;
		}
	}

	const ammoAfter =
		ammoBefore !== null ? Math.max(0, ammoBefore - ammoSpent) : null;
	const mutations =
		ammoAfter !== null && weapon.weaponIndex !== null
			? [
					{
						characterId: attacker.id,
						state: {
							...attacker.state,
							weaponAmmo: {
								...(attacker.state.weaponAmmo ?? {}),
								[String(weapon.weaponIndex)]: ammoAfter,
							},
						},
						hints: [],
					},
				]
			: undefined;

	const attackId =
		runtime.newId?.() ?? runtime.nextId?.() ?? crypto.randomUUID();
	const primaryShot = shots[0]!;
	const card: coc7e.Coc7eAttackCard = {
		id: attackId,
		mode: "ranged",
		phase: aggregateRangedCardPhase(hidden, shots),
		hidden,
		attacker: {
			characterId: attacker.id,
			name: attacker.name,
			kind: attacker.kind,
		},
		target: primaryShot.target,
		weapon,
		attackRoll: primaryShot.roll,
		defense: null,
		winner: shots.some((s) => s.hitsCount > 0) ? "attacker" : "none",
		damage: null,
		ranged: {
			fireMode,
			modifiers: mods,
			ammoBefore,
			ammoAfter,
			ammoCapacity,
			ammoSpent: ammoBefore !== null ? ammoSpent : 0,
			shots,
		},
		createdAt: now,
		updatedAt: now,
	};

	const nextAttacks = upsertAttack(attacks, card);
	const publicSnapshot = projectAttackCardForViewer(card, hidden);
	return {
		hidden,
		mutations,
		ruleState: coc7e.composeCoc7eRuleState(encounter, nextAttacks, extras),
		events: [
			{
				kind: "rule",
				ruleKind: coc7e.COC7E_COMBAT_ATTACK_EVENT_KIND,
				hidden,
				payload: {
					attackId: card.id,
					snapshot: publicSnapshot ?? card,
				} satisfies coc7e.Coc7eCombatAttackEventPayload,
			},
		],
		replyPayload: {
			ok: true,
			attackId: card.id,
			phase: card.phase,
			ammoSpent: ammoBefore !== null ? ammoSpent : 0,
			ammoAfter,
			shotCount: shots.length,
		},
	};
}

export function revealRangedAttack(
	card: coc7e.Coc7eAttackCard,
	encounter: coc7e.Coc7eEncounterState | null,
	attacks: readonly coc7e.Coc7eAttackCard[],
	extras: Record<string, unknown>,
	now: number,
): RuleActionResult<coc7e.CharacterSessionState> {
	const wasHidden = card.hidden;
	const shots = (card.ranged?.shots ?? []).map((shot) => ({
		...shot,
		phase: (shot.hitsCount > 0 ? "damage_pending" : "missed") as coc7e.Coc7eRangedShotPhase,
	}));
	const updated: coc7e.Coc7eAttackCard = {
		...card,
		hidden: false,
		phase: aggregateRangedCardPhase(false, shots),
		ranged: card.ranged ? { ...card.ranged, shots } : card.ranged,
		updatedAt: now,
	};
	const nextAttacks = upsertAttack(attacks, updated);
	return {
		ruleState: coc7e.composeCoc7eRuleState(encounter, nextAttacks, extras),
		events: wasHidden
			? [
					{
						kind: "rule",
						ruleKind: coc7e.COC7E_COMBAT_ATTACK_EVENT_KIND,
						hidden: false,
						payload: {
							attackId: updated.id,
							snapshot: projectAttackCardForViewer(updated, false) ?? updated,
						} satisfies coc7e.Coc7eCombatAttackEventPayload,
					},
				]
			: undefined,
		replyPayload: { ok: true, attackId: updated.id, phase: updated.phase },
	};
}

export function adjustRangedShotDice(
	card: coc7e.Coc7eAttackCard,
	shotId: string | undefined,
	kind: "bonus" | "penalty",
	random: RandomSource,
	encounter: coc7e.Coc7eEncounterState | null,
	attacks: readonly coc7e.Coc7eAttackCard[],
	extras: Record<string, unknown>,
	now: number,
): RuleActionResult<coc7e.CharacterSessionState> {
	const shot = findShot(card, shotId);
	if (shot.malfunctioned) {
		conflict(
			"Cannot adjust dice on a malfunctioned shot",
			"ATTACK_MALFUNCTION_LOCKED",
		);
	}
	if (shot.phase === "damage_rolled" || shot.phase === "damage_applied") {
		conflict(
			"Cannot adjust dice after damage has been rolled or applied",
			"ATTACK_PHASE_INVALID",
		);
	}
	const nextRoll = appendCombatDie(shot.roll, kind, random);
	const malfunctioned =
		card.weapon.malfunction !== null &&
		nextRoll.roll >= card.weapon.malfunction;
	const { hitsCount, extremeHits } = coc7e.coc7eRangedHitsForRoll(
		card.ranged?.fireMode ?? "single",
		shot.roundsFired,
		nextRoll.outcome,
		nextRoll.success,
		malfunctioned,
	);
	const nextShot: coc7e.Coc7eRangedShot = {
		...shot,
		roll: nextRoll,
		malfunctioned,
		hitsCount,
		extremeHits,
		phase: card.hidden
			? "rolled"
			: hitsCount > 0
				? "damage_pending"
				: "missed",
		damage: null,
	};
	const updated = replaceShot(card, nextShot, now);
	const nextAttacks = upsertAttack(attacks, updated);
	return {
		ruleState: coc7e.composeCoc7eRuleState(encounter, nextAttacks, extras),
		replyPayload: {
			ok: true,
			attackId: updated.id,
			shotId: nextShot.shotId,
			phase: updated.phase,
		},
	};
}

export async function spendLuckOnRangedShot(
	card: coc7e.Coc7eAttackCard,
	shotId: string | undefined,
	points: number,
	runtime: Runtime,
	helpers: Coc7eCombatHelpers,
	encounter: coc7e.Coc7eEncounterState | null,
	attacks: readonly coc7e.Coc7eAttackCard[],
	extras: Record<string, unknown>,
	now: number,
): Promise<RuleActionResult<coc7e.CharacterSessionState>> {
	const shot = findShot(card, shotId);
	if (shot.phase === "damage_applied" || shot.damage?.applied === true) {
		conflict(
			"Cannot spend luck after damage has already been applied",
			"ATTACK_DAMAGE_ALREADY_APPLIED",
		);
	}
	if (card.attacker.kind === "pc" && runtime.isGm) {
		forbidden("The GM cannot spend a player's luck");
	}
	if (card.attacker.kind === "npc" && !runtime.isGm) {
		forbidden("Only the GM can spend an NPC's luck");
	}
	const actor = await helpers.requireCharacter(
		runtime,
		card.attacker.characterId,
	);
	const amendedRoll = applyLuckToCombatRoll(
		shot.roll,
		points,
		actor.state.luck,
	);
	const malfunctioned =
		card.weapon.malfunction !== null &&
		amendedRoll.roll >= card.weapon.malfunction;
	const { hitsCount, extremeHits } = coc7e.coc7eRangedHitsForRoll(
		card.ranged?.fireMode ?? "single",
		shot.roundsFired,
		amendedRoll.outcome,
		amendedRoll.success,
		malfunctioned,
	);
	const hitsChanged =
		hitsCount !== shot.hitsCount || extremeHits !== shot.extremeHits;
	const nextShot: coc7e.Coc7eRangedShot = {
		...shot,
		roll: amendedRoll,
		malfunctioned,
		hitsCount,
		extremeHits,
		damage: hitsChanged ? null : shot.damage,
		phase: card.hidden
			? "rolled"
			: hitsCount > 0
				? hitsChanged || !shot.damage
					? "damage_pending"
					: shot.phase
				: "missed",
	};
	const updated = replaceShot(card, nextShot, now);
	const nextAttacks = upsertAttack(attacks, updated);
	const nextState: coc7e.CharacterSessionState = {
		...actor.state,
		luck: actor.state.luck - points,
	};
	return {
		mutations: [{ characterId: actor.id, state: nextState, hints: [] }],
		ruleState: coc7e.composeCoc7eRuleState(encounter, nextAttacks, extras),
		replyPayload: {
			ok: true,
			attackId: updated.id,
			shotId: nextShot.shotId,
			hitsCount: nextShot.hitsCount,
			phase: nextShot.phase,
			luckSpent: points,
			luckAfter: nextState.luck,
		},
	};
}

export async function rollRangedShotDamage(
	card: coc7e.Coc7eAttackCard,
	shotId: string | undefined,
	runtime: Runtime,
	helpers: Coc7eCombatHelpers,
	encounter: coc7e.Coc7eEncounterState | null,
	attacks: readonly coc7e.Coc7eAttackCard[],
	extras: Record<string, unknown>,
	now: number,
): Promise<RuleActionResult<coc7e.CharacterSessionState>> {
	const shot = findShot(card, shotId);
	if (shot.phase !== "damage_pending" || shot.hitsCount <= 0) {
		conflict("Damage is not pending for this shot", "ATTACK_PHASE_INVALID");
	}
	const dealer = await helpers.requireCharacter(
		runtime,
		card.attacker.characterId,
	);
	const receiver = shot.target
		? await helpers.requireCharacter(runtime, shot.target.characterId)
		: null;
	const derived = coc7e.deriveCoc7eSheetStats(dealer.sheet);
	const { isShotgun } = coc7e.parseCoc7eWeaponRanges(
		card.weapon.range,
		dealer.sheet.attributes.str,
	);
	const shotWeapon: coc7e.Coc7eAttackWeaponSnapshot = {
		...card.weapon,
		damage: shot.damageExpression,
		impale: isShotgun ? false : card.weapon.impale,
	};

	const hitTotals: number[] = [];
	const details: string[] = [];
	let anyExtreme = false;
	let anyImpale = false;
	let finalExpr = shot.damageExpression;

	for (let i = 0; i < shot.hitsCount; i++) {
		const isExtremeHit = i < shot.extremeHits;
		const isImpaleHit = isExtremeHit && shotWeapon.impale;
		const rolled = rollCoc7eWeaponDamage(
			shotWeapon,
			derived.damageBonus,
			{ extreme: isExtremeHit, impale: isImpaleHit },
			runtime.random,
		);
		finalExpr = rolled.expression;
		hitTotals.push(rolled.rawTotal);
		details.push(
			shot.hitsCount > 1 ? `#${i + 1}: ${rolled.detail}` : rolled.detail,
		);
		if (rolled.extreme) anyExtreme = true;
		if (rolled.impale) anyImpale = true;
	}

	const rawTotal = hitTotals.reduce((sum, val) => sum + val, 0);
	const damage: coc7e.Coc7eAttackDamage = {
		dealerCharacterId: dealer.id,
		dealerName: dealer.name,
		targetCharacterId: receiver?.id ?? null,
		targetName: receiver?.name ?? null,
		weaponName: card.weapon.name,
		expression:
			shot.hitsCount > 1 ? `${shot.hitsCount}×(${finalExpr})` : finalExpr,
		detail: details.join(" ; "),
		rawTotal,
		hitTotals,
		extreme: anyExtreme,
		impale: anyImpale,
		armorDefault: receiver ? receiver.sheet.armor.value : null,
		applied: false,
	};

	const nextShot: coc7e.Coc7eRangedShot = {
		...shot,
		damage,
		phase: "damage_rolled",
	};
	const updated = replaceShot(card, nextShot, now);
	const nextAttacks = upsertAttack(attacks, updated);
	return {
		ruleState: coc7e.composeCoc7eRuleState(encounter, nextAttacks, extras),
		replyPayload: {
			ok: true,
			attackId: updated.id,
			shotId: nextShot.shotId,
			rawTotal,
			hitTotals,
			phase: nextShot.phase,
		},
	};
}

export async function applyRangedShotDamage(
	card: coc7e.Coc7eAttackCard,
	shotId: string | undefined,
	armorOverride: number | undefined,
	ignoreArmor: boolean | undefined,
	runtime: Runtime,
	helpers: Coc7eCombatHelpers,
	encounter: coc7e.Coc7eEncounterState | null,
	attacks: readonly coc7e.Coc7eAttackCard[],
	extras: Record<string, unknown>,
	now: number,
): Promise<RuleActionResult<coc7e.CharacterSessionState>> {
	if (!runtime.isGm) {
		forbidden("Only the GM can apply combat damage");
	}
	const shot = findShot(card, shotId);
	if (shot.phase === "damage_applied" || shot.damage?.applied === true) {
		conflict(
			"Damage for this attack has already been applied",
			"ATTACK_DAMAGE_ALREADY_APPLIED",
		);
	}
	if (shot.phase !== "damage_rolled" || !shot.damage) {
		conflict(
			"Damage must be rolled before it can be applied",
			"ATTACK_PHASE_INVALID",
		);
	}
	if (!shot.damage.targetCharacterId) {
		badRequest("Cannot apply damage without a target character");
	}
	const receiver = await helpers.requireCharacter(
		runtime,
		shot.damage.targetCharacterId,
	);
	const effectiveArmor =
		ignoreArmor === true
			? 0
			: (armorOverride ??
				shot.damage.armorDefault ??
				receiver.sheet.armor.value ??
				0);
	const perHit = shot.damage.hitTotals?.length
		? shot.damage.hitTotals
		: [shot.damage.rawTotal];
	const finalDamage = perHit.reduce(
		(sum, hit) => sum + Math.max(0, hit - effectiveArmor),
		0,
	);
	const hpBefore = receiver.state.hp;
	const mutated = helpers.applyGmStateEdit(receiver.state, {
		hpDelta: -finalDamage,
	});
	const nextShot: coc7e.Coc7eRangedShot = {
		...shot,
		phase: "damage_applied",
		damage: {
			...shot.damage,
			applied: true,
			effectiveArmor,
			finalDamage,
			hpBefore,
			hpAfter: mutated.state.hp,
			appliedAt: now,
		},
	};
	const updated = replaceShot(card, nextShot, now);
	const nextAttacks = upsertAttack(attacks, updated);
	return {
		mutations: [
			{
				characterId: receiver.id,
				...mutated,
				damageTaken: finalDamage,
			},
		],
		ruleState: coc7e.composeCoc7eRuleState(encounter, nextAttacks, extras),
		replyPayload: {
			ok: true,
			attackId: updated.id,
			shotId: nextShot.shotId,
			effectiveArmor,
			finalDamage,
			hpBefore,
			hpAfter: mutated.state.hp,
			phase: nextShot.phase,
		},
	};
}

export async function reloadWeapon(
	action: Extract<coc7e.Coc7eRuleAction, { action: "attack-reload" }>,
	runtime: Runtime,
	helpers: Coc7eCombatHelpers,
): Promise<RuleActionResult<coc7e.CharacterSessionState>> {
	const character = await helpers.requireCharacter(runtime, action.characterId);
	const weapon = character.sheet.weapons[action.input.weaponIndex];
	if (!weapon) {
		badRequest("Selected weapon was not found on character sheet");
	}
	if (weapon.ammo === null || weapon.ammo <= 0) {
		badRequest("This weapon does not use ammunition");
	}
	const ammoBefore =
		coc7e.readWeaponAmmo(
			character.state.weaponAmmo,
			action.input.weaponIndex,
			weapon.ammo,
		) ?? weapon.ammo;
	const add = action.input.count ?? weapon.ammo;
	const ammoAfter = Math.min(weapon.ammo, ammoBefore + add);
	const nextState: coc7e.CharacterSessionState = {
		...character.state,
		weaponAmmo: {
			...(character.state.weaponAmmo ?? {}),
			[String(action.input.weaponIndex)]: ammoAfter,
		},
	};
	return {
		mutations: [{ characterId: character.id, state: nextState, hints: [] }],
		events: [
			{
				kind: "rule",
				ruleKind: coc7e.COC7E_WEAPON_RELOADED_EVENT_KIND,
				// 公屏只记录装填动作，不暴露弹容与精确余弹；GM 与本人从角色状态读取数值
				payload: {
					characterName: character.name,
					weaponName: weapon.name,
				} satisfies coc7e.Coc7eWeaponReloadedPayload,
			},
		],
		replyPayload: {
			ok: true,
			weaponIndex: action.input.weaponIndex,
			ammoBefore,
			ammoAfter,
			capacity: weapon.ammo,
		},
	};
}
