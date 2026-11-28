import { z } from "zod";

export const DiceRollGroup = z.object({
	faces: z.number().int().min(2),
	sign: z.union([z.literal(1), z.literal(-1)]),
	rolls: z.array(z.number().int().positive()),
});
export type DiceRollGroup = z.infer<typeof DiceRollGroup>;

export const DICE_SCRIPT_MAX_LENGTH = 8192;
export const DiceScriptValue = z.object({
	kind: z.enum(["integer", "float", "value"]),
	text: z.string(),
	number: z.number().optional(),
});
export type DiceScriptValue = z.infer<typeof DiceScriptValue>;

export const DiceRollResult = z.object({
	expression: z.string(),
	detail: z.string(),
	total: z.number().nullable(),
	value: DiceScriptValue.optional(),
	rolls: z.array(z.number().int()),
	groups: z.array(DiceRollGroup).optional(),
	comment: z.string().optional(),
});
export type DiceRollResult = z.infer<typeof DiceRollResult>;
