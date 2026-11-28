import { daggerheart as dh, type RuleActionCommand } from "@cogm/shared";
import type { RuleActionResult } from "../rule-system";
import {
	invalid,
	parse,
	participant,
	requireGm,
	type Character,
	type Runtime,
} from "./roll";
import { canAct } from "./resources";

type Tracker = NonNullable<dh.RuleState["spotlight"]>;
const emptySpotlight = (): Tracker => ({
	side: "pcs",
	cause: "manual",
	round: null,
	actingIds: [],
	combatants: [],
});

export const isSpotlightAction = (name: string) =>
	dh.SpotlightAction.options.some(
		(option) => option.shape.action.value === name,
	);

export function chargePc(state: dh.RuleState, actor: Character) {
	if (!state.actionTokens.enabled || actor.kind !== "pc") return state;
	const { actionTokens } = state;
	const remaining =
		(Object.hasOwn(actionTokens.remaining, actor.id)
			? actionTokens.remaining[actor.id]
			: undefined) ?? actionTokens.perRound;
	if (remaining < 1) invalid("No action tokens remain for this PC");
	return {
		...state,
		actionTokens: {
			...actionTokens,
			remaining: { ...actionTokens.remaining, [actor.id]: remaining - 1 },
		},
	};
}

export function chargeAdversary(state: dh.RuleState) {
	if (!state.actionTokens.enabled) return state;
	if (state.spotlight?.side !== "gm" || state.actionTokens.gmActions < 1)
		invalid("No adversary actions remain");
	return {
		...state,
		actionTokens: {
			...state.actionTokens,
			gmActions: state.actionTokens.gmActions - 1,
		},
	};
}

function transfer(state: dh.RuleState, spotlight: Tracker) {
	const changedSides = state.spotlight?.side !== spotlight.side;
	const gmActions =
		state.actionTokens.enabled && spotlight.side === "gm"
			? changedSides
				? 1
				: state.actionTokens.gmActions
			: 0;
	return {
		...state,
		spotlight,
		spotlightPass: null,
		actionTokens: { ...state.actionTokens, gmActions },
	};
}

/** Consume the roll's transient Fear signal in the same transaction as the check. */
export function finishSpotlight<T extends RuleActionResult<dh.SessionState>>(
	update: T,
	runtime: Runtime,
	reserved?: dh.RuleState,
): T {
	const candidate = update.ruleState ?? reserved;
	const state = parse(dh.RuleState, candidate ?? runtime.ruleState ?? {});
	if (state.spotlightPass === "gm") {
		const current = state.spotlight ?? emptySpotlight();
		return {
			...update,
			ruleState: transfer(state, {
				...current,
				actingIds: [],
				side: "gm",
				cause: "fear",
			}),
		};
	}
	return candidate === undefined ? update : { ...update, ruleState: candidate };
}

export function reserveCheck(
	runtime: Runtime,
	character: Character,
	skillKey: string,
) {
	if (
		(skillKey !== "action" && skillKey !== "attack") ||
		character.kind !== "pc"
	)
		return undefined;
	const state = parse(dh.RuleState, runtime.ruleState ?? {});
	const next = chargePc(state, character);
	return next === state ? undefined : next;
}

export async function reserveRuleAction(
	runtime: Runtime,
	command: RuleActionCommand,
) {
	if (
		!["help-roll", "group-roll", "tag-team-start", "adversary-attack"].includes(
			command.action,
		)
	)
		return undefined;
	const state = parse(dh.RuleState, runtime.ruleState ?? {});
	if (!state.actionTokens.enabled) return undefined;
	if (command.action === "adversary-attack") {
		requireGm(runtime);
		return chargeAdversary(state);
	}
	// Multi-PC checks are coordinated by the GM and count as one action for the leader.
	requireGm(runtime);
	return chargePc(state, await participant(runtime, command.characterId));
}

async function roundRemaining(
	runtime: Runtime,
	perRound: number,
	previous?: dh.RuleState["actionTokens"],
) {
	const ids = await runtime.listPlayerCharacterIds?.();
	if (!ids) invalid("Party roster is unavailable");
	return Object.fromEntries(
		ids.map((id) => {
			const prior =
				previous && Object.hasOwn(previous.remaining, id)
					? previous.remaining[id]
					: undefined;
			const spent =
				prior === undefined || !previous?.enabled
					? 0
					: previous.perRound - prior;
			return [id, Math.max(0, perRound - spent)];
		}),
	);
}

export async function applySpotlightAction(
	command: RuleActionCommand,
	runtime: Runtime,
): Promise<RuleActionResult<dh.SessionState>> {
	const action = parse(dh.SpotlightAction, command);
	const state = parse(dh.RuleState, runtime.ruleState ?? {});
	if (action.action === "spotlight-spend-token") {
		const actor = await participant(runtime, command.characterId);
		if (
			!state.actionTokens.enabled ||
			actor.kind !== "pc" ||
			!canAct(actor.state)
		)
			invalid("No PC action can be spent");
		return { ruleState: chargePc(state, actor) };
	}
	requireGm(runtime);
	switch (action.action) {
		case "spotlight-set": {
			const { side, holders } = action.input;
			if (side === "pcs" && !holders.length) invalid("Choose at least one PC");
			const combatants = await Promise.all(
				holders.map(async ({ characterId, hidden }) => {
					const character = await participant(runtime, characterId);
					if (
						(side === "pcs") !== (character.kind === "pc") ||
						!canAct(character.state)
					)
						invalid("Invalid spotlight holder");
					return {
						id: characterId,
						characterId,
						tokenId: null,
						name: character.name,
						kind: character.kind,
						hidden: hidden ?? character.kind === "npc",
					};
				}),
			);
			return {
				ruleState: transfer(state, {
					...emptySpotlight(),
					round: state.spotlight?.round ?? null,
					side,
					combatants,
					actingIds: combatants.map((entry) => entry.id),
				}),
			};
		}
		case "spotlight-end":
			return {
				ruleState: {
					...state,
					spotlight: null,
					spotlightPass: null,
					actionTokens: { ...state.actionTokens, gmActions: 0 },
				},
			};
		case "spotlight-configure": {
			const { enabled, perRound } = action.input;
			const remaining = enabled
				? await roundRemaining(runtime, perRound, state.actionTokens)
				: {};
			const gmActions =
				enabled && state.spotlight?.side === "gm"
					? state.actionTokens.enabled
						? state.actionTokens.gmActions
						: 1
					: 0;
			return {
				ruleState: {
					...state,
					actionTokens: { enabled, perRound, remaining, gmActions },
				},
			};
		}
		case "spotlight-next-round": {
			if (!state.actionTokens.enabled) invalid("Action tokens are disabled");
			const spotlight = state.spotlight ?? emptySpotlight();
			const remaining = await roundRemaining(
				runtime,
				state.actionTokens.perRound,
			);
			return {
				ruleState: {
					...state,
					spotlight: { ...spotlight, round: (spotlight.round ?? 0) + 1 },
					actionTokens: {
						...state.actionTokens,
						remaining,
						gmActions: spotlight.side === "gm" ? 1 : 0,
					},
				},
			};
		}
		case "spotlight-buy-adversary-action": {
			if (!state.actionTokens.enabled || state.spotlight?.side !== "gm")
				invalid("The GM does not have the spotlight");
			if (state.fear.current < 1) invalid("Insufficient Fear");
			return {
				ruleState: {
					...state,
					fear: { ...state.fear, current: state.fear.current - 1 },
					actionTokens: {
						...state.actionTokens,
						gmActions: state.actionTokens.gmActions + 1,
					},
				},
				events: [
					{
						kind: "rule",
						ruleKind: "fear-adjusted",
						hidden: state.fear.visibility === "gm",
						payload: {
							delta: -1,
							current: state.fear.current - 1,
							reason: "追加敌人行动",
						},
					},
				],
			};
		}
		case "spotlight-spend-adversary-action":
			if (!state.actionTokens.enabled) invalid("Action tokens are disabled");
			return { ruleState: chargeAdversary(state) };
	}
}
