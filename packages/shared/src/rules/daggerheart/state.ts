import { z } from "zod";
import { TurnCombatant } from "../../turn-tracker";
import { PendingTagTeam } from "./roll";
import {
	DeathRecord,
	DeathStatus,
	Defenses,
	RestPlan,
	RiskRecovery,
} from "./resources";
import { Condition, Count, Hope, Id, Name, PositiveCount } from "./definitions";

const Visibility = z.enum(["public", "gm"]);
const Conditions = z.array(Condition);
const Markers = z.object({
	hpMarked: Count,
	stressMarked: Count,
	hope: Hope,
	armorSlotsUsed: Count,
	conditions: Conditions,
	temporaryTags: z.array(Name),
	customConditions: z.array(Name),
});

export const StateEditInput = Markers.partial();
export const SessionState = Markers.extend({
	hpSlots: PositiveCount,
	stressSlots: Count,
	maxHope: Hope,
	armorSlots: Count,
	defenses: Defenses.prefault({}),
	deathStatus: DeathStatus.optional(),
	pendingRiskRecovery: RiskRecovery.optional(),
	deathMoves: z.array(DeathRecord).default([]),
	domainCardStatus: z
		.record(
			Id,
			z.object({
				location: z.enum(["loadout", "vault"]),
				cooldown: z.enum(["shortRest", "longRest"]).nullable().default(null),
			}),
		)
		.default({}),
	resources: z
		.record(
			Id,
			z.object({
				current: Count,
				max: Count,
				reset: z
					.enum(["shortRest", "longRest", "daily", "manual"])
					.default("manual"),
			}),
		)
		.default({}),
	countdownIds: z.array(Id).default([]),
});
export type SessionState = z.infer<typeof SessionState>;
export const PublicSessionState = SessionState.pick({
	hpMarked: true,
	hpSlots: true,
	stressMarked: true,
	stressSlots: true,
	hope: true,
	maxHope: true,
	armorSlotsUsed: true,
	armorSlots: true,
	conditions: true,
	temporaryTags: true,
	customConditions: true,
	deathStatus: true,
}).partial();

export const Countdown = z
	.object({
		id: Id,
		name: Name,
		current: Count,
		max: PositiveCount,
		type: z.enum(["standard", "dynamic", "looping"]),
		visibility: Visibility.default("public"),
	})
	.refine(({ current, max }) => current <= max, {
		path: ["current"],
		message: "Countdown exceeds maximum",
	});

export const Spotlight = z.object({
	combatants: z
		.array(TurnCombatant.omit({ acting: true, order: true, badges: true }))
		.default([]),
	actingIds: z.array(Id).default([]),
	round: PositiveCount.nullable().default(null),
});
export const RuleState = z.object({
	massiveDamage: z.boolean().default(false),
	shortRests: Count.max(3).default(0),
	restPlans: z.record(Id, RestPlan).default({}),
	spotlightPass: z.literal("gm").nullable().default(null),
	tagTeamUsed: z.array(Id).default([]),
	pendingTagTeams: z.record(Id, PendingTagTeam).default({}),
	fear: z
		.object({ current: Count.max(12), visibility: Visibility })
		.default({ current: 0, visibility: "public" }),
	countdowns: z.array(Countdown).default([]),
	spotlight: Spotlight.nullable().default(null),
	actionTokens: z
		.object({
			enabled: z.boolean().default(false),
			perRound: PositiveCount.default(3),
			remaining: z.record(Id, Count).default({}),
		})
		.prefault({}),
});
export type RuleState = z.infer<typeof RuleState>;
