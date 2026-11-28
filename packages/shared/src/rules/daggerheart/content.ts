import { z } from "zod";
import { Duration, ModifierField } from "./activities";
import {
	Condition,
	Count,
	DamageThresholds,
	EntryReference,
	Hope,
	Id,
	Level,
	Name,
	PositiveCount,
	RangeBand,
	Tier,
	Trait,
} from "./definitions";

const DamageType = z.enum(["physical", "magic"]);
const Dice = z.string().trim().min(1).max(80);
const Resource = z.enum(["hp", "stress", "hope", "armor", "fear"]);

export const Effect = z.discriminatedUnion("type", [
	z.object({
		type: z.literal("damage"),
		dice: Dice,
		damageType: DamageType,
		proficiency: z.boolean().default(false),
		direct: z.boolean().default(false),
	}),
	z.object({ type: z.literal("heal"), amount: PositiveCount }),
	z.object({
		type: z.literal("resource"),
		resource: Resource,
		delta: z.number().int(),
	}),
	z.object({
		type: z.literal("condition"),
		condition: Condition,
		remove: z.boolean().default(false),
	}),
	z.object({
		type: z.literal("modifier"),
		field: ModifierField,
		delta: z.number().int().min(-100).max(100),
		duration: Duration.default({ kind: "scene" }),
	}),
]);

export const Activity = z.object({
	id: Id,
	name: Name,
	type: z.enum(["action", "reaction", "passive", "downtime"]),
	range: RangeBand.optional(),
	trait: Trait.optional(),
	difficulty: Count.optional(),
	cost: z
		.object({
			hope: Hope.optional(),
			stress: Count.optional(),
			fear: Count.optional(),
		})
		.optional(),
	effects: z.array(Effect).default([]),
	description: z.string().default(""),
});

const Features = z.object({
	description: z.string().default(""),
	activities: z.array(Activity).default([]),
	effects: z.array(Effect).default([]),
});
export const Feature = Features.extend({
	id: Id,
	name: Name,
	fearCost: Count.max(12).default(0),
	hopeCost: Hope.default(0),
});
const WithFeatures = Features.extend({
	features: z.array(Feature).default([]),
});

export const ClassEntry = WithFeatures.extend({
	startingEvasion: Count,
	startingHp: PositiveCount,
	domains: z.array(EntryReference).default([]),
	classItems: z.array(EntryReference).default([]),
	hopeFeature: Feature.optional(),
	backgroundQuestions: z.array(z.string()).default([]),
	connectionQuestions: z.array(z.string()).default([]),
});
export const SubclassEntry = WithFeatures.extend({
	class: EntryReference,
	spellcastTrait: Trait.optional(),
	foundation: z.array(Feature).default([]),
	specialization: z.array(Feature).default([]),
	mastery: z.array(Feature).default([]),
});
export const AncestryEntry = WithFeatures;
export const CommunityEntry = WithFeatures;
export const DomainEntry = Features;
export const DomainCardEntry = Features.extend({
	domain: EntryReference,
	level: Level,
	cardType: z.enum(["ability", "spell", "grimoire"]),
	recallCost: Count,
});
const Attack = z.object({
	name: Name,
	range: RangeBand,
	damageDice: Dice,
	damageType: DamageType,
});
export const WeaponEntry = WithFeatures.extend({
	tier: Tier,
	trait: z.union([Trait, z.literal("spellcast")]),
	range: RangeBand,
	damageDice: Dice,
	damageType: DamageType,
	burden: z.enum(["one-handed", "two-handed"]),
	slot: z.enum(["primary", "secondary"]),
});
export const ArmorEntry = WithFeatures.extend({
	tier: Tier,
	equippedModifiers: z.partialRecord(z.union([Trait, z.literal("evasion")]), z.number().int().min(-12).max(12)).default({}),
	baseScore: Count,
	baseThresholds: DamageThresholds,
});
export const ItemEntry = WithFeatures;
export const ConsumableEntry = WithFeatures.extend({
	uses: PositiveCount.default(1),
});
export const AdversaryEntry = WithFeatures.extend({
	tier: Tier,
	role: z.enum([
		"bruiser",
		"horde",
		"leader",
		"minion",
		"ranged",
		"skulk",
		"social",
		"solo",
		"standard",
		"support",
	]),
	difficulty: Count,
	thresholds: z
		.object({ major: Count, severe: Count.nullable() })
		.refine(({ major, severe }) => severe === null || severe >= major)
		.nullable(),
	hp: PositiveCount,
	stress: Count,
	attackModifier: z.number().int(),
	attack: Attack.optional(),
	experiences: z
		.array(z.object({ name: Name, modifier: z.number().int() }))
		.default([]),
	motivesAndTactics: z.string().default(""),
});
export const EnvironmentEntry = WithFeatures.extend({
	tier: Tier,
	environmentType: z.enum(["exploration", "social", "traversal", "event"]),
	difficulty: Count.nullable(),
	potentialAdversaries: z.array(EntryReference).default([]),
	impulses: z.string().default(""),
});

export const contentEntrySchemas = {
	class: ClassEntry,
	subclass: SubclassEntry,
	ancestry: AncestryEntry,
	community: CommunityEntry,
	domain: DomainEntry,
	domainCard: DomainCardEntry,
	weapon: WeaponEntry,
	armor: ArmorEntry,
	item: ItemEntry,
	consumable: ConsumableEntry,
	adversary: AdversaryEntry,
	environment: EnvironmentEntry,
} as const;
