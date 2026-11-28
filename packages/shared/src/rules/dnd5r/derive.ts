import { classProfiles, multiclassSpellSlots } from "./multiclass";
import { spellSlotsForLevel } from "./spell-slots";
export { spellSlotsForLevel } from "./spell-slots";
import { activeConditions, effectValues, type RuntimeEffect } from "./runtime-effects";
import { DAMAGE_TYPES, type Condition } from "./gameplay";
import type { DndCatalog, WeaponEntry } from "./content-catalog";
import {
	ABILITIES,
	type Ability,
	type DamageType,
	SKILLS,
	type Skill,
} from "./gameplay";
import type {
	AbilityScores,
	AttackDamage,
	CharacterSheet,
	Resource,
} from "./sheet";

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
	conditions: readonly Condition[];
	exhaustionPenalty: number;
	actionBlocked: boolean;
	rollFlags: Record<"attack" | "check" | "save", { advantage: boolean; disadvantage: boolean }>;
	abilities: AbilityScores;
	abilityModifiers: Record<Ability, number>;
	proficiencyBonus: number;
	saveProficiencies: readonly Ability[];
	savingThrows: Record<Ability, number>;
	skillProficiencies: readonly Skill[];
	skillModifiers: Record<Skill, number>;
	maxHp: number;
	armorClass: number;
	armorTrained: boolean;
	stealthDisadvantage: boolean;
	initiative: number;
	speed: number;
	hitDie: 6 | 8 | 10 | 12;
	maxHitDice: number;
	hitDicePools: Partial<Record<6 | 8 | 10 | 12, number>>;
	pactSlots: readonly number[];
	attacksPerAction: number;
	toolProficiencies: readonly string[];
	spellcastingAbility: Ability | null;
	spellSaveDc: number | null;
	spellAttackBonus: number | null;
	spellSlots: readonly number[];
	pactMagic: boolean;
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

export function deriveCharacter(sheet: CharacterSheet, catalog: DndCatalog, state?: { conditions: readonly Condition[]; exhaustion: number; effects?: readonly RuntimeEffect[] }): DerivedCharacter {
	const cls = catalog.classes[sheet.classId];
	const profiles = classProfiles(sheet, catalog);
	const secondary = profiles.filter(({ primary }) => !primary);
	const grants = secondary.flatMap(({ data }) => data.multiclass?.proficiencies ?? []);
	const armorProficiencies = [...cls?.armor ?? [], ...grants.flatMap(({ armor }) => armor ?? [])];
	const weaponProficiencies = [...cls?.weapons ?? [], ...grants.flatMap(({ weapons }) => weapons ?? [])];
	const classLevel = (name: string) => profiles.find(({ row }) => (row.originalName ?? row.name).toLowerCase() === name)?.selection.level
		?? (sheet.classId === name ? sheet.level : 0);
	const fighterLevel = classLevel("fighter");
	const creature = sheet.creatureId ? catalog.creatures[sheet.creatureId] : undefined;
	const species = creature ? undefined : catalog.species[sheet.speciesId];
	const background = creature ? undefined : catalog.backgrounds[sheet.backgroundId];
	const values = effectValues(state?.effects);
	const { conditions, exhaustion } = activeConditions(state ?? { conditions: [], exhaustion: 0 });
	const abilities = Object.fromEntries(ABILITIES.map((key) => [key,
		Math.max(1, Math.min(30, values.number("abilities." + key, (creature?.abilities ?? sheet.abilities)[key]))),
	])) as AbilityScores;
	const { level } = sheet;
	const abilityModifiers = Object.fromEntries(
		ABILITIES.map((ability) => [ability, abilityModifier(abilities[ability])]),
	) as Record<Ability, number>;
	const proficiencyBonus = creature
		? (creature.proficiencyBonus ?? 2)
		: 2 + Math.floor((level - 1) / 4);
	const { str, dex, con, wis } = abilityModifiers;
	const hitDie = sheet.hitDieOverride ?? cls?.hitDie ?? 8;
	const maxHitDice = creature ? 0 : level;
	const hitDicePools: DerivedCharacter["hitDicePools"] = {};
	if (!creature) {
		if (profiles.length) {
			for (const { data, selection } of profiles)
				hitDicePools[data.hitDie] = (hitDicePools[data.hitDie] ?? 0) + selection.level;
		} else hitDicePools[hitDie] = level;
	}
	const fixedHp = profiles.length
		? profiles.reduce((sum, { data, selection, primary }) => sum + (primary ? data.hitDie + con : 0)
			+ (selection.level - Number(primary)) * Math.max(1, data.hitDie / 2 + 1 + con), 0)
		: hitDie + con + (level - 1) * Math.max(1, hitDie / 2 + 1 + con);
	const baseMaxHp =
		sheet.maxHpOverride ??
		creature?.maxHp ??
		(fixedHp + (species?.hpPerLevel ?? 0) * level);
	const armor = sheet.armorId ? catalog.armors[sheet.armorId] : undefined;
	const armorTrained =
		!armor ||
		Boolean(
			creature ||
				sheet.classId === "custom" ||
				armorProficiencies.includes(armor.category),
		);
	const shieldTrained =
		sheet.shield &&
		Boolean(
			creature || sheet.classId === "custom" || armorProficiencies.includes("shield"),
		);
	let baseAc = 10 + dex;
	if (armor)
		baseAc =
			armor.ac +
			(armor.category === "light"
				? dex
				: armor.category === "medium"
					? Math.min(armor.dexterityCap ?? 2, dex)
					: 0);
	else {
		const formulae = [baseAc];
		if (classLevel("barbarian")) formulae.push(baseAc + con);
		if (classLevel("monk") && !sheet.shield) formulae.push(baseAc + wis);
		baseAc = Math.max(...formulae);
	}
	const baseArmorClass =
		sheet.armorClassOverride ??
		creature?.armorClass ??
		baseAc + (shieldTrained ? 2 : 0);
	const baseSpeed =
		sheet.speedOverride ??
		creature?.speed ??
		Math.max(
			0,
			(species?.speed ?? 30) -
				(armor?.strength && abilities.str < armor.strength ? 10 : 0) +
				(sheet.classId === "barbarian" &&
				level >= 5 &&
				armor?.category !== "heavy"
					? 10
					: 0) +
				(sheet.classId === "monk" && level >= 2 && !armor && !sheet.shield
					? 10 + 5 * Math.floor((level + 2) / 4 - 1)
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
			...(species?.skills ?? []),
			...sheet.skills,
			...profiles[0]?.data.proficiencies.skills ?? [],
			...grants.flatMap(({ skills }) => skills ?? []),
			...secondary.flatMap(({ selection }) => selection.skills ?? []),
		]),
	];
	const jackOfAllTrades =
		sheet.classId === "bard" && level >= 2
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
	const spellcastingAbility =
		sheet.spellcastingAbility ??
		(creature ? undefined : profiles.find(({ progress }) => progress)?.progress?.ability ?? cls?.spellcastingAbility) ??
		null;
	const spellAttackBonus = spellcastingAbility
		? abilityModifiers[spellcastingAbility] + proficiencyBonus
		: null;
	const casting = creature ? undefined : cls?.casting;
	const combined = profiles.length ? multiclassSpellSlots(profiles) : null;
	const spellSlots = sheet.spellSlotsOverride ?? combined?.spellSlots ?? spellSlotsForLevel(casting, level);
	const pactSlots = combined?.pactSlots ?? [];
	const monk = !creature && sheet.classId === "monk" && !armor && !sheet.shield;
	const martialArtsDie = level < 5 ? 6 : level < 11 ? 8 : level < 17 ? 10 : 12;
	const attacks: DerivedAttack[] = creature
		? [...creature.attacks]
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
		const weapon = catalog.weapons[id];
		if (!weapon) continue;
		const attackId = id.includes("/") ? (weapon.originalName ?? weapon.name).toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 56).replace(/-$/, "") : id;
		if (attacks.some((attack) => attack.id === attackId)) continue;
		const finesse = weapon.properties.includes("finesse");
		const light = weapon.properties.includes("light");
		const monkWeapon =
			weapon.kind === "melee" && (weapon.category === "simple" || light);
		const abilityChoice = finesse || (monk && monkWeapon);
		const ability = (abilityChoice ? dex > str : weapon.kind === "ranged")
			? "dex"
			: "str";
		const proficient =
			weapon.category === "simple" ||
			(weaponProficiencies.some((value) => value === "mar" || value === "martial" || value.endsWith(":" + id.replace(/-/g, ""))) ?? false) ||
			(sheet.classId === "monk" && light) ||
			(sheet.classId === "rogue" && (finesse || light));
		const damage: AttackDamage =
			monk &&
			monkWeapon &&
			weapon.damage.count === 1 &&
			weapon.damage.sides < martialArtsDie
				? { ...weapon.damage, sides: martialArtsDie }
				: weapon.damage;
		attacks.push({
			id: attackId,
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
					level >= 17
						? 6
						: level >= 12
							? 5
							: level >= 6
								? 4
								: level >= 3
									? 3
									: 2,
				recharge: "long",
			});
		if (sheet.classId === "fighter") {
			if (!resources.some(({ id }) => id === "second-wind"))
				resources.push({
					id: "second-wind",
					name: "Second Wind",
					max: level >= 10 ? 4 : level >= 4 ? 3 : 2,
					recharge: "long",
				});
			if (level >= 2 && !resources.some(({ id }) => id === "action-surge"))
				resources.push({
					id: "action-surge",
					name: "Action Surge",
					max: level < 17 ? 1 : 2,
					recharge: "short",
				});
		}
		if (
			sheet.classId === "monk" &&
			level >= 2 &&
			!resources.some(({ id }) => id === "focus")
		)
			resources.push({
				id: "focus",
				name: "Focus Points",
				max: level,
				recharge: "short",
			});
		if (
			sheet.classId === "sorcerer" &&
			level >= 2 &&
			!resources.some(({ id }) => id === "sorcery")
		)
			resources.push({
				id: "sorcery",
				name: "Sorcery Points",
				max: level,
				recharge: "long",
			});
		if (
			sheet.classId === "paladin" &&
			!resources.some(({ id }) => id === "lay-on-hands")
		)
			resources.push({
				id: "lay-on-hands",
				name: "Lay on Hands",
				max: level * 5,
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
				recharge: level >= 5 ? "short" : "long",
			});
	}
	const flagSet = (prefix: string, base: readonly DamageType[]) =>
		DAMAGE_TYPES.filter((type) => values.flag(prefix + "." + type, base.includes(type)));
	const roll = (kind: "attack" | "check" | "save") => ({
		advantage: values.flag("advantage." + kind, kind === "attack" && conditions.includes("invisible")),
		disadvantage: values.flag("disadvantage." + kind,
			kind !== "save" && (conditions.includes("poisoned") || conditions.includes("frightened")) ||
			kind === "attack" && conditions.some((status) => status === "blinded" || status === "prone" || status === "restrained" || status === "grappled")),
	});
	for (const ability of ABILITIES) savingThrows[ability] = values.number("saves." + ability, savingThrows[ability]);
	for (const skill of Object.keys(SKILLS) as Skill[]) skillModifiers[skill] = values.number("skills." + skill, skillModifiers[skill]);
	return {
		conditions,
		exhaustionPenalty: -2 * exhaustion,
		actionBlocked: exhaustion >= 6 || conditions.includes("incapacitated"),
		rollFlags: { attack: roll("attack"), check: roll("check"), save: roll("save") },
		abilities,
		abilityModifiers,
		proficiencyBonus,
		saveProficiencies,
		savingThrows,
		skillProficiencies,
		skillModifiers,
		maxHp: Math.max(1, values.number("maxHp", baseMaxHp)),
		armorClass: Math.max(0, values.number("armorClass", baseArmorClass)),
		armorTrained,
		stealthDisadvantage: armor?.stealthDisadvantage ?? false,
		initiative:
			sheet.initiativeModifier ??
			creature?.initiative ??
			dex +
				(background?.feat === "Alert" || sheet.feats.includes("Alert")
					? proficiencyBonus
					: jackOfAllTrades),
		speed: conditions.some((status) => ["restrained", "grappled", "petrified", "unconscious", "paralyzed", "stunned"].includes(status)) ? 0 : Math.max(0, values.number("speed", baseSpeed) - 5 * exhaustion),
		hitDie,
		maxHitDice,
		hitDicePools,
		pactSlots,
		toolProficiencies: [...new Set([
			...profiles[0]?.data.proficiencies.tools ?? [],
			...grants.flatMap(({ tools }) => tools ?? []),
			...profiles.flatMap(({ selection }) => selection.tools ?? []).flatMap((ref) =>
				catalog.entries.get(ref.packId + "/" + ref.entryId)?.name ?? []),
			...(sheet.creationPlan?.backgroundTools ?? []).flatMap((ref) =>
				catalog.entries.get(ref.packId + "/" + ref.entryId)?.name ?? []),
		])],
		attacksPerAction: fighterLevel >= 20 ? 4 : fighterLevel >= 11 ? 3
			: ["barbarian", "fighter", "monk", "paladin", "ranger"].some((name) => classLevel(name) >= 5) ? 2 : 1,
		spellcastingAbility,
		spellSaveDc: spellAttackBonus === null ? null : 8 + spellAttackBonus,
		spellAttackBonus,
		spellSlots,
		pactMagic: combined ? pactSlots.length > 0 : casting === "pact",
		passivePerception:
			creature?.passivePerception ?? 10 + skillModifiers.perception,
		attacks: attacks.map((attack) => ({ ...attack, attackBonus: values.number("attackBonus", attack.attackBonus), damageBonus: values.number("damageBonus", attack.damageBonus) })),
		resources,
		resistances: flagSet("resistances", [...(species?.resistances ?? []), ...(creature?.resistances ?? []), ...sheet.resistances, ...(conditions.includes("petrified") ? DAMAGE_TYPES : [])]),
		immunities: flagSet("immunities", [...(creature?.immunities ?? []), ...sheet.immunities]),
		vulnerabilities: flagSet("vulnerabilities", [...(creature?.vulnerabilities ?? []), ...sheet.vulnerabilities]),
	};
}
