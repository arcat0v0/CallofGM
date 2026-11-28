import { z } from "zod";
import { EntryReference, Id, Level, Name, Trait } from "./definitions";

export const AdvancementTier = z.union([
	z.literal(2),
	z.literal(3),
	z.literal(4),
]);
export type AdvancementTier = z.infer<typeof AdvancementTier>;

export const CardDestination = z.enum(["loadout", "vault"]);
export type CardDestination = z.infer<typeof CardDestination>;

const Slot = { tier: AdvancementTier };
export const Advancement = z.discriminatedUnion("kind", [
	z.strictObject({
		...Slot,
		kind: z.literal("traits"),
		traits: z.tuple([Trait, Trait]),
	}),
	z.strictObject({
		...Slot,
		kind: z.enum(["hp", "stress", "evasion", "proficiency"]),
	}),
	z.strictObject({
		...Slot,
		kind: z.literal("experiences"),
		experienceIds: z.tuple([Id, Id]),
	}),
	z.strictObject({
		...Slot,
		kind: z.literal("domainCard"),
		card: EntryReference,
		destination: CardDestination.optional(),
	}),
	z.strictObject({ ...Slot, kind: z.literal("subclass") }),
	z.strictObject({
		...Slot,
		kind: z.literal("multiclass"),
		class: EntryReference,
		subclass: EntryReference,
		domain: EntryReference,
	}),
]);
export type Advancement = z.infer<typeof Advancement>;

export const AdvancementRequest = z.discriminatedUnion("action", [
	z.strictObject({
		action: z.literal("advance"),
		fromLevel: Level,
		choices: z.array(Advancement).min(1).max(2),
		card: EntryReference,
		destination: CardDestination.optional(),
		experience: Name.optional(),
		exchange: z
			.strictObject({
				remove: z.string().min(1).max(500),
				card: EntryReference,
			})
			.optional(),
	}),
	z.strictObject({ action: z.literal("undo"), fromLevel: Level }),
]);
export type AdvancementRequest = z.infer<typeof AdvancementRequest>;

export const advancementCost = (kind: Advancement["kind"]) =>
	kind === "proficiency" || kind === "multiclass" ? 2 : 1;
