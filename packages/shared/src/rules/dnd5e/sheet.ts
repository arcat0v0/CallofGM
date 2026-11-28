import { z } from "zod";
import { safeMultiLineText, safeSingleLineText } from "../../text-safety";
import {
	ARMORS,
	BACKGROUNDS,
	CLASSES,
	CREATURES,
	RACES,
	SPELLS,
	WEAPONS,
} from "./catalog";
import { ABILITIES, Ability, catalogId, DamageType, Skill } from "./gameplay";

import {
	canLearnSpell,
	spellChoiceLimit,
	LevelChoice,
	meetsMulticlassPrerequisite,
	MULTICLASS_SKILL_COUNT,
	RANGER_SKILLS,
	SUBCLASS_LEVELS,
} from "./progression";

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
const classId = z.enum([...Object.keys(CLASSES), "custom"]);
const raceId = z.enum([...Object.keys(RACES), "custom"]);
const backgroundId = z.enum([...Object.keys(BACKGROUNDS), "custom"]);
const idList = z.array(catalogId).max(256);

export function abilityImprovementLevels(classId: string): readonly number[] {
	if (classId === "fighter") return [4, 6, 8, 12, 14, 16, 19];
	if (classId === "rogue") return [4, 8, 10, 12, 16, 19];
	return [4, 8, 12, 16, 19];
}

export const AdvancementChoice = z.discriminatedUnion("kind", [
	z.strictObject({
		kind: z.literal("ability"),
		level: z.number().int().min(1).max(20),
		abilities: z.tuple([Ability, Ability]),
	}),
	z.strictObject({
		kind: z.literal("feat"),
		level: z.number().int().min(1).max(20),
		name: label,
	}),
]);
export type AdvancementChoice = z.infer<typeof AdvancementChoice>;

export function applyAbilityIncreases(
	sheet: Pick<CharacterSheet, "abilities" | "raceId" | "advancement">,
): AbilityScores {
	const racial = RACES[sheet.raceId]?.abilityIncreases;
	const scores = { ...sheet.abilities };
	for (const ability of ABILITIES) scores[ability] += racial?.[ability] ?? 0;
	for (const choice of [...sheet.advancement].sort(
		(a, b) => a.level - b.level,
	)) {
		if (choice.kind === "ability") {
			for (const ability of choice.abilities)
				if (scores[ability] < 20) scores[ability] += 1;
		}
	}
	return scores;
}

export const CharacterSheet = z
	.strictObject({
		level: z.number().int().min(1).max(20),
		levelHistory: z.array(LevelChoice).max(19).default([]),
		abilities: AbilityScores,
		classId,
		className: label.optional(),
		subclass: safeSingleLineText({ max: 120 }).default(""),
		raceId,
		raceName: label.optional(),
		backgroundId,
		backgroundName: label.optional(),
		skills: z.array(Skill).max(18).default([]),
		expertise: z.array(Skill).max(18).default([]),
		saveProficiencies: z.array(Ability).max(6).optional(),
		armorId: catalogId.nullable().default(null),
		shield: z.boolean().default(false),
		weaponIds: idList.default([]),
		spellIds: idList.default([]),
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
		advancement: z.array(AdvancementChoice).max(19).default([]),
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
		creatureId: catalogId.optional(),
	})
	.superRefine((sheet, ctx) => {
		const invalid = (path: string, message: string) =>
			ctx.addIssue({ code: "custom", path: [path], message });
		for (const [field, ids, catalog] of [
			["armorId", sheet.armorId ? [sheet.armorId] : [], ARMORS],
			["weaponIds", sheet.weaponIds, WEAPONS],
			["spellIds", sheet.spellIds, SPELLS],
			["creatureId", sheet.creatureId ? [sheet.creatureId] : [], CREATURES],
		] as const) {
			if (ids.some((id) => !Object.hasOwn(catalog, id)))
				invalid(field, "Unknown catalog entry");
			if (new Set(ids).size !== ids.length)
				invalid(field, "Duplicate catalog entry");
		}
		for (const [field, choices] of [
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
		const firstLevel = sheet.level - sheet.levelHistory.length;
		const knownSpells = new Map([[sheet.classId, new Set(sheet.spellIds)]]);
		const eligibleLevels = new Set(
			abilityImprovementLevels(sheet.classId).filter(
				(level) => level <= firstLevel,
			),
		);
		const known = new Map([[sheet.classId, firstLevel]]);
		if (firstLevel < 1)
			invalid("levelHistory", "History must leave at least one starting level");
		for (const [index, entry] of sheet.levelHistory.entries()) {
			const totalLevel = firstLevel + index + 1;
			const classLevel = (known.get(entry.classId) ?? 0) + 1;
			const classEntry = CLASSES[entry.classId];
			const scores = applyAbilityIncreases({
				...sheet,
				advancement: sheet.advancement.filter(
					({ level }) => level < totalLevel,
				),
			});
			if (
				!classEntry ||
				entry.hp > classEntry.hitDie ||
				(entry.hpMethod === "average" && entry.hp !== classEntry.hitDie / 2 + 1)
			) {
				invalid("levelHistory", "Invalid class or Hit Die choice");
			}
			if (
				entry.classId !== sheet.classId &&
				(!meetsMulticlassPrerequisite(sheet.classId, scores) ||
					!meetsMulticlassPrerequisite(entry.classId, scores))
			) {
				invalid("levelHistory", "Multiclass ability prerequisites are not met");
			}
			if (entry.subclass && classLevel !== SUBCLASS_LEVELS[entry.classId])
				invalid("levelHistory", "Subclass is unavailable at this class level");
			if (
				entry.spellIds.some(
					(id) => !canLearnSpell(entry.classId, classLevel, id),
				)
			)
				invalid("levelHistory", "Spell is unavailable for this class");
			const classSpells = knownSpells.get(entry.classId) ?? new Set<string>();
			for (const id of entry.spellIds) {
				if (classSpells.has(id))
					invalid("levelHistory", "Spell is already known for this class");
				classSpells.add(id);
			}
			knownSpells.set(entry.classId, classSpells);
			const spellAbility = classEntry?.spellcastingAbility;
			if (
				entry.spellIds.length &&
				spellAbility &&
				classSpells.size >
					spellChoiceLimit(
						entry.classId,
						classLevel,
						Math.floor((scores[spellAbility] - 10) / 2),
					)
			)
				invalid("levelHistory", "Too many spells for this class level");
			if (abilityImprovementLevels(entry.classId).includes(classLevel))
				eligibleLevels.add(totalLevel);
			if (
				entry.skills.length >
				(classLevel === 1 && entry.classId !== sheet.classId
					? (MULTICLASS_SKILL_COUNT[entry.classId] ?? 0)
					: 0)
			)
				invalid(
					"levelHistory",
					"This class level does not grant additional skill proficiency",
				);
			if (
				entry.classId === "ranger" &&
				entry.skills.some((skill) => !RANGER_SKILLS.includes(skill))
			)
				invalid("levelHistory", "Ranger skill proficiency is unavailable");
			if (
				entry.tool &&
				(entry.classId !== "bard" ||
					classLevel !== 1 ||
					entry.classId === sheet.classId)
			)
				invalid(
					"levelHistory",
					"Only a new bard multiclass grants an instrument choice",
				);
			known.set(entry.classId, classLevel);
		}
		const chosenLevels = new Set<number>();
		const chosenFeats = new Set<string>();
		if (sheet.creatureId && sheet.advancement.length)
			invalid("advancement", "Monsters do not use class advancement");
		for (const choice of sheet.advancement) {
			if (
				chosenLevels.has(choice.level) ||
				choice.level > sheet.level ||
				!eligibleLevels.has(choice.level)
			)
				invalid(
					"advancement",
					"Choose at most one improvement or feat at each eligible class level",
				);
			chosenLevels.add(choice.level);
			if (choice.kind === "feat") {
				const feat = choice.name.toLowerCase();
				if (chosenFeats.has(feat))
					invalid("advancement", "A feat can only be selected once");
				chosenFeats.add(feat);
			}
		}
		const racial = RACES[sheet.raceId]?.abilityIncreases;
		for (const ability of ABILITIES) {
			const base = sheet.abilities[ability] + (racial?.[ability] ?? 0);
			const increases = sheet.advancement.reduce(
				(count, choice) =>
					count +
					(choice.kind === "ability"
						? choice.abilities.filter((item) => item === ability).length
						: 0),
				0,
			);
			if (base > 30 || (increases > 0 && base + increases > 20))
				invalid("abilities", "Ability score exceeds its permitted maximum");
		}
		const background = BACKGROUNDS[sheet.backgroundId];
		const race = RACES[sheet.raceId];
		if (
			sheet.expertise.some(
				(skill) =>
					!sheet.skills.includes(skill) &&
					!sheet.levelHistory.some((entry) => entry.skills.includes(skill)) &&
					!background?.skills.includes(skill) &&
					!race?.skills?.includes(skill),
			)
		)
			invalid("expertise", "Expertise requires skill proficiency");
	});
export type CharacterSheet = z.infer<typeof CharacterSheet>;

export function createBlankSheet(): CharacterSheet {
	return CharacterSheet.parse({
		level: 1,
		abilities: { str: 15, dex: 13, con: 14, int: 10, wis: 12, cha: 8 },
		classId: "fighter",
		raceId: "human",
		backgroundId: "acolyte",
		skills: ["perception", "survival"],
		armorId: "chain-mail",
		shield: true,
		weaponIds: ["longsword", "javelin"],
		languages: ["Common", "Dwarvish", "Elvish"],
	});
}

export function advanceCharacter(
	sheet: CharacterSheet,
	choice: LevelChoice,
	improvement?: AdvancementChoice,
): CharacterSheet {
	const level = sheet.level + 1;
	return CharacterSheet.parse({
		...sheet,
		level,
		levelHistory: [...sheet.levelHistory, choice],
		advancement: improvement
			? [...sheet.advancement, { ...improvement, level }]
			: sheet.advancement,
	});
}

export function undoLevel(sheet: CharacterSheet): CharacterSheet {
	if (!sheet.levelHistory.length) return sheet;
	return CharacterSheet.parse({
		...sheet,
		level: sheet.level - 1,
		levelHistory: sheet.levelHistory.slice(0, -1),
		expertise: sheet.expertise.filter(
			(skill) =>
				sheet.skills.includes(skill) ||
				BACKGROUNDS[sheet.backgroundId]?.skills.includes(skill) ||
				RACES[sheet.raceId]?.skills?.includes(skill) ||
				sheet.levelHistory
					.slice(0, -1)
					.some((entry) => entry.skills.includes(skill)),
		),

		advancement: sheet.advancement.filter(({ level }) => level < sheet.level),
	});
}
