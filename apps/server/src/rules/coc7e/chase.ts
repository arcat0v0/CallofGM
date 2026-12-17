import { coc7e, type TurnTrackerView } from "@cogm/shared";
import { AppError } from "@/platform/errors/app-error";
import type { RandomSource } from "@/platform/ports";
import { parseDiceExpression, rollDice } from "@/rules/dice-engine";
import type {
	RuleActionResult,
	RuleRuntime,
	RuntimeCharacter,
	StateMutationResult,
} from "../rule-system";

type Character = RuntimeCharacter<
	coc7e.Coc7eCharacterSheet,
	coc7e.CharacterSessionState
>;
type Runtime = RuleRuntime<
	coc7e.Coc7eCharacterSheet,
	coc7e.CharacterSessionState
>;
export type Coc7eChaseAction = Extract<
	coc7e.Coc7eRuleAction,
	{ action: `chase-${string}` }
>;

export interface Coc7eChaseDeps {
	requireCharacter: (runtime: Runtime, id: string) => Promise<Character>;
	applyGmStateEdit: (
		state: coc7e.CharacterSessionState,
		edit: Record<string, unknown>,
	) => StateMutationResult<coc7e.CharacterSessionState>;
}

function forbidden(message: string): never {
	throw new AppError("FORBIDDEN", message, 403);
}

function badRequest(message: string, code = "VALIDATION_FAILED"): never {
	throw new AppError(code, message, 400);
}

function compareChaseParticipants(
	a: coc7e.Coc7eChaseParticipant,
	b: coc7e.Coc7eChaseParticipant,
): number {
	if (a.dex !== b.dex) return b.dex - a.dex;
	if (a.name !== b.name) return a.name < b.name ? -1 : 1;
	return a.characterId < b.characterId
		? -1
		: a.characterId > b.characterId
			? 1
			: 0;
}

function rollPercentileWithModifiers(
	random: RandomSource,
	netDice: number,
): number {
	const clamped = Math.max(-2, Math.min(2, netDice));
	if (clamped === 0) return random.randomInt(1, 100);
	const units = random.randomInt(0, 9);
	const tensCount = 1 + Math.abs(clamped);
	const tensList = Array.from({ length: tensCount }, () =>
		random.randomInt(0, 9),
	);
	const candidates = tensList.map((tens) => {
		const raw = tens * 10 + units;
		return raw === 0 ? 100 : raw;
	});
	return clamped > 0 ? Math.min(...candidates) : Math.max(...candidates);
}

function recomputeActionsAndEligibility(
	participants: coc7e.Coc7eChaseParticipant[],
	allowFasterPrey: boolean,
	allowSlowerPursuer: boolean,
	resetStatuses: boolean,
): coc7e.Coc7eChaseParticipant[] {
	const pursuerMovs = participants
		.filter((p) => p.role === "pursuer")
		.map((p) => p.adjustedMov);
	const preyMovs = participants
		.filter((p) => p.role === "prey")
		.map((p) => p.adjustedMov);
	const maxPursuerMov = pursuerMovs.length ? Math.max(...pursuerMovs) : 0;
	const minPreyMov = preyMovs.length ? Math.min(...preyMovs) : 99;

	const withStatus = participants.map((p) => {
		if (!resetStatuses && p.status !== "active") return p;
		let status: coc7e.Coc7eChaseParticipantStatus = "active";
		if (!allowFasterPrey && p.role === "prey" && pursuerMovs.length > 0 && p.adjustedMov > maxPursuerMov) {
			status = "escaped";
		} else if (
			!allowSlowerPursuer &&
			p.role === "pursuer" &&
			preyMovs.length > 0 &&
			p.adjustedMov < minPreyMov
		) {
			status = "dropped";
		}
		return { ...p, status };
	});

	const activeMovs = withStatus
		.filter((p) => p.status === "active")
		.map((p) => p.adjustedMov);
	const slowestMov = activeMovs.length
		? Math.min(...activeMovs)
		: Math.min(...withStatus.map((p) => p.adjustedMov));

	return withStatus.map((p) => {
		const actionsPerRound = Math.max(1, 1 + p.adjustedMov - slowestMov);
		return {
			...p,
			actionsPerRound,
			actionsRemaining: p.status === "active" ? actionsPerRound : 0,
		};
	});
}

function findNextActingIndex(
	participants: readonly coc7e.Coc7eChaseParticipant[],
	fromIndex: number,
): number {
	const len = participants.length;
	if (len === 0) return 0;
	for (let step = 1; step <= len; step++) {
		const idx = (fromIndex + step) % len;
		const p = participants[idx];
		if (p && p.status === "active" && p.actionsRemaining > 0) return idx;
	}
	const firstActive = participants.findIndex((p) => p.status === "active");
	return firstActive >= 0 ? firstActive : 0;
}

function assertCanActInChase(
	chase: coc7e.Coc7eChaseState,
	characterId: string,
	runtime: Runtime,
): { participant: coc7e.Coc7eChaseParticipant; index: number } {
	if (chase.phase !== "active") {
		badRequest("Chase is not active");
	}
	const index = chase.participants.findIndex(
		(p) => p.characterId === characterId,
	);
	if (index < 0) badRequest("Character is not in this chase");
	const participant = chase.participants[index]!;
	if (participant.status !== "active") {
		badRequest("Participant is no longer active in this chase");
	}
	if (!runtime.isGm && chase.turnIndex !== index) {
		forbidden("It is not this character's turn in the chase");
	}
	return { participant, index };
}

function rollDamageFormula(formula: string, random: RandomSource): number {
	const trimmed = formula.trim();
	if (!trimmed) return 0;
	if (/^\d+$/.test(trimmed)) return Math.min(99, Number(trimmed));
	const parsed = parseDiceExpression(trimmed);
	const rolled = rollDice(parsed, random);
	return Math.max(0, Math.min(99, rolled.total));
}

export async function applyCoc7eChaseAction(
	action: Coc7eChaseAction,
	runtime: Runtime,
	deps: Coc7eChaseDeps,
): Promise<RuleActionResult<coc7e.CharacterSessionState>> {
	const { encounter, attacks, chase: currentChase, extras } =
		coc7e.readCoc7eRuleState(runtime.ruleState);

	const wrap = (
		nextChase: coc7e.Coc7eChaseState | null,
		eventPayload?: coc7e.Coc7eChaseEventPayload,
		extraResult?: Partial<RuleActionResult<coc7e.CharacterSessionState>>,
	): RuleActionResult<coc7e.CharacterSessionState> => ({
		...extraResult,
		ruleState: coc7e.composeCoc7eRuleState(encounter, attacks, extras, nextChase),
		...(eventPayload
			? {
					events: [
						...(extraResult?.events ?? []),
						{
							kind: "rule",
							ruleKind: coc7e.COC7E_CHASE_EVENT_KIND,
							payload: eventPayload,
						},
					],
				}
			: {}),
	});

	switch (action.action) {
		case "chase-init": {
			if (!runtime.isGm) forbidden("Only the GM can initialize a chase");
			const input = action.input;
			const uniqueIds = new Set(input.participants.map((p) => p.characterId));
			if (uniqueIds.size !== input.participants.length) {
				badRequest("Duplicate participants in chase");
			}
			const hasPursuer = input.participants.some((p) => p.role === "pursuer");
			const hasPrey = input.participants.some((p) => p.role === "prey");
			if (!hasPursuer || !hasPrey) {
				badRequest("A chase requires at least one pursuer and one prey");
			}
			const trackLen = coc7e.chaseTrackLength(
				input.startIndex,
				input.startingGap,
				input.locationCount,
			);
			const preyStart = Math.min(
				trackLen - 1,
				input.startIndex + input.startingGap,
			);

			const built: coc7e.Coc7eChaseParticipant[] = [];
			for (const entry of input.participants) {
				const character = await deps.requireCharacter(
					runtime,
					entry.characterId,
				);
				const sheetMov = coc7e.deriveCoc7eSheetStats(character.sheet).mov;
				const baseMov = Math.max(
					1,
					Math.min(30, entry.baseMovOverride ?? entry.vehicleMov ?? sheetMov),
				);
				const setupSkillKey =
					entry.setupSkillKey ??
					(input.mode === "vehicle" ? "drive-auto" : "con");
				const cleanSkillKey = setupSkillKey.replace(/^skill:/, "");
				const target =
					coc7e.coc7eSkillTargetValue(character.sheet, cleanSkillKey) ??
					character.sheet.attributes.con;
				const roll = runtime.random.randomInt(1, 100);
				const outcome = coc7e.coc7eSkillOutcome(target, roll);
				const movDelta = coc7e.chaseMovDelta(outcome);
				const adjustedMov = Math.max(1, Math.min(30, baseMov + movDelta));

				built.push({
					characterId: character.id,
					name: character.name,
					kind: character.kind,
					role: entry.role,
					dex: character.sheet.attributes.dex,
					baseMov,
					adjustedMov,
					setupCheck: {
						skillKey: setupSkillKey,
						target,
						roll,
						outcome,
						movDelta,
					},
					position: entry.role === "pursuer" ? input.startIndex : preyStart,
					actionsPerRound: 1,
					actionsRemaining: 1,
					cautiousBonusDice: 0,
					status: "active",
					hidden: entry.hidden === true,
					...(entry.vehicleName ? { vehicleName: entry.vehicleName } : {}),
					...(entry.vehicleMov !== undefined
						? { vehicleMov: entry.vehicleMov }
						: {}),
				});
			}

			built.sort(compareChaseParticipants);
			const participants = recomputeActionsAndEligibility(
				built,
				input.allowFasterPrey,
				input.allowSlowerPursuer,
				true,
			);
			const locations: coc7e.Coc7eChaseLocation[] = Array.from(
				{ length: trackLen },
				(_, index) => ({
					index,
					name: `地点 ${index + 1}`,
					kind: "normal",
					difficulty: "regular",
					extraActionCost: 1,
					hidden: false,
				}),
			);
			const chase: coc7e.Coc7eChaseState = {
				id: runtime.newId?.() ?? runtime.nextId?.() ?? crypto.randomUUID(),
				name: input.name ?? (input.mode === "vehicle" ? "载具追逐" : "徒步追逐"),
				mode: input.mode,
				phase: "setup",
				round: 0,
				turnIndex: Math.max(
					0,
					participants.findIndex((p) => p.status === "active"),
				),
				startingGap: input.startingGap,
				startIndex: input.startIndex,
				locationCount: input.locationCount,
				allowFasterPrey: input.allowFasterPrey,
				allowSlowerPursuer: input.allowSlowerPursuer,
				locations,
				participants,
			};
			return wrap(chase, {
				step: "init",
				chaseName: chase.name,
				round: 0,
			});
		}

		case "chase-start": {
			if (!runtime.isGm) forbidden("Only the GM can start a chase");
			if (!currentChase) badRequest("No chase to start");
			if (currentChase.phase !== "setup") {
				badRequest("Chase has already started");
			}
			const participants = recomputeActionsAndEligibility(
				currentChase.participants,
				currentChase.allowFasterPrey,
				currentChase.allowSlowerPursuer,
				false,
			);
			const firstActive = participants.findIndex((p) => p.status === "active");
			if (firstActive < 0) {
				badRequest("No active participants remain to start the chase");
			}
			const nextChase: coc7e.Coc7eChaseState = {
				...currentChase,
				phase: "active",
				round: 1,
				turnIndex: firstActive,
				participants,
			};
			return wrap(nextChase, {
				step: "start",
				chaseName: nextChase.name,
				round: 1,
			});
		}

		case "chase-move": {
			if (!currentChase) badRequest("No active chase");
			const { participant, index } = assertCanActInChase(
				currentChase,
				action.characterId,
				runtime,
			);
			if (participant.actionsRemaining < 1) {
				badRequest("No movement actions remaining this round");
			}
			const direction = action.input?.direction ?? "forward";
			const delta = direction === "forward" ? 1 : -1;
			const maxPos = currentChase.locations.length - 1;
			const nextPosition = Math.max(
				0,
				Math.min(maxPos, participant.position + delta),
			);
			const nextRemaining = participant.actionsRemaining - 1;
			const participants = currentChase.participants.map((p, i) =>
				i === index
					? { ...p, position: nextPosition, actionsRemaining: nextRemaining }
					: p,
			);
			const turnIndex =
				nextRemaining === 0
					? findNextActingIndex(participants, index)
					: index;
			const nextChase: coc7e.Coc7eChaseState = {
				...currentChase,
				turnIndex,
				participants,
			};
			return wrap(nextChase, {
				step: "move",
				chaseName: nextChase.name,
				characterName: participant.name,
				round: nextChase.round,
				direction,
				position: nextPosition,
			});
		}

		case "chase-cautious": {
			if (!currentChase) badRequest("No active chase");
			const { participant, index } = assertCanActInChase(
				currentChase,
				action.characterId,
				runtime,
			);
			if (participant.actionsRemaining < 1) {
				badRequest("No movement actions remaining this round");
			}
			const advance = action.input?.advance === true;
			const maxPos = currentChase.locations.length - 1;
			const nextPosition = advance
				? Math.min(maxPos, participant.position + 1)
				: participant.position;
			const nextBonus = Math.min(4, participant.cautiousBonusDice + 1);
			const nextRemaining = participant.actionsRemaining - 1;
			const participants = currentChase.participants.map((p, i) =>
				i === index
					? {
							...p,
							position: nextPosition,
							actionsRemaining: nextRemaining,
							cautiousBonusDice: nextBonus,
						}
					: p,
			);
			const turnIndex =
				nextRemaining === 0
					? findNextActingIndex(participants, index)
					: index;
			const nextChase: coc7e.Coc7eChaseState = {
				...currentChase,
				turnIndex,
				participants,
			};
			return wrap(nextChase, {
				step: "cautious",
				chaseName: nextChase.name,
				characterName: participant.name,
				round: nextChase.round,
				position: nextPosition,
				cautiousBonusDice: nextBonus,
			});
		}

		case "chase-hazard-check": {
			if (!currentChase) badRequest("No active chase");
			const { participant, index } = assertCanActInChase(
				currentChase,
				action.characterId,
				runtime,
			);
			const locIndex = action.input?.locationIndex ?? participant.position;
			const location = currentChase.locations[locIndex];
			if (!location || location.kind === "normal") {
				badRequest("Selected location has no obstacle or hazard");
			}
			const character = await deps.requireCharacter(runtime, action.characterId);
			const skillKey =
				location.skillKey ??
				(currentChase.mode === "vehicle" ? "drive-auto" : "dex");
			const cleanSkillKey = skillKey.replace(/^skill:/, "");
			const target =
				coc7e.coc7eSkillTargetValue(character.sheet, cleanSkillKey) ??
				character.sheet.attributes.dex;
			const useCautious = action.input?.useCautiousBonus !== false;
			const usedCautious = useCautious ? participant.cautiousBonusDice : 0;
			const netDice =
				(action.input?.bonusDice ?? 0) +
				usedCautious -
				(action.input?.penaltyDice ?? 0);
			const roll = rollPercentileWithModifiers(runtime.random, netDice);
			const outcome = coc7e.coc7eSkillOutcome(target, roll);
			const success = coc7e.coc7eSkillCheckSuccess(outcome, location.difficulty);

			let extraActionCost = 0;
			let damage = 0;
			const mutations: NonNullable<
				RuleActionResult<coc7e.CharacterSessionState>["mutations"]
			> = [];

			if (!success) {
				extraActionCost = location.extraActionCost;
				if (location.damageFormula) {
					damage = rollDamageFormula(location.damageFormula, runtime.random);
					if (damage > 0) {
						mutations.push({
							characterId: character.id,
							...deps.applyGmStateEdit(character.state, { hpDelta: -damage }),
						});
					}
				}
			}

			const nextRemaining = Math.max(
				0,
				participant.actionsRemaining - extraActionCost,
			);
			const nextCautious = useCautious ? 0 : participant.cautiousBonusDice;
			const participants = currentChase.participants.map((p, i) =>
				i === index
					? {
							...p,
							actionsRemaining: nextRemaining,
							cautiousBonusDice: nextCautious,
						}
					: p,
			);
			const turnIndex =
				nextRemaining === 0 && index === currentChase.turnIndex
					? findNextActingIndex(participants, index)
					: currentChase.turnIndex;
			const nextChase: coc7e.Coc7eChaseState = {
				...currentChase,
				turnIndex,
				participants,
			};
			return wrap(
				nextChase,
				{
					step: "hazard-check",
					chaseName: nextChase.name,
					characterName: participant.name,
					round: nextChase.round,
					locationName: location.name,
					roll,
					target,
					outcome,
					extraActionCost,
					damage,
				},
				mutations.length > 0 ? { mutations } : undefined,
			);
		}

		case "chase-set-location": {
			if (!runtime.isGm) forbidden("Only the GM can configure chase locations");
			if (!currentChase) badRequest("No chase is active");
			const input = action.input;
			if (input.index < 0 || input.index >= currentChase.locations.length) {
				badRequest("Location index out of bounds");
			}
			const locations = currentChase.locations.map((loc, idx) => {
				if (idx !== input.index) return loc;
				return {
					...loc,
					...(input.name !== undefined ? { name: input.name } : {}),
					...(input.kind !== undefined ? { kind: input.kind } : {}),
					...(input.skillKey !== undefined
						? { skillKey: input.skillKey ?? undefined }
						: {}),
					...(input.difficulty !== undefined
						? { difficulty: input.difficulty }
						: {}),
					...(input.extraActionCost !== undefined
						? { extraActionCost: input.extraActionCost }
						: {}),
					...(input.damageFormula !== undefined
						? { damageFormula: input.damageFormula ?? undefined }
						: {}),
					...(input.hidden !== undefined ? { hidden: input.hidden } : {}),
					...(input.note !== undefined ? { note: input.note ?? undefined } : {}),
				};
			});
			return wrap({ ...currentChase, locations });
		}

		case "chase-update-participant": {
			if (!runtime.isGm)
				forbidden("Only the GM can update chase participants");
			if (!currentChase) badRequest("No chase is active");
			const idx = currentChase.participants.findIndex(
				(p) => p.characterId === action.characterId,
			);
			if (idx < 0) badRequest("Participant is not in this chase");
			const maxPos = currentChase.locations.length - 1;
			const input = action.input;
			const participants = currentChase.participants.map((p, i) => {
				if (i !== idx) return p;
				return {
					...p,
					...(input.position !== undefined
						? { position: Math.max(0, Math.min(maxPos, input.position)) }
						: {}),
					...(input.status !== undefined ? { status: input.status } : {}),
					...(input.actionsRemaining !== undefined
						? { actionsRemaining: input.actionsRemaining }
						: {}),
					...(input.cautiousBonusDice !== undefined
						? { cautiousBonusDice: input.cautiousBonusDice }
						: {}),
					...(input.hidden !== undefined ? { hidden: input.hidden } : {}),
				};
			});
			const acting = participants[currentChase.turnIndex];
			const turnIndex =
				acting && acting.status === "active" && acting.actionsRemaining > 0
					? currentChase.turnIndex
					: findNextActingIndex(participants, currentChase.turnIndex);
			return wrap({ ...currentChase, turnIndex, participants });
		}

		case "chase-next-round": {
			if (!runtime.isGm) forbidden("Only the GM can advance chase rounds");
			if (!currentChase || currentChase.phase !== "active") {
				badRequest("Chase is not active");
			}
			const hasUnspent = currentChase.participants.some(
				(p) => p.status === "active" && p.actionsRemaining > 0,
			);
			if (hasUnspent && !action.input?.force) {
				throw new AppError(
					"CHASE_CONFIRM_NEXT_ROUND",
					"Some participants still have unspent actions; confirm advancing to the next round",
					409,
				);
			}
			const participants = currentChase.participants.map((p) => ({
				...p,
				// 保留 cautiousBonusDice 跨轮！
				actionsRemaining: p.status === "active" ? p.actionsPerRound : 0,
			}));
			const firstActive = participants.findIndex((p) => p.status === "active");
			const nextChase: coc7e.Coc7eChaseState = {
				...currentChase,
				round: currentChase.round + 1,
				turnIndex: firstActive >= 0 ? firstActive : 0,
				participants,
			};
			return wrap(nextChase, {
				step: "next-round",
				chaseName: nextChase.name,
				round: nextChase.round,
			});
		}

		case "chase-restart": {
			if (!runtime.isGm) forbidden("Only the GM can restart a chase");
			if (!currentChase) badRequest("No chase to restart");
			const maxPos = currentChase.locations.length - 1;
			const preyStart = Math.min(
				maxPos,
				currentChase.startIndex + currentChase.startingGap,
			);
			const reset = currentChase.participants.map((p) => ({
				...p,
				position: p.role === "pursuer" ? currentChase.startIndex : preyStart,
				cautiousBonusDice: 0,
				status: "active" as const,
			}));
			const participants = recomputeActionsAndEligibility(
				reset,
				currentChase.allowFasterPrey,
				currentChase.allowSlowerPursuer,
				true,
			);
			const firstActive = participants.findIndex((p) => p.status === "active");
			const nextChase: coc7e.Coc7eChaseState = {
				...currentChase,
				phase: "setup",
				round: 0,
				turnIndex: firstActive >= 0 ? firstActive : 0,
				participants,
			};
			return wrap(nextChase, {
				step: "restart",
				chaseName: nextChase.name,
				round: 0,
			});
		}

		case "chase-end": {
			if (!runtime.isGm) forbidden("Only the GM can end a chase");
			if (!currentChase) badRequest("No chase to end");
			return wrap(null, {
				step: "end",
				chaseName: currentChase.name,
				round: currentChase.round,
			});
		}
	}
}

/** 非 GM 视图过滤：移除隐藏参与者，并隐藏未揭示的秘密障碍/危险细节 */
export function projectChaseForViewer(
	chase: coc7e.Coc7eChaseState | null,
	isGm: boolean,
): coc7e.Coc7eChaseState | null {
	if (!chase) return null;
	if (isGm) return chase;
	const actingId = chase.participants[chase.turnIndex]?.characterId;
	const visibleParticipants = chase.participants.filter((p) => !p.hidden);
	if (visibleParticipants.length === 0) return null;
	const mappedTurn = visibleParticipants.findIndex(
		(p) => p.characterId === actingId,
	);
	const visibleLocations = chase.locations.map((loc) =>
		loc.hidden
			? {
					index: loc.index,
					name: `地点 ${loc.index + 1}`,
					kind: "normal" as const,
					difficulty: "regular" as const,
					extraActionCost: 1,
					hidden: false,
				}
			: loc,
	);
	return {
		...chase,
		turnIndex: mappedTurn >= 0 ? mappedTurn : 0,
		locations: visibleLocations,
		participants: visibleParticipants,
	};
}

/** 移出离团人物；若无剩余参与者则结束追逐 */
export function reconcileChase(
	chase: coc7e.Coc7eChaseState | null,
	isEnrolled: (characterId: string) => boolean,
): coc7e.Coc7eChaseState | null {
	if (!chase) return null;
	const remaining = chase.participants.filter((p) => isEnrolled(p.characterId));
	if (remaining.length === chase.participants.length) return chase;
	if (remaining.length === 0) return null;
	const actingId = chase.participants[chase.turnIndex]?.characterId;
	const mapped = remaining.findIndex((p) => p.characterId === actingId);
	return {
		...chase,
		turnIndex: mapped >= 0 ? mapped : findNextActingIndex(remaining, 0),
		participants: remaining,
	};
}

/** 无战斗遭遇时，把活跃追逐投影为通用 TurnTrackerView，使玩家端自动露出回合/追逐面板入口 */
export function chaseTurnView(
	chase: coc7e.Coc7eChaseState,
	isGm: boolean,
): TurnTrackerView | null {
	const projected = projectChaseForViewer(chase, isGm);
	if (!projected || projected.phase === "ended") return null;
	return {
		mode: "dex-order",
		round: projected.phase === "active" ? projected.round : 0,
		active: true,
		combatants: projected.participants.map((p, index) => ({
			id: p.characterId,
			characterId: p.characterId,
			tokenId: null,
			name: p.name,
			kind: p.kind,
			hidden: p.hidden,
			acting:
				projected.phase === "active" &&
				p.status === "active" &&
				index === projected.turnIndex,
			order: p.dex,
			badges: [
				p.role === "pursuer" ? "追逐者" : "逃者",
				`#${p.position}`,
				...(p.status === "active"
					? [`行动 ${p.actionsRemaining}/${p.actionsPerRound}`]
					: [
							p.status === "escaped"
								? "脱逃"
								: p.status === "dropped"
									? "掉队"
									: "被捕",
						]),
			],
		})),
	};
}
