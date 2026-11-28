import { daggerheart as dh, type RuleActionCommand } from "@cogm/shared";
import type { RuleActionResult } from "../rule-system";
import { adversary } from "./roll-actions";
import { effectiveCharacter } from "./activities";
import {
	applyDamage,
	canAct,
	changeStress,
	conditionChange,
	deathMove,
	markHp,
	restoredHp,
	terminal,
	recoverRisk,
} from "./resources";
import { resolveRest, validateRestPlan } from "./rest";
import {
	invalid,
	parse,
	participant,
	requireGm,
	type Character,
	type Runtime,
} from "./roll";

export const isResourceAction = (name: string) =>
	dh.ResourceAction.options.some(
		(option) => option.shape.action.value === name,
	);

export async function applyResourceAction(
	command: RuleActionCommand,
	runtime: Runtime,
): Promise<RuleActionResult<dh.SessionState>> {
	const action = parse(dh.ResourceAction, command);
	if (
		action.action === "set-damage-variant" ||
		action.action === "rest-resolve"
	) {
		requireGm(runtime);
		const state = parse(dh.RuleState, runtime.ruleState ?? {});
		if (action.action === "rest-resolve")
			return resolveRest(runtime, state, action.input);
		return {
			ruleState: { ...state, massiveDamage: action.input.massiveDamage },
		};
	}
	const character = effectiveCharacter(
		await participant(runtime, command.characterId),
		runtime,
	);
	if (character.kind === "npc") requireGm(runtime);
	if (action.action === "rest-plan") {
		if (character.kind !== "pc" || !canAct(character.state))
			invalid("Only active PCs can choose downtime moves");
		validateRestPlan(action.input, character.state);
		const state = parse(dh.RuleState, runtime.ruleState ?? {});
		return {
			ruleState: {
				...state,
				restPlans: { ...state.restPlans, [character.id]: action.input },
			},
		};
	}
	if (action.action === "set-damage-defenses") {
		requireGm(runtime);
		return mutation(
			character,
			{ ...character.state, defenses: action.input },
			"defenses-changed",
			action.input,
		);
	}
	if (action.action === "condition") {
		const state = conditionChange(character.state, action.input);
		return mutation(character, state, "condition-changed", action.input);
	}
	if (action.action === "death-move" || action.action === "risk-recovery") {
		const result =
			action.action === "death-move"
				? deathMove(character, action.input, runtime.random, runtime.isGm)
				: recoverRisk(character, action.input);
		return mutation(
			character,
			result.state,
			"death-move-resolved",
			result.result,
		);
	}

	const enemy =
		character.kind === "npc" ? await adversary(character, runtime) : null;
	const target = enemy
		? {
				...character,
				state: {
					...character.state,
					hpSlots: enemy.hp,
					stressSlots: enemy.stress,
					hpMarked: Math.min(enemy.hp, character.state.hpMarked),
					stressMarked: Math.min(enemy.stress, character.state.stressMarked),
				},
			}
		: character;
	if (action.action === "set-slot-track") {
		const { field, expected, value } = action.input;
		const current = target.state[field];
		const limits = { hpMarked: target.state.hpSlots, stressMarked: target.state.stressSlots, hope: target.state.maxHope, armorSlotsUsed: target.sheet.armorSlots };
		if (expected !== current || value > limits[field] || terminal(target.state)) invalid("资源轨已变化或超出上限");
		if (value === current) return {};
		const delta = value - current;
		const state = field === "hpMarked"
			? delta > 0 ? markHp(target, delta) : restoredHp(target.state, -delta, false)
			: field === "stressMarked" ? changeStress(target, delta).state
			: { ...target.state, [field]: value };
		return mutation(target, state, "slot-track-changed", action.input);
	}

	if (action.action === "apply-damage") {
		const ruleState = parse(dh.RuleState, runtime.ruleState ?? {});
		const result = applyDamage(
			{
				...target,
				state: { ...target.state, armorSlots: target.sheet.armorSlots },
			},
			action.input,
			enemy ? enemy.thresholds : character.sheet.damageThresholds,
			character.kind === "pc" && ruleState.massiveDamage,
		);
		return mutation(
			target,
			{ ...result.state, armorSlots: target.state.armorSlots },
			"damage-applied",
			result.result,
		);
	}
	const delta =
		action.action === "mark-stress"
			? action.input.amount
			: -action.input.amount;
	if (delta < 0) requireGm(runtime);
	const result = changeStress(target, delta);
	return mutation(target, result.state, "stress-changed", result.result);
}

function mutation(
	character: Character,
	state: dh.SessionState,
	ruleKind: string,
	payload: unknown,
): RuleActionResult<dh.SessionState> {
	return {
		mutations: [{ characterId: character.id, state, hints: [] }],
		events: [{ kind: "rule", ruleKind, characterId: character.id, payload }],
	};
}
