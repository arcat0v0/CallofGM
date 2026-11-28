import { dnd5e } from "@cogm/shared";
import {
	array,
	bool,
	cr,
	distance,
	gp,
	integer,
	movement,
	number,
	oneOf,
	paragraphs,
	plain,
	positive,
	record,
	size,
	slug,
	sourceRef,
	text,
	type Draft,
	type Located,
	type Row,
} from "./common";

const sections: Record<string, string> = {
	classes: "class",
	subclasses: "subclass",
	species: "species",
	races: "species",
	subspecies: "species",
	subraces: "species",
	backgrounds: "background",
	feats: "feat",
	features: "feat",
	traits: "feat",
	spells: "spell",
	equipment: "item",
	"magic-items": "item",
	poisons: "consumable",
	monsters: "monster",
};
const namespaces = new Map([
	["magic-items", "magic-item"],
	["spells", "spell"],
	["monsters", "monster"],
	["subspecies", "subspecies"],
]);
const aux = new Set([
	"levels",
	"ability-scores",
	"alignments",
	"conditions",
	"damage-types",
	"equipment-categories",
	"languages",
	"magic-schools",
	"proficiencies",
	"skills",
	"weapon-mastery-properties",
	"weapon-properties",
	"rule-sections",
	"rules",
]);

function section(row: Row, file: string) {
	const url = text(row.url);
	if (url?.startsWith("/api/2014/") && url.includes("/levels/"))
		return "levels";
	const fromUrl = url?.match(/^\/api\/2014\/([^/]+)/)?.[1];
	if (fromUrl) return fromUrl;
	return file.match(/(?:^|\/)5e-SRD-([a-z-]+)\.json$/i)?.[1]?.toLowerCase();
}

function index(value: unknown) {
	return text(record(value).index ?? value);
}

function list(value: unknown) {
	return array(value).flatMap((item) => index(item) ?? []);
}

function proficiencies(row: Row) {
	const grants = list(row.proficiencies);
	const choice = array(row.proficiency_choices)
		.map(record)
		.find((item) => item.type === "proficiencies");
	const from = array(record(choice?.from).options)
		.flatMap((option) => index(record(option).item) ?? [])
		.filter((entry) => entry.startsWith("skill-"))
		.map((entry) => entry.slice(6));
	return {
		armor: grants.flatMap((entry) => {
			const key = entry.replace(/-armor$|s$/g, "");
			return oneOf(key, ["light", "medium", "heavy", "shield"]) ?? [];
		}),
		weapons: grants.filter((entry) => entry.endsWith("-weapons")),
		tools: grants
			.filter((entry) => entry.startsWith("tool-"))
			.map((entry) => entry.slice(5)),
		skills: grants
			.filter((entry) => entry.startsWith("skill-"))
			.map((entry) => entry.slice(6)),
		skillChoices:
			from.length && positive(choice?.choose)
				? { count: positive(choice?.choose), from }
				: undefined,
	};
}

function range(value: unknown) {
	const row = record(value);
	const literal = text(value)?.toLowerCase();
	const type = oneOf(literal, [
		"self",
		"touch",
		"sight",
		"unlimited",
		"special",
	]);
	if (type) return { type };
	const length = positive(row.normal) ?? distance(value);
	const unit = literal?.includes("mile") ? "mile" : "foot";
	return length
		? { type: "distance", value: length, long: positive(row.long), unit }
		: undefined;
}

function activation(value: unknown) {
	const raw = text(value)?.toLowerCase()?.replace(/^1 /, "");
	const type =
		raw === "bonus action"
			? "bonusAction"
			: (oneOf(raw, ["action", "reaction"]) ??
				oneOf(raw?.match(/^\d+\s+(\w+)/)?.[1]?.replace(/s$/, ""), [
					"minute",
					"hour",
					"day",
				]));
	return type ? { type, cost: distance(value) } : undefined;
}

function duration(value: unknown, concentration: unknown) {
	const raw = text(value)?.toLowerCase();
	const timed = raw?.match(
		/(\d+)\s+(round|minute|hour|day|week|month|year|second)s?\b/,
	);
	if (timed)
		return {
			unit: timed[2],
			value: positive(timed[1]),
			concentration: bool(concentration),
		};
	const unit =
		raw === "instantaneous"
			? "instant"
			: raw === "permanent" || raw === "until dispelled"
				? "permanent"
				: "special";
	return raw ? { unit, concentration: bool(concentration) } : undefined;
}

function damage(value: unknown, level?: number) {
	return (Array.isArray(value) ? value : [value]).flatMap((entry) => {
		const row = record(entry);
		const type = oneOf(index(row.damage_type), dnd5e.DAMAGE_TYPES);
		const scales = record(
			row.damage_at_slot_level ?? row.damage_at_character_level,
		);
		const first = Object.keys(scales)
			.map(Number)
			.sort((left, right) => left - right)[0];
		const formula = text(
			row.damage_dice ?? scales[level ?? ""] ?? scales[first ?? ""],
		);
		return type && formula ? [{ type, formula }] : [];
	});
}

function automation(row: Row, source: "spell" | "weapon", level?: number) {
	const parts = damage(row.damage, level);
	const dc = record(row.dc);
	const prose = plain(row.desc ?? row.description) ?? "";
	const explicit = [
		...new Set(
			[
				...prose.matchAll(
					/\b(strength|dexterity|constitution|intelligence|wisdom|charisma) saving throw/gi,
				),
			].map((match) => match[1]?.toLowerCase().slice(0, 3)),
		),
	];
	const ability = oneOf(
		index(dc.dc_type) ?? (explicit.length === 1 ? explicit[0] : undefined),
		dnd5e.ABILITIES,
	);
	const attack = oneOf(row.attack_type, ["melee", "ranged"]);
	const save = ability
		? {
				type: "save",
				id: "save",
				save: {
					abilities: [ability],
					dc: positive(dc.dc_value),
					onSuccess:
						oneOf(dc.success_type, ["none", "half", "full"]) ??
						(/half as much|half damage/i.test(prose) ? "half" : undefined),
				},
			}
		: undefined;
	const hit = attack
		? {
				type: "attack",
				id: "attack",
				attack: { type: attack, source, bonus: integer(row.attack_bonus) },
				damage: parts.length ? parts : undefined,
			}
		: undefined;
	const effects: (Record<string, unknown> | undefined)[] = [
		save,
		hit,
		...(parts.length && !hit
			? [{ id: "damage", type: "damage", damage: parts }]
			: []),
	].filter(Boolean);
	const first = effects[0];
	if (source === "spell" && first)
		effects[0] = {
			...first,
			activation: activation(row.casting_time),
			range: range(row.range),
			duration: duration(row.duration, row.concentration),
			consumption: level
				? [{ type: "spellSlot", level, amount: 1 }]
				: undefined,
		};
	return effects;
}

function actionList(value: unknown, prefix: string) {
	return array(value)
		.map(record)
		.map((action, index) => {
			const name = text(action.name) ?? "Unnamed action";
			const usage = record(action.usage);
			const max = positive(usage.times);
			const minimum = integer(usage.min_value);
			const recharge =
				usage.type === "recharge on roll" &&
				minimum &&
				minimum >= 2 &&
				minimum <= 6
					? { type: "roll", minimum }
					: usage.type === "per day"
						? { type: "day" }
						: undefined;
			return {
				id: prefix + "-" + (index + 1) + "-" + slug(name),
				name,
				description: plain(action.desc ?? action.description),
				uses: max ? { max, recharge } : undefined,
				activities: automation(
					{
						...action,
						attack_type:
							action.attack_type ??
							(action.attack_bonus !== undefined
								? /ranged/i.test(text(action.desc) ?? "")
									? "ranged"
									: /melee/i.test(text(action.desc) ?? "")
										? "melee"
										: undefined
								: undefined),
					},
					"weapon",
				),
			};
		});
}

function monster(row: Row) {
	const actions = actionList(row.actions, "action");
	const multiRow = array(row.actions)
		.map(record)
		.find((action) => action.name === "Multiattack");
	const choices = record(multiRow?.action_options);
	const optional = array(record(choices.from).options);
	const rawSteps = array(multiRow?.actions);
	const actionGroups =
		optional.length && number(choices.choose) === 1
			? optional.map((choice) => [...rawSteps, choice])
			: Object.keys(choices).length
				? []
				: [rawSteps];
	const options = actionGroups.flatMap((group) => {
		const attacks = group.map((raw) => {
			const step = record(raw);
			const actionId = actions.find(
				(action) => action.name === step.action_name,
			)?.id;
			const count = positive(step.count);
			return actionId && count ? { actionId, count } : undefined;
		});
		return attacks.length && attacks.every(Boolean) ? [{ attacks }] : [];
	});
	const armor = record(array(row.armor_class)[0]);
	const senses = record(row.senses);
	const traits = (value: unknown) =>
		list(value).map((entry) => {
			const type = oneOf(entry.toLowerCase(), dnd5e.DAMAGE_TYPES);
			return type ? { types: [type] } : { types: [], condition: entry };
		});
	const stats = [
		"strength",
		"dexterity",
		"constitution",
		"intelligence",
		"wisdom",
		"charisma",
	];
	const languages = text(row.languages);
	const profs = array(row.proficiencies).map(record);
	return {
		size: size(text(row.size)?.split(/\s+or\s+/i)[0]),
		creatureType: text(row.type),
		subtypes: text(row.subtype)?.split(/\s*,\s*/),
		cr: cr(row.challenge_rating),
		alignment: text(row.alignment),
		abilities: Object.fromEntries(
			dnd5e.ABILITIES.map((ability, index) => [
				ability,
				integer(row[stats[index] ?? ""]),
			]),
		),
		armorClass: integer(armor.value ?? row.armor_class),
		armorClassDetails: text(armor.type),
		hp: {
			average: positive(row.hit_points),
			formula: text(row.hit_points_roll ?? row.hit_dice),
		},
		movement: movement(row.speed),
		initiative: integer(row.initiative),
		xp: integer(row.xp),
		proficiencyBonus: positive(row.proficiency_bonus),
		skills: Object.fromEntries(
			profs.flatMap((entry) => {
				const key = index(entry.proficiency)?.replace(/^skill-/, "");
				return key && Object.hasOwn(dnd5e.SKILLS, key)
					? [[key, integer(entry.value)]]
					: [];
			}),
		),
		saves: Object.fromEntries(
			profs.flatMap((entry) => {
				const key = oneOf(
					index(entry.proficiency)?.replace(/^saving-throw-/, ""),
					dnd5e.ABILITIES,
				);
				return key ? [[key, integer(entry.value)]] : [];
			}),
		),
		resistances: traits(row.damage_resistances),
		immunities: traits(row.damage_immunities),
		vulnerabilities: traits(row.damage_vulnerabilities),
		conditionImmunities: list(row.condition_immunities).filter((value) =>
			dnd5e.CONDITIONS.some((condition) => condition === value),
		),
		senses: {
			passivePerception: integer(senses.passive_perception),
			darkvision: distance(senses.darkvision),
			blindsight: distance(senses.blindsight),
			tremorsense: distance(senses.tremorsense),
			truesight: distance(senses.truesight),
		},
		languages:
			languages && languages !== "—" ? languages.split(/[,;]\s*/) : undefined,
		traits: actionList(row.special_abilities, "trait"),
		actions,
		bonusActions: actionList(row.bonus_actions, "bonus"),
		reactions: actionList(row.reactions, "reaction"),
		legendaryActions: actionList(row.legendary_actions, "legendary"),
		lairActions: actionList(row.lair_actions, "lair"),
		multiattack: options.length
			? { description: plain(multiRow?.desc), options }
			: undefined,
	};
}

function levels(rows: Row[]) {
	return rows.map((row) => {
		const spells = record(row.spellcasting);
		const slots = Object.fromEntries(
			Object.entries(spells).flatMap(([key, value]) => {
				const rank = key.match(/^spell_slots_level_([1-9])$/)?.[1];
				return rank ? [[rank, integer(value)]] : [];
			}),
		);
		return {
			level: integer(row.level),
			proficiencyBonus: positive(row.prof_bonus),
			features: list(row.features).map(sourceRef),
			cantripsKnown: integer(spells.cantrips_known),
			spellsKnown: integer(spells.spells_known),
			spellsPrepared: integer(spells.prepared_spells),
			slots,
		};
	});
}

function item(row: Row, base: Row): Pick<Draft, "type" | "data"> {
	const categories = [
		...list(row.equipment_categories),
		...list([row.equipment_category, row.category]),
	];
	const itemData = {
		...base,
		priceGp: gp(row.cost),
		weightLb: number(row.weight),
		rarity:
			oneOf(slug(text(record(row.rarity).name ?? row.rarity) ?? ""), [
				"common",
				"uncommon",
				"rare",
				"legendary",
				"artifact",
				"varies",
			]) ??
			(text(record(row.rarity).name ?? row.rarity)?.toLowerCase() ===
			"very rare"
				? "veryRare"
				: undefined),
		attunement: bool(row.requires_attunement),
	};
	const armor = record(row.armor_class);
	if (
		categories.some((entry) => entry.includes("weapon")) ||
		row.weapon_category
	) {
		const classification = [
			...categories,
			text(row.weapon_category)?.toLowerCase(),
			text(row.weapon_range)?.toLowerCase(),
		].join(" ");
		const attackType = classification.includes("ranged") ? "ranged" : "melee";
		return {
			type: "weapon",
			data: {
				...itemData,
				category: classification.includes("martial") ? "martial" : "simple",
				attackType,
				range: range(row.range),

				properties: list(row.properties),
				activities: automation({ ...row, attack_type: attackType }, "weapon"),
			},
		};
	}
	if (categories.some((entry) => entry.includes("container")) || row.capacity) {
		return {
			type: "container",
			data: {
				...itemData,
				capacity: {
					weightLb: distance(record(row.capacity).weight),
					volumeFt3: distance(record(row.capacity).volume),
				},
			},
		};
	}
	const tool = categories.find((entry) =>
		/artisan|gaming|musical|tools/.test(entry),
	);
	if (tool)
		return {
			type: "tool",
			data: {
				...itemData,
				category: tool.includes("artisan")
					? "artisan"
					: tool.includes("gaming")
						? "gaming"
						: tool.includes("musical")
							? "musical"
							: "other",
			},
		};
	const consumable = categories.find((entry) =>
		/ammunition|potion|scroll|poison|wand|food/.test(entry),
	);
	if (consumable)
		return {
			type: "consumable",
			data: {
				...itemData,
				category: consumable.includes("ammunition")
					? "ammo"
					: consumable.replace(/s$/, ""),
			},
		};
	if (
		categories.some((entry) =>
			/gemstone|art-object|treasure|trade-good/.test(entry),
		)
	)
		return {
			type: "loot",
			data: {
				...itemData,
				category: categories.some((entry) => entry.includes("gem"))
					? "gem"
					: "treasure",
			},
		};
	const armorType = categories
		.map((category) => category.replace(/-armor$|s$/, ""))
		.find((value) => oneOf(value, ["light", "medium", "heavy", "shield"]));
	return {
		type: "equipment",
		data: {
			...itemData,
			category: armorType ?? "gear",
			armorClass: integer(armor.base),
			dexterityCap: integer(armor.max_bonus),
			strengthRequirement: positive(row.str_minimum),
			stealthDisadvantage: bool(row.stealth_disadvantage),
		},
	};
}

export function bitsConverter(documents: readonly Located[]) {
	const species = new Map(
		documents.flatMap(({ value, source }) => {
			const row = record(value);
			const id = index(row);
			return id && ["species", "races"].includes(section(row, source) ?? "")
				? [[id, row] as const]
				: [];
		}),
	);
	const allLevels = documents
		.filter(({ value, source }) => section(record(value), source) === "levels")
		.map(({ value }) => record(value));
	return (input: unknown, source: string): Draft | undefined => {
		const row = record(input);
		const key = section(row, source) ?? "";
		if (aux.has(key)) return undefined;
		const kind = Object.hasOwn(sections, key) ? sections[key] : undefined;
		if (!kind)
			throw new Error("Unsupported 5e-bits dataset: " + (key || source));
		if (text(row.url) && !text(row.url)?.startsWith("/api/2014/"))
			throw new Error("Expected a 2014 API resource");
		const sourceId =
			index(row) ??
			(kind === "monster" && typeof row.name === "string"
				? slug(row.name)
				: undefined);
		const prefix = namespaces.get(key);
		const id = prefix && sourceId ? prefix + "-" + sourceId : sourceId;
		const body = paragraphs(
			plain(row.description ?? row.desc),
			plain(row.higher_level),
			...array(row.equipment_options ?? row.starting_equipment_options).map(
				(option) => plain(record(option).desc),
			),
			kind === "spell"
				? paragraphs(
						text(row.casting_time) && "Casting time: " + row.casting_time,
						text(row.duration) && "Duration: " + row.duration,
						text(row.range) && "Range: " + row.range,
					)
				: undefined,
		);
		const base = { body };
		const draft = (type: Draft["type"], data: unknown): Draft => ({
			id,
			name: row.name,
			type,
			data,
		});
		switch (kind) {
			case "spell": {
				const level = integer(row.level);
				const components = list(row.components);
				const material = plain(row.material);
				return draft(kind, {
					...base,
					level,
					school: index(row.school),
					classes: list(row.classes).map(sourceRef),
					ritual: bool(row.ritual),
					activation: activation(row.casting_time),
					range: range(row.range),
					duration: duration(row.duration, row.concentration),
					components: {
						verbal: components.includes("V"),
						somatic: components.includes("S"),
						material: material ? { description: material } : undefined,
					},
					activities: automation(row, "spell", level),
				});
			}
			case "monster":
				return draft(kind, { ...base, ...monster(row) });
			case "class": {
				const table = array(row.levels).map(record);
				const existing = table.length
					? table
					: allLevels.filter(
							(level) => index(level.class) === id && !level.subclass,
						);
				if (!existing.length)
					throw new Error(
						"Missing level table (include the 5e-SRD-Levels dataset)",
					);
				const casting = record(row.spellcasting);
				const ability = oneOf(
					index(casting.spellcasting_ability ?? casting.ability),
					dnd5e.ABILITIES,
				);
				const progression =
					oneOf(casting.progression, [
						"full",
						"half",
						"third",
						"pact",
						"artificer",
					]) ??
					(id === "warlock"
						? "pact"
						: id === "paladin" || id === "ranger"
							? "half"
							: "full");
				return draft(kind, {
					...base,
					hitDie: integer(row.hit_die),
					saves: list(row.saving_throws),
					proficiencies: proficiencies(row),
					levels: levels(existing),
					spellcasting: ability
						? { ability, progression, startLevel: positive(casting.level) }
						: undefined,
				});
			}
			case "subclass": {
				const table = array(row.levels).map(record);
				const existing = table.length
					? table
					: allLevels.filter((level) => index(level.subclass) === id);
				return draft(kind, {
					...base,
					class: sourceRef(row.class),
					levels: existing.length
						? levels(existing)
						: [
								{
									level: 3,
									features: list(row.subclass_features).map(sourceRef),
								},
							],
				});
			}
			case "species": {
				const parent = species.get(index(row.race ?? row.species) ?? "");
				const sizeChoice =
					row.size ??
					parent?.size ??
					(row.index === "tiefling" || parent?.index === "tiefling"
						? ["small", "medium"]
						: undefined);
				const sizes = (
					Array.isArray(sizeChoice) ? sizeChoice : [sizeChoice]
				).flatMap(
					(value) =>
						text(value)
							?.split(/\s+or\s+/i)
							.flatMap((part) => size(part) ?? []) ?? [],
				);
				return draft(kind, {
					...base,
					sizes,
					movement: movement(row.speed ?? parent?.speed),
					abilityIncreases: Object.fromEntries(
						[
							...array(parent?.ability_bonuses),
							...array(row.ability_bonuses),
						].flatMap((bonus) => {
							const ability = dnd5e.Ability.safeParse(
								index(record(bonus).ability_score),
							);
							const increase = integer(record(bonus).bonus);
							return ability.success &&
								increase &&
								increase >= 1 &&
								increase <= 2
								? [[ability.data, increase]]
								: [];
						}),
					),
					creatureType: text(row.type ?? parent?.type),
					features: list(row.traits).map(sourceRef),
				});
			}
			case "background":
				return draft(kind, {
					...base,
					abilities: list(row.ability_scores),
					proficiencies: proficiencies(row),
					feat: sourceRef(row.feat),
				});
			case "feat": {
				const label = slug(text(row.type) ?? "");
				const category =
					key === "features"
						? "classFeature"
						: key === "traits"
							? "speciesTrait"
							: label === "fighting-style"
								? "fightingStyle"
								: label === "epic-boon"
									? "epicBoon"
									: (oneOf(label, ["origin", "general"]) ?? "other");
				return draft(kind, {
					...base,
					category,
					prerequisite: plain(row.prerequisite),
					minLevel: positive(row.level),
					repeatable: bool(row.repeatable),
				});
			}
			case "consumable":
				return draft(kind, {
					...base,
					category: "poison",
					priceGp: gp(row.cost),
					activities: automation(row, "weapon"),
				});
			default:
				return { id, name: row.name, ...item(row, base) };
		}
	};
}
