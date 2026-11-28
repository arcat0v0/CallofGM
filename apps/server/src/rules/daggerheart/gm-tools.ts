import { daggerheart as dh, type RuleActionCommand } from "@cogm/shared";
import type { RuleActionResult, RuleEmittedEvent } from "../rule-system";
import { invalid, parse, participant, requireGm, type Runtime } from "./roll";

const presetSteps = {
	progress: {
		failureFear: 0,
		failureHope: 0,
		successFear: 1,
		successHope: 2,
		critical: 3,
	},
	consequence: {
		failureFear: 3,
		failureHope: 2,
		successFear: 1,
		successHope: 0,
		critical: 0,
	},
} as const;

export const isGmAction = (name: string) =>
	dh.GmAction.options.some((option) => option.shape.action.value === name);

function tick(countdown: dh.Countdown, amount: number) {
	if (amount <= 0 || countdown.current === 0) return { countdown, events: [] };
	const remaining = countdown.current - amount;
	if (remaining > 0)
		return { countdown: { ...countdown, current: remaining }, events: [] };
	const overflow = -remaining;
	const looping = countdown.type === "looping";
	const completions = looping ? 1 + Math.floor(overflow / countdown.max) : 1;
	const current = looping ? countdown.max - (overflow % countdown.max) : 0;
	return {
		countdown: { ...countdown, current },
		events: [
			{
				kind: "rule" as const,
				ruleKind: "countdown-completed",
				hidden: countdown.visibility === "gm",
				payload: { id: countdown.id, name: countdown.name, completions },
			},
		],
	};
}

function rollStep(countdown: dh.Countdown, result: dh.DualityResult) {
	if (countdown.type !== "dynamic") return 1;
	const outcome =
		result.outcome === "critical"
			? "critical"
			: result.success === null
				? null
				: result.success
					? result.outcome === "hope"
						? "successHope"
						: "successFear"
					: result.outcome === "hope"
						? "failureHope"
						: "failureFear";
	if (!outcome) return 0;
	return (
		countdown.dynamic.steps[outcome] ??
		presetSteps[countdown.dynamic.preset][outcome]
	);
}

export function advanceCountdowns(
	state: dh.RuleState,
	result: dh.DualityResult,
) {
	const events: RuleEmittedEvent[] = [];
	let changed = false;
	const countdowns = state.countdowns.map((countdown) => {
		const advanced = tick(countdown, rollStep(countdown, result));
		changed ||= advanced.countdown !== countdown;
		events.push(...advanced.events);
		return advanced.countdown;
	});
	return { state: changed ? { ...state, countdowns } : state, events };
}

export async function applyGmAction(
	command: RuleActionCommand,
	runtime: Runtime,
): Promise<RuleActionResult<dh.SessionState>> {
	requireGm(runtime);
	const action = parse(dh.GmAction, command);
	const state = parse(dh.RuleState, runtime.ruleState ?? {});
	switch (action.action) {
		case "fear-adjust": {
			const { operation, amount, reason } = action.input;
			const previous = state.fear.current;
			if (operation === "spend" && amount > previous)
				invalid("Insufficient Fear");
			const current =
				operation === "spend"
					? previous - amount
					: Math.min(12, previous + amount);
			return {
				ruleState: { ...state, fear: { ...state.fear, current } },
				events: [
					{
						kind: "rule",
						ruleKind: "fear-adjusted",
						hidden: state.fear.visibility === "gm",
						payload: { delta: current - previous, current, reason },
					},
				],
			};
		}
		case "fear-visibility":
			return {
				ruleState: {
					...state,
					fear: { ...state.fear, visibility: action.input.visibility },
				},
			};
		case "countdown-create": {
			if (state.countdowns.length >= 100) invalid("Too many countdowns");
			const id = runtime.nextId?.();
			if (!id) invalid("Countdown ID is unavailable");
			return {
				ruleState: {
					...state,
					countdowns: [...state.countdowns, { ...action.input, id }],
				},
				replyPayload: { id },
			};
		}
		case "countdown-edit":
		case "countdown-delete":
		case "countdown-tick": {
			const { id } = action.input;
			const index = state.countdowns.findIndex((entry) => entry.id === id);
			if (index < 0) invalid("Countdown not found");
			const countdowns = [...state.countdowns];
			if (action.action === "countdown-delete") countdowns.splice(index, 1);
			if (action.action === "countdown-edit") countdowns[index] = action.input;
			if (action.action === "countdown-tick") {
				const outcome = tick(countdowns[index]!, action.input.amount);
				countdowns[index] = outcome.countdown;
				return { ruleState: { ...state, countdowns }, events: outcome.events };
			}
			return { ruleState: { ...state, countdowns } };
		}
		case "use-gm-feature": {
			const { type, entry, featureId, activityId } = action.input;
			if (command.characterId) {
				const actor = await participant(runtime, command.characterId);
				const source = actor.sheet.adversary;
				if (
					type !== "adversary" ||
					actor.kind !== "npc" ||
					!source ||
					"custom" in source ||
					source.packId !== entry.packId ||
					source.entryId !== entry.entryId
				)
					invalid("Feature does not belong to the adversary");
			}
			const raw = await runtime.findContentEntry?.(
				entry.packId,
				entry.entryId,
				type,
			);
			const card =
				type === "adversary"
					? parse(dh.AdversaryEntry, raw)
					: parse(dh.EnvironmentEntry, raw);
			const feature = card.features.find((item) => item.id === featureId);
			if (!feature) invalid("Feature not found");
			if (!activityId && feature.activities.length)
				invalid("Choose a feature activity");
			const activity = activityId
				? feature.activities.find((item) => item.id === activityId)
				: undefined;
			if (activityId && !activity) invalid("Feature activity not found");
			const cost = activity?.cost?.fear ?? feature.fearCost;
			if (cost > state.fear.current) invalid("Insufficient Fear");
			return {
				ruleState: cost
					? {
							...state,
							fear: { ...state.fear, current: state.fear.current - cost },
						}
					: undefined,
				events: [
					{
						kind: "rule",
						ruleKind: "gm-feature-used",
						payload: {
							type,
							name: feature.name,
							description: activity?.description || feature.description,
							activity: activity?.name,
						},
					},
				],
			};
		}
	}
}

export async function countdownRollFromAction(
	update: RuleActionResult<dh.SessionState>,
	runtime: Runtime,
) {
	for (const event of update.events ?? []) {
		if (event.kind === "check") {
			const check = dh.DualityResult.safeParse(event.result);
			if (
				check.success &&
				check.data.mode !== "reaction" &&
				(await runtime.findCharacter(event.characterId))?.kind === "pc"
			)
				return check.data;
		}
		if (event.kind === "rule" && event.ruleKind === "tag-team-resolved") {
			const resolved = dh.TagTeamResult.safeParse(event.payload);
			if (resolved.success) return resolved.data.result;
		}
	}
	return null;
}

export function withCountdowns<T extends RuleActionResult<dh.SessionState>>(
	update: T,
	roll: dh.DualityResult | null,
	runtime: Runtime,
): T & Pick<RuleActionResult<dh.SessionState>, "events"> {
	if (!roll || roll.mode === "reaction") return update;
	const state = parse(
		dh.RuleState,
		update.ruleState ?? runtime.ruleState ?? {},
	);
	const advanced = advanceCountdowns(state, roll);
	if (advanced.state === state) return update;
	return {
		...update,
		ruleState: advanced.state,
		events: [...(update.events ?? []), ...advanced.events],
	};
}
