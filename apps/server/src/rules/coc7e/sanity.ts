import { coc7e } from "@cogm/shared";
import { AppError } from "@/platform/errors/app-error";
import type {
	RuleActionResult,
	RuleRuntime,
	RuntimeCharacter,
	StateMutationResult,
} from "@/rules/rule-system";

type Character = RuntimeCharacter<
	coc7e.Coc7eCharacterSheet,
	coc7e.CharacterSessionState
>;
type Runtime = RuleRuntime<
	coc7e.Coc7eCharacterSheet,
	coc7e.CharacterSessionState
>;

export type Coc7eSanityAction = Extract<
	coc7e.Coc7eRuleAction,
	{
		action:
			| "san-int-check"
			| "san-start-bout"
			| "san-end-bout"
			| "san-resolve-mythos"
			| "san-reset-daily"
			| "san-clear-history"
			| "san-clear-insanity";
	}
>;

function forbidden(message: string): never {
	throw new AppError("FORBIDDEN", message, 403);
}

function conflict(message: string): never {
	throw new AppError("SANITY_FLOW_CONFLICT", message, 409);
}

function clamp(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, Math.trunc(value)));
}

function nextId(runtime: Runtime): string {
	return runtime.newId?.() ?? runtime.nextId?.() ?? crypto.randomUUID();
}

function nowMs(runtime: Runtime): number {
	return runtime.now ?? Date.now();
}

function addStatus(
	statuses: readonly coc7e.CharacterStatusFlag[],
	flag: coc7e.CharacterStatusFlag,
): coc7e.CharacterStatusFlag[] {
	return statuses.includes(flag) ? [...statuses] : [...statuses, flag];
}

function removeStatus(
	statuses: readonly coc7e.CharacterStatusFlag[],
	flag: coc7e.CharacterStatusFlag,
): coc7e.CharacterStatusFlag[] {
	return statuses.filter((item) => item !== flag);
}

function appendHistory(
	history: readonly coc7e.Coc7eSanityHistoryEntry[],
	entry: coc7e.Coc7eSanityHistoryEntry,
): coc7e.Coc7eSanityHistoryEntry[] {
	return [entry, ...history].slice(0, coc7e.COC7E_SANITY_HISTORY_LIMIT);
}

export function ensureSanityTracker(
	state: coc7e.CharacterSessionState,
): coc7e.Coc7eSanityTracker {
	return state.sanity ?? coc7e.createInitialCoc7eSanityTracker(state.san);
}

function requireActiveFlow(
	tracker: coc7e.Coc7eSanityTracker,
	expectedPhases: readonly coc7e.Coc7eSanityFlowPhase[],
	flowId?: string,
): coc7e.Coc7eSanityFlow {
	const flow = tracker.activeFlow ?? null;
	if (!flow) {
		conflict("There is no active sanity resolution flow");
	}
	if (flowId && flow.id !== flowId) {
		conflict("The sanity resolution flow has already changed");
	}
	if (!expectedPhases.includes(flow.phase)) {
		conflict(`Invalid sanity flow phase: ${flow.phase}`);
	}
	return flow;
}

export function applySanCheckToState(
	state: coc7e.CharacterSessionState,
	result: coc7e.SanCheckResult,
	options: {
		reason?: string;
		hidden: boolean;
		id: string;
		now: number;
	},
): {
	mutation: StateMutationResult<coc7e.CharacterSessionState>;
	result: coc7e.SanCheckResult;
} {
	const tracker = ensureSanityTracker(state);
	const cleanReason = options.reason?.trim() || undefined;
	const dailyLossAfter = clamp(tracker.dailyLoss + result.loss, 0, 99);
	const dailyThreshold = coc7e.coc7eEffectiveDailyThreshold(tracker);

	let phase: "pending_int" | "madness_pending" | null = null;
	let insanityKind: coc7e.Coc7eInsanityKind | null = null;
	let statuses = [...state.statuses];
	const hints: string[] = [];

	if (result.sanAfter === 0) {
		phase = "madness_pending";
		insanityKind = "permanent";
		statuses = addStatus(statuses, "indefinite_insanity");
		hints.push("SAN 归零，调查员陷入永久疯狂");
	} else if (result.loss > 0 && dailyLossAfter >= dailyThreshold) {
		phase = "madness_pending";
		insanityKind = "indefinite";
		statuses = addStatus(statuses, "indefinite_insanity");
		hints.push(
			`当日累计 SAN 损失 ${dailyLossAfter} 达到阈值 ${dailyThreshold}，进入不定性疯狂`,
		);
	} else if (result.loss >= 5) {
		phase = "pending_int";
		hints.push(`单次 SAN 损失 ${result.loss} ≥ 5，请进行智力检定判断是否临时疯狂`);
	}

	let history = [...tracker.history];
	let activeFlow: coc7e.Coc7eSanityFlow | null = tracker.activeFlow ?? null;

	if (phase !== null) {
		if (activeFlow) {
			history = appendHistory(history, {
				id: activeFlow.id,
				reason: activeFlow.reason,
				lossExpression: activeFlow.lossExpression,
				roll: activeFlow.roll,
				success: activeFlow.success,
				loss: activeFlow.loss,
				sanBefore: activeFlow.sanBefore,
				sanAfter: activeFlow.sanAfter,
				dailyLossAfter: activeFlow.dailyLossAfter,
				dailyThreshold: activeFlow.dailyThreshold,
				outcome: "superseded",
				intCheck: activeFlow.intCheck ?? null,
				bout: activeFlow.bout ?? null,
				mythosGain: activeFlow.mythosGain ?? 0,
				hidden: activeFlow.hidden,
				recordedAt: options.now,
			});
		}
		activeFlow = {
			id: options.id,
			reason: cleanReason,
			lossExpression: result.lossExpression,
			roll: result.roll,
			success: result.success,
			loss: result.loss,
			sanBefore: result.sanBefore,
			sanAfter: result.sanAfter,
			dailyLossAfter,
			dailyThreshold,
			phase,
			insanityKind,
			intCheck: null,
			bout: null,
			mythosGain: null,
			hidden: options.hidden,
			createdAt: options.now,
		};
	} else {
		history = appendHistory(history, {
			id: options.id,
			reason: cleanReason,
			lossExpression: result.lossExpression,
			roll: result.roll,
			success: result.success,
			loss: result.loss,
			sanBefore: result.sanBefore,
			sanAfter: result.sanAfter,
			dailyLossAfter,
			dailyThreshold,
			outcome: "none",
			intCheck: null,
			bout: null,
			mythosGain: 0,
			hidden: options.hidden,
			recordedAt: options.now,
		});
	}

	const nextTracker: coc7e.Coc7eSanityTracker = {
		...tracker,
		dailyLoss: dailyLossAfter,
		activeFlow,
		history,
	};

	const nextState = coc7e.CharacterSessionState.parse({
		...state,
		san: result.sanAfter,
		statuses,
		sanity: nextTracker,
	});

	const enrichedResult: coc7e.SanCheckResult = {
		...result,
		...(cleanReason ? { reason: cleanReason } : {}),
		dailyLossAfter,
		dailyThreshold,
		triggeredPhase: phase,
		insanityKind,
	};

	return {
		mutation: { state: nextState, hints },
		result: enrichedResult,
	};
}

export function applySanityAction(
	action: Coc7eSanityAction,
	character: Character,
	runtime: Runtime,
): RuleActionResult<coc7e.CharacterSessionState> {
	switch (action.action) {
		case "san-int-check":
			return runSanIntCheck(character, action.input, runtime);
		case "san-start-bout":
			return runSanStartBout(character, action.input, runtime);
		case "san-end-bout":
			return runSanEndBout(character, action.input, runtime);
		case "san-resolve-mythos":
			return runSanResolveMythos(character, action.input, runtime);
		case "san-reset-daily":
			return runSanResetDaily(character, action.input, runtime);
		case "san-clear-history":
			return runSanClearHistory(character, action.input, runtime);
		case "san-clear-insanity":
			return runSanClearInsanity(character, action.input, runtime);
	}
}

function runSanIntCheck(
	character: Character,
	input: coc7e.SanIntCheckActionInput,
	runtime: Runtime,
): RuleActionResult<coc7e.CharacterSessionState> {
	const tracker = ensureSanityTracker(character.state);
	const flow = requireActiveFlow(tracker, ["pending_int"], input?.flowId);
	if (!runtime.isGm && flow.hidden) {
		forbidden("Hidden sanity checks can only be resolved by the GM");
	}
	const hidden = runtime.isGm ? (input?.hidden ?? flow.hidden) : false;
	const target = clamp(character.sheet.attributes.int, 0, 99);
	const roll = runtime.random.randomInt(1, 100);
	const success = roll <= target;
	const intCheck: coc7e.Coc7eSanityIntCheck = { roll, target, success };

	let statuses = [...character.state.statuses];
	let nextFlow: coc7e.Coc7eSanityFlow | null;
	let history = [...tracker.history];
	const hints: string[] = [];

	if (success) {
		statuses = addStatus(statuses, "temp_insanity");
		nextFlow = {
			...flow,
			phase: "madness_pending",
			insanityKind: "temporary",
			intCheck,
			hidden,
		};
		hints.push("智力检定成功，调查员理解了恐怖并陷入临时疯狂");
	} else {
		nextFlow = null;
		history = appendHistory(history, {
			id: flow.id,
			reason: flow.reason,
			lossExpression: flow.lossExpression,
			roll: flow.roll,
			success: flow.success,
			loss: flow.loss,
			sanBefore: flow.sanBefore,
			sanAfter: flow.sanAfter,
			dailyLossAfter: flow.dailyLossAfter,
			dailyThreshold: flow.dailyThreshold,
			outcome: "repressed",
			intCheck,
			bout: null,
			mythosGain: 0,
			hidden,
			recordedAt: nowMs(runtime),
		});
	}

	const nextState = coc7e.CharacterSessionState.parse({
		...character.state,
		statuses,
		sanity: {
			...tracker,
			activeFlow: nextFlow,
			history,
		},
	});

	return {
		hidden,
		events: [
			{
				kind: "rule",
				ruleKind: coc7e.SAN_FLOW_EVENT_KIND,
				characterId: character.id,
				hidden,
				payload: {
					characterName: character.name,
					step: "int-check",
					insanityKind: success ? "temporary" : null,
					reason: flow.reason,
					intRoll: roll,
					intTarget: target,
					intSuccess: success,
				} satisfies coc7e.SanFlowEventPayload,
			},
		],
		mutations: [{ characterId: character.id, state: nextState, hints }],
		replyPayload: {
			ok: true,
			roll,
			target,
			success,
			insanityKind: success ? "temporary" : null,
		},
	};
}

function runSanStartBout(
	character: Character,
	input: coc7e.SanStartBoutActionInput,
	runtime: Runtime,
): RuleActionResult<coc7e.CharacterSessionState> {
	if (!runtime.isGm) forbidden("Only the GM can start a bout of madness");
	const tracker = ensureSanityTracker(character.state);
	const flow = requireActiveFlow(tracker, ["madness_pending"], input.flowId);
	const hidden = input.hidden ?? flow.hidden;
	const duration = input.duration ?? runtime.random.randomInt(1, 10);
	const unit: coc7e.Coc7eMadnessBoutUnit =
		input.mode === "realtime" ? "rounds" : "hours";
	const symptom = input.symptom?.trim() || undefined;
	const bout: coc7e.Coc7eSanityBout = {
		mode: input.mode,
		duration,
		unit,
		...(symptom ? { symptom } : {}),
	};

	let statuses = addStatus(character.state.statuses, "temp_insanity");
	if (
		flow.insanityKind === "indefinite" ||
		flow.insanityKind === "permanent"
	) {
		statuses = addStatus(statuses, "indefinite_insanity");
	}

	const nextState = coc7e.CharacterSessionState.parse({
		...character.state,
		statuses,
		sanity: {
			...tracker,
			activeFlow: {
				...flow,
				phase: "bout_active",
				bout,
				hidden,
			},
		},
	});

	return {
		hidden,
		events: [
			{
				kind: "rule",
				ruleKind: coc7e.SAN_FLOW_EVENT_KIND,
				characterId: character.id,
				hidden,
				payload: {
					characterName: character.name,
					step: "bout-started",
					insanityKind: flow.insanityKind,
					reason: flow.reason,
					boutMode: input.mode,
					boutDuration: duration,
					boutUnit: unit,
					...(symptom ? { symptom } : {}),
				} satisfies coc7e.SanFlowEventPayload,
			},
		],
		mutations: [{ characterId: character.id, state: nextState, hints: [] }],
		replyPayload: { ok: true, bout },
	};
}

function runSanEndBout(
	character: Character,
	input: coc7e.SanEndBoutActionInput,
	runtime: Runtime,
): RuleActionResult<coc7e.CharacterSessionState> {
	if (!runtime.isGm) forbidden("Only the GM can end a bout of madness");
	const tracker = ensureSanityTracker(character.state);
	const flow = requireActiveFlow(tracker, ["bout_active"], input?.flowId);
	const hidden = input?.hidden ?? flow.hidden;
	const endedBout: coc7e.Coc7eSanityBout | null = flow.bout
		? { ...flow.bout, endedAt: nowMs(runtime) }
		: null;

	let statuses = [...character.state.statuses];
	if (input?.keepTempInsanity !== true) {
		statuses = removeStatus(statuses, "temp_insanity");
	}
	if (
		flow.insanityKind === "indefinite" ||
		flow.insanityKind === "permanent"
	) {
		statuses = addStatus(statuses, "indefinite_insanity");
	}

	const nextState = coc7e.CharacterSessionState.parse({
		...character.state,
		statuses,
		sanity: {
			...tracker,
			activeFlow: {
				...flow,
				phase: "mythos_pending",
				bout: endedBout,
				hidden,
			},
		},
	});

	return {
		hidden,
		events: [
			{
				kind: "rule",
				ruleKind: coc7e.SAN_FLOW_EVENT_KIND,
				characterId: character.id,
				hidden,
				payload: {
					characterName: character.name,
					step: "bout-ended",
					insanityKind: flow.insanityKind,
					reason: flow.reason,
					boutMode: endedBout?.mode,
					boutDuration: endedBout?.duration,
					boutUnit: endedBout?.unit,
					symptom: endedBout?.symptom,
				} satisfies coc7e.SanFlowEventPayload,
			},
		],
		mutations: [{ characterId: character.id, state: nextState, hints: [] }],
		replyPayload: { ok: true, bout: endedBout },
	};
}

function runSanResolveMythos(
	character: Character,
	input: coc7e.SanResolveMythosActionInput,
	runtime: Runtime,
): RuleActionResult<coc7e.CharacterSessionState> {
	if (!runtime.isGm) {
		forbidden("Only the GM can finalize madness and mythos gain");
	}
	const tracker = ensureSanityTracker(character.state);
	const flow = requireActiveFlow(
		tracker,
		["mythos_pending", "madness_pending"],
		input.flowId,
	);
	const hidden = input.hidden ?? flow.hidden;
	const gain = clamp(input.gain, 0, 99);
	const nextMaxSan = clamp(character.state.maxSan - gain, 0, 99);
	const nextSan = clamp(character.state.san, 0, nextMaxSan);
	const keepHistory = input.keepHistory !== false;

	const history = keepHistory
		? appendHistory(tracker.history, {
				id: flow.id,
				reason: flow.reason,
				lossExpression: flow.lossExpression,
				roll: flow.roll,
				success: flow.success,
				loss: flow.loss,
				sanBefore: flow.sanBefore,
				sanAfter: flow.sanAfter,
				dailyLossAfter: flow.dailyLossAfter,
				dailyThreshold: flow.dailyThreshold,
				outcome: flow.insanityKind ?? "temporary",
				intCheck: flow.intCheck ?? null,
				bout: flow.bout ?? null,
				mythosGain: gain,
				hidden,
				recordedAt: nowMs(runtime),
			})
		: [...tracker.history];

	const nextState = coc7e.CharacterSessionState.parse({
		...character.state,
		san: nextSan,
		maxSan: nextMaxSan,
		sanity: {
			...tracker,
			mythosGain: clamp(tracker.mythosGain + gain, 0, 99),
			firstMythosInsanityDone:
				tracker.firstMythosInsanityDone || gain > 0,
			activeFlow: null,
			history,
		},
	});

	return {
		hidden,
		events: [
			{
				kind: "rule",
				ruleKind: coc7e.SAN_FLOW_EVENT_KIND,
				characterId: character.id,
				hidden,
				payload: {
					characterName: character.name,
					step: "mythos-resolved",
					insanityKind: flow.insanityKind,
					reason: flow.reason,
					mythosGain: gain,
					maxSanAfter: nextMaxSan,
					sanAfter: nextSan,
					keepHistory,
				} satisfies coc7e.SanFlowEventPayload,
			},
		],
		mutations: [{ characterId: character.id, state: nextState, hints: [] }],
		replyPayload: {
			ok: true,
			mythosGain: gain,
			maxSanAfter: nextMaxSan,
			sanAfter: nextSan,
			keepHistory,
		},
	};
}

function runSanResetDaily(
	character: Character,
	input: coc7e.SanResetDailyActionInput,
	_runtime: Runtime,
): RuleActionResult<coc7e.CharacterSessionState> {
	if (!_runtime.isGm) {
		forbidden("Only the GM can reset daily sanity tracking");
	}
	const tracker = ensureSanityTracker(character.state);
	const startSan =
		input?.startSan !== undefined
			? clamp(input.startSan, 0, character.state.maxSan)
			: character.state.san;
	const thresholdOverride =
		input?.threshold !== undefined ? input.threshold : null;
	const nextTracker: coc7e.Coc7eSanityTracker = {
		...tracker,
		dailyStartSan: startSan,
		dailyLoss: 0,
		dailyThresholdOverride: thresholdOverride,
	};
	const effectiveThreshold = coc7e.coc7eEffectiveDailyThreshold(nextTracker);

	const nextState = coc7e.CharacterSessionState.parse({
		...character.state,
		sanity: nextTracker,
	});

	return {
		events: [
			{
				kind: "rule",
				ruleKind: coc7e.SAN_FLOW_EVENT_KIND,
				characterId: character.id,
				payload: {
					characterName: character.name,
					step: "daily-reset",
					dailyStartSan: startSan,
					dailyThreshold: effectiveThreshold,
				} satisfies coc7e.SanFlowEventPayload,
			},
		],
		mutations: [{ characterId: character.id, state: nextState, hints: [] }],
		replyPayload: {
			ok: true,
			dailyStartSan: startSan,
			dailyThreshold: effectiveThreshold,
		},
	};
}

function runSanClearHistory(
	character: Character,
	input: coc7e.SanClearHistoryActionInput,
	runtime: Runtime,
): RuleActionResult<coc7e.CharacterSessionState> {
	if (!runtime.isGm) {
		forbidden("Only the GM can clear sanity encounter history");
	}
	const tracker = ensureSanityTracker(character.state);
	const nextHistory = input?.entryId
		? tracker.history.filter((entry) => entry.id !== input.entryId)
		: [];

	const nextState = coc7e.CharacterSessionState.parse({
		...character.state,
		sanity: {
			...tracker,
			history: nextHistory,
		},
	});

	return {
		events: [
			{
				kind: "rule",
				ruleKind: coc7e.SAN_FLOW_EVENT_KIND,
				characterId: character.id,
				payload: {
					characterName: character.name,
					step: "history-cleared",
				} satisfies coc7e.SanFlowEventPayload,
			},
		],
		mutations: [{ characterId: character.id, state: nextState, hints: [] }],
		replyPayload: { ok: true, remaining: nextHistory.length },
	};
}

function runSanClearInsanity(
	character: Character,
	input: coc7e.SanClearInsanityActionInput,
	runtime: Runtime,
): RuleActionResult<coc7e.CharacterSessionState> {
	if (!runtime.isGm) {
		forbidden("Only the GM can clear insanity statuses");
	}
	const kind = input?.kind ?? "all";
	let statuses = [...character.state.statuses];
	if (kind === "temp_insanity" || kind === "all") {
		statuses = removeStatus(statuses, "temp_insanity");
	}
	if (kind === "indefinite_insanity" || kind === "all") {
		statuses = removeStatus(statuses, "indefinite_insanity");
	}

	const nextState = coc7e.CharacterSessionState.parse({
		...character.state,
		statuses,
	});

	return {
		events: [
			{
				kind: "rule",
				ruleKind: coc7e.SAN_FLOW_EVENT_KIND,
				characterId: character.id,
				payload: {
					characterName: character.name,
					step: "insanity-cleared",
					clearedKind: kind,
				} satisfies coc7e.SanFlowEventPayload,
			},
		],
		mutations: [{ characterId: character.id, state: nextState, hints: [] }],
		replyPayload: { ok: true, clearedKind: kind },
	};
}

export function viewSanityState(
	state: coc7e.CharacterSessionState,
	viewer: { hidden: boolean },
): coc7e.CharacterSessionState {
	if (viewer.hidden || !state.sanity) {
		return state;
	}
	const activeFlow = state.sanity.activeFlow?.hidden
		? null
		: (state.sanity.activeFlow ?? null);
	const history = state.sanity.history.filter((entry) => !entry.hidden);
	return {
		...state,
		sanity: {
			...state.sanity,
			activeFlow,
			history,
		},
	};
}

export function nextSanityFlowId(runtime: Runtime): string {
	return nextId(runtime);
}

export function sanityNow(runtime: Runtime): number {
	return nowMs(runtime);
}
