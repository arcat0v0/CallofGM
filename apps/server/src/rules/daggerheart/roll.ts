import { daggerheart as dh } from "@cogm/shared";
import { AppError } from "@/platform/errors/app-error";
import { validationFailed } from "@/platform/errors/validation";
import type { RandomSource } from "@/platform/ports";
import type { RuleRuntime, RuntimeCharacter } from "../rule-system";

export type Character = RuntimeCharacter<dh.CharacterSheet, dh.SessionState>;
export type Runtime = RuleRuntime<dh.CharacterSheet, dh.SessionState>;

export function invalid(message: string): never {
	throw new AppError("VALIDATION_FAILED", message);
}

export function requireGm(runtime: Runtime) {
	if (!runtime.isGm)
		throw new AppError("FORBIDDEN", "The GM must coordinate this roll", 403);
}

export async function participant(runtime: Runtime, id: string | undefined) {
	const character = id ? await runtime.findCharacter(id) : null;
	return character ?? invalid("Character is not participating");
}

export function parse<T>(
	schema: {
		safeParse(
			value: unknown,
		):
			| { success: true; data: T }
			| { success: false; error: Parameters<typeof validationFailed>[0] };
	},
	input: unknown,
): T {
	const result = schema.safeParse(input);
	if (!result.success) throw validationFailed(result.error);
	return result.data;
}

export function experienceModifier(
	character: Character,
	options: dh.RollOptions,
	additionalCost = 0,
) {
	if (character.state.hope < options.experiences.length + additionalCost)
		invalid("Insufficient Hope");
	return options.experiences.reduce((total, id) => {
		const experience = character.sheet.experiences.find(
			(entry) => entry.id === id,
		);
		return total + (experience ?? invalid("Unknown Experience")).modifier;
	}, 0);
}

export function rollDuality(
	character: Character,
	mode: dh.DualityResult["mode"],
	options: dh.RollOptions,
	random: RandomSource,
	helperDice: readonly number[] = [],
	groupModifier = 0,
): dh.DualityResult {
	const experience = experienceModifier(character, options);
	const hopeDie = random.randomInt(1, 12);
	const fearDie = random.randomInt(1, 12);
	const net = Math.sign(options.advantage - options.disadvantage);
	const activeHelpers = helperDice.slice(
		Math.max(0, options.disadvantage - options.advantage),
	);
	const ownDie =
		net > 0
			? random.randomInt(1, 6)
			: options.disadvantage > options.advantage + helperDice.length
				? -random.randomInt(1, 6)
				: 0;
	const advantageDie = Math.max(ownDie, ...activeHelpers);
	const total =
		hopeDie +
		fearDie +
		(options.trait ? character.sheet.traits[options.trait] : 0) +
		experience +
		options.modifier +
		advantageDie +
		groupModifier;
	const target = options.difficulty ?? null;
	const outcome =
		hopeDie === fearDie ? "critical" : hopeDie > fearDie ? "hope" : "fear";
	return {
		mode,
		hopeDie,
		fearDie,
		total,
		target,
		outcome,
		success:
			outcome === "critical" ? true : target === null ? null : total >= target,
		trait: options.trait,
		advantageDie,
		experienceCost: options.experiences.length,
		hopeDelta: 0,
		fearDelta: 0,
		stressDelta: 0,
		spotlightPass: false,
	};
}

export function spendHope(character: Character, cost: number) {
	return {
		characterId: character.id,
		state: { ...character.state, hope: character.state.hope - cost },
		hints: [],
	};
}

export function settleDuality(
	result: dh.DualityResult,
	character: Character,
	ruleState: dh.RuleState,
	spend = result.experienceCost,
) {
	const action = result.mode !== "reaction";
	const hope = Math.min(
		character.state.maxHope,
		character.state.hope - spend + Number(action && result.outcome !== "fear"),
	);
	const stressMarked = Math.max(
		0,
		character.state.stressMarked -
			Number(action && result.outcome === "critical"),
	);
	const spotlightPass = action && result.outcome === "fear";
	const fear = Math.min(12, ruleState.fear.current + Number(spotlightPass));
	const nextState = { ...character.state, hope, stressMarked };
	return {
		mutation: { characterId: character.id, state: nextState, hints: [] },
		ruleState: spotlightPass
			? {
					...ruleState,
					spotlightPass: "gm" as const,
					fear: { ...ruleState.fear, current: fear },
				}
			: ruleState,
		result: {
			...result,
			spotlightPass,
			fearDelta:
				ruleState.fear.visibility === "public"
					? fear - ruleState.fear.current
					: 0,
			fearHidden: ruleState.fear.visibility === "gm",
			hopeDelta: hope - character.state.hope,
			stressDelta: stressMarked - character.state.stressMarked,
		},
	};
}

export function rollDamage(
	input: dh.DamageInput,
	random: RandomSource,
	critical = false,
): dh.DamageResult {
	const dice = Array.from({ length: input.count }, () =>
		random.randomInt(1, input.faces),
	);
	const criticalBonus = critical ? input.count * input.faces : 0;
	return {
		...input,
		dice,
		criticalBonus,
		total: Math.max(
			0,
			dice.reduce((sum, roll) => sum + roll, input.modifier + criticalBonus),
		),
	};
}
