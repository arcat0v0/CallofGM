import { z } from "zod";

export const ABILITIES = ["str", "dex", "con", "int", "wis", "cha"] as const;
export const Ability = z.enum(ABILITIES);
export type Ability = z.infer<typeof Ability>;

export const SKILLS = {
	acrobatics: "dex",
	"animal-handling": "wis",
	arcana: "int",
	athletics: "str",
	deception: "cha",
	history: "int",
	insight: "wis",
	intimidation: "cha",
	investigation: "int",
	medicine: "wis",
	nature: "int",
	perception: "wis",
	performance: "cha",
	persuasion: "cha",
	religion: "int",
	"sleight-of-hand": "dex",
	stealth: "dex",
	survival: "wis",
} as const satisfies Record<string, Ability>;
export const Skill = z.enum(Object.keys(SKILLS) as (keyof typeof SKILLS)[]);
export type Skill = z.infer<typeof Skill>;

export const CONDITIONS = [
	"blinded",
	"charmed",
	"deafened",
	"exhaustion",
	"frightened",
	"grappled",
	"incapacitated",
	"invisible",
	"paralyzed",
	"petrified",
	"poisoned",
	"prone",
	"restrained",
	"stunned",
	"unconscious",
] as const;
export const Condition = z.enum(CONDITIONS);
export type Condition = z.infer<typeof Condition>;

export const DAMAGE_TYPES = [
	"acid",
	"bludgeoning",
	"cold",
	"fire",
	"force",
	"lightning",
	"necrotic",
	"piercing",
	"poison",
	"psychic",
	"radiant",
	"slashing",
	"thunder",
] as const;
export const DamageType = z.enum(DAMAGE_TYPES);
export type DamageType = z.infer<typeof DamageType>;
export const RollMode = z.enum(["normal", "advantage", "disadvantage"]);
export type RollMode = z.infer<typeof RollMode>;
export const Cover = z.enum(["none", "half", "three-quarters", "total"]);
export type Cover = z.infer<typeof Cover>;
export const RangeBand = z.enum(["normal", "long", "close"]);
export type RangeBand = z.infer<typeof RangeBand>;

export function coverBonus(cover: Cover | undefined): number {
	return cover === "half" ? 2 : cover === "three-quarters" ? 5 : 0;
}

export const catalogId = z
	.string()
	.regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
	.max(56);
const characterId = z.string().min(1).max(128);
export const CheckOptions = z.strictObject({
	mode: RollMode.optional(),
	dc: z.number().int().min(1).max(40).optional(),
	targetId: characterId.optional(),
	distanceFeet: z.number().nonnegative().max(10000).optional(),
	cover: Cover.optional(),
	ability: Ability.optional(),
	twoHanded: z.boolean().optional(),
});
export type CheckOptions = z.infer<typeof CheckOptions>;

export const CheckResult = z.object({
	ruleId: z.literal("dnd5r"),
	kind: z.enum(["ability", "skill", "save", "attack", "initiative", "death"]),
	mode: RollMode,
	rolls: z.array(z.number().int().min(1).max(20)).min(1).max(2),
	roll: z.number().int().min(1).max(20),
	modifier: z.number().int(),
	total: z.number().int(),
	dc: z.number().int().nullable(),
	outcome: z.enum([
		"rolled",
		"success",
		"failure",
		"critical",
		"miss",
		"hit",
		"stable",
		"dead",
		"revived",
	]),
	success: z.boolean().nullable(),
	damage: z
		.object({
			type: DamageType,
			rolls: z.array(z.number().int()),
			sides: z.number().int(),
			modifier: z.number().int(),
			total: z.number().int(),
		})
		.optional(),
	targetId: characterId.optional(),
	distanceFeet: z.number().nonnegative().optional(),
	cover: Cover.optional(),
	rangeBand: RangeBand.optional(),
});
export type CheckResult = z.infer<typeof CheckResult>;

export const EncounterCombatant = z.object({
	characterId,
	name: z.string(),
	kind: z.enum(["pc", "npc"]),
	initiative: z.number().int(),
	/** 敏捷值：同值先攻的次级排序（再按名字）。旧遭遇状态没有此字段 */
	dex: z.number().int().default(0),
	/** GM 隐藏的参战者，服务端对玩家过滤 */
	hidden: z.boolean().default(false),
	/** 延迟行动：轮转时跳过，直到被恢复 */
	delayed: z.boolean().default(false),
});
export type EncounterCombatant = z.infer<typeof EncounterCombatant>;

export const EncounterState = z.object({
	round: z.number().int().positive(),
	/** 当前行动者在 combatants 中的下标（永远指向未延迟者） */
	turnIndex: z.number().int().nonnegative(),
	turnTick: z.number().int().nonnegative().optional(),
	combatants: z.array(EncounterCombatant).min(1).max(100),
});
export type EncounterState = z.infer<typeof EncounterState>;

const initiativeValue = z.number().int().min(-30).max(100);

export const HitDie = z.union([z.literal(6), z.literal(8), z.literal(10), z.literal(12)]);
export const HitDiceSelection = z.array(HitDie).max(20);
export const ItemRechargePeriod = z.enum(["dawn", "dusk", "day", "roll"]);
export type ItemRechargePeriod = z.infer<typeof ItemRechargePeriod>;
export const DamageApplication = z.enum(["full", "half", "double", "heal", "temp-hp"]);
const amount = z.number().int().min(1).max(9999);
export const ProjectileAllocation = z.strictObject({
	characterId,
	count: z.number().int().min(1).max(20),
});
export type ProjectileAllocation = z.infer<typeof ProjectileAllocation>;

export const Action = z.discriminatedUnion("action", [
	z.strictObject({ action: z.literal("concentration-end"), characterId }),
	z.strictObject({
		action: z.literal("apply-damage"), characterId,
		input: z.strictObject({
			mode: DamageApplication,
			parts: z.array(z.strictObject({ amount, type: DamageType.optional() })).min(1).max(40),
			critical: z.boolean().optional(),
		}),
	}),
	z.strictObject({
		action: z.literal("item-recharge"), characterId,
		input: z.strictObject({ period: ItemRechargePeriod }),
	}),
	z.strictObject({
		action: z.literal("party-rest"),
		input: z.strictObject({ type: z.enum(["short", "long"]), recoverHalfHitDice: z.boolean().optional() }),
	}),
	z.strictObject({
		action: z.literal("rest-confirm"), characterId,
		input: z.strictObject({ hitDice: z.number().int().min(0).max(20), dice: HitDiceSelection.optional() }),
	}),
	z.strictObject({
		action: z.literal("damage"),
		characterId,
		input: z.strictObject({
			amount,
			type: DamageType.optional(),
			critical: z.boolean().optional(),
		}),
	}),
	z.strictObject({
		action: z.literal("heal"),
		characterId,
		input: z.strictObject({ amount }),
	}),
	z.strictObject({
		action: z.literal("temp-hp"),
		characterId,
		input: z.strictObject({ amount, replace: z.boolean().optional() }),
	}),
	z.strictObject({
		action: z.literal("short-rest"),
		characterId,
		input: z
			.strictObject({ hitDice: z.number().int().min(0).max(20), dice: HitDiceSelection.optional() })
			.optional(),
	}),
	z.strictObject({ action: z.literal("long-rest"), characterId,
		input: z.strictObject({ recoverHalfHitDice: z.boolean().optional() }).optional(),
	}),
	z.strictObject({
		action: z.literal("condition"),
		characterId,
		input: z.strictObject({
			condition: Condition,
			active: z.boolean(),
			level: z.number().int().min(1).max(6).optional(),
		}),
	}),
	z.strictObject({
		action: z.literal("activity-use"), characterId,
		input: z.strictObject({
			source: z.strictObject({ packId: z.string().min(1).max(64), entryId: characterId }),
			activityId: z.string().min(1).max(512), targetIds: z.array(characterId).max(100).default([]),
			allocations: z.array(ProjectileAllocation).max(20).optional(),
			slotLevel: z.number().int().min(1).max(9).optional(), slotPool: z.enum(["spell", "pact"]).optional(), templateId: characterId.optional(),
			mode: RollMode.optional(),
			distanceFeet: z.number().nonnegative().max(10000).optional(),
			cover: Cover.optional(),
			targetCover: z.record(characterId, Cover).optional(),
			overrideCosts: z.boolean().optional(),
			replaceConcentration: z.boolean().optional(),
		}),
	}),
	z.strictObject({
		action: z.literal("effect-apply"), characterId,
		input: z.strictObject({
			source: z.strictObject({ packId: z.string().min(1).max(64), entryId: characterId }),
			effectId: characterId, originActorId: characterId, concentrationId: characterId.optional(),
		}),
	}),
	z.strictObject({ action: z.literal("effect-remove"), characterId, input: z.strictObject({ effectId: characterId }) }),
	z.strictObject({
		action: z.literal("spell-slot"),
		characterId,
		input: z.strictObject({
			level: z.number().int().min(1).max(9),
			restore: z.boolean().optional(),
		}),
	}),
	z.strictObject({
		action: z.literal("resource"),
		characterId,
		input: z.strictObject({
			id: catalogId,
			delta: z.number().int().min(-100).max(100),
		}),
	}),
	z.strictObject({ action: z.literal("stabilize"), characterId }),
	z.strictObject({
		action: z.literal("encounter-start"),
		input: z.strictObject({
			characterIds: z.array(characterId).min(1).max(100),
			initiatives: z.record(characterId, initiativeValue).optional(),
			/** 开场即对玩家隐藏的参战者（须同时在 characterIds 内） */
			hiddenCharacterIds: z.array(characterId).max(100).optional(),
		}),
	}),
	z.strictObject({ action: z.literal("encounter-next") }),
	z.strictObject({ action: z.literal("encounter-end") }),
	/** 中途加入：缺省先攻值由服务端掷出 */
	z.strictObject({
		action: z.literal("encounter-add"),
		characterId,
		input: z
			.strictObject({
				initiative: initiativeValue.optional(),
				hidden: z.boolean().optional(),
			})
			.optional(),
	}),
	z.strictObject({ action: z.literal("encounter-remove"), characterId }),
	z.strictObject({
		action: z.literal("encounter-set-order"),
		characterId,
		input: z.strictObject({ initiative: initiativeValue }),
	}),
	z.strictObject({
		action: z.literal("encounter-hide"),
		characterId,
		input: z.strictObject({ hidden: z.boolean() }),
	}),
	z.strictObject({ action: z.literal("encounter-delay"), characterId }),
	z.strictObject({ action: z.literal("encounter-resume"), characterId }),
]);
export type Action = z.infer<typeof Action>;
/** 本规则识别的规则动作名；其余动作名由服务端视为不支持而非校验失败 */
export const ACTION_NAMES: readonly string[] = Action.options.map(
	(option) => option.shape.action.value,
);
