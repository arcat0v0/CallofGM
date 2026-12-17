import { selectionId, type CatalogField } from "./catalog-refs";
import { ABILITIES, type Ability, type Skill } from "./gameplay";
import {
	contentEntrySchemas,
	type DamagePart,
	type MonsterEntryData,
	type SpellEntryData,
} from "./content";
import { AttackDamage, type AbilityScores } from "./sheet";

export type CatalogRow = {
	name: string;
	nameAlt?: string | null;
	originalName?: string;
	originalData?: unknown;
	type: string;
	data: unknown;
	packId: string;
	entryId: string;
};

type ArmorCategory = "light" | "medium" | "heavy";
export type WeaponEntry = {
	name: string;
	originalName?: string;
	category: "simple" | "martial" | "natural" | "improvised";
	kind: "melee" | "ranged";
	damage: AttackDamage;
	mastery: string;
	properties: readonly string[];
	flatDamage: number;
	versatileDie?: AttackDamage["sides"];
	range?: { normal: number; long?: number };
};

const weaponProperties = new Map([
	["amm", "ammunition"],
	["fin", "finesse"],
	["hvy", "heavy"],
	["lgt", "light"],
	["lod", "loading"],
	["rch", "reach"],
	["thr", "thrown"],
	["two", "two-handed"],
	["ver", "versatile"],
	["spc", "special"],
]);

function fixedDamage(part: DamagePart | undefined) {
	if (!part) return;
	const match = part.formula.match(/^(?:(\d+)d(\d+))?\s*([+-]?\s*\d+)?$/i);
	if (!match) return;
	const parsed = AttackDamage.safeParse({
		count: Number(match[1] ?? 0),
		sides: Number(match[2] ?? 4),
		type: part.type,
	});
	if (parsed.success)
		return {
			damage: parsed.data,
			flatDamage: Number(match[3]?.replace(/\s/g, "") ?? 0),
		};
}

const key = (row: CatalogRow) => row.packId + "/" + row.entryId;
const slug = (name: string) =>
	name
		.toLowerCase()
		.replace(/['’]/g, "")
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "");
const modifier = (score: number) => Math.floor((score - 10) / 2);
const dict = <T>() => Object.create(null) as Record<string, T>;

export function createCatalog(input: readonly CatalogRow[], originalRows: readonly CatalogRow[] = input) {
	const originals = new Map(originalRows.map((row) => [key(row), row]));
	const rows = input === originalRows ? input : input.map((row) => {
		const original = originals.get(key(row));
		return original ? { ...row, originalName: original.name, originalData: original.data } : row;
	});
	const classes = dict<{
		name: string;
		hitDie: 6 | 8 | 10 | 12;
		saves: Ability[];
		armor: (ArmorCategory | "shield")[];
		weapons: string[];
		spellcastingAbility?: Ability;
		casting?: NonNullable<
			import("./content").ClassEntryData["spellcasting"]
		>["progression"];
		subclass: string;
	}>();
	const backgrounds = dict<{
		name: string;
		abilities: Ability[];
		skills: Skill[];
		feat: string;
		featName?: string;
		tool: string;
	}>();
	const species = dict<{
		name: string;
		speed: number;
		darkvision?: number;
		hpPerLevel?: number;
		resistances?: import("./gameplay").DamageType[];
		skills?: Skill[];
	}>();
	const armors = dict<{
		name: string;
		category: ArmorCategory;
		ac: number;
		strength?: number;
		stealthDisadvantage?: boolean;
		dexterityCap?: number;
	}>();
	const weapons = dict<WeaponEntry>();
	const spells = dict<
		Pick<SpellEntryData, "level" | "school"> & {
			name: string;
			classes: string[];
		}
	>();
	const creatures = dict<{
		name: string;
		cr?: string;
		abilities?: AbilityScores;
		maxHp?: number;
		armorClass: number;
		speed?: number;
		initiative?: number;
		proficiencyBonus?: number;
		saves?: MonsterEntryData["saves"];
		skills?: MonsterEntryData["skills"];
		passivePerception?: number;
		immunities: import("./gameplay").DamageType[];
		vulnerabilities: import("./gameplay").DamageType[];
		resistances: import("./gameplay").DamageType[];
		attacks: {
			name: string;
			id: string;
			ability: Ability;
			damage: AttackDamage;
			attackBonus: number;
			damageBonus: number;
		}[];
	}>();
	const feats: {
		name: string;
		originalName?: string;
		nameAlt?: string | null;
		category: string;
		level: number;
		prerequisite?: string;
	}[] = [];
	const gear: { name: string; originalName?: string; nameAlt?: string | null; weight?: number; priceGp?: number }[] = [];
	const byRef = new Map(rows.map((row) => [key(row), row]));
	const nameOf = (
		row: CatalogRow,
		ref: { packId?: string; entryId: string } | undefined,
	) =>
		ref
			? byRef.get((ref.packId ?? row.packId) + "/" + ref.entryId)?.name
			: undefined;
	const id = (field: CatalogField, row: CatalogRow) => selectionId(field, row);
	const subclassNames = new Map<string, string>();
	for (const row of rows) {
		if (row.type !== "subclass") continue;
		const parsed = contentEntrySchemas.subclass.safeParse(row.data);
		if (parsed.success) {
			const ref = parsed.data.class;
			subclassNames.set(
				(ref.packId ?? row.packId) + "/" + ref.entryId,
				row.name,
			);
		}
	}
	for (const row of rows) {
		const name = row.name;
		const originalName = row.originalName ?? name;
		switch (row.type) {
			case "class": {
				const parsed = contentEntrySchemas.class.safeParse(row.data);
				if (!parsed.success) break;
				const data = parsed.data;
				classes[id("classId", row)] = {
					name,
					hitDie: data.hitDie,
					saves: data.saves,
					armor: data.proficiencies.armor ?? [],
					weapons: data.proficiencies.weapons ?? [],
					subclass: subclassNames.get(key(row)) ?? "",
					spellcastingAbility: data.spellcasting?.ability,
					casting: data.spellcasting?.progression,
				};
				break;
			}
			case "background": {
				const parsed = contentEntrySchemas.background.safeParse(row.data);
				if (!parsed.success) break;
				const data = parsed.data;
				backgrounds[id("backgroundId", row)] = {
					name,
					abilities: data.abilities,
					skills: data.proficiencies.skills ?? [],
					feat: data.feat ? originals.get((data.feat.packId ?? row.packId) + "/" + data.feat.entryId)?.name ?? "" : "",
					featName: nameOf(row, data.feat),
					tool: data.proficiencies.tools?.join(", ") ?? "",
				};
				break;
			}
			case "species": {
				const parsed = contentEntrySchemas.species.safeParse(row.data);
				if (!parsed.success) break;
				const data = parsed.data;
				species[id("speciesId", row)] = {
					name,
					speed: data.movement.walk ?? 30,
					darkvision: data.darkvision,
					hpPerLevel: data.hpPerLevel,
					resistances: data.resistances,
				};
				break;
			}
			case "weapon": {
				const parsed = contentEntrySchemas.weapon.safeParse(row.data);
				if (!parsed.success) break;
				const data = parsed.data;
				const attack = data.activities?.find(
					(value) => value.type === "attack",
				);
				const fixed = fixedDamage(attack?.damage?.[0]);
				const rawRange = data.range ?? attack?.range;
				const unitFactor = { foot: 1, mile: 5280, meter: 3.28084, kilometer: 3280.84 } as const;
				const range =
					rawRange?.type === "distance"
						? {
								normal: Math.round(rawRange.value * unitFactor[rawRange.unit]),
								...(rawRange.long !== undefined
									? { long: Math.round(rawRange.long * unitFactor[rawRange.unit]) }
									: {}),
							}
						: undefined;
				if (fixed)
					weapons[id("weaponIds", row)] = {
						name, originalName,
						category: data.category,
						kind: data.attackType,
						...fixed,
						mastery: data.mastery ?? "",
						versatileDie: fixedDamage(data.versatileDamage)?.damage.sides,
						properties: (data.properties ?? []).map(
							(value) => weaponProperties.get(value) ?? value,
						),
						...(range ? { range } : {}),
					};
				break;
			}
			case "spell": {
				const parsed = contentEntrySchemas.spell.safeParse(row.data);
				if (!parsed.success) break;
				const { level, school, classes } = parsed.data;
				spells[id("spellIds", row)] = {
					name,
					level,
					school,
					classes: (classes ?? []).flatMap((ref) => {
						const className = originals.get((ref.packId ?? row.packId) + "/" + ref.entryId)?.name;
						return className ? [slug(className)] : [];
					}),
				};
				break;
			}
			case "equipment": {
				const parsed = contentEntrySchemas.equipment.safeParse(row.data);
				if (!parsed.success) break;
				const data = parsed.data;
				if (
					data.armorClass !== undefined &&
					(data.category === "light" ||
						data.category === "medium" ||
						data.category === "heavy")
				) {
					armors[id("armorId", row)] = {
						name,
						category: data.category,
						ac: data.armorClass,
						strength: data.strengthRequirement,
						stealthDisadvantage: data.stealthDisadvantage,
						dexterityCap: data.dexterityCap,
					};
				}
				gear.push({ name, originalName, nameAlt: row.nameAlt, weight: data.weightLb, priceGp: data.priceGp });
				break;
			}
			case "container":
			case "consumable":
			case "tool":
			case "loot": {
				const parsed = contentEntrySchemas[row.type].safeParse(row.data);
				if (parsed.success)
					gear.push({
						name, originalName, nameAlt: row.nameAlt,
						weight: parsed.data.weightLb,
						priceGp: parsed.data.priceGp,
					});
				break;
			}
			case "feat": {
				const parsed = contentEntrySchemas.feat.safeParse(row.data);
				if (parsed.success) {
					const data = parsed.data;
					feats.push({
						name, originalName, nameAlt: row.nameAlt,
						category: data.category,
						level: data.minLevel ?? 1,
						prerequisite: data.prerequisite,
					});
				}
				break;
			}
		}
	}
	for (const row of rows) {
		if (row.type !== "monster") continue;
		const parsed = contentEntrySchemas.monster.safeParse(row.data);
		if (!parsed.success) continue;
		const data = parsed.data;
		const allScores =
			data.abilities &&
			ABILITIES.every((ability) => (data.abilities?.[ability] ?? 0) > 0);
		const abilities = allScores ? (data.abilities as AbilityScores) : undefined;
		const cr = data.cr;
		const proficiencyBonus =
			data.proficiencyBonus ??
			(cr === undefined
				? 2
				: Math.max(2, 2 + Math.floor((Number(cr) - 1) / 4) || 2));
		const immunities =
			data.immunities
				?.filter((entry) => !entry.condition)
				.flatMap((entry) => entry.types) ?? [];
		const resistances =
			data.resistances
				?.filter((entry) => !entry.condition)
				.flatMap((entry) => entry.types) ?? [];
		const vulnerabilities =
			data.vulnerabilities
				?.filter((entry) => !entry.condition)
				.flatMap((entry) => entry.types) ?? [];
		const original = originals.get(key(row));
		const originalActions = original && original !== row ? contentEntrySchemas.monster.safeParse(original.data).data?.actions : undefined;
		const attacks = (data.actions ?? []).flatMap((action) => {
			const attack = action.activities?.find(
				(value) => value.type === "attack",
			);
			const fixed = fixedDamage(attack?.damage?.[0]);
			if (!attack || !fixed || !abilities) return [];
			const id = slug(originalActions?.find((candidate) => candidate.id === action.id)?.name ?? action.name);
			const weapon = weapons[id];
			const ability =
				attack.attack.ability ??
				(attack.attack.type === "ranged" ||
				(weapon?.properties.includes("finesse") &&
					abilities.dex > abilities.str)
					? "dex"
					: "str");
			const bonus = modifier(abilities[ability]);
			return [
				{
					name: action.name,
					id,
					ability,
					damage: fixed.damage,
					attackBonus:
						bonus +
						proficiencyBonus +
						(typeof attack.attack.bonus === "number" ? attack.attack.bonus : 0),
					damageBonus: bonus + fixed.flatDamage,
				},
			];
		});
		creatures[id("creatureId", row)] = {
			name: row.name,
			cr,
			abilities,
			maxHp: data.hp?.average,
			armorClass: data.armorClass,
			speed: data.movement.walk,
			initiative: data.initiative,
			proficiencyBonus,
			saves: data.saves,
			skills: data.skills,
			passivePerception: data.senses?.passivePerception,
			immunities,
			resistances,
			vulnerabilities,
			attacks,
		};
	}
	return {
		entries: byRef,
		classes,
		backgrounds,
		species,
		armors,
		weapons,
		spells,
		creatures,
		feats,
		gear,
	};
}

export type DndCatalog = ReturnType<typeof createCatalog>;
export const emptyCatalog = createCatalog([]);
