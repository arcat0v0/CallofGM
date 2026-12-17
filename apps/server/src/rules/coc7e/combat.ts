import { coc7e } from "@cogm/shared";
import { AppError } from "@/platform/errors/app-error";
import type { RandomSource } from "@/platform/ports";
import { parseDiceExpression, rollDice } from "@/rules/dice-engine";
import type {
	RuleActionResult,
	RuleRuntime,
	RuntimeCharacter,
	StateMutationResult,
} from "@/rules/rule-system";
import {
	LuckSpendAlreadyUsedError,
	LuckSpendInsufficientError,
	LuckSpendInvalidPointsError,
	LuckSpendNotAllowedError,
} from "./errors";
import {
	adjustRangedShotDice,
	applyRangedShotDamage,
	reloadWeapon,
	revealRangedAttack,
	rollRangedShotDamage,
	spendLuckOnRangedShot,
	startRangedAttack,
} from "./ranged";

type Character = RuntimeCharacter<
	coc7e.Coc7eCharacterSheet,
	coc7e.CharacterSessionState
>;
type Runtime = RuleRuntime<
	coc7e.Coc7eCharacterSheet,
	coc7e.CharacterSessionState
>;

export type Coc7eCombatAction = Extract<
	coc7e.Coc7eRuleAction,
	{ action: `attack-${string}` }
>;

export interface Coc7eCombatHelpers {
	requireCharacter(runtime: Runtime, characterId: string): Promise<Character>;
	applyGmStateEdit(
		state: coc7e.CharacterSessionState,
		edit: Record<string, unknown>,
	): StateMutationResult<coc7e.CharacterSessionState>;
}

function forbidden(message: string): never {
	throw new AppError("FORBIDDEN", message, 403);
}

function badRequest(message: string, code = "VALIDATION_FAILED"): never {
	throw new AppError(code, message, 400);
}

function conflict(message: string, code = "CONFLICT"): never {
	throw new AppError(code, message, 409);
}

function notFound(message = "Attack card not found"): never {
	throw new AppError("ATTACK_NOT_FOUND", message, 404);
}

/** 扩展点：按攻击模式校验允许的防守选项（后续远程战斗可在此接入 dive_for_cover 并禁用 fight_back） */
export function canUseDefenseChoice(
	mode: coc7e.Coc7eAttackMode,
	choice: coc7e.Coc7eDefenseChoice,
): boolean {
	if (mode === "melee") {
		return choice === "none" || choice === "dodge" || choice === "fight_back";
	}
	return choice === "none" || choice === "dodge";
}

function defaultUnarmedWeapon(): coc7e.Coc7eAttackWeaponSnapshot {
	return {
		weaponIndex: null,
		name: "徒手（斗殴）",
		skillKey: "格斗(斗殴)",
		damage: "1d3",
		impale: false,
		applyDamageBonus: true,
		damageBonusMode: "full",
		range: "接触",
		malfunction: null,
	};
}

function inferDamageBonusMode(
	weapon: coc7e.Coc7eWeapon,
): "none" | "half" | "full" {
	const lowered = weapon.damage.toLowerCase();
	if (/半\s*db|half\s*db|1\/2\s*db/.test(lowered)) return "half";
	if (weapon.applyDamageBonus || /\bdb\b/.test(lowered)) return "full";
	return "none";
}

export function resolveWeaponSnapshot(
	character: Character,
	weaponIndex: number | null | undefined,
): coc7e.Coc7eAttackWeaponSnapshot {
	if (weaponIndex === null || weaponIndex === undefined) {
		return defaultUnarmedWeapon();
	}
	const weapon = character.sheet.weapons[weaponIndex];
	if (!weapon) {
		badRequest("Selected weapon was not found on character sheet");
	}
	return {
		weaponIndex,
		name: weapon.name,
		skillKey: weapon.skillKey,
		damage: weapon.damage,
		impale: weapon.impale,
		applyDamageBonus: weapon.applyDamageBonus,
		damageBonusMode: inferDamageBonusMode(weapon),
		range: weapon.range,
		malfunction: weapon.malfunction,
	};
}

export function resolveCombatSkillTarget(
	character: Character,
	skillKey: string,
): number {
	const value = coc7e.coc7eSkillTargetValue(character.sheet, skillKey);
	if (value !== null) return value;
	if (skillKey === "闪避") {
		return Math.floor(character.sheet.attributes.dex / 2);
	}
	if (skillKey === "格斗(斗殴)") {
		return 25;
	}
	throw new AppError(
		"SKILL_NOT_FOUND",
		`Skill "${skillKey}" not found on character sheet`,
		400,
	);
}

function selectRollFromCandidates(
	tensCandidates: readonly number[],
	unitsDigit: number,
	netModifier: number,
): number {
	const values = tensCandidates.map((tens) =>
		tens === 0 && unitsDigit === 0 ? 100 : tens * 10 + unitsDigit,
	);
	if (netModifier > 0) return Math.min(...values);
	if (netModifier < 0) return Math.max(...values);
	return values[0] ?? 100;
}

export function rollCombatD100(
	characterId: string,
	skillKey: string,
	targetValue: number,
	bonusDice: number,
	penaltyDice: number,
	random: RandomSource,
	difficulty: coc7e.CheckDifficulty = "regular",
): coc7e.Coc7eCombatRoll {
	const unitsDigit = random.randomInt(0, 9);
	const net = bonusDice - penaltyDice;
	const numTens = Math.abs(net) + 1;
	const tensCandidates: number[] = [];
	for (let i = 0; i < numTens; i++) {
		tensCandidates.push(random.randomInt(0, 9));
	}
	const roll = selectRollFromCandidates(tensCandidates, unitsDigit, net);
	const outcome = coc7e.coc7eSkillOutcome(targetValue, roll);
	const success = coc7e.coc7eSkillCheckSuccess(outcome, difficulty);
	return {
		characterId,
		skillKey,
		targetValue,
		difficulty,
		bonusDice,
		penaltyDice,
		unitsDigit,
		tensCandidates,
		roll,
		outcome,
		success,
	};
}

/**
 * 掷骰后追加一颗奖励骰或惩罚骰（保留原个位，按净奖惩骰数增减十位候选）。
 */
export function appendCombatDie(
	current: coc7e.Coc7eCombatRoll,
	kind: "bonus" | "penalty",
	random: RandomSource,
): coc7e.Coc7eCombatRoll {
	if (current.luckSpent !== undefined) {
		conflict("Cannot adjust dice after luck has been spent", "ATTACK_LUCK_LOCKED");
	}
	if (current.diceAdjusted) {
		conflict(
			"Bonus/penalty dice have already been adjusted for this roll",
			"ATTACK_DICE_ALREADY_ADJUSTED",
		);
	}
	const oldNet = current.bonusDice - current.penaltyDice;
	const delta = kind === "bonus" ? 1 : -1;
	const newNet = oldNet + delta;
	if (newNet > 2 || newNet < -2) {
		badRequest("Bonus/penalty dice limit (-2 to +2) reached");
	}
	const nextBonus = newNet > 0 ? newNet : 0;
	const nextPenalty = newNet < 0 ? -newNet : 0;
	const targetCount = Math.abs(newNet) + 1;
	const tensCandidates = [...current.tensCandidates];
	while (tensCandidates.length < targetCount) {
		tensCandidates.push(random.randomInt(0, 9));
	}
	while (tensCandidates.length > targetCount) {
		tensCandidates.pop();
	}
	const roll = selectRollFromCandidates(
		tensCandidates,
		current.unitsDigit,
		newNet,
	);
	const outcome = coc7e.coc7eSkillOutcome(current.targetValue, roll);
	const success = coc7e.coc7eSkillCheckSuccess(
		outcome,
		current.difficulty ?? "regular",
	);
	return {
		...current,
		bonusDice: nextBonus,
		penaltyDice: nextPenalty,
		tensCandidates,
		roll,
		outcome,
		success,
		diceAdjusted: true,
	};
}

/** 解析武器基础伤害文本，剥离末尾的 "+db" / "+半db" 标记以统一由角色属性计算 */
function stripDbSuffix(raw: string): string {
	return raw
		.normalize("NFKC")
		.replaceAll("−", "-")
		.replace(/\s*\+\s*(?:半\s*db|half\s*db|1\/2\s*db|db)\s*$/i, "")
		.trim();
}

function halfDamageBonusExpression(db: string): string {
	const trimmed = db.trim();
	if (trimmed === "0" || trimmed === "") return "0";
	if (trimmed === "-2") return "-1";
	if (trimmed === "-1") return "0";
	if (trimmed === "+1d4") return "+1d2";
	const diceMatch = /^\+?(\d+)d(\d+)$/i.exec(trimmed);
	if (diceMatch) {
		const count = Number(diceMatch[1]);
		const faces = Number(diceMatch[2]);
		if (count === 1 && faces === 6) return "+1d3";
		if (count % 2 === 0) return `+${count / 2}d${faces}`;
		return `+${count}d${Math.max(2, Math.floor(faces / 2))}`;
	}
	return trimmed;
}

function evaluateDamageTerm(
	expr: string,
	mode: "roll" | "max",
	random: RandomSource,
): { total: number; detail: string } {
	const trimmed = expr.trim().replace(/^\+/, "");
	if (!trimmed || trimmed === "0") {
		return { total: 0, detail: "0" };
	}
	if (/^-?\d+$/.test(trimmed)) {
		const value = Number(trimmed);
		return { total: value, detail: String(value) };
	}
	const terms = parseDiceExpression(trimmed);
	if (mode === "max") {
		let total = 0;
		const parts: string[] = [];
		for (const term of terms) {
			if ("constant" in term) {
				total += term.constant;
				parts.push(term.constant >= 0 ? `+${term.constant}` : `${term.constant}`);
			} else {
				const value = term.sign > 0 ? term.count * term.faces : -term.count;
				total += value;
				parts.push(`${term.sign < 0 ? "-" : ""}${Math.abs(value)}(max ${term.count}d${term.faces})`);
			}
		}
		return { total, detail: parts.join(" ").replace(/^\+/, "") };
	}
	const rolled = rollDice(terms, random);
	const detail = rolled.groups.length
		? `${trimmed}=[${rolled.rolls.join(",")}]`
		: trimmed;
	return { total: rolled.total, detail };
}

export function rollCoc7eWeaponDamage(
	weapon: coc7e.Coc7eAttackWeaponSnapshot,
	damageBonusRaw: string,
	options: { extreme: boolean; impale: boolean },
	random: RandomSource,
): {
	expression: string;
	detail: string;
	rawTotal: number;
	extreme: boolean;
	impale: boolean;
} {
	const raw = stripDbSuffix(weapon.damage);
	// The SRD-style numeric part is rolled once per hit. Area and secondary
	// effects need GM adjudication and must not be interpreted as dice terms.
	const effect = /(?:^|\+)\s*(眩晕|燃烧)$/.exec(raw);
	const radius = /\/\s*(\d+(?:\.\d+)?\s*(?:码|英尺|米))$/.exec(raw);
	const suffix = effect ?? radius;
	const baseExpr = suffix ? raw.slice(0, suffix.index).trim() || "0" : raw || "1d3";
	const note = effect ? effect[1] : radius ? `范围 ${radius[1]}` : undefined;
	const manual = note ? ` · ${note}（主持人裁定）` : "";
	const effectiveDb =
		weapon.damageBonusMode === "full"
			? damageBonusRaw
			: weapon.damageBonusMode === "half"
				? halfDamageBonusExpression(damageBonusRaw)
				: "0";
	const hasDb = effectiveDb !== "0" && effectiveDb !== "";
	const expression = hasDb ? `${baseExpr}${effectiveDb.startsWith("-") || effectiveDb.startsWith("+") ? effectiveDb : `+${effectiveDb}`}` : baseExpr;

	if (options.extreme) {
		const baseMax = evaluateDamageTerm(baseExpr, "max", random);
		const dbPart = hasDb
			? evaluateDamageTerm(
					effectiveDb,
					effectiveDb.startsWith("-") ? "roll" : "max",
					random,
				)
			: null;
		const impaleExtra = options.impale
			? evaluateDamageTerm(baseExpr, "roll", random)
			: null;
		const sum =
			baseMax.total + (dbPart?.total ?? 0) + (impaleExtra?.total ?? 0);
		const parts = [
			baseMax.detail,
			...(dbPart ? [dbPart.total >= 0 ? `+ ${dbPart.detail}` : `- ${Math.abs(dbPart.total)}`] : []),
			...(impaleExtra ? [`+ 穿刺 ${impaleExtra.detail}`] : []),
		];
		return {
			expression: note ? raw : expression,
			detail: parts.join(" ") + manual,
			rawTotal: Math.max(0, sum),
			extreme: true,
			impale: options.impale,
		};
	}

	const baseRoll = evaluateDamageTerm(baseExpr, "roll", random);
	const dbRoll = hasDb
		? evaluateDamageTerm(effectiveDb, "roll", random)
		: null;
	const sum = baseRoll.total + (dbRoll?.total ?? 0);
	const detail = dbRoll
		? `${baseRoll.detail} ${dbRoll.total >= 0 ? `+ ${dbRoll.detail}` : `- ${Math.abs(dbRoll.total)}`}`
		: baseRoll.detail;
	return {
		expression: note ? raw : expression,
		detail: detail + manual,
		rawTotal: Math.max(0, sum),
		extreme: false,
		impale: false,
	};
}

function projectRollForNonGm(
	roll: coc7e.Coc7eCombatRoll,
): coc7e.Coc7eCombatRoll {
	const { luckBefore: _lb, luckAfter: _la, ...safe } = roll;
	return safe;
}

function projectDamageForNonGm(
	damage: coc7e.Coc7eAttackDamage,
): coc7e.Coc7eAttackDamage {
	const { hpBefore: _hb, hpAfter: _ha, ...safe } = damage;
	return {
		...safe,
		armorDefault: null,
	};
}

/**
 * 投影单张攻击卡给指定观众：
 * - 非 GM 永远看不到未揭示的暗骰攻击卡；
 * - 非 GM 剥离所有检定的 luckBefore/luckAfter、以及所有伤害中的 hpBefore/hpAfter 与默认护甲（无论承伤方是攻击者还是防守者/NPC/PC）；
 * - 玩家本人资源余额由角色状态通道独立读取。
 */
export function projectAttackCardForViewer(
	card: coc7e.Coc7eAttackCard,
	isGm: boolean,
): coc7e.Coc7eAttackCard | null {
	if (isGm) return card;
	if (card.hidden) return null;
	return {
		...card,
		attackRoll: projectRollForNonGm(card.attackRoll),
		defense: card.defense
			? {
					...card.defense,
					...(card.defense.roll
						? { roll: projectRollForNonGm(card.defense.roll) }
						: {}),
				}
			: null,
		damage: card.damage ? projectDamageForNonGm(card.damage) : null,
		...(card.ranged
			? {
					ranged: {
						fireMode: card.ranged.fireMode,
						...(card.ranged.modifiers ? { modifiers: card.ranged.modifiers } : {}),
						ammoSpent: card.ranged.ammoSpent,
						shots: card.ranged.shots.map((shot) => ({
							...shot,
							roll: projectRollForNonGm(shot.roll),
							damage: shot.damage ? projectDamageForNonGm(shot.damage) : null,
						})),
					},
				}
			: {}),
	};
}

export function projectAttacksForViewer(
	attacks: readonly coc7e.Coc7eAttackCard[],
	isGm: boolean,
): coc7e.Coc7eAttackCard[] {
	if (isGm) return [...attacks];
	return attacks.flatMap((card) => {
		const projected = projectAttackCardForViewer(card, false);
		return projected ? [projected] : [];
	});
}

function pruneAttacks(
	attacks: readonly coc7e.Coc7eAttackCard[],
): coc7e.Coc7eAttackCard[] {
	if (attacks.length <= coc7e.MAX_COC7E_ATTACK_CARDS) return [...attacks];
	const next = [...attacks];
	while (next.length > coc7e.MAX_COC7E_ATTACK_CARDS) {
		const settledIndex = next.findIndex(
			(card) => card.phase === "damage_applied" || card.phase === "resolved",
		);
		next.splice(settledIndex >= 0 ? settledIndex : 0, 1);
	}
	return next;
}

export function upsertAttack(
	attacks: readonly coc7e.Coc7eAttackCard[],
	updated: coc7e.Coc7eAttackCard,
): coc7e.Coc7eAttackCard[] {
	const exists = attacks.some((item) => item.id === updated.id);
	const next = exists
		? attacks.map((item) => (item.id === updated.id ? updated : item))
		: [...attacks, updated];
	return pruneAttacks(next);
}

function isExtremeOrCritical(outcome: coc7e.CheckOutcome): boolean {
	return outcome === "extreme_success" || outcome === "critical";
}

export function applyLuckToCombatRoll(
	roll: coc7e.Coc7eCombatRoll,
	points: number,
	luckCurrent: number,
): coc7e.Coc7eCombatRoll {
	if (
		roll.skillKey === "luck" ||
		roll.skillKey === "san" ||
		roll.outcome === "fumble" ||
		roll.outcome === "critical"
	) {
		throw new LuckSpendNotAllowedError();
	}
	if (roll.luckSpent !== undefined) {
		throw new LuckSpendAlreadyUsedError();
	}
	if (points > luckCurrent) {
		throw new LuckSpendInsufficientError();
	}
	const options = coc7e.coc7eCombatLuckOptions(roll, luckCurrent);
	if (!options.some((option) => option.points === points)) {
		throw new LuckSpendInvalidPointsError();
	}
	const originalRoll = roll.originalRoll ?? roll.roll;
	const nextRoll = originalRoll - points;
	const outcome: coc7e.CheckOutcome =
		nextRoll === 1
			? "extreme_success"
			: coc7e.coc7eSkillOutcome(roll.targetValue, nextRoll);
	const success = coc7e.coc7eSkillCheckSuccess(
		outcome,
		roll.difficulty ?? "regular",
	);
	return {
		...roll,
		roll: nextRoll,
		outcome,
		success,
		luckSpent: points,
		originalRoll,
		luckBefore: luckCurrent,
		luckAfter: luckCurrent - points,
	};
}

function recomputeCardAfterContestRollChange(
	card: coc7e.Coc7eAttackCard,
	nextAttackRoll: coc7e.Coc7eCombatRoll,
	nextDefense: coc7e.Coc7eAttackDefense | null,
	now: number,
): coc7e.Coc7eAttackCard {
	if (card.phase === "rolled" || card.phase === "awaiting_defense") {
		return {
			...card,
			attackRoll: nextAttackRoll,
			defense: nextDefense,
			updatedAt: now,
		};
	}
	const nextWinner: coc7e.Coc7eCombatWinner = card.target
		? coc7e.evaluateCoc7eMeleeContest(nextAttackRoll, nextDefense)
		: coc7e.coc7eCombatOutcomeRank(nextAttackRoll.outcome) >= 1
			? "attacker"
			: "none";

	if (nextWinner === "attacker" || nextWinner === "defender_counter") {
		const prevExtreme =
			card.winner === "attacker" && isExtremeOrCritical(card.attackRoll.outcome);
		const nextExtreme =
			nextWinner === "attacker" && isExtremeOrCritical(nextAttackRoll.outcome);
		const invalidateDamage =
			nextWinner !== card.winner || prevExtreme !== nextExtreme;
		return {
			...card,
			attackRoll: nextAttackRoll,
			defense: nextDefense,
			winner: nextWinner,
			damage: invalidateDamage ? null : card.damage,
			phase:
				invalidateDamage || !card.damage ? "damage_pending" : card.phase,
			updatedAt: now,
		};
	}

	return {
		...card,
		attackRoll: nextAttackRoll,
		defense: nextDefense,
		winner: nextWinner,
		damage: null,
		phase: "resolved",
		updatedAt: now,
	};
}

function findVisibleCard(
	attacks: readonly coc7e.Coc7eAttackCard[],
	attackId: string,
	isGm: boolean,
): coc7e.Coc7eAttackCard {
	const card = attacks.find((item) => item.id === attackId);
	if (!card || (!isGm && card.hidden)) {
		notFound();
	}
	return card;
}

export async function applyCoc7eCombatAction(
	action: Coc7eCombatAction,
	runtime: Runtime,
	helpers: Coc7eCombatHelpers,
): Promise<RuleActionResult<coc7e.CharacterSessionState>> {
	const now = runtime.now ?? Date.now();
	const { encounter, attacks, chase, extras } = coc7e.readCoc7eRuleState(
		runtime.ruleState,
	);
	const mergedExtras = chase ? { ...extras, chase } : extras;

	switch (action.action) {
		case "attack-reload":
			return reloadWeapon(action, runtime, helpers);

		case "attack-start": {
			if (action.input.mode === "ranged") {
				return startRangedAttack(
					action,
					runtime,
					helpers,
					encounter,
					attacks,
					mergedExtras,
					now,
				);
			}
			const hidden = action.input.hidden === true;
			if (hidden && !runtime.isGm) {
				forbidden("Only the GM can initiate hidden attacks");
			}
			const attacker = await helpers.requireCharacter(
				runtime,
				action.characterId,
			);
			const targetId = action.input.targetCharacterId ?? null;
			let target: Character | null = null;
			if (targetId) {
				if (targetId === attacker.id) {
					badRequest("Cannot target self with a melee attack");
				}
				target = await helpers.requireCharacter(runtime, targetId);
				if (!runtime.isGm && runtime.mapTargets) {
					const mapInfo = await runtime.mapTargets({});
					if (
						mapInfo !== null &&
						target.kind === "npc" &&
						!mapInfo.visible.includes(target.id)
					) {
						forbidden("Target is not visible on the current map");
					}
				}
			}
			const weapon = resolveWeaponSnapshot(attacker, action.input.weaponIndex);
			const targetValue = resolveCombatSkillTarget(attacker, weapon.skillKey);
			const attackRoll = rollCombatD100(
				attacker.id,
				weapon.skillKey,
				targetValue,
				action.input.bonusDice,
				action.input.penaltyDice,
				runtime.random,
			);
			const attackId =
				runtime.newId?.() ?? runtime.nextId?.() ?? crypto.randomUUID();
			const card: coc7e.Coc7eAttackCard = {
				id: attackId,
				mode: action.input.mode,
				phase: "rolled",
				hidden,
				attacker: {
					characterId: attacker.id,
					name: attacker.name,
					kind: attacker.kind,
				},
				target: target
					? {
							characterId: target.id,
							name: target.name,
							kind: target.kind,
						}
					: null,
				weapon,
				attackRoll,
				defense: null,
				winner: "pending",
				damage: null,
				createdAt: now,
				updatedAt: now,
			};
			const nextAttacks = upsertAttack(attacks, card);
			const publicSnapshot = projectAttackCardForViewer(card, hidden);
			return {
				hidden,
				ruleState: coc7e.composeCoc7eRuleState(
					encounter,
					nextAttacks,
					mergedExtras,
					chase,
				),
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
				replyPayload: { ok: true, attackId: card.id, phase: card.phase },
			};
		}

		case "attack-adjust-dice": {
			const card = findVisibleCard(attacks, action.input.attackId, runtime.isGm);
			if (card.mode === "ranged") {
				if (action.input.side !== "attack") {
					badRequest("Ranged attacks only adjust attack dice");
				}
				if (action.characterId !== card.attacker.characterId) {
					forbidden("Only the attacker or GM can adjust attack dice");
				}
				return adjustRangedShotDice(
					card,
					action.input.shotId,
					action.input.kind,
					runtime.random,
					encounter,
					attacks,
					mergedExtras,
					now,
				);
			}
			if (card.phase === "damage_applied") {
				conflict("Cannot adjust dice after damage has been applied", "ATTACK_ALREADY_SETTLED");
			}
			let updated: coc7e.Coc7eAttackCard;
			if (action.input.side === "attack") {
				if (card.phase !== "rolled") {
					conflict("Attack dice can only be adjusted before reveal", "ATTACK_PHASE_INVALID");
				}
				if (action.characterId !== card.attacker.characterId) {
					forbidden("Only the attacker or GM can adjust attack dice");
				}
				const nextRoll = appendCombatDie(
					card.attackRoll,
					action.input.kind,
					runtime.random,
				);
				updated = { ...card, attackRoll: nextRoll, updatedAt: now };
			} else {
				if (!card.target || !card.defense?.roll) {
					badRequest("No defense roll available to adjust");
				}
				if (card.phase === "damage_rolled") {
					conflict("Cannot adjust defense dice after damage has been rolled", "ATTACK_PHASE_INVALID");
				}
				if (action.characterId !== card.target.characterId) {
					forbidden("Only the defender or GM can adjust defense dice");
				}
				const nextDefRoll = appendCombatDie(
					card.defense.roll,
					action.input.kind,
					runtime.random,
				);
				const nextDefense: coc7e.Coc7eAttackDefense = {
					...card.defense,
					roll: nextDefRoll,
				};
				updated = recomputeCardAfterContestRollChange(
					card,
					card.attackRoll,
					nextDefense,
					now,
				);
			}
			const nextAttacks = upsertAttack(attacks, updated);
			return {
				ruleState: coc7e.composeCoc7eRuleState(
					encounter,
					nextAttacks,
					mergedExtras,
					chase,
				),
				replyPayload: { ok: true, attackId: updated.id, phase: updated.phase },
			};
		}

		case "attack-reveal": {
			const card = findVisibleCard(attacks, action.input.attackId, runtime.isGm);
			if (card.phase !== "rolled") {
				conflict("Attack has already been revealed", "ATTACK_ALREADY_REVEALED");
			}
			if (action.characterId !== card.attacker.characterId) {
				forbidden("Only the attacker or GM can reveal this attack");
			}
			if (card.mode === "ranged") {
				return revealRangedAttack(card, encounter, attacks, mergedExtras, now);
			}
			const wasHidden = card.hidden;
			let nextPhase: coc7e.Coc7eAttackPhase;
			let nextWinner: coc7e.Coc7eCombatWinner = "pending";
			if (card.target) {
				nextPhase = "awaiting_defense";
			} else if (
				coc7e.coc7eCombatOutcomeRank(card.attackRoll.outcome) >= 1
			) {
				nextPhase = "damage_pending";
				nextWinner = "attacker";
			} else {
				nextPhase = "resolved";
				nextWinner = "none";
			}
			const updated: coc7e.Coc7eAttackCard = {
				...card,
				hidden: false,
				phase: nextPhase,
				winner: nextWinner,
				updatedAt: now,
			};
			const nextAttacks = upsertAttack(attacks, updated);
			return {
				ruleState: coc7e.composeCoc7eRuleState(
					encounter,
					nextAttacks,
					mergedExtras,
					chase,
				),
				// 原本是 GM 暗骰时，揭示后补发一条公开攻击卡事件，让玩家时间线也能看到卡片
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

		case "attack-defend": {
			const card = findVisibleCard(attacks, action.input.attackId, runtime.isGm);
			if (card.phase !== "awaiting_defense" || !card.target) {
				conflict("This attack is not awaiting defense", "ATTACK_PHASE_INVALID");
			}
			if (action.characterId !== card.target.characterId) {
				forbidden("Only the target defender or GM can respond to this attack");
			}
			if (!canUseDefenseChoice(card.mode, action.input.choice)) {
				badRequest("Defense choice is not allowed for this attack mode");
			}
			const defender = await helpers.requireCharacter(
				runtime,
				card.target.characterId,
			);
			let defense: coc7e.Coc7eAttackDefense;
			if (action.input.choice === "none") {
				defense = {
					choice: "none",
					weapon: null,
					roll: null,
					decidedAt: now,
				};
			} else if (action.input.choice === "dodge") {
				const dodgeValue = resolveCombatSkillTarget(defender, "闪避");
				const dodgeRoll = rollCombatD100(
					defender.id,
					"闪避",
					dodgeValue,
					action.input.bonusDice,
					action.input.penaltyDice,
					runtime.random,
				);
				defense = {
					choice: "dodge",
					weapon: null,
					roll: dodgeRoll,
					decidedAt: now,
				};
			} else {
				const counterWeapon = resolveWeaponSnapshot(
					defender,
					action.input.weaponIndex,
				);
				const counterSkillValue = resolveCombatSkillTarget(
					defender,
					counterWeapon.skillKey,
				);
				const counterRoll = rollCombatD100(
					defender.id,
					counterWeapon.skillKey,
					counterSkillValue,
					action.input.bonusDice,
					action.input.penaltyDice,
					runtime.random,
				);
				defense = {
					choice: "fight_back",
					weapon: counterWeapon,
					roll: counterRoll,
					decidedAt: now,
				};
			}
			const winner = coc7e.evaluateCoc7eMeleeContest(card.attackRoll, defense);
			const nextPhase: coc7e.Coc7eAttackPhase =
				winner === "attacker" || winner === "defender_counter"
					? "damage_pending"
					: "resolved";
			const updated: coc7e.Coc7eAttackCard = {
				...card,
				defense,
				winner,
				phase: nextPhase,
				damage: null,
				updatedAt: now,
			};
			const nextAttacks = upsertAttack(attacks, updated);
			return {
				ruleState: coc7e.composeCoc7eRuleState(
					encounter,
					nextAttacks,
					mergedExtras,
					chase,
				),
				replyPayload: {
					ok: true,
					attackId: updated.id,
					winner: updated.winner,
					phase: updated.phase,
				},
			};
		}

		case "attack-spend-luck": {
			const card = findVisibleCard(attacks, action.input.attackId, runtime.isGm);
			if (card.mode === "ranged") {
				if (
					action.input.side !== "attack" ||
					action.characterId !== card.attacker.characterId
				) {
					forbidden("Character does not match the roll being amended");
				}
				return spendLuckOnRangedShot(
					card,
					action.input.shotId,
					action.input.points,
					runtime,
					helpers,
					encounter,
					attacks,
					mergedExtras,
					now,
				);
			}
			if (card.phase === "damage_applied") {
				conflict(
					"Cannot spend luck after damage has already been applied",
					"ATTACK_DAMAGE_ALREADY_APPLIED",
				);
			}
			const targetActor =
				action.input.side === "attack" ? card.attacker : card.target;
			if (!targetActor || action.characterId !== targetActor.characterId) {
				forbidden("Character does not match the roll being amended");
			}
			if (targetActor.kind === "pc" && runtime.isGm) {
				forbidden("The GM cannot spend a player's luck");
			}
			if (targetActor.kind === "npc" && !runtime.isGm) {
				forbidden("Only the GM can spend an NPC's luck");
			}
			const actor = await helpers.requireCharacter(
				runtime,
				targetActor.characterId,
			);
			const rollToAmend =
				action.input.side === "attack"
					? card.attackRoll
					: (card.defense?.roll ?? null);
			if (!rollToAmend) {
				badRequest("There is no roll to amend with luck");
			}
			const amendedRoll = applyLuckToCombatRoll(
				rollToAmend,
				action.input.points,
				actor.state.luck,
			);
			const nextState: coc7e.CharacterSessionState = {
				...actor.state,
				luck: actor.state.luck - action.input.points,
			};
			const updated =
				action.input.side === "attack"
					? recomputeCardAfterContestRollChange(
							card,
							amendedRoll,
							card.defense,
							now,
						)
					: recomputeCardAfterContestRollChange(
							card,
							card.attackRoll,
							card.defense ? { ...card.defense, roll: amendedRoll } : null,
							now,
						);
			const nextAttacks = upsertAttack(attacks, updated);
			return {
				mutations: [{ characterId: actor.id, state: nextState, hints: [] }],
				ruleState: coc7e.composeCoc7eRuleState(
					encounter,
					nextAttacks,
					mergedExtras,
					chase,
				),
				replyPayload: {
					ok: true,
					attackId: updated.id,
					winner: updated.winner,
					phase: updated.phase,
					luckSpent: action.input.points,
					luckAfter: nextState.luck,
				},
			};
		}

		case "attack-roll-damage": {
			const card = findVisibleCard(attacks, action.input.attackId, runtime.isGm);
			if (card.mode === "ranged") {
				if (action.characterId !== card.attacker.characterId) {
					forbidden("Only the attacker or GM can roll damage");
				}
				return rollRangedShotDamage(
					card,
					action.input.shotId,
					runtime,
					helpers,
					encounter,
					attacks,
					mergedExtras,
					now,
				);
			}
			if (card.phase !== "damage_pending") {
				conflict("Damage is not pending for this attack", "ATTACK_PHASE_INVALID");
			}
			if (card.winner !== "attacker" && card.winner !== "defender_counter") {
				conflict("No damage winner to roll for", "ATTACK_PHASE_INVALID");
			}
			const isCounter = card.winner === "defender_counter";
			const dealerRef = isCounter ? card.target : card.attacker;
			const receiverRef = isCounter ? card.attacker : card.target;
			const weapon = isCounter ? card.defense?.weapon : card.weapon;
			if (!dealerRef || !weapon) {
				badRequest("Combat damage participant or weapon is missing");
			}
			if (action.characterId !== dealerRef.characterId) {
				forbidden("Only the winning combatant or GM can roll damage");
			}
			const dealer = await helpers.requireCharacter(
				runtime,
				dealerRef.characterId,
			);
			const receiver = receiverRef
				? await helpers.requireCharacter(runtime, receiverRef.characterId)
				: null;
			const derived = coc7e.deriveCoc7eSheetStats(dealer.sheet);
			const extreme = !isCounter && isExtremeOrCritical(card.attackRoll.outcome);
			const impale = extreme && weapon.impale;
			const rolled = rollCoc7eWeaponDamage(
				weapon,
				derived.damageBonus,
				{ extreme, impale },
				runtime.random,
			);
			const damage: coc7e.Coc7eAttackDamage = {
				dealerCharacterId: dealer.id,
				dealerName: dealer.name,
				targetCharacterId: receiver?.id ?? null,
				targetName: receiver?.name ?? null,
				weaponName: weapon.name,
				expression: rolled.expression,
				detail: rolled.detail,
				rawTotal: rolled.rawTotal,
				extreme: rolled.extreme,
				impale: rolled.impale,
				armorDefault: receiver ? receiver.sheet.armor.value : null,
				applied: false,
			};
			const updated: coc7e.Coc7eAttackCard = {
				...card,
				damage,
				phase: "damage_rolled",
				updatedAt: now,
			};
			const nextAttacks = upsertAttack(attacks, updated);
			return {
				ruleState: coc7e.composeCoc7eRuleState(
					encounter,
					nextAttacks,
					mergedExtras,
					chase,
				),
				replyPayload: {
					ok: true,
					attackId: updated.id,
					rawTotal: damage.rawTotal,
					phase: updated.phase,
				},
			};
		}

		case "attack-apply-damage": {
			if (!runtime.isGm) {
				forbidden("Only the GM can apply combat damage");
			}
			const card = findVisibleCard(attacks, action.input.attackId, true);
			if (card.mode === "ranged") {
				return applyRangedShotDamage(
					card,
					action.input.shotId,
					action.input.armor,
					action.input.ignoreArmor,
					runtime,
					helpers,
					encounter,
					attacks,
					mergedExtras,
					now,
				);
			}
			if (card.phase === "damage_applied" || card.damage?.applied === true) {
				conflict(
					"Damage for this attack has already been applied",
					"ATTACK_DAMAGE_ALREADY_APPLIED",
				);
			}
			if (card.phase !== "damage_rolled" || !card.damage) {
				conflict("Damage must be rolled before it can be applied", "ATTACK_PHASE_INVALID");
			}
			if (!card.damage.targetCharacterId) {
				badRequest("Cannot apply damage without a target character");
			}
			const receiver = await helpers.requireCharacter(
				runtime,
				card.damage.targetCharacterId,
			);
			const effectiveArmor =
				action.input.ignoreArmor === true
					? 0
					: (action.input.armor ??
						card.damage.armorDefault ??
						receiver.sheet.armor.value ??
						0);
			const finalDamage = Math.max(0, card.damage.rawTotal - effectiveArmor);
			const hpBefore = receiver.state.hp;
			const mutated = helpers.applyGmStateEdit(receiver.state, {
				hpDelta: -finalDamage,
			});
			const updated: coc7e.Coc7eAttackCard = {
				...card,
				phase: "damage_applied",
				damage: {
					...card.damage,
					applied: true,
					effectiveArmor,
					finalDamage,
					hpBefore,
					hpAfter: mutated.state.hp,
					appliedAt: now,
				},
				updatedAt: now,
			};
			const nextAttacks = upsertAttack(attacks, updated);
			return {
				mutations: [
					{
						characterId: receiver.id,
						...mutated,
						damageTaken: finalDamage,
					},
				],
				ruleState: coc7e.composeCoc7eRuleState(
					encounter,
					nextAttacks,
					mergedExtras,
					chase,
				),
				replyPayload: {
					ok: true,
					attackId: updated.id,
					effectiveArmor,
					finalDamage,
					hpBefore,
					hpAfter: mutated.state.hp,
					phase: updated.phase,
				},
			};
		}
	}
}
