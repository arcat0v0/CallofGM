import { z } from "zod";
import { Ability, ABILITIES, catalogId, Skill } from "./gameplay";
import { CLASSES, SPELLS } from "./catalog";

export const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8] as const;
const POINT_COSTS = [0, 1, 2, 3, 4, 5, 7, 9];
export const POINT_BUY_BUDGET = 27;
export function pointBuyCost(scores: Record<Ability, number>): number {
	return ABILITIES.reduce(
		(sum, ability) => sum + (POINT_COSTS[scores[ability] - 8] ?? Infinity),
		0,
	);
}

export function isStandardArray(scores: Record<Ability, number>): boolean {
	return [...ABILITIES.map((ability) => scores[ability])]
		.sort((a, b) => b - a)
		.every((score, index) => score === STANDARD_ARRAY[index]);
}

export function matchesRolledAbilities(
	abilities: Record<Ability, number>,
	rolled: readonly number[],
): boolean {
	const scores = ABILITIES.map((ability) => abilities[ability]).sort(
		(a, b) => a - b,
	);
	return (
		rolled.length === scores.length &&
		[...rolled]
			.sort((a, b) => a - b)
			.every((score, index) => score === scores[index])
	);
}

export const CreationOptions = z.strictObject({ method: z.literal("rolled") });
export const CreationRoll = z.object({
	rolls: z.array(z.array(z.number().int().min(1).max(6)).length(4)).length(6),
	scores: z.array(z.number().int().min(3).max(18)).length(6),
});
export function rollAbilities(d6: () => number): z.infer<typeof CreationRoll> {
	const rolls = Array.from({ length: 6 }, () => Array.from({ length: 4 }, d6));
	return {
		rolls,
		scores: rolls.map(
			(dice) => dice.reduce((sum, die) => sum + die, 0) - Math.min(...dice),
		),
	};
}

export const LevelChoice = z.strictObject({
	classId: catalogId,
	hp: z.number().int().min(1).max(12),
	hpMethod: z.enum(["average", "rolled"]),
	subclass: z.string().trim().min(1).max(120).optional(),
	spellIds: z.array(catalogId).max(20).default([]),
	skills: z.array(Skill).max(1).default([]),
	tool: z.string().trim().min(1).max(80).optional(),
});
export type LevelChoice = z.infer<typeof LevelChoice>;
export type ClassProgress = {
	classId: string;
	level: number;
	subclass: string;
};
type Career = {
	classId: string;
	level: number;
	subclass: string;
	levelHistory: LevelChoice[];
};
export function classProgress(sheet: Career): ClassProgress[] {
	const classes = new Map<string, ClassProgress>([
		[
			sheet.classId,
			{
				classId: sheet.classId,
				level: sheet.level - sheet.levelHistory.length,
				subclass: sheet.subclass,
			},
		],
	]);
	for (const choice of sheet.levelHistory) {
		const current = classes.get(choice.classId);
		classes.set(choice.classId, {
			classId: choice.classId,
			level: (current?.level ?? 0) + 1,
			subclass: choice.subclass ?? current?.subclass ?? "",
		});
	}
	return [...classes.values()];
}

const prerequisites: Readonly<Record<string, readonly Ability[]>> = {
	barbarian: ["str"],
	bard: ["cha"],
	cleric: ["wis"],
	druid: ["wis"],
	fighter: [],
	monk: ["dex", "wis"],
	paladin: ["str", "cha"],
	ranger: ["dex", "wis"],
	rogue: ["dex"],
	sorcerer: ["cha"],
	warlock: ["cha"],
	wizard: ["int"],
};

export function meetsMulticlassPrerequisite(
	classId: string,
	scores: Record<Ability, number>,
): boolean {
	if (classId === "fighter") return scores.str >= 13 || scores.dex >= 13;
	return (
		prerequisites[classId]?.every((ability) => scores[ability] >= 13) ?? false
	);
}

export const SUBCLASS_LEVELS: Readonly<Record<string, number>> = {
	barbarian: 3,
	bard: 3,
	cleric: 1,
	druid: 2,
	fighter: 3,
	monk: 3,
	paladin: 3,
	ranger: 3,
	rogue: 3,
	sorcerer: 1,
	warlock: 1,
	wizard: 2,
};

export function multiclassCasterLevel(
	progress: readonly ClassProgress[],
): number {
	return progress.reduce((total, entry) => {
		const casting = CLASSES[entry.classId]?.casting;
		return (
			total +
			(casting === "full"
				? entry.level
				: casting === "half"
					? Math.floor(entry.level / 2)
					: 0)
		);
	}, 0);
}

export const MULTICLASS_ARMOR: Readonly<
	Record<string, readonly ("light" | "medium" | "heavy" | "shield")[]>
> = {
	barbarian: ["shield"],
	bard: ["light"],
	cleric: ["light", "medium", "shield"],
	druid: ["light", "medium", "shield"],
	fighter: ["light", "medium", "shield"],
	paladin: ["light", "medium", "shield"],
	ranger: ["light", "medium", "shield"],
	rogue: ["light"],
	warlock: ["light"],
};
export const MULTICLASS_WEAPONS: Readonly<
	Record<string, "simple" | "martial" | "finesse-light">
> = {
	barbarian: "martial",
	fighter: "martial",
	paladin: "martial",
	ranger: "martial",
	monk: "simple",
};
export const RANGER_SKILLS: readonly Skill[] = [
	"animal-handling",
	"athletics",
	"insight",
	"investigation",
	"nature",
	"perception",
	"stealth",
	"survival",
];

export const MULTICLASS_SKILL_COUNT: Readonly<Record<string, number>> = {
	bard: 1,
	ranger: 1,
	rogue: 1,
};

const FEATURES: Readonly<Record<string, Record<number, readonly string[]>>> = {
	barbarian: {
		1: ["rage", "unarmored"],
		2: ["reckless"],
		5: ["extraAttack"],
		7: ["feralInstinct"],
	},
	bard: {
		1: ["spellcasting", "inspiration"],
		2: ["jackOfAllTrades"],
		3: ["expertise"],
	},
	cleric: { 1: ["spellcasting"], 2: ["channelDivinity"] },
	druid: { 1: ["spellcasting"], 2: ["wildShape"] },
	fighter: {
		1: ["fightingStyle", "secondWind"],
		2: ["actionSurge"],
		5: ["extraAttack"],
		9: ["indomitable"],
	},
	monk: {
		1: ["martialArts", "unarmored"],
		2: ["ki"],
		5: ["extraAttack", "stunningStrike"],
	},
	paladin: {
		1: ["layOnHands"],
		2: ["fightingStyle", "spellcasting", "divineSmite"],
		5: ["extraAttack"],
	},
	ranger: {
		1: ["favoredEnemy"],
		2: ["fightingStyle", "spellcasting"],
		5: ["extraAttack"],
	},
	rogue: {
		1: ["expertise", "sneakAttack"],
		2: ["cunningAction"],
		5: ["uncannyDodge"],
	},
	sorcerer: { 1: ["spellcasting"], 2: ["fontOfMagic"], 3: ["metamagic"] },
	warlock: { 1: ["pactMagic"], 2: ["invocations"], 3: ["pactBoon"] },
	wizard: { 1: ["spellcasting", "arcaneRecovery"] },
};
export function classFeatures(classId: string, level: number): string[] {
	return [
		...(FEATURES[classId]?.[level] ?? []),
		...(SUBCLASS_LEVELS[classId] === level ? ["subclass"] : []),
	];
}

export function canLearnSpell(
	classId: string,
	classLevel: number,
	id: string,
): boolean {
	const spell = SPELLS[id];
	if (!spell?.classes.includes(classId)) return false;
	const casting = CLASSES[classId]?.casting;
	if (casting === "half" && classLevel < 2) return false;
	const max =
		casting === "half" ? Math.ceil(classLevel / 4) : Math.ceil(classLevel / 2);
	return spell.level <= Math.min(casting === "pact" ? 5 : 9, max);
}

export function spellChoiceLimit(
	classId: string,
	level: number,
	modifier: number,
): number {
	if (["cleric", "druid", "wizard"].includes(classId))
		return Math.max(1, level + modifier);
	if (classId === "paladin")
		return level < 2 ? 0 : Math.max(1, Math.floor(level / 2) + modifier);
	const known: Readonly<Record<string, readonly number[]>> = {
		bard: [
			4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 15, 16, 18, 19, 19, 20, 22, 22, 22,
		],
		ranger: [0, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11],
		sorcerer: [
			2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 12, 13, 13, 14, 14, 15, 15, 15, 15,
		],
		warlock: [
			2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 11, 11, 12, 12, 13, 13, 14, 14, 15, 15,
		],
	};
	return known[classId]?.[level - 1] ?? 0;
}
