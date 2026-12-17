import { z } from "zod";
import { CheckDifficulty, CheckOutcome } from "./check";

const characterId = z.string().min(1).max(128);

export const COC7E_CHASE_EVENT_KIND = "chase-event" as const;

export const Coc7eChaseMode = z.enum(["foot", "vehicle"]);
export type Coc7eChaseMode = z.infer<typeof Coc7eChaseMode>;

export const Coc7eChaseRole = z.enum(["pursuer", "prey"]);
export type Coc7eChaseRole = z.infer<typeof Coc7eChaseRole>;

export const Coc7eChaseParticipantStatus = z.enum([
	"active",
	"escaped",
	"dropped",
	"caught",
]);
export type Coc7eChaseParticipantStatus = z.infer<
	typeof Coc7eChaseParticipantStatus
>;

export const Coc7eChasePhase = z.enum(["setup", "active", "ended"]);
export type Coc7eChasePhase = z.infer<typeof Coc7eChasePhase>;

export const Coc7eChaseLocationKind = z.enum(["normal", "obstacle", "hazard"]);
export type Coc7eChaseLocationKind = z.infer<typeof Coc7eChaseLocationKind>;

export const Coc7eChaseLocation = z.object({
	index: z.number().int().min(0).max(99),
	name: z.string().min(1).max(80),
	kind: Coc7eChaseLocationKind.default("normal"),
	skillKey: z.string().min(1).max(120).optional(),
	difficulty: CheckDifficulty.default("regular"),
	extraActionCost: z.number().int().min(0).max(5).default(1),
	damageFormula: z.string().max(40).optional(),
	hidden: z.boolean().default(false),
	note: z.string().max(240).optional(),
});
export type Coc7eChaseLocation = z.infer<typeof Coc7eChaseLocation>;

export const Coc7eChaseSetupCheck = z.object({
	skillKey: z.string().min(1).max(120),
	target: z.number().int().min(1).max(200),
	roll: z.number().int().min(1).max(100),
	outcome: CheckOutcome,
	movDelta: z.number().int().min(-1).max(1),
});
export type Coc7eChaseSetupCheck = z.infer<typeof Coc7eChaseSetupCheck>;

export const Coc7eChaseParticipant = z.object({
	characterId,
	name: z.string().min(1).max(120),
	kind: z.enum(["pc", "npc"]),
	role: Coc7eChaseRole,
	dex: z.number().int().min(0).max(200),
	baseMov: z.number().int().min(1).max(30),
	adjustedMov: z.number().int().min(1).max(30),
	setupCheck: Coc7eChaseSetupCheck.optional(),
	position: z.number().int().min(0).max(99),
	actionsPerRound: z.number().int().min(1).max(20),
	actionsRemaining: z.number().int().min(0).max(20),
	cautiousBonusDice: z.number().int().min(0).max(4).default(0),
	status: Coc7eChaseParticipantStatus.default("active"),
	hidden: z.boolean().default(false),
	vehicleName: z.string().max(80).optional(),
	vehicleMov: z.number().int().min(1).max(30).optional(),
});
export type Coc7eChaseParticipant = z.infer<typeof Coc7eChaseParticipant>;

export const Coc7eChaseState = z.object({
	id: z.string().min(1).max(64),
	name: z.string().min(1).max(120),
	mode: Coc7eChaseMode.default("foot"),
	phase: Coc7eChasePhase,
	round: z.number().int().min(0),
	turnIndex: z.number().int().min(0),
	startingGap: z.number().int().min(0).max(30),
	startIndex: z.number().int().min(0).max(30),
	locationCount: z.number().int().min(2).max(50),
	allowFasterPrey: z.boolean().default(false),
	allowSlowerPursuer: z.boolean().default(false),
	locations: z.array(Coc7eChaseLocation).min(2).max(80),
	participants: z.array(Coc7eChaseParticipant).min(1).max(100),
});
export type Coc7eChaseState = z.infer<typeof Coc7eChaseState>;

export const ChaseInitParticipantInput = z.object({
	characterId,
	role: Coc7eChaseRole,
	hidden: z.boolean().optional(),
	vehicleName: z.string().max(80).optional(),
	vehicleMov: z.number().int().min(1).max(30).optional(),
	setupSkillKey: z.string().min(1).max(120).optional(),
	baseMovOverride: z.number().int().min(1).max(30).optional(),
});
export type ChaseInitParticipantInput = z.infer<typeof ChaseInitParticipantInput>;

export const ChaseInitActionInput = z.object({
	name: z.string().min(1).max(120).optional(),
	mode: Coc7eChaseMode.default("foot"),
	startingGap: z.number().int().min(0).max(30).default(2),
	startIndex: z.number().int().min(0).max(30).default(0),
	locationCount: z.number().int().min(2).max(50).default(7),
	allowFasterPrey: z.boolean().default(false),
	allowSlowerPursuer: z.boolean().default(false),
	participants: z.array(ChaseInitParticipantInput).min(2).max(100),
});
export type ChaseInitActionInput = z.infer<typeof ChaseInitActionInput>;

export const ChaseMoveActionInput = z.object({
	direction: z.enum(["forward", "backward"]).default("forward"),
});
export type ChaseMoveActionInput = z.infer<typeof ChaseMoveActionInput>;

export const ChaseCautiousActionInput = z.object({
	advance: z.boolean().default(false),
});
export type ChaseCautiousActionInput = z.infer<typeof ChaseCautiousActionInput>;

export const ChaseHazardCheckActionInput = z.object({
	locationIndex: z.number().int().min(0).max(99).optional(),
	useCautiousBonus: z.boolean().default(true),
	bonusDice: z.number().int().min(0).max(2).default(0),
	penaltyDice: z.number().int().min(0).max(2).default(0),
});
export type ChaseHazardCheckActionInput = z.infer<
	typeof ChaseHazardCheckActionInput
>;

export const ChaseSetLocationActionInput = z.object({
	index: z.number().int().min(0).max(99),
	name: z.string().min(1).max(80).optional(),
	kind: Coc7eChaseLocationKind.optional(),
	skillKey: z.string().min(1).max(120).nullable().optional(),
	difficulty: CheckDifficulty.optional(),
	extraActionCost: z.number().int().min(0).max(5).optional(),
	damageFormula: z.string().max(40).nullable().optional(),
	hidden: z.boolean().optional(),
	note: z.string().max(240).nullable().optional(),
});
export type ChaseSetLocationActionInput = z.infer<
	typeof ChaseSetLocationActionInput
>;

export const ChaseUpdateParticipantActionInput = z.object({
	position: z.number().int().min(0).max(99).optional(),
	status: Coc7eChaseParticipantStatus.optional(),
	actionsRemaining: z.number().int().min(0).max(20).optional(),
	cautiousBonusDice: z.number().int().min(0).max(4).optional(),
	hidden: z.boolean().optional(),
});
export type ChaseUpdateParticipantActionInput = z.infer<
	typeof ChaseUpdateParticipantActionInput
>;

export const ChaseNextRoundActionInput = z.object({
	force: z.boolean().default(false),
});
export type ChaseNextRoundActionInput = z.infer<typeof ChaseNextRoundActionInput>;

export const Coc7eChaseEventPayload = z.object({
	step: z.enum([
		"init",
		"start",
		"move",
		"cautious",
		"hazard-check",
		"next-round",
		"restart",
		"end",
	]),
	chaseName: z.string(),
	characterName: z.string().optional(),
	round: z.number().int().min(0).optional(),
	direction: z.enum(["forward", "backward"]).optional(),
	position: z.number().int().min(0).optional(),
	cautiousBonusDice: z.number().int().min(0).optional(),
	locationName: z.string().optional(),
	roll: z.number().int().min(1).max(100).optional(),
	target: z.number().int().min(1).max(200).optional(),
	outcome: CheckOutcome.optional(),
	extraActionCost: z.number().int().min(0).optional(),
	damage: z.number().int().min(0).optional(),
});
export type Coc7eChaseEventPayload = z.infer<typeof Coc7eChaseEventPayload>;

/** 计算体质/驾驶检定对 MOV 的调整值（大成功/极难 +1，成功 +0，失败 -1） */
export function chaseMovDelta(outcome: CheckOutcome): -1 | 0 | 1 {
	if (outcome === "critical" || outcome === "extreme_success") return 1;
	if (outcome === "regular_success" || outcome === "hard_success") return 0;
	return -1;
}

/** 计算赛道总位置数：起始下标 + 起始间隔 + 地点数（例如 0 + 2 + 7 = 9） */
export function chaseTrackLength(
	startIndex: number,
	startingGap: number,
	locationCount: number,
): number {
	return Math.min(80, Math.max(2, startIndex + startingGap + locationCount));
}
