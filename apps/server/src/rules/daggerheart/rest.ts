import { daggerheart as dh } from "@cogm/shared";
import { invalid, participant, type Character, type Runtime } from "./roll";
import { canAct, fallen, restoredHp, terminal } from "./resources";

export function validateRestPlan(plan: dh.RestPlan, state: dh.SessionState) {
	if (!plan.loadout) return;
	if (
		new Set(plan.loadout).size !== plan.loadout.length ||
		plan.loadout.some((id) => !Object.hasOwn(state.domainCardStatus, id))
	)
		invalid("Choose distinct cards the character owns");
}

function refresh(
	state: dh.SessionState,
	kind: "short" | "long",
	plan?: dh.RestPlan,
): dh.SessionState {
	return {
		...state,
		modifiers: state.modifiers.filter(
			(modifier) => modifier.duration.kind !== "rest",
		),
		deathStatus:
			kind === "long" && state.deathStatus === "unconscious"
				? "active"
				: state.deathStatus,
		resources: Object.fromEntries(
			Object.entries(state.resources).map(([id, resource]) => [
				id,
				resource.reset === "shortRest" ||
				(kind === "long" && ["longRest", "daily"].includes(resource.reset))
					? { ...resource, current: resource.max }
					: resource,
			]),
		),
		domainCardStatus: Object.fromEntries(
			Object.entries(state.domainCardStatus).map(([id, card]) => [
				id,
				{
					location: plan?.loadout
						? plan.loadout.includes(id)
							? "loadout"
							: "vault"
						: card.location,
					cooldown:
						card.cooldown === "shortRest" ||
						(kind === "long" && card.cooldown === "longRest")
							? null
							: card.cooldown,
				},
			]),
		),
	};
}

type RestInput = Extract<
	dh.ResourceAction,
	{ action: "rest-resolve" }
>["input"];
export async function resolveRest(
	runtime: Runtime,
	state: dh.RuleState,
	input: RestInput,
) {
	const { kind: requested, interrupted } = input;
	if (requested === "short" && state.shortRests >= 3)
		invalid("The party must take a long rest");
	if (requested === "short" && interrupted)
		return {
			ruleState: { ...state, restPlans: {} },
			mutations: [],
			events: [
				{
					kind: "rule" as const,
					ruleKind: "rest-resolved",
					payload: {
						kind: requested,
						requested,
						interrupted,
						fearGained: 0,
						moves: [],
					},
				},
			],
		};
	const ids = await runtime.listPlayerCharacterIds?.();
	if (!ids) invalid("Party roster is unavailable");
	const characters = (
		await Promise.all(ids.map((id) => participant(runtime, id)))
	).filter((character) => !terminal(character.state));
	if (!characters.length) invalid("No PCs can rest");
	const kind = interrupted ? "short" : requested;
	const roster = new Map(
		characters.map((character) => [character.id, character]),
	);
	const planned = characters.flatMap((character) => {
		if (!canAct(character.state)) return [];
		const plan = Object.hasOwn(state.restPlans, character.id)
			? state.restPlans[character.id]
			: undefined;
		if (!plan || plan.kind !== requested)
			invalid(`Missing ${requested} rest choices for ${character.name}`);
		validateRestPlan(plan, character.state);
		return [{ character, plan }];
	});
	const joint = new Set(
		planned
			.filter(({ plan }) =>
				plan.moves.some((move) => move.move === "prepare" && move.together),
			)
			.map(({ character }) => character.id),
	);
	const moves: Array<{
		characterId: string;
		targetId: string;
		move: string;
		amount?: number;
		die?: number;
		note?: string;
	}> = [];
	const current = new Map(
		characters.map((character) => [character.id, character.state]),
	);
	for (const { character, plan } of planned) {
		let preparedTogether = false;
		for (const move of plan.moves) {
			const id = ("targetId" in move && move.targetId) || character.id;
			const target = roster.get(id);
			const before = current.get(id);
			if (!target || !before) invalid("Rest moves can target only party PCs");
			if (move.move === "project") {
				if (kind === "long")
					moves.push({
						characterId: character.id,
						targetId: id,
						move: move.move,
						note: move.note,
					});
				continue;
			}
			const outcome = applyMove(
				character,
				before,
				move,
				kind,
				runtime,
				joint.size >= 2 && !preparedTogether,
			);
			if (move.move === "prepare" && move.together) preparedTogether = true;
			current.set(id, outcome.state);
			moves.push({
				characterId: character.id,
				targetId: id,
				move: move.move,
				amount: outcome.amount,
				die: outcome.die,
				note: move.move === "prepare" ? move.note : undefined,
			});
		}
	}
	const plansById = new Map(
		planned.map(({ character, plan }) => [character.id, plan]),
	);
	const mutations = characters.map((character) => ({
		characterId: character.id,
		state: refresh(
			current.get(character.id)!,
			kind,
			plansById.get(character.id),
		),
		hints: [],
	}));
	const fearDie = runtime.random.randomInt(1, 4);
	const gained = fearDie + (kind === "long" ? characters.length : 0);
	const fear = Math.min(12, state.fear.current + gained);
	return {
		ruleState: {
			...state,
			shortRests: kind === "long" ? 0 : Math.min(3, state.shortRests + 1),
			restPlans: {},
			fear: { ...state.fear, current: fear },
		},
		mutations,
		events: [
			{
				kind: "rule" as const,
				ruleKind: "rest-resolved",
				payload: {
					kind,
					requested,
					interrupted,
					fearDie: state.fear.visibility === "public" ? fearDie : undefined,
					fearHidden: state.fear.visibility === "gm",
					fearGained:
						state.fear.visibility === "public"
							? fear - state.fear.current
							: 0,
					moves,
				},
			},
		],
	};
}

function applyMove(
	actor: Character,
	before: dh.SessionState,
	move: Exclude<dh.RestPlan["moves"][number], { move: "project" }>,
	kind: "short" | "long",
	runtime: Runtime,
	canPrepareTogether: boolean,
) {
	if (move.move === "prepare") {
		const hope = Math.min(
			before.maxHope,
			before.hope + (move.together && canPrepareTogether ? 2 : 1),
		);
		return {
			state: { ...before, hope },
			amount: hope - before.hope,
			die: undefined,
		};
	}
	const die = kind === "short" ? runtime.random.randomInt(1, 4) : undefined;
	const limit =
		die === undefined ? Infinity : die + dh.tierForLevel(actor.sheet.level);
	if (move.move === "heal") {
		// Avoid Death requires an ally; a PC awaiting their death move must choose it first.
		const state =
			fallen(before) || before.pendingRiskRecovery
				? before
				: restoredHp(before, limit);
		return { state, amount: before.hpMarked - state.hpMarked, die };
	}
	const key = move.move === "repair" ? "armorSlotsUsed" : "stressMarked";
	const value = Math.max(0, before[key] - limit);
	return {
		state: { ...before, [key]: value },
		amount: before[key] - value,
		die,
	};
}
