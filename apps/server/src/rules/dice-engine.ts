import type { DiceRollGroup } from "@cogm/shared";
import { AppError } from "@/platform/errors/app-error";
import type { RandomSource } from "@/platform/ports";

export const DICE_LIMITS = {
	maxCount: 50,
	maxFaces: 1000,
	maxModifier: 10000,
	maxExpressionLength: 32,
} as const;

type DiceTerm =
	| { count: number; faces: number; sign: 1 | -1 }
	| { constant: number };

export class InvalidDiceExpressionError extends AppError {
	constructor(message = "Invalid dice expression") {
		super("INVALID_DICE_EXPRESSION", message, 400);
	}
}

export class DiceExpressionOutOfRangeError extends AppError {
	constructor(message = "Dice expression out of range") {
		super("DICE_EXPRESSION_OUT_OF_RANGE", message, 400);
	}
}

export function parseDiceExpression(input: string): DiceTerm[] {
	const expression = input.normalize("NFKC").replaceAll("−", "-").trim();
	if (expression.length > DICE_LIMITS.maxExpressionLength) {
		throw new DiceExpressionOutOfRangeError("Dice expression is too long");
	}

	const parts = expression.split(/([+-])/);
	const terms: DiceTerm[] = [];
	let diceCount = 0;
	let modifierBudget = 0;
	for (let index = 0; index < parts.length; index += 2) {
		const part = parts[index]?.trim() ?? "";
		const sign = parts[index - 1] === "-" ? -1 : 1;
		const dice = /^(\d*)[dD](\d+)$/.exec(part);
		if (dice) {
			const count = Number(dice[1] || 1);
			const faces = Number(dice[2]);
			diceCount += count;
			if (
				count < 1 ||
				diceCount > DICE_LIMITS.maxCount ||
				faces < 2 ||
				faces > DICE_LIMITS.maxFaces
			) {
				throw new DiceExpressionOutOfRangeError(
					"Dice count or number of faces is out of range",
				);
			}
			terms.push({ count, faces, sign });
		} else if (index > 0 && /^\d+$/.test(part)) {
			const constant = Number(part);
			modifierBudget += constant;
			if (modifierBudget > DICE_LIMITS.maxModifier) {
				throw new DiceExpressionOutOfRangeError(
					"Dice modifier is out of range",
				);
			}
			terms.push({ constant: constant * sign });
		} else {
			throw new InvalidDiceExpressionError();
		}
	}
	return terms;
}

export function rollDice(terms: readonly DiceTerm[], random: RandomSource) {
	const groups: DiceRollGroup[] = [];
	let total = 0;
	for (const term of terms) {
		if ("constant" in term) {
			total += term.constant;
			continue;
		}
		const rolls = Array.from({ length: term.count }, () =>
			random.randomInt(1, term.faces),
		);
		total += term.sign * rolls.reduce((sum, roll) => sum + roll, 0);
		groups.push({ faces: term.faces, sign: term.sign, rolls });
	}
	return { groups, rolls: groups.flatMap((group) => group.rolls), total };
}

function formatTerms(
	terms: readonly DiceTerm[],
	groups?: readonly DiceRollGroup[],
): string {
	let groupIndex = 0;
	return terms
		.map((term, index) => {
			if ("constant" in term)
				return term.constant > 0
					? `+${term.constant}`
					: term.constant < 0
						? String(term.constant)
						: "";
			const sign = term.sign < 0 ? "-" : index > 0 ? "+" : "";
			const group = groups?.[groupIndex++];
			const dice = `${sign}${term.count}d${term.faces}`;
			return group ? `${dice}=[${group.rolls.join(",")}]` : dice;
		})
		.join("");
}

export function formatExpression(terms: readonly DiceTerm[]): string {
	return formatTerms(terms);
}

export function formatRollDetail(
	terms: readonly DiceTerm[],
	outcome: ReturnType<typeof rollDice>,
): string {
	return formatTerms(terms, outcome.groups);
}

export function evaluateLossExpression(
	expression: string,
	random: RandomSource,
): number {
	const trimmed = expression.trim();
	if (/^\d+$/.test(trimmed)) return Number(trimmed);
	return rollDice(parseDiceExpression(trimmed), random).total;
}
