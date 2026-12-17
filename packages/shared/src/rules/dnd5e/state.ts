import { RuntimeEffect } from "./runtime-effects";
import { EntryReference } from "./content/fields";
import { z } from "zod";
import { Condition, catalogId } from "./gameplay";

const slots = z.array(z.number().int().min(0).max(20)).max(9);
export const DeathSaves = z.object({
	successes: z.number().int().min(0).max(3),
	failures: z.number().int().min(0).max(3),
	stable: z.boolean(),
	dead: z.boolean(),
});
export const SessionState = z.object({
	hp: z.number().int().min(0).max(9999),
	maxHp: z.number().int().min(1).max(9999),
	tempHp: z.number().int().min(0).max(9999),
	conditions: z.array(Condition).max(15),
	effects: z.array(RuntimeEffect).max(100).optional(),
	exhaustion: z.number().int().min(0).max(6),
	deathSaves: DeathSaves,
	hitDice: z.number().int().min(0).max(20),
	maxHitDice: z.number().int().min(0).max(20),
	spellSlots: slots,
	maxSpellSlots: slots,
	pactSlots: slots.default([]),
	maxPactSlots: slots.default([]),
	concentration: z
		.object({
			id: z.string().min(1).max(128),
			source: EntryReference.required(),
			name: z.string(),
			saves: z.array(z.string()).optional(),
			pendingEffects: z
				.array(
					z.object({
						requestId: z.string(),
						targetId: z.string(),
						instances: z.array(RuntimeEffect),
					}),
				)
				.optional(),
		})
		.optional(),
	pendingRest: z.literal("short").optional(),
	ammoSpent: z
		.record(z.string().max(500), z.number().int().nonnegative())
		.optional(),
	itemUses: z
		.record(z.string().max(800), z.number().int().nonnegative())
		.optional(),
	resources: z.record(
		catalogId,
		z.object({
			name: z.string(),
			current: z.number().int().min(0),
			max: z.number().int().positive(),
			recharge: z.enum(["short", "long", "manual"]),
		}),
	),
});
export type SessionState = z.infer<typeof SessionState>;

export const SESSION_PUBLIC_FIELDS = ["hp", "tempHp", "conditions"] as const;
export const PublicSessionState = SessionState.pick({
	hp: true,
	maxHp: true,
	tempHp: true,
	conditions: true,
	exhaustion: true,
})
	.extend({ concentrating: z.boolean() })
	.partial();
export type PublicSessionState = z.infer<typeof PublicSessionState>;

/** GM 通过通用 `state:edit` 提交的状态编辑：支持直接设定或相对调整当前 HP */
export const StateEditInput = z
	.object({
		hp: z.number().int().min(0).optional(),
		hpDelta: z.number().int().safe().optional(),
	})
	.refine((edit) => edit.hp === undefined || edit.hpDelta === undefined, {
		message: "hp and hpDelta cannot be combined",
		path: ["hpDelta"],
	});
export type StateEditInput = z.infer<typeof StateEditInput>;

/** SRD 5.1 exhaustion effects are cumulative. */
export function exhaustionEffects(level: number) {
	return {
		abilityCheckDisadvantage: level >= 1,
		speedMultiplier: level >= 5 ? 0 : level >= 2 ? 0.5 : 1,
		attackAndSaveDisadvantage: level >= 3,
		hpMultiplier: level >= 4 ? 0.5 : 1,
		dead: level >= 6,
	};
}

export function effectiveMaxHp(baseMaxHp: number, exhaustion: number): number {
	return Math.max(
		1,
		Math.floor(baseMaxHp * exhaustionEffects(exhaustion).hpMultiplier),
	);
}

export function effectiveSpeed(
	speed: number,
	state: Pick<SessionState, "conditions" | "exhaustion">,
): number {
	if (
		state.conditions.some((condition) =>
			[
				"grappled",
				"restrained",
				"paralyzed",
				"petrified",
				"stunned",
				"unconscious",
			].includes(condition),
		)
	)
		return 0;
	return Math.floor(
		speed * exhaustionEffects(state.exhaustion).speedMultiplier,
	);
}
