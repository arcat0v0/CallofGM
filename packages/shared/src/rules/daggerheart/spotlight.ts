import { z } from "zod";
import { Id, PositiveCount } from "./definitions";

export const SpotlightSide = z.enum(["pcs", "gm"]);
const Holders = z
	.array(
		z.object({
			characterId: Id,
			hidden: z.boolean().optional(),
		}),
	)
	.max(50)
	.refine(
		(holders) =>
			new Set(holders.map((holder) => holder.characterId)).size ===
			holders.length,
		"Choose distinct holders",
	);
const NoInput = z.object({}).default({});

export const SpotlightAction = z.discriminatedUnion("action", [
	z.object({
		action: z.literal("spotlight-set"),
		input: z.object({ side: SpotlightSide, holders: Holders.default([]) }),
	}),
	z.object({ action: z.literal("spotlight-end"), input: NoInput }),
	z.object({
		action: z.literal("spotlight-configure"),
		input: z.object({
			enabled: z.boolean(),
			perRound: PositiveCount.max(20).default(3),
		}),
	}),
	z.object({ action: z.literal("spotlight-next-round"), input: NoInput }),
	z.object({ action: z.literal("spotlight-spend-token"), input: NoInput }),
	z.object({
		action: z.literal("spotlight-buy-adversary-action"),
		input: NoInput,
	}),
	z.object({
		action: z.literal("spotlight-spend-adversary-action"),
		input: NoInput,
	}),
]);
