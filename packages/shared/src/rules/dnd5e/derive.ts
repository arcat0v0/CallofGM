import {
	activeConditions,
	effectValues,
	type RuntimeEffect,
} from "./runtime-effects";
import { effectiveMaxHp, effectiveSpeed } from "./state";
import {
	classProgress,
	multiclassCasterLevel,
	MULTICLASS_ARMOR,
	MULTICLASS_WEAPONS,
} from "./progression";
import {
	ARMORS,
	BACKGROUNDS,
	CLASSES,
	CREATURES,
	RACES,
	WEAPONS,
	type WeaponEntry,
} from "./catalog";
import {
	ABILITIES,
	type Ability,
	type DamageType,
	DAMAGE_TYPES,
	type Condition,
	SKILLS,
	type Skill,
} from "./gameplay";
import {
	type AbilityScores,
	applyAbilityIncreases,
	type AttackDamage,
	type CharacterSheet,
	type Resource,
} from "./sheet";

const FULL_SLOTS = [
	[2],
	[3],
	[4, 2],
	[4, 3],
	[4, 3, 2],
	[4, 3, 3],
	[4, 3, 3, 1],
	[4, 3, 3, 2],
	[4, 3, 3, 3, 1],
	[4, 3, 3, 3, 2],
	[4, 3, 3, 3, 2, 1],
	[4, 3, 3, 3, 2, 1],
	[4, 3, 3, 3, 2, 1, 1],
	[4, 3, 3, 3, 2, 1, 1],
	[4, 3, 3, 3, 2, 1, 1, 1],
	[4, 3, 3, 3, 2, 1, 1, 1],
	[4, 3, 3, 3, 2, 1, 1, 1, 1],
	[4, 3, 3, 3, 3, 1, 1, 1, 1],
	[4, 3, 3, 3, 3, 2, 1, 1, 1],
	[4, 3, 3, 3, 3, 2, 2, 1, 1],
];
const HALF_SLOTS = [
	[],
	[2],
	[3],
	[3],
	[4, 2],
	[4, 2],
	[4, 3],
	[4, 3],
	[4, 3, 2],
	[4, 3, 2],
	[4, 3, 3],
	[4, 3, 3],
	[4, 3, 3, 1],
	[4, 3, 3, 1],
	[4, 3, 3, 2],
	[4, 3, 3, 2],
	[4, 3, 3, 3, 1],
	[4, 3, 3, 3, 1],
	[4, 3, 3, 3, 2],
	[4, 3, 3, 3, 2],
];

export const EXPERIENCE_THRESHOLDS = [
	0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000, 85000, 100000,
	120000, 140000, 165000, 195000, 225000, 265000, 305000, 355000,
] as const;

export interface DerivedAttack {
	id: string;
	name: string;
	ability: Ability;
	attackBonus: number;
	damageBonus: number;
	damage: AttackDamage;
	weapon?: WeaponEntry;
	abilityChoice?: boolean;
}

export interface DerivedCharacter {
	actionBlocked: boolean;
	abilities: AbilityScores;
	abilityModifiers: Record<Ability, number>;
	proficiencyBonus: number;
	saveProficiencies: readonly Ability[];
	savingThrows: Record<Ability, number>;
	skillProficiencies: readonly Skill[];
	toolProficiencies: readonly string[];
	skillModifiers: Record<Skill, number>;
	maxHp: number;
	armorClass: number;
	armorTrained: boolean;
	stealthDisadvantage: boolean;
	initiative: number;
	speed: number;
	hitDie: 6 | 8 | 10 | 12;
	maxHitDice: number;
	spellcastingAbility: Ability | null;
	spellSaveDc: number | null;
	spellAttackBonus: number | null;
	spellSlots: readonly number[];
	pactMagic: boolean;
	pactSlots: readonly number[];
	passivePerception: number;
	attacks: readonly DerivedAttack[];
	resources: readonly Resource[];
	resistances: readonly DamageType[];
	immunities: readonly DamageType[];
	vulnerabilities: readonly DamageType[];
}

export function abilityModifier(score: number): number {
	return Math.floor((score - 10) / 2);
}

type CharacterConditions = readonly Condition[];

export function deriveCharacter(
	sheet: CharacterSheet,
	state?: {
		conditions: CharacterConditions;
		exhaustion: number;
		effects?: RuntimeEffect[];
	},
): DerivedCharacter {
	const cls = CLASSES[sheet.classId];
	const creature = sheet.creatureId ? CREATURES[sheet.creatureId] : undefined;
	const race = creature ? undefined : RACES[sheet.raceId];
	const background = creature ? undefined : BACKGROUNDS[sheet.backgroundId];
	const effects = effectValues(state?.effects);
	const active = activeConditions(state ?? { conditions: [], exhaustion: 0 });
	const baseAbilities = creature?.abilities ?? applyAbilityIncreases(sheet);
	const abilities = Object.fromEntries(
		ABILITIES.map((id) => [
			id,
			Math.max(
				1,
				Math.min(30, effects.number("abilities." + id, baseAbilities[id])),
			),
		]),
	) as AbilityScores;
	const { level } = sheet;
	const career = classProgress(sheet);
	const firstClassLevel = career[0]!.level;
	const baseLevel = level - sheet.levelHistory.length;
	const multiclass = career.length > 1;
	const trainedArmor = new Set([
		...(cls?.armor ?? []),
		...career
			.slice(1)
			.flatMap((entry) => MULTICLASS_ARMOR[entry.classId] ?? []),
	]);
	const abilityModifiers = Object.fromEntries(
		ABILITIES.map((ability) => [ability, abilityModifier(abilities[ability])]),
	) as Record<Ability, number>;
	const proficiencyBonus = creature
		? 2 + Math.max(0, Math.ceil(Number(creature.cr) / 4) - 1 || 0)
		: 2 + Math.floor((level - 1) / 4);
	const { str, dex, con, wis } = abilityModifiers;
	const hitDie = sheet.hitDieOverride ?? cls?.hitDie ?? 8;
	const maxHitDice = creature ? 0 : level;
	const maxHp =
		sheet.maxHpOverride ??
		creature?.maxHp ??
		hitDie +
			con +
			(baseLevel - 1) * Math.max(1, hitDie / 2 + 1 + con) +
			sheet.levelHistory.reduce(
				(total, choice) => total + Math.max(1, choice.hp + con),
				0,
			) +
			(race?.hpPerLevel ?? 0) * level;
	const armor = sheet.armorId ? ARMORS[sheet.armorId] : undefined;
	const armorTrained =
		!armor ||
		Boolean(
			creature ||
			sheet.classId === "custom" ||
			cls?.armor.includes(armor.category),
		);
	let baseAc = 10 + dex;
	if (armor)
		baseAc =
			armor.ac +
			(armor.category === "light"
				? dex
				: armor.category === "medium"
					? Math.min(2, dex)
					: 0);
	else if (sheet.classId === "barbarian") baseAc += con;
	else if (sheet.classId === "monk" && !sheet.shield) baseAc += wis;
	const armorClass =
		sheet.armorClassOverride ??
		creature?.armorClass ??
		baseAc + (sheet.shield ? 2 : 0);
	const speed =
		sheet.speedOverride ??
		creature?.speed ??
		Math.max(
			0,
			(race?.speed ?? 30) -
				(armor?.strength &&
				!race?.ignoreHeavyArmorSpeedPenalty &&
				abilities.str < armor.strength
					? 10
					: 0) +
				(sheet.classId === "barbarian" &&
				firstClassLevel >= 5 &&
				armor?.category !== "heavy"
					? 10
					: 0) +
				(sheet.classId === "monk" &&
				firstClassLevel >= 2 &&
				!armor &&
				!sheet.shield
					? 10 + 5 * Math.floor((firstClassLevel + 2) / 4 - 1)
					: 0),
		);
	const saveProficiencies =
		sheet.saveProficiencies ?? (creature ? [] : (cls?.saves ?? []));
	const savingThrows = Object.fromEntries(
		ABILITIES.map((ability) => [
			ability,
			creature?.saves?.[ability] ??
				abilityModifiers[ability] +
					(saveProficiencies.includes(ability) ? proficiencyBonus : 0),
		]),
	) as Record<Ability, number>;
	const skillProficiencies = [
		...new Set([
			...(background?.skills ?? []),
			...(race?.skills ?? []),
			...sheet.skills,
			...sheet.levelHistory.flatMap((choice) => choice.skills),
		]),
	];
	const jackOfAllTrades =
		sheet.classId === "bard" && firstClassLevel >= 2
			? Math.floor(proficiencyBonus / 2)
			: 0;
	const skillModifiers = Object.fromEntries(
		Object.entries(SKILLS).map(([id, ability]) => {
			const skill = id as Skill;
			const bonus = skillProficiencies.includes(skill)
				? proficiencyBonus * (sheet.expertise.includes(skill) ? 2 : 1)
				: jackOfAllTrades;
			return [
				id,
				creature?.skills?.[skill] ?? abilityModifiers[ability] + bonus,
			];
		}),
	) as Record<Skill, number>;
	const spellClass = career
		.map(({ classId }) => CLASSES[classId])
		.find((entry) => entry?.spellcastingAbility);
	const spellcastingAbility =
		sheet.spellcastingAbility ??
		(creature ? undefined : spellClass?.spellcastingAbility) ??
		null;
	const spellAttackBonus = spellcastingAbility
		? abilityModifiers[spellcastingAbility] + proficiencyBonus
		: null;
	let spellSlots: readonly number[] = [];
	const slotClasses = career.filter(
		({ classId, level: classLevel }) =>
			CLASSES[classId]?.casting === "full" ||
			(CLASSES[classId]?.casting === "half" && classLevel >= 2),
	);
	const warlockLevel = creature
		? 0
		: (career.find((entry) => entry.classId === "warlock")?.level ?? 0);
	const pactSlots = warlockLevel
		? Array<number>(Math.min(5, Math.ceil(warlockLevel / 2))).fill(0)
		: [];
	if (warlockLevel)
		pactSlots[pactSlots.length - 1] =
			warlockLevel === 1
				? 1
				: warlockLevel < 11
					? 2
					: warlockLevel < 17
						? 3
						: 4;
	if (!creature && slotClasses.length > 1)
		spellSlots = FULL_SLOTS[multiclassCasterLevel(slotClasses) - 1] ?? [];
	else if (!creature && slotClasses.length === 1) {
		const entry = slotClasses[0]!;
		spellSlots =
			(CLASSES[entry.classId]?.casting === "full" ? FULL_SLOTS : HALF_SLOTS)[
				entry.level - 1
			] ?? [];
	} else if (!multiclass) spellSlots = pactSlots;
	spellSlots = sheet.spellSlotsOverride ?? spellSlots;
	const monk = !creature && sheet.classId === "monk" && !armor && !sheet.shield;
	const martialArtsDie =
		firstClassLevel < 5
			? 4
			: firstClassLevel < 11
				? 6
				: firstClassLevel < 17
					? 8
					: 10;
	const attacks: DerivedAttack[] = creature
		? creature.attacks.map((attack) => ({ ...attack, ability: "str" }))
		: [];
	if (!creature) {
		const unarmedAbility = monk && dex > str ? "dex" : "str";
		attacks.push({
			id: "unarmed",
			name: "Unarmed Strike",
			ability: unarmedAbility,
			abilityChoice: monk,
			attackBonus: abilityModifiers[unarmedAbility] + proficiencyBonus,
			damageBonus: abilityModifiers[unarmedAbility] + (monk ? 0 : 1),
			damage: {
				count: monk ? 1 : 0,
				sides: monk ? martialArtsDie : 4,
				type: "bludgeoning",
			},
		});
	}
	for (const id of sheet.weaponIds) {
		const weapon = WEAPONS[id];
		if (!weapon || attacks.some((attack) => attack.id === id)) continue;
		const finesse = weapon.properties.includes("finesse");
		const twoHanded = weapon.properties.includes("two-handed");
		const heavy = weapon.properties.includes("heavy");
		const monkWeapon =
			weapon.kind === "melee" &&
			((weapon.category === "simple" && !twoHanded && !heavy) ||
				id === "shortsword");
		const abilityChoice = finesse || (monk && monkWeapon);
		const ability = (abilityChoice ? dex > str : weapon.kind === "ranged")
			? "dex"
			: "str";
		const proficient =
			weapon.category === "simple" ||
			cls?.weapons === "martial" ||
			career
				.slice(1)
				.some((entry) => MULTICLASS_WEAPONS[entry.classId] === "martial") ||
			(sheet.classId === "monk" && id === "shortsword") ||
			(["bard", "rogue"].includes(sheet.classId) &&
				["hand-crossbow", "longsword", "rapier", "shortsword"].includes(id));
		const damage: AttackDamage =
			monk &&
			monkWeapon &&
			weapon.damage.count === 1 &&
			weapon.damage.sides < martialArtsDie
				? { ...weapon.damage, sides: martialArtsDie }
				: weapon.damage;
		attacks.push({
			id,
			name: weapon.name,
			ability,
			abilityChoice,
			weapon,
			attackBonus:
				abilityModifiers[ability] + (proficient ? proficiencyBonus : 0),
			damageBonus: abilityModifiers[ability] + (weapon.flatDamage ?? 0),
			damage,
		});
	}
	for (const attack of sheet.customAttacks) {
		attacks.push({
			id: attack.id,
			name: attack.name,
			ability: attack.ability,
			attackBonus:
				attack.attackBonus ??
				abilityModifiers[attack.ability] +
					(attack.proficient ? proficiencyBonus : 0),
			damageBonus: attack.damageBonus ?? abilityModifiers[attack.ability],
			damage: attack.damage,
		});
	}
	const resources: Resource[] = [...sheet.resources];
	if (!creature) {
		if (
			sheet.classId === "barbarian" &&
			!resources.some(({ id }) => id === "rage")
		)
			resources.push({
				id: "rage",
				name: "Rage",
				max:
					firstClassLevel >= 17
						? 6
						: firstClassLevel >= 12
							? 5
							: firstClassLevel >= 6
								? 4
								: firstClassLevel >= 3
									? 3
									: 2,
				recharge: "long",
			});
		if (sheet.classId === "fighter") {
			if (!resources.some(({ id }) => id === "second-wind"))
				resources.push({
					id: "second-wind",
					name: "Second Wind",
					max: 1,
					recharge: "short",
				});
			if (
				firstClassLevel >= 2 &&
				!resources.some(({ id }) => id === "action-surge")
			)
				resources.push({
					id: "action-surge",
					name: "Action Surge",
					max: firstClassLevel < 17 ? 1 : 2,
					recharge: "short",
				});
		}
		if (
			sheet.classId === "monk" &&
			firstClassLevel >= 2 &&
			!resources.some(({ id }) => id === "ki")
		)
			resources.push({
				id: "ki",
				name: "Ki Points",
				max: firstClassLevel,
				recharge: "short",
			});
		if (
			sheet.classId === "sorcerer" &&
			firstClassLevel >= 2 &&
			!resources.some(({ id }) => id === "sorcery")
		)
			resources.push({
				id: "sorcery",
				name: "Sorcery Points",
				max: firstClassLevel,
				recharge: "long",
			});
		if (
			sheet.classId === "paladin" &&
			!resources.some(({ id }) => id === "lay-on-hands")
		)
			resources.push({
				id: "lay-on-hands",
				name: "Lay on Hands",
				max: firstClassLevel * 5,
				recharge: "long",
			});
		if (
			sheet.classId === "bard" &&
			!resources.some(({ id }) => id === "bardic-inspiration")
		)
			resources.push({
				id: "bardic-inspiration",
				name: "Bardic Inspiration",
				max: Math.max(1, abilityModifiers.cha),
				recharge: firstClassLevel >= 5 ? "short" : "long",
			});
	}
	return {
		actionBlocked:
			active.conditions.includes("incapacitated") || active.exhaustion >= 6,
		abilities,
		abilityModifiers,
		proficiencyBonus,
		saveProficiencies,
		savingThrows: Object.fromEntries(
			ABILITIES.map((id) => [
				id,
				effects.number("saves." + id, savingThrows[id]),
			]),
		) as typeof savingThrows,
		skillProficiencies,
		toolProficiencies: [
			...new Set([
				...sheet.levelHistory.flatMap((entry) =>
					entry.tool ? [entry.tool] : [],
				),
				...(career.some((entry) => entry.classId === "rogue")
					? ["thieves-tools"]
					: []),
			]),
		],
		skillModifiers: Object.fromEntries(
			Object.entries(skillModifiers).map(([id, base]) => [
				id,
				effects.number("skills." + id, base),
			]),
		) as typeof skillModifiers,
		maxHp: effectiveMaxHp(effects.number("maxHp", maxHp), active.exhaustion),
		armorClass: Math.max(0, effects.number("armorClass", armorClass)),
		armorTrained,
		stealthDisadvantage: armor?.stealthDisadvantage ?? false,
		initiative:
			sheet.initiativeModifier ?? creature?.initiative ?? dex + jackOfAllTrades,
		speed: effectiveSpeed(Math.max(0, effects.number("speed", speed)), active),
		hitDie,
		maxHitDice,
		spellcastingAbility,
		spellSaveDc: spellAttackBonus === null ? null : 8 + spellAttackBonus,
		spellAttackBonus,
		spellSlots,
		pactMagic: warlockLevel > 0 && !multiclass,
		pactSlots: multiclass ? pactSlots : [],
		passivePerception:
			creature?.passivePerception ?? 10 + skillModifiers.perception,
		attacks,
		resources,
		resistances: DAMAGE_TYPES.filter((type) =>
			effects.flag(
				"resistances." + type,
				race?.resistances?.includes(type) || sheet.resistances.includes(type),
			),
		),
		immunities: DAMAGE_TYPES.filter((type) =>
			effects.flag(
				"immunities." + type,
				creature?.immunities?.includes(type) || sheet.immunities.includes(type),
			),
		),
		vulnerabilities: DAMAGE_TYPES.filter((type) =>
			effects.flag(
				"vulnerabilities." + type,
				creature?.vulnerabilities?.includes(type) ||
					sheet.vulnerabilities.includes(type),
			),
		),
	};
}
