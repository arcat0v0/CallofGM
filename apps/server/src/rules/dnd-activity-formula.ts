import { AppError } from "@/platform/errors/app-error";
import type { RandomSource } from "@/platform/ports";

// Both D&D editions use the same expression syntax and evaluation limits.
function invalid(message: string): never {
	throw new AppError("DND_ACTIVITY_INVALID", message, 400);
}

const FORMULA_LIMITS = {
	maxLength: 160,
	maxDepth: 16,
	maxSteps: 128,
	maxDiceTotal: 100,
	minFaces: 2,
	maxFaces: 1000,
	maxExplosions: 20,
	maxRepeat: 20,
	maxAbsValue: 1_000_000,
} as const;

const VARIABLE_PATTERN = /@[a-z_][a-z0-9_]*(?:(?:\.|-)[a-z][a-z0-9_]*)*/gi;

type CompareOp = "=" | "==" | ">" | ">=" | "<" | "<=";

function compareRoll(value: number, op: CompareOp, target: number): boolean {
	switch (op) {
		case "=":
		case "==":
			return value === target;
		case ">":
			return value > target;
		case ">=":
			return value >= target;
		case "<":
			return value < target;
		case "<=":
			return value <= target;
	}
}

function substituteVariables(formula: string, variables: Record<string, number>) {
	const substituted = formula
		.normalize("NFKC")
		.replaceAll("−", "-")
		.replace(VARIABLE_PATTERN, (name) => {
			if (!Object.hasOwn(variables, name))
				invalid("Activity formula needs manual resolution");
			const value = variables[name];
			if (typeof value !== "number" || !Number.isFinite(value))
				invalid("Activity formula needs manual resolution");
			return String(value);
		})
		.trim();
	if (!substituted) invalid("Invalid activity formula");
	if (substituted.length > FORMULA_LIMITS.maxLength)
		invalid("Activity formula is too long");
	return substituted;
}

function checkFinite(value: number): number {
	if (!Number.isFinite(value) || Math.abs(value) > FORMULA_LIMITS.maxAbsValue)
		invalid("Activity formula value is out of range");
	return value;
}

function evaluateFormulaPass(
	src: string,
	options: {
		allowDice: boolean;
		random?: RandomSource;
		critical: boolean;
		dice: number[];
		budget: { rolled: number };
	},
): number {
	let pos = 0;
	let steps = 0;

	function step() {
		if (++steps > FORMULA_LIMITS.maxSteps)
			invalid("Activity formula is too complex");
	}

	function skipSpace() {
		while (pos < src.length && /\s/.test(src[pos]!)) pos++;
	}

	function skipFlavor() {
		const saved = pos;
		skipSpace();
		const rest = src.slice(pos);
		const match = /^\[[a-z0-9 _-]{1,32}\]/i.exec(rest);
		if (match) {
			pos += match[0].length;
		} else {
			pos = saved;
		}
	}

	function parseDiceTerm(rawCount: number): number {
		step();
		if (!options.allowDice || !options.random)
			invalid("Invalid activity dice term");
		const faceMatch = /^[dD](\d{1,4})/.exec(src.slice(pos));
		if (!faceMatch) invalid("Invalid activity dice term");
		const faces = Number(faceMatch[1]);
		if (faces < FORMULA_LIMITS.minFaces || faces > FORMULA_LIMITS.maxFaces)
			invalid("Invalid activity dice term");
		pos += faceMatch[0].length;

		let countSuccess: { op: CompareOp; target: number } | undefined;
		let explode: { limit?: number; op: CompareOp; target: number } | undefined;
		let keep: { mode: "kh" | "kl"; count: number } | undefined;

		for (let modIndex = 0; modIndex < 4; modIndex++) {
			const rest = src.slice(pos);
			const csMatch = /^cs(>=|<=|==|>|<|=)?(-?\d{1,4})/i.exec(rest);
			if (csMatch) {
				if (countSuccess) invalid("Invalid activity dice term");
				countSuccess = {
					op: (csMatch[1] as CompareOp | undefined) ?? "=",
					target: Number(csMatch[2]),
				};
				pos += csMatch[0].length;
				continue;
			}
			const xCompMatch = /^x(-?\d{1,4})?(>=|<=|==|>|<|=)(-?\d{1,4})/i.exec(rest);
			if (xCompMatch) {
				if (explode) invalid("Invalid activity dice term");
				explode = {
					limit: xCompMatch[1] !== undefined ? Number(xCompMatch[1]) : undefined,
					op: xCompMatch[2] as CompareOp,
					target: Number(xCompMatch[3]),
				};
				pos += xCompMatch[0].length;
				continue;
			}
			const xSimpleMatch = /^x(\d{1,4})?(?![a-z0-9_])/i.exec(rest);
			if (xSimpleMatch) {
				if (explode) invalid("Invalid activity dice term");
				explode = {
					limit: undefined,
					op: "=",
					target: xSimpleMatch[1] !== undefined ? Number(xSimpleMatch[1]) : faces,
				};
				pos += xSimpleMatch[0].length;
				continue;
			}
			const keepMatch = /^(kh|kl)(\d{1,4})?(?![a-z0-9_])/i.exec(rest);
			if (keepMatch) {
				if (keep) invalid("Invalid activity dice term");
				const count = keepMatch[2] !== undefined ? Number(keepMatch[2]) : 1;
				if (count < 1) invalid("Invalid activity dice term");
				keep = { mode: keepMatch[1]!.toLowerCase() as "kh" | "kl", count };
				pos += keepMatch[0].length;
				continue;
			}
			break;
		}

		const baseCount = Math.max(0, Math.floor(rawCount));
		const initialCount = baseCount * (options.critical ? 2 : 1);
		if (options.budget.rolled + initialCount > FORMULA_LIMITS.maxDiceTotal)
			invalid("Too many dice in activity formula");
		options.budget.rolled += initialCount;

		const rolls: number[] = [];
		for (let i = 0; i < initialCount; i++) {
			rolls.push(options.random.randomInt(1, faces));
		}

		if (explode && rolls.length > 0) {
			const limit =
				explode.limit === undefined
					? FORMULA_LIMITS.maxExplosions
					: Math.min(Math.max(0, explode.limit), FORMULA_LIMITS.maxExplosions);
			let explosions = 0;
			let pending = rolls.filter((roll) =>
				compareRoll(roll, explode.op, explode.target),
			).length;
			while (
				pending > 0 &&
				explosions < limit &&
				options.budget.rolled < FORMULA_LIMITS.maxDiceTotal
			) {
				pending--;
				const next = options.random.randomInt(1, faces);
				rolls.push(next);
				explosions++;
				options.budget.rolled++;
				if (compareRoll(next, explode.op, explode.target)) pending++;
			}
		}

		options.dice.push(...rolls);

		if (countSuccess) {
			return rolls.filter((roll) =>
				compareRoll(roll, countSuccess.op, countSuccess.target),
			).length;
		}
		if (keep) {
			const sorted = rolls.slice().sort((a, b) =>
				keep.mode === "kh" ? b - a : a - b,
			);
			return sorted.slice(0, keep.count).reduce((sum, roll) => sum + roll, 0);
		}
		return rolls.reduce((sum, roll) => sum + roll, 0);
	}

	function parsePrimary(depth: number): number {
		step();
		if (depth > FORMULA_LIMITS.maxDepth)
			invalid("Activity formula is too complex");
		skipSpace();
		const rest = src.slice(pos);
		if (rest.startsWith("(")) {
			pos++;
			const value = parseAdd(depth + 1);
			skipSpace();
			if (src[pos] !== ")") invalid("Invalid activity formula");
			pos++;
			return value;
		}
		const fnMatch = /^(floor|ceil|round|max|min)\s*\(/i.exec(rest);
		if (fnMatch) {
			const name = fnMatch[1]!.toLowerCase();
			pos += fnMatch[0].length;
			const args: number[] = [];
			skipSpace();
			if (src[pos] === ")") invalid("Invalid activity formula");
			while (true) {
				if (args.length >= 8) invalid("Activity formula is too complex");
				args.push(parseAdd(depth + 1));
				skipSpace();
				if (src[pos] === ",") {
					pos++;
					continue;
				}
				if (src[pos] === ")") {
					pos++;
					break;
				}
				invalid("Invalid activity formula");
			}
			if (name === "floor" || name === "ceil" || name === "round") {
				if (args.length !== 1) invalid("Invalid activity formula");
				return name === "floor"
					? Math.floor(args[0]!)
					: name === "ceil"
						? Math.ceil(args[0]!)
						: Math.round(args[0]!);
			}
			if (args.length < 2) invalid("Invalid activity formula");
			return name === "max" ? Math.max(...args) : Math.min(...args);
		}
		const numMatch = /^\d{1,6}(?:\.\d{1,4})?/.exec(rest);
		if (numMatch) {
			pos += numMatch[0].length;
			return checkFinite(Number(numMatch[0]));
		}
		invalid("Invalid activity formula");
	}

	function parseDiceOrAtom(depth: number): number {
		step();
		skipSpace();
		let value: number;
		if (/^[dD]\d/.test(src.slice(pos))) {
			value = parseDiceTerm(1);
		} else {
			value = parsePrimary(depth);
			if (/^[dD]\d/.test(src.slice(pos))) {
				value = parseDiceTerm(value);
			}
		}
		skipFlavor();
		return checkFinite(value);
	}

	function parseUnary(depth: number): number {
		step();
		if (depth > FORMULA_LIMITS.maxDepth)
			invalid("Activity formula is too complex");
		skipSpace();
		if (src[pos] === "+") {
			pos++;
			return parseUnary(depth + 1);
		}
		if (src[pos] === "-") {
			pos++;
			return checkFinite(-parseUnary(depth + 1));
		}
		return parseDiceOrAtom(depth);
	}

	function parseMul(depth: number): number {
		let left = parseUnary(depth);
		while (true) {
			skipSpace();
			const op = src[pos];
			if (op !== "*" && op !== "/") break;
			step();
			pos++;
			const right = parseUnary(depth);
			if (op === "/") {
				if (right === 0) invalid("Invalid activity formula");
				left = checkFinite(left / right);
			} else {
				left = checkFinite(left * right);
			}
		}
		return left;
	}

	function parseAdd(depth: number): number {
		let left = parseMul(depth);
		while (true) {
			skipSpace();
			const op = src[pos];
			if (op !== "+" && op !== "-") break;
			step();
			pos++;
			const right = parseMul(depth);
			left = checkFinite(op === "+" ? left + right : left - right);
		}
		return left;
	}

	const result = parseAdd(0);
	skipSpace();
	if (pos !== src.length) invalid("Invalid activity formula");
	return Math.trunc(result);
}

export function rollActivityFormula(
	formula: string,
	random: RandomSource,
	variables: Record<string, number> = {},
	critical = false,
	repeat = 1,
): { dice: number[]; total: number } {
	if (!Number.isInteger(repeat) || repeat < 1 || repeat > FORMULA_LIMITS.maxRepeat)
		invalid("Invalid activity formula");
	const value = substituteVariables(formula, variables);
	const dice: number[] = [];
	const budget = { rolled: 0 };
	let total = 0;
	for (let i = 0; i < repeat; i++) {
		total = checkFinite(
			total +
				evaluateFormulaPass(value, {
					allowDice: true,
					random,
					critical,
					dice,
					budget,
				}),
		);
	}
	return { dice, total };
}

export function activityCapacity(formula: string, variables: Record<string, number>) {
	const value = substituteVariables(formula, variables);
	try {
		return Math.max(0, evaluateFormulaPass(value, {
			allowDice: false,
			critical: false,
			dice: [],
			budget: { rolled: 0 },
		}));
	} catch {
		invalid("Item use capacity requires manual resolution");
	}
}
