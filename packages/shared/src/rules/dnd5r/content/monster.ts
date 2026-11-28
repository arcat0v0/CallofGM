import { z } from "zod";
import { Ability, Condition, DamageType, Skill } from "../gameplay";
import { AbilityScores } from "../sheet";
import { ActivityList } from "./activities";
import { HitPoints, MechanicalEntry, Movement } from "./entries";
import {
	CreatureSize,
	Description,
	EntryReference,
	hasUniqueIds,
	LocalId,
	Name,
	NonnegativeInt,
	PositiveInt,
	Uses,
} from "./fields";

const MonsterAction = z.strictObject({
	id: LocalId,
	name: Name,
	description: Description.optional(),
	cost: PositiveInt.optional(),
	uses: Uses.optional(),
	activities: ActivityList.optional(),
});
const MonsterActions = z
	.array(MonsterAction)
	.refine(hasUniqueIds, "Duplicate action IDs");
const MultiattackStep = z.strictObject({
	actionId: LocalId,
	count: PositiveInt,
});
export const Multiattack = z.strictObject({
	description: Description.optional(),
	// 每个选项按顺序执行，可提供不同的动作组合。
	options: z
		.array(
			z.strictObject({
				attacks: z.array(MultiattackStep).min(1),
				condition: Description.optional(),
			}),
		)
		.min(1),
});
export type Multiattack = z.infer<typeof Multiattack>;

const Modifier = z.number().int();
const DamageTraits = z.strictObject({
	types: z.array(DamageType),
	condition: Description.optional(),
});

export const MonsterEntryData = MechanicalEntry.extend({
	size: CreatureSize,
	creatureType: LocalId,
	subtypes: z.array(LocalId).optional(),
	alignment: Name.optional(),
	cr: z.string().regex(/^(0|1\/[248]|[1-9]|[12]\d|30)$/),
	xp: NonnegativeInt.optional(),
	proficiencyBonus: PositiveInt.optional(),
	abilities: AbilityScores,
	armorClass: NonnegativeInt,
	armorClassDetails: Description.optional(),
	hp: HitPoints,
	movement: Movement,
	initiative: Modifier.optional(),
	saves: z.partialRecord(Ability, Modifier).optional(),
	skills: z.partialRecord(Skill, Modifier).optional(),
	resistances: z.array(DamageTraits).optional(),
	immunities: z.array(DamageTraits).optional(),
	vulnerabilities: z.array(DamageTraits).optional(),
	conditionImmunities: z.array(Condition).optional(),
	senses: z
		.strictObject({
			blindsight: PositiveInt.optional(),
			darkvision: PositiveInt.optional(),
			tremorsense: PositiveInt.optional(),
			truesight: PositiveInt.optional(),
			passivePerception: NonnegativeInt.optional(),
			special: Description.optional(),
		})
		.optional(),
	languages: z.array(Name).optional(),
	telepathy: PositiveInt.optional(),
	gear: z.array(EntryReference).optional(),
	traits: MonsterActions.optional(),
	actions: MonsterActions.optional(),
	bonusActions: MonsterActions.optional(),
	reactions: MonsterActions.optional(),
	legendaryActions: MonsterActions.optional(),
	legendaryActionUses: Uses.optional(),
	lairActions: MonsterActions.optional(),
	lairInitiative: Modifier.optional(),
	multiattack: Multiattack.optional(),
}).superRefine(({ actions, multiattack }, ctx) => {
	const actionIds = new Set(actions?.map(({ id }) => id));
	multiattack?.options.forEach(({ attacks }, optionIndex) => {
		attacks.forEach(({ actionId }, attackIndex) => {
			if (!actionIds.has(actionId)) {
				ctx.addIssue({
					code: "custom",
					path: [
						"multiattack",
						"options",
						optionIndex,
						"attacks",
						attackIndex,
						"actionId",
					],
					message: "Multiattack must reference an action on this monster",
				});
			}
		});
	});
});
export type MonsterEntryData = z.infer<typeof MonsterEntryData>;
