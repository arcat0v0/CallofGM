import { parseDamageExpression, RollOptions } from "./roll";

export type DiceCommand =
	| { kind: "check"; skillKey: "action" | "reaction"; options: RollOptions }
	| {
			kind: "action";
			action: "damage-roll";
			input: NonNullable<ReturnType<typeof parseDamageExpression>>;
	  };

function parseCheck(
	skillKey: "action" | "reaction",
	args: string[],
): DiceCommand {
	const fields: Record<string, unknown> = {};
	const seen = new Set<string>();
	for (const arg of args) {
		const [key, value, trailing] = arg.split("=");
		if (!key || !value || trailing !== undefined || seen.has(key))
			throw new Error("Invalid dice command argument");
		seen.add(key);
		switch (key) {
			case "trait":
				fields.trait = value;
				break;
			case "exp":
				fields.experiences = value.split(",");
				break;
			case "adv":
				fields.advantage = parseInteger(value);
				break;
			case "dis":
				fields.disadvantage = parseInteger(value);
				break;
			case "dc":
				fields.difficulty = parseInteger(value);
				break;
			case "mod":
				fields.modifier = parseInteger(value);
				break;
			default:
				throw new Error("Unknown dice command argument");
		}
	}
	return { kind: "check", skillKey, options: RollOptions.parse(fields) };
}

function parseInteger(value: string) {
	if (!/^[+-]?\d+$/.test(value)) throw new Error("Expected an integer");
	return Number(value);
}

export const diceCommands: Readonly<
	Record<string, (args: string[]) => DiceCommand>
> = {
	"/dh": (args) => parseCheck("action", args),
	"/rx": (args) => parseCheck("reaction", args),
	"/dmg": (args) => {
		const input = args.length === 1 ? parseDamageExpression(args[0]!) : null;
		if (!input) throw new Error("Invalid damage expression");
		return { kind: "action", action: "damage-roll", input };
	},
};

/** Null means the text is ordinary chat. Recognized malformed commands throw. */
export function parseDiceCommand(text: string): DiceCommand | null {
	const [name, ...args] = text.trim().split(/\s+/);
	const key = name?.toLowerCase() ?? "";
	return Object.hasOwn(diceCommands, key) ? diceCommands[key]!(args) : null;
}
