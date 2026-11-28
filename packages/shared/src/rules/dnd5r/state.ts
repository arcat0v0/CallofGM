import { z } from "zod";
import { Condition, catalogId } from "./gameplay";

import { RuntimeEffect } from "./runtime-effects";
import { EntryReference } from "./content/fields";

const pool = z.partialRecord(z.enum(["6", "8", "10", "12"]), z.number().int().min(0).max(20));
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
	hitDicePools: pool.optional(),
	maxHitDicePools: pool.optional(),
	pactSlots: slots.optional(),
	maxPactSlots: slots.optional(),
	spellSlots: slots,
	maxSpellSlots: slots,
	concentration: z.object({
		id: z.string().min(1).max(128),
		source: EntryReference.required(),
		name: z.string(),
		saves: z.array(z.string()).optional(),
		pendingEffects: z.array(z.object({
			requestId: z.string(),
			targetId: z.string(),
			instances: z.array(RuntimeEffect),
		})).optional(),
	}).optional(),
	pendingRest: z.literal("short").optional(),
	ammoSpent: z.record(z.string().max(500), z.number().int().nonnegative()).optional(),
	itemUses: z.record(z.string().max(800), z.number().int().nonnegative()).optional(),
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
}).extend({ concentrating: z.boolean() }).partial();
export type PublicSessionState = z.infer<typeof PublicSessionState>;

/** GM 通过通用 `state:edit` 提交的状态编辑：目前只支持直接设定当前 HP */
export const StateEditInput = z.object({
	hp: z.number().int().min(0).optional(),
});
export type StateEditInput = z.infer<typeof StateEditInput>;
