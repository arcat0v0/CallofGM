import { daggerheart as dh } from "@cogm/shared";
import type { RandomSource } from "@/platform/ports";
import { invalid, type Character } from "./roll";

export function terminal(state: dh.SessionState) {
	return state.deathStatus === "dead" || state.deathStatus === "retired";
}

export function fallen(state: dh.SessionState) {
	return (
		state.deathStatus === "fallen" ||
		(state.deathStatus === undefined && state.hpMarked === state.hpSlots)
	);
}

export function canAct(state: dh.SessionState) {
	return (
		!terminal(state) && !fallen(state) && state.deathStatus !== "unconscious"
	);
}

export function stressVulnerable(state: dh.SessionState) {
	return state.stressSlots > 0 && state.stressMarked >= state.stressSlots;
}

export function viewConditions(state: dh.SessionState) {
	return stressVulnerable(state)
		? [...new Set([...state.conditions, "vulnerable" as const])]
		: state.conditions;
}

export function markHp(character: Character, amount: number): dh.SessionState {
	const { state } = character;
	if (amount <= 0) return state;
	const hpMarked = Math.min(state.hpSlots, state.hpMarked + amount);
	const reachesLast =
		hpMarked === state.hpSlots &&
		(state.hpMarked < state.hpSlots || state.deathStatus === "active");
	const deathStatus = reachesLast
		? character.kind === "pc"
			? "fallen"
			: "dead"
		: state.deathStatus;
	return { ...state, hpMarked, deathStatus };
}

export function restoredHp(
	state: dh.SessionState,
	amount: number,
	wake = true,
): dh.SessionState {
	if (terminal(state)) return state;
	const hpMarked = Math.max(0, state.hpMarked - amount);
	const deathStatus =
		hpMarked < state.hpMarked &&
		wake &&
		(fallen(state) || state.deathStatus === "unconscious") &&
		!state.pendingRiskRecovery
			? "active"
			: state.deathStatus;
	return { ...state, hpMarked, deathStatus };
}

type TargetThresholds = { major: number; severe: number | null } | null;
type DamageInput = Extract<
	dh.ResourceAction,
	{ action: "apply-damage" }
>["input"];

export function applyDamage(
	character: Character,
	input: DamageInput,
	thresholds: TargetThresholds,
	massiveDamage: boolean,
) {
	const { state } = character;
	if (terminal(state)) invalid("This character is no longer active");
	if (
		input.armor &&
		(input.direct ||
			character.kind !== "pc" ||
			state.armorSlotsUsed >= state.armorSlots)
	)
		invalid("Armor cannot be used for this damage");
	const defense = state.defenses[input.type];
	const effectiveDamage =
		defense === "immune"
			? 0
			: defense === "resistant"
				? Math.ceil(input.amount / 2)
				: input.amount;
	const severe = thresholds?.severe;
	let severity = 0;
	if (effectiveDamage > 0) {
		severity =
			severe != null && effectiveDamage >= severe
				? massiveDamage && effectiveDamage >= 2 * severe
					? 4
					: 3
				: thresholds && effectiveDamage >= thresholds.major
					? 2
					: 1;
	}
	const armorSpent = input.armor && severity > 0;
	if (armorSpent) severity--;
	const marked = markHp(character, severity);
	return {
		state: {
			...marked,
			armorSlotsUsed: marked.armorSlotsUsed + Number(armorSpent),
		},
		result: {
			amount: input.amount,
			type: input.type,
			direct: input.direct,
			defense,
			effectiveDamage,
			severity,
			armorSpent,
			hpMarked: marked.hpMarked - state.hpMarked,
			hpTotal: marked.hpMarked,
		},
	};
}

export function changeStress(character: Character, delta: number) {
	const { state } = character;
	if (terminal(state)) invalid("This character is no longer active");
	const desired = state.stressMarked + delta;
	// A Stress marking that exceeds capacity causes one HP, regardless of the excess.
	const marked = markHp(
		character,
		Number(delta > 0 && desired > state.stressSlots),
	);
	const stressMarked = Math.max(0, Math.min(state.stressSlots, desired));
	const next = { ...marked, stressMarked };
	return {
		state: next,
		result: {
			delta: stressMarked - state.stressMarked,
			overflowHp: marked.hpMarked - state.hpMarked,
			stressMarked,
			vulnerable: viewConditions(next).includes("vulnerable"),
		},
	};
}

export function conditionChange(
	state: dh.SessionState,
	input: Extract<dh.ResourceAction, { action: "condition" }>["input"],
) {
	function set<T extends string>(values: T[], condition: T) {
		return input.active
			? [...new Set([...values, condition])]
			: values.filter((value) => value !== condition);
	}
	switch (input.kind) {
		case "standard":
			return { ...state, conditions: set(state.conditions, input.condition) };
		case "temporary":
			return {
				...state,
				temporaryTags: set(state.temporaryTags, input.condition),
			};
		case "custom":
			return {
				...state,
				customConditions: set(state.customConditions, input.condition),
			};
	}
}

type DeathRecord = dh.SessionState["deathMoves"][number];
function recordDeath(state: dh.SessionState, record: DeathRecord) {
	return {
		state: { ...state, deathMoves: [...state.deathMoves, record] },
		result: record,
	};
}

export function deathMove(
	character: Character,
	input: Extract<dh.ResourceAction, { action: "death-move" }>["input"],
	random: RandomSource,
	isGm: boolean,
) {
	const { state, sheet } = character;
	if (character.kind !== "pc" || !fallen(state) || state.pendingRiskRecovery)
		invalid("No death move is pending");
	const { move, note } = input;
	const record = { move, note, scar: false };
	if (move === "blazeOfGlory") {
		if (!isGm || !note) invalid("A final action and GM approval are required");
		return recordDeath(
			{ ...state, deathStatus: "dead" },
			{ ...record, outcome: "critical-final-action" },
		);
	}
	const hopeDie = random.randomInt(1, 12);
	if (move === "avoidDeath") {
		const scar = hopeDie <= sheet.level && state.maxHope > 0;
		const maxHope = state.maxHope - Number(scar);
		const deathStatus = maxHope === 0 ? "retired" : "unconscious";
		return recordDeath(
			{ ...state, maxHope, hope: Math.min(state.hope, maxHope), deathStatus },
			{ ...record, hopeDie, scar, outcome: deathStatus },
		);
	}
	const fearDie = random.randomInt(1, 12);
	if (fearDie === hopeDie) {
		return recordDeath(
			{ ...state, hpMarked: 0, stressMarked: 0, deathStatus: "active" },
			{
				...record,
				hopeDie,
				fearDie,
				hpCleared: state.hpMarked,
				stressCleared: state.stressMarked,
				outcome: "critical-recovery",
			},
		);
	}
	if (fearDie > hopeDie)
		return recordDeath(
			{ ...state, deathStatus: "dead" },
			{ ...record, hopeDie, fearDie, outcome: "dead" },
		);
	return {
		state: {
			...state,
			deathStatus: "fallen" as const,
			pendingRiskRecovery: { hopeDie, fearDie },
		},
		result: { ...record, hopeDie, fearDie, outcome: "choose-recovery" },
	};
}

export function recoverRisk(
	character: Character,
	input: { hp: number; stress: number },
) {
	const { state } = character;
	const rolled = state.pendingRiskRecovery;
	if (!rolled || !fallen(state)) invalid("No Risk It All recovery is pending");
	const available = Math.min(
		rolled.hopeDie,
		state.hpMarked + state.stressMarked,
	);
	if (
		input.hp + input.stress !== available ||
		input.hp > state.hpMarked ||
		input.stress > state.stressMarked
	) {
		invalid("Allocate the full available recovery across marked HP and Stress");
	}
	return recordDeath(
		{
			...state,
			hpMarked: state.hpMarked - input.hp,
			stressMarked: state.stressMarked - input.stress,
			deathStatus: "active",
			pendingRiskRecovery: undefined,
		},
		{
			move: "riskItAll",
			...rolled,
			scar: false,
			outcome: "recovered",
			hpCleared: input.hp,
			stressCleared: input.stress,
		},
	);
}
