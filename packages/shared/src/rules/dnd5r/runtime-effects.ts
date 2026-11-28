import { z } from "zod";
import { type Condition } from "./gameplay";
import {
	ActiveEffect,
	EffectChange,
	EFFECT_MODES,
	SpecialExpiry,
} from "./content/effects";

export const RuntimeEffect = ActiveEffect.extend({
	changes: z.array(EffectChange).max(100),
	originActorId: z.string().min(1).max(128),
	concentrationId: z.string().min(1).max(128).optional(),
	startedAt: z.number().int().nonnegative(),
	startRound: z.number().int().positive().optional(),
	startTurn: z.number().int().nonnegative().optional(),
	startTick: z.number().int().nonnegative().optional(),
	conditionLevel: z.number().int().min(1).max(6).optional(),
});
export type RuntimeEffect = z.infer<typeof RuntimeEffect>;

export function activeConditions(state: {
	conditions: readonly Condition[];
	exhaustion: number;
	effects?: readonly RuntimeEffect[];
}) {
	const conditions = new Set(state.conditions);
	let exhaustion = state.exhaustion;
	for (const effect of state.effects ?? []) {
		for (const status of effect.statuses ?? []) conditions.add(status);
		if (effect.statuses?.includes("exhaustion"))
			exhaustion = Math.max(exhaustion, effect.conditionLevel ?? 1);
	}
	if (
		conditions.has("paralyzed") ||
		conditions.has("petrified") ||
		conditions.has("stunned") ||
		conditions.has("unconscious")
	)
		conditions.add("incapacitated");
	if (exhaustion > 0) conditions.add("exhaustion");
	return { conditions: [...conditions], exhaustion };
}

export function effectValues(effects: readonly RuntimeEffect[] = []) {
	const byKey = new Map<string, z.infer<typeof EffectChange>[]>();
	const changes = effects
		.flatMap(({ changes }) => changes)
		.sort(
			(a, b) =>
				(a.priority ?? EFFECT_MODES.indexOf(a.mode) * 10) -
				(b.priority ?? EFFECT_MODES.indexOf(b.mode) * 10),
		);
	for (const change of changes) {
		const existing = byKey.get(change.key);
		if (existing) existing.push(change);
		else byKey.set(change.key, [change]);
	}
	return {
		number(key: string, base: number) {
			let value = base;
			for (const change of byKey.get(key) ?? []) {
				if (typeof change.value !== "number") continue;
				switch (change.mode) {
					// Custom hooks are represented by literal assignment on supported keys.
					case "custom":
					case "override":
						value = change.value;
						break;
					case "multiply":
						value *= change.value;
						break;
					case "add":
						value += change.value;
						break;
					case "downgrade":
						value = Math.min(value, change.value);
						break;
					case "upgrade":
						value = Math.max(value, change.value);
						break;
				}
			}
			return Math.round(Math.max(-9999, Math.min(9999, value)));
		},
		flag(key: string, base = false) {
			for (const change of byKey.get(key) ?? []) {
				if (typeof change.value === "boolean") base = change.value;
			}
			return base;
		},
	};
}

export type EffectBoundary = {
	now: number;
	round?: number;
	tick?: number;
	actorId?: string;
	phase?: "start" | "end";
	special?: z.infer<typeof SpecialExpiry>;
};

export function effectExpired(
	effect: RuntimeEffect,
	targetId: string,
	boundary: EffectBoundary,
) {
	const duration = effect.duration;
	if (!duration) return false;
	if (
		duration.seconds !== undefined &&
		boundary.now >= effect.startedAt + duration.seconds * 1000
	)
		return true;
	if (
		duration.turns !== undefined &&
		boundary.tick !== undefined &&
		effect.startTick !== undefined &&
		boundary.tick >= effect.startTick + duration.turns
	)
		return true;
	if (
		duration.rounds !== undefined &&
		boundary.round !== undefined &&
		effect.startRound !== undefined &&
		boundary.round >= effect.startRound + duration.rounds
	)
		return true;
	if (boundary.special && duration.special?.includes(boundary.special))
		return true;
	if (!boundary.phase || !boundary.actorId) return false;
	return (
		(effect.originActorId === boundary.actorId &&
			duration.special?.includes(
				boundary.phase === "start" ? "startOfSourceTurn" : "endOfSourceTurn",
			)) ||
		(targetId === boundary.actorId &&
			duration.special?.includes(
				boundary.phase === "start" ? "startOfTargetTurn" : "endOfTargetTurn",
			)) ||
		false
	);
}
