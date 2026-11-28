import { z } from "zod";
import { safeMultiLineText, safeSingleLineText } from "../../text-safety";
import { catalogRef, selectionId, SheetCatalogRefs } from "./catalog-refs";
import { CreationPlan, LevelChoice } from "./creation-data";
import { ClassLevel, entryKey } from "./multiclass";
import { Ability, catalogId, DamageType, Skill } from "./gameplay";

export const AbilityScores = z.strictObject({
	str: z.number().int().min(1).max(30),
	dex: z.number().int().min(1).max(30),
	con: z.number().int().min(1).max(30),
	int: z.number().int().min(1).max(30),
	wis: z.number().int().min(1).max(30),
	cha: z.number().int().min(1).max(30),
});
export type AbilityScores = z.infer<typeof AbilityScores>;

export const AttackDamage = z.strictObject({
	count: z.number().int().min(0).max(20),
	sides: z.union([
		z.literal(4),
		z.literal(6),
		z.literal(8),
		z.literal(10),
		z.literal(12),
	]),
	type: DamageType,
});
export type AttackDamage = z.infer<typeof AttackDamage>;
const label = safeSingleLineText({ min: 1, max: 120 });
const attackBonus = z.number().int().min(-10).max(30);
export const CustomAttack = z.strictObject({
	id: catalogId,
	name: label,
	damage: AttackDamage,
	ability: Ability.default("str"),
	proficient: z.boolean().default(true),
	attackBonus: attackBonus.optional(),
	damageBonus: attackBonus.optional(),
});
export type CustomAttack = z.infer<typeof CustomAttack>;

const Resource = z.strictObject({
	id: catalogId,
	name: label,
	max: z.number().int().min(1).max(99),
	recharge: z.enum(["short", "long", "manual"]),
});
export type Resource = z.infer<typeof Resource>;
const selection = z.string().min(1).max(400);
const idList = z.array(selection).max(256);
const LevelRecord = z.strictObject({
	level: z.number().int().min(2).max(20),
	choice: LevelChoice,
	hpDie: z.number().int().min(1).max(12),
	before: z.strictObject({
		classLevels: z.array(ClassLevel).optional(),
		abilities: AbilityScores,
		spellIds: idList,
		feats: z.array(label),
		subclass: z.string(),
		maxHpOverride: z.number().int().positive().optional(),
	}),
});

export const CharacterSheet = z
	.strictObject({
		level: z.number().int().min(1).max(20),
		abilities: AbilityScores,
		classId: selection.optional(),
		classLevels: z.array(ClassLevel).min(1).max(20).optional(),
		creationPlan: CreationPlan.optional(),
		levelHistory: z.array(LevelRecord).max(19).optional(),
		gold: z.number().int().min(0).max(9999999).optional(),
		className: label.optional(),
		subclass: safeSingleLineText({ max: 120 }).default(""),
		speciesId: selection.optional(),
		speciesName: label.optional(),
		backgroundId: selection.optional(),
		backgroundName: label.optional(),
		skills: z.array(Skill).max(18).default([]),
		expertise: z.array(Skill).max(18).default([]),
		saveProficiencies: z.array(Ability).max(6).optional(),
		armorId: selection.nullable().optional(),
		shield: z.boolean().default(false),
		weaponIds: idList.optional(),
		spellIds: idList.optional(),
		customAttacks: z.array(CustomAttack).max(32).default([]),
		customSpells: z
			.array(
				z.strictObject({ name: label, level: z.number().int().min(0).max(9) }),
			)
			.max(64)
			.default([]),
		inventory: z
			.array(
				z.strictObject({
					name: label,
					quantity: z.number().int().min(1).max(9999),
				}),
			)
			.max(100)
			.default([]),
		feats: z.array(label).max(32).default([]),
		languages: z.array(label).max(32).default([]),
		notes: safeMultiLineText({ max: 8000 }).default(""),
		maxHpOverride: z.number().int().min(1).max(9999).optional(),
		armorClassOverride: z.number().int().min(1).max(40).optional(),
		speedOverride: z.number().int().min(0).max(300).optional(),
		hitDieOverride: z
			.union([z.literal(6), z.literal(8), z.literal(10), z.literal(12)])
			.optional(),
		spellcastingAbility: Ability.optional(),
		spellSlotsOverride: z
			.array(z.number().int().min(0).max(20))
			.max(9)
			.optional(),
		experiencePoints: z.number().int().min(0).max(999999999).optional(),
		initiativeModifier: attackBonus.optional(),
		resistances: z.array(DamageType).max(13).default([]),
		immunities: z.array(DamageType).max(13).default([]),
		vulnerabilities: z.array(DamageType).max(13).default([]),
		resources: z.array(Resource).max(32).default([]),
		creatureId: selection.optional(),
		catalogRefs: SheetCatalogRefs.optional(),
	})
	.transform((raw) => {
		const {
			catalogRefs,
			classId,
			speciesId,
			backgroundId,
			armorId,
			weaponIds,
			spellIds,
			creatureId,
			...sheet
		} = raw;
		// Old drafts and in-memory editors can still supply their selection keys.
		const classRef = sheet.classLevels?.[0]?.class ?? (
			classId === undefined
				? (catalogRefs?.classId ?? catalogRef("classId", "custom"))
				: catalogRef("classId", classId));
		const speciesRef =
			speciesId === undefined
				? (catalogRefs?.speciesId ?? catalogRef("speciesId", "custom"))
				: catalogRef("speciesId", speciesId);
		const backgroundRef =
			backgroundId === undefined
				? (catalogRefs?.backgroundId ?? catalogRef("backgroundId", "custom"))
				: catalogRef("backgroundId", backgroundId);
		const armor =
			armorId === undefined
				? (catalogRefs?.armorId ?? null)
				: armorId === null
					? null
					: catalogRef("armorId", armorId);
		const weapons =
			weaponIds?.map((id) => catalogRef("weaponIds", id)) ??
			catalogRefs?.weaponIds ??
			[];
		const spells =
			spellIds?.map((id) => catalogRef("spellIds", id)) ??
			catalogRefs?.spellIds ??
			[];
		const creature =
			creatureId !== undefined
				? catalogRef("creatureId", creatureId)
				: Object.hasOwn(raw, "creatureId")
					? undefined
					: catalogRefs?.creatureId;
		const refs = {
			classId: classRef,
			speciesId: speciesRef,
			backgroundId: backgroundRef,
			armorId: armor,
			weaponIds: weapons,
			spellIds: spells,
			creatureId: creature,
		};
		const serialized = { ...sheet, catalogRefs: refs };
		const normalized = {
			...serialized,
			classId: selectionId("classId", classRef),
			speciesId: selectionId("speciesId", speciesRef),
			backgroundId: selectionId("backgroundId", backgroundRef),
			armorId: armor && selectionId("armorId", armor),
			weaponIds: weapons.map((ref) => selectionId("weaponIds", ref)),
			spellIds: spells.map((ref) => selectionId("spellIds", ref)),
			creatureId: creature && selectionId("creatureId", creature),
		};
		Object.defineProperty(normalized, "toJSON", { value: () => serialized });
		return normalized;
	})
	.superRefine((sheet, ctx) => {
		const invalid = (path: string, message: string) =>
			ctx.addIssue({ code: "custom", path: [path], message });

		if (sheet.classLevels && (sheet.classLevels.reduce((sum, item) => sum + item.level, 0) !== sheet.level
			|| new Set(sheet.classLevels.map(({ class: ref }) => entryKey(ref))).size !== sheet.classLevels.length))
			invalid("classLevels", "Class levels must be unique and add up to the character level");
		for (const [field, choices] of [
			["weaponIds", sheet.weaponIds],
			["spellIds", sheet.spellIds],
			["skills", sheet.skills],
			["expertise", sheet.expertise],
			["saveProficiencies", sheet.saveProficiencies ?? []],
			["customAttacks", sheet.customAttacks.map(({ id }) => id)],
			["resources", sheet.resources.map(({ id }) => id)],
		] as const) {
			if (new Set(choices).size !== choices.length)
				invalid(field, "Duplicate choice");
		}
		if (
			sheet.customAttacks.some(
				({ id }) => sheet.weaponIds.includes(id) || id === "unarmed",
			)
		)
			invalid("customAttacks", "Attack ID is already in use");
	});
export type CharacterSheet = z.infer<typeof CharacterSheet>;

export function createBlankSheet(): CharacterSheet {
	return CharacterSheet.parse({
		level: 1,
		abilities: { str: 17, dex: 13, con: 15, int: 10, wis: 12, cha: 8 },
		classId: "fighter",
		speciesId: "human",
		backgroundId: "soldier",
		skills: ["perception", "survival", "insight"],
		armorId: "chain-mail",
		shield: true,
		weaponIds: ["longsword", "javelin"],
		languages: ["Common", "Dwarvish", "Elvish"],
	});
}
