import { dnd5e } from "@cogm/shared";
import {
	array,
	bool,
	cr,
	gp,
	integer,
	movement,
	number,
	oneOf,
	paragraphs,
	plain,
	positive,
	record,
	ref,
	size,
	strings,
	text,
	uuidRef,
	type Draft,
	type Row,
} from "./common";
import {
	activation,
	activities,
	duration,
	spellConcentration,
	effects,
	range,
	target,
	uses,
} from "./fvtt-activities";

const schoolCodes: Row = {
	abj: "abjuration",
	con: "conjuration",
	div: "divination",
	enc: "enchantment",
	evo: "evocation",
	ill: "illusion",
	nec: "necromancy",
	trs: "transmutation",
};
const skills = Object.keys(dnd5e.SKILLS);
const skillCodes = Object.fromEntries(
	"acr ani arc ath dec his ins itm inv med nat prc prf per rel slt ste sur"
		.split(" ")
		.map((code, index) => [code, skills[index]]),
);
const categories: Row = {
	origin: "origin",
	general: "general",
	fighting: "fightingStyle",
	epic: "epicBoon",
	class: "classFeature",
	race: "speciesTrait",
	background: "origin",
};
const modifier = (value: number) => Math.floor((value - 10) / 2);

function grants(advancements: Row[], level?: number) {
	return advancements
		.filter(
			(entry) =>
				entry.type === "ItemGrant" &&
				(level === undefined || integer(entry.level) === level),
		)
		.flatMap((entry) =>
			array(record(entry.configuration).items).flatMap(
				(item) => uuidRef(record(item).uuid) ?? [],
			),
		);
}

function toolCategory(value: unknown) {
	switch (value) {
		case "game":
			return "gaming";
		case "music":
			return "musical";
		case "art":
			return "artisan";
		default:
			return String(value ?? "other");
	}
}

function proficiencies(grants: string[], choices: Row[] = []) {
	const options = choices.find((choice) =>
		strings(choice.pool).some((entry) => entry.startsWith("skills:")),
	);
	const tools = choices.find((choice) =>
		strings(choice.pool).some((key) => /^tool:[^:]+:\*$/.test(key)),
	);
	const toolCount = positive(tools?.count);
	const from = strings(options?.pool).flatMap((entry) => {
		const code = entry.split(":").at(-1) ?? "";
		return code === "*" ? skills : (skillCodes[code] ?? []);
	});
	return {
		armor: grants.flatMap(
			(entry) =>
				(({ lgt: "light", med: "medium", hvy: "heavy", shl: "shield" }) as Row)[
					entry.split(":")[1] ?? ""
				] ?? [],
		),
		weapons: grants
			.filter((entry) => entry.startsWith("weapon:"))
			.map((entry) => entry.slice(7)),
		toolChoices: toolCount
			? {
					count: toolCount,
					categories: strings(tools?.pool)
						.filter((key) => /^tool:[^:]+:\*$/.test(key))
						.map((key) => toolCategory(key.split(":")[1])),
				}
			: undefined,
		tools: grants
			.filter((entry) => entry.startsWith("tool:"))
			.map((entry) => entry.slice(5)),
		skills: grants
			.filter((entry) => entry.startsWith("skills:"))
			.flatMap((entry) => skillCodes[entry.slice(7)] ?? []),
		skillChoices:
			from.length && positive(options?.count)
				? { count: positive(options?.count), from }
				: undefined,
	};
}

// SRD 5.1 class descriptions specify grants that Foundry represents as primary-only exclusions.
function srdMulticlassProficiencies(
	system: Row,
	primary: ReturnType<typeof proficiencies>,
	secondary: ReturnType<typeof proficiencies> | undefined,
) {
	if (!hasFoundrySrdLicense({ system })) return secondary;
	const choice = { count: 1, from: primary.skillChoices?.from ?? skills };
	switch (system.identifier) {
		case "bard":
			return {
				armor: ["light"],
				toolChoices: { count: 1, categories: ["musical"] },
				skillChoices: { count: 1, from: skills },
			};
		case "cleric":
			return { armor: ["light", "medium", "shield"] };
		case "druid":
			return { armor: ["light", "shield"] };
		case "ranger":
			return {
				armor: ["light", "medium", "shield"],
				weapons: ["mar"],
				skillChoices: choice,
			};
		case "rogue":
			return { armor: ["light"], tools: ["thief"], skillChoices: choice };
		case "warlock":
			return { armor: ["light"] };
		default:
			return secondary;
	}
}

function startingOptions(system: Row) {
	const rows = array(system.startingEquipment).map(record);
	const root = rows.find((row) => row.type === "OR" && !row.group);
	const sets = root
		? rows.filter((row) => row.group === root._id)
		: rows.filter((row) => !row.group);
	const options = sets.flatMap((set, index) => {
		const entries =
			set.type === "AND" ? rows.filter((row) => row.group === set._id) : [set];
		const items = entries.flatMap((row) => {
			const raw = row.type === "linked" ? uuidRef(row.key) : undefined;
			const item =
				raw?.entryId === "SsAmWV6YBqeOFihT"
					? { entryId: "phbagClothesTrav" }
					: raw;
			return item ? [{ item, quantity: positive(row.count) ?? 1 }] : [];
		});
		const gold = entries.reduce(
			(sum, row) =>
				sum +
				(row.type === "currency" && row.key === "gp"
					? (positive(row.count) ?? 0)
					: 0),
			0,
		);
		const tools = entries
			.filter((row) => row.type === "tool")
			.map((row) => toolCategory(row.key));
		return items.length || gold
			? [
					{
						label: String.fromCharCode(65 + index),
						gold,
						items,
						tools: tools.length ? tools : undefined,
					},
				]
			: [];
	});
	const wealth = positive(system.wealth);
	if (
		wealth &&
		!options.some(({ gold, items }) => gold === wealth && !items.length)
	)
		options.push({ label: "gold", gold: wealth, items: [], tools: undefined });
	return options.length ? options : undefined;
}

function speciesChoices(system: Row) {
	if (!hasFoundrySrdLicense({ system })) return {};
	switch (system.identifier) {
		case "dragonborn":
			return {
				lineages: [
					{ name: "Black", resistance: "acid" },
					{ name: "Blue", resistance: "lightning" },
					{ name: "Brass", resistance: "fire" },
					{ name: "Bronze", resistance: "lightning" },
					{ name: "Copper", resistance: "acid" },
					{ name: "Gold", resistance: "fire" },
					{ name: "Green", resistance: "poison" },
					{ name: "Red", resistance: "fire" },
					{ name: "Silver", resistance: "cold" },
					{ name: "White", resistance: "cold" },
				],
			};
		case "goliath":
			return {
				lineages: ["Cloud", "Fire", "Frost", "Hill", "Stone", "Storm"].map(
					(name) => ({ name }),
				),
			};
		case "human":
			return { bonusSkill: true, bonusOriginFeat: true };
		default:
			return {};
	}
}

function officialCantrips(identifier: unknown, level: number) {
	if (identifier === "ranger" || identifier === "paladin") return 0;
	const first =
		identifier === "sorcerer"
			? 4
			: identifier === "cleric" || identifier === "wizard"
				? 3
				: ["bard", "druid", "warlock"].includes(String(identifier))
					? 2
					: undefined;
	return first === undefined
		? undefined
		: first + Number(level >= 4) + Number(level >= 10);
}

function advancement(system: Row) {
	const rows = array(system.advancement).map(record);
	const trait = rows.filter(
		(entry) =>
			entry.type === "Trait" &&
			entry.classRestriction !== "secondary" &&
			record(entry.configuration).mode !== "expertise" &&
			(integer(entry.level) ?? 0) <= 1,
	);
	const secondary = rows.filter(
		(entry) => entry.type === "Trait" && entry.classRestriction === "secondary",
	);
	const primaryAbility = record(system.primaryAbility);
	const abilities = strings(primaryAbility.value).filter(
		(value) => dnd5e.Ability.safeParse(value).success,
	);
	const prerequisites = primaryAbility.all
		? [Object.fromEntries(abilities.map((ability) => [ability, 13]))]
		: abilities.map((ability) => ({ [ability]: 13 }));
	const multiclass =
		secondary.length || abilities.length
			? {
					prerequisites: abilities.length ? prerequisites : undefined,
					proficiencies: proficiencies(
						secondary.flatMap((entry) =>
							strings(record(entry.configuration).grants),
						),
					),
				}
			: undefined;
	const grantList = trait.flatMap((entry) =>
		strings(record(entry.configuration).grants),
	);
	const choices = trait.flatMap((entry) =>
		array(record(entry.configuration).choices).map(record),
	);
	const scale = (key: string, level: number) => {
		const config = rows
			.map((entry) => record(entry.configuration))
			.find((entry) => entry.identifier === key);
		const scale = record(config?.scale);
		const last = Object.keys(scale)
			.map(Number)
			.filter((index) => index <= level)
			.sort((left, right) => right - left)[0];
		return last === undefined ? undefined : integer(record(scale[last]).value);
	};
	const spellcasting = record(system.spellcasting);
	const progression = oneOf(spellcasting.progression, [
		"full",
		"half",
		"third",
		"pact",
		"artificer",
	]);
	const ability = oneOf(spellcasting.ability, dnd5e.ABILITIES);
	return {
		rows,
		levels: Array.from({ length: 20 }, (_, index) => ({
			level: index + 1,
			features: grants(rows, index + 1),
			proficiencyBonus: 2 + Math.floor(index / 4),
			cantripsKnown:
				scale("cantrips-known", index + 1) ??
				(hasFoundrySrdLicense({ system })
					? officialCantrips(system.identifier, index + 1)
					: undefined),

			slots: progression
				? Object.fromEntries(
						dnd5e
							.spellSlotsForLevel(progression, index + 1)
							.map((count, rank) => [rank + 1, count]),
					)
				: undefined,
			spellsPrepared: scale("max-prepared", index + 1),
			spellsKnown: scale("spells-known", index + 1),
		})),
		saves: grantList
			.filter((entry) => entry.startsWith("saves:"))
			.map((entry) => entry.slice(6)),
		proficiencies: proficiencies(grantList, choices),
		multiclass,
		spellcasting: progression && ability ? { progression, ability } : undefined,
	};
}

const counts: Record<string, number> = {
	one: 1,
	two: 2,
	three: 3,
	four: 4,
	five: 5,
	six: 6,
	seven: 7,
	eight: 8,
};
function multiattack(
	description: string | undefined,
	actions: { id: string; name: string }[],
) {
	if (!description) return undefined;
	// Only structure explicit, unconditional sequences. Choice and replacement rules remain in the action text.
	if (/\b(?:or|replace|instead|if|either|different)\b/i.test(description))
		return undefined;
	const matches = [
		...description.matchAll(
			/\b(\d+|one|two|three|four|five|six|seven|eight)\s+(?:with its\s+)?([^.,;]+?)(?=\s+attacks?\b|[.,;]|$)/gi,
		),
	];
	const attacks = matches.flatMap((match) => {
		const name = match[2]?.trim().toLowerCase();
		const action = actions.find((action) => action.name.toLowerCase() === name);
		const word = match[1]?.toLowerCase() ?? "";
		return action
			? [{ actionId: action.id, count: positive(word) ?? counts[word] }]
			: [];
	});
	return attacks.length && attacks.length === matches.length
		? { description, options: [{ attacks }] }
		: undefined;
}

function monster(document: Row, system: Row, licensed: boolean) {
	const attributes = record(system.attributes);
	const details = record(system.details);
	const traits = record(system.traits);
	const resources = record(system.resources);
	const abilities = Object.fromEntries(
		dnd5e.ABILITIES.map((key) => [
			key,
			number(record(record(system.abilities)[key]).value),
		]),
	);
	const challenge = number(details.cr);
	const proficiencyBonus =
		challenge === undefined
			? undefined
			: Math.max(2, 2 + Math.floor((challenge - 1) / 4));
	const saves = Object.fromEntries(
		dnd5e.ABILITIES.flatMap((key) => {
			const ability = record(record(system.abilities)[key]);
			const score = abilities[key];
			const trained = positive(ability.proficient);
			return trained && score !== undefined && proficiencyBonus
				? [
						[
							key,
							modifier(score) +
								trained * proficiencyBonus +
								(number(record(ability.bonuses).save) ?? 0),
						],
					]
				: [];
		}),
	);
	const skillBonuses = Object.fromEntries(
		Object.entries(record(system.skills)).flatMap(([key, raw]) => {
			const skill = record(raw);
			const ability = text(skill.ability);
			const score = ability ? abilities[ability] : undefined;
			const trained = positive(skill.value);
			return trained &&
				score !== undefined &&
				proficiencyBonus &&
				skillCodes[key]
				? [
						[
							skillCodes[key],
							modifier(score) +
								trained * proficiencyBonus +
								(number(record(skill.bonuses).check) ?? 0),
						],
					]
				: [];
		}),
	);
	const actions = array(document.items).flatMap((raw) => {
		const item = record(raw);
		const sys = record(item.system);
		if (licensed && !hasFoundrySrdLicense(item)) return [];
		const id = text(item._id);
		const name = text(item.name);
		if (!id || !name) return [];
		const converted = activities(sys, item.type === "spell");
		const effectNotes = effects(
			item.effects,
			record(sys.duration).concentration === true,
		).notes;
		return [
			{
				id,
				name,
				description: paragraphs(
					plain(record(sys.description).value),
					...converted.notes,
					...effectNotes,
				),
				activities: converted.activities,
				uses: uses(sys.uses),
				activation:
					record(sys.activation).type ??
					record(array(converted.activities)[0]).activation,
				kind: item.type,
			},
		];
	});
	const groups: Record<string, unknown[]> = {
		traits: [],
		actions: [],
		bonusActions: [],
		reactions: [],
		legendaryActions: [],
		lairActions: [],
	};
	for (const { activation, kind, ...action } of actions) {
		const type = text(record(activation).type ?? activation);
		const group: unknown = (
			{
				action: "actions",
				bonus: "bonusActions",
				bonusAction: "bonusActions",
				reaction: "reactions",
				legendary: "legendaryActions",
				lair: "lairActions",
			} as Row
		)[type ?? ""];
		const key =
			typeof group === "string"
				? group
				: kind === "weapon" || kind === "spell" || action.name === "Multiattack"
					? "actions"
					: "traits";
		groups[key]?.push(action);
	}
	const senses = record(attributes.senses);
	const hp = record(attributes.hp);
	const damageTrait = (key: string) => {
		const trait = record(traits[key]);
		const types = strings(trait.value).filter((type) =>
			dnd5e.DAMAGE_TYPES.some((damage) => damage === type),
		);
		const condition = paragraphs(
			plain(trait.custom),
			strings(trait.bypasses).length
				? "Bypassed by: " + strings(trait.bypasses).join(", ")
				: undefined,
		);
		return types.length || condition ? [{ types, condition }] : undefined;
	};
	const actionGroup = groups.actions as {
		id: string;
		name: string;
		description?: string;
	}[];
	const multi = actionGroup.find((action) => action.name === "Multiattack");
	const legendaryUses = positive(record(resources.legact).max);
	const initiativeBonus = record(attributes.init).bonus;
	const flatBonus = number(initiativeBonus);
	const profMatch = text(initiativeBonus)?.match(/^@prof(?:\s*\*\s*(\d+))?$/);
	const dex = abilities.dex;
	const perception =
		skillBonuses.perception ??
		(abilities.wis === undefined ? undefined : modifier(abilities.wis));
	const ac = record(attributes.ac);
	const naturalAc = number(ac.flat ?? ac.value);
	return {
		...groups,
		size: size(traits.size),
		creatureType: text(record(details.type).value) ?? text(details.type),
		subtypes: text(record(details.type).subtype)?.split(/\s*,\s*/),
		alignment: text(details.alignment),
		cr: cr(details.cr),
		proficiencyBonus,
		abilities,
		saves,
		skills: skillBonuses,
		armorClass:
			naturalAc ?? (dex === undefined ? undefined : 10 + modifier(dex)),
		armorClassDetails: text(ac.calc),
		hp: (() => {
			const average = positive(hp.max ?? hp.value);
			const authored = text(
				record(record(record(document.flags).dnd5e).statBlockOverride).hp,
			);
			const formula =
				authored && !number(authored) ? authored : text(hp.formula);
			return average || formula
				? {
						average: authored && !number(authored) ? undefined : average,
						formula,
					}
				: undefined;
		})(),
		movement: movement(attributes.movement),
		initiative:
			dex === undefined
				? undefined
				: modifier(dex) +
					(flatBonus ??
						(profMatch && proficiencyBonus
							? proficiencyBonus * (Number(profMatch[1]) || 1)
							: 0)),
		resistances: damageTrait("dr"),
		immunities: damageTrait("di"),
		vulnerabilities: damageTrait("dv"),
		conditionImmunities: strings(record(traits.ci).value).filter((value) =>
			dnd5e.CONDITIONS.some((condition) => condition === value),
		),
		senses: {
			darkvision: positive(senses.darkvision),
			blindsight: positive(senses.blindsight),
			tremorsense: positive(senses.tremorsense),
			truesight: positive(senses.truesight),
			special: plain(senses.special),
			passivePerception: perception === undefined ? undefined : 10 + perception,
		},
		languages: [
			...strings(record(traits.languages).value),
			...strings([record(traits.languages).custom]),
		],
		legendaryActionUses: legendaryUses ? { max: legendaryUses } : undefined,
		lairInitiative: integer(record(resources.lair).initiative),
		multiattack: multiattack(multi?.description, actionGroup),
	};
}

export function hasFoundrySrdLicense(value: unknown) {
	const source = record(record(record(value).system).source);
	return source.rules === "2014" && source.license === "CC-BY-4.0";
}

export function foundryDocument(value: unknown): Row {
	const wrapped = record(value);
	if (wrapped.type || !Object.hasOwn(wrapped, "value")) return wrapped;
	return record(
		typeof wrapped.value === "string"
			? JSON.parse(wrapped.value)
			: wrapped.value,
	);
}

export function foundryEntry(
	value: unknown,
	requireSrdLicense = false,
	classIds: ReadonlyMap<string, string> = new Map(),
): Draft | undefined {
	const doc = foundryDocument(value);
	const system = record(doc.system);
	const id = doc._id ?? text(record(value).key)?.split("!").at(-1);
	const name = doc.name;
	const sourceType = doc.type;
	if (
		text(doc._key)?.startsWith("!folders!") ||
		(!doc.system &&
			oneOf(sourceType, ["Actor", "Item", "JournalEntry", "RollTable"]))
	)
		return undefined;
	if (String(record(system.source).rules ?? "2014") !== "2014")
		return undefined;
	if (requireSrdLicense && !hasFoundrySrdLicense(doc)) return undefined;
	const kind =
		sourceType === "race"
			? "species"
			: sourceType === "npc"
				? "monster"
				: sourceType;
	if (kind === "vehicle")
		return {
			id,
			name,
			type: "equipment",
			data: {
				category: "vehicle",
				body: paragraphs(
					plain(record(record(system.details).biography).value),
					plain(record(system.description).value),
				),
			},
		};
	const spell = kind === "spell";
	const converted = activities(system, spell, kind === "weapon");
	const active = effects(
		doc.effects,
		spell && spellConcentration(system) === true,
	);
	const type = record(system.type);
	const advancementData = () => advancement(system);
	const body = paragraphs(
		plain(
			record(system.description).value ??
				record(record(system.details).biography).value,
		),
		...array(system.advancement).flatMap(
			(entry) => plain(record(entry).hint) ?? [],
		),
		...converted.notes,
		...active.notes,
		!positive(record(system.duration).value) &&
			text(record(system.duration).value)
			? "Duration: " +
					record(system.duration).value +
					" " +
					(text(record(system.duration).units) ?? "")
			: undefined,
	);
	const base = {
		body,
		activities: converted.activities,
		effects: active.effects,
	};
	const weight = record(system.weight);
	const rarity = text(system.rarity);
	const item = {
		...base,
		weightLb:
			weight.units === "kg"
				? (number(weight.value) ?? 0) * 2.20462262185
				: number(weight.value ?? system.weight),
		priceGp: gp(system.price),
		rarity:
			rarity === "veryRare" || rarity === "veryrare"
				? "veryRare"
				: oneOf(rarity, [
						"common",
						"uncommon",
						"rare",
						"legendary",
						"artifact",
						"varies",
					]),
		attunement: text(system.attunement)
			? system.attunement === "required"
			: undefined,
		uses: uses(system.uses),
	};
	const draft = (type: Draft["type"], data: unknown): Draft => ({
		id,
		name,
		type,
		data,
	});
	switch (kind) {
		case "spell": {
			const properties = strings(system.properties);
			const components = record(system.components);
			const materials = record(system.materials);
			const school = text(system.school) ?? "";
			return draft(kind, {
				...base,
				level: integer(system.level),
				school: Object.hasOwn(schoolCodes, school)
					? schoolCodes[school]
					: school,
				activation: activation(system.activation),
				target: target(system.target),
				range: range(system.range),
				duration: duration(system.duration, spellConcentration(system)),
				ritual: properties.includes("ritual") || bool(components.ritual),
				components: {
					verbal: properties.includes("vocal") || bool(components.vocal),
					somatic: properties.includes("somatic") || bool(components.somatic),
					material: text(materials.value)
						? {
								description: plain(materials.value),
								costGp: number(materials.cost),
								consumed: bool(materials.consumed),
							}
						: undefined,
				},
			});
		}
		case "class": {
			const a = advancementData();
			const multiclassProficiencies = srdMulticlassProficiencies(
				system,
				a.proficiencies,
				a.multiclass?.proficiencies,
			);
			return draft(kind, {
				...base,
				hitDie: number(
					text(record(system.hd).denomination ?? system.hitDice)?.replace(
						/^d/,
						"",
					),
				),
				saves: a.saves,
				levels: a.levels,
				spellcasting: a.spellcasting,
				proficiencies: a.proficiencies,
				multiclass: { ...a.multiclass, proficiencies: multiclassProficiencies },
				startingOptions: startingOptions(system),
			});
		}
		case "subclass": {
			const a = advancementData();
			return draft(kind, {
				...base,
				class: ref(
					classIds.get(text(system.classIdentifier) ?? "") ??
						system.classIdentifier,
				),
				levels: a.levels,
				spellcasting: a.spellcasting,
			});
		}
		case "species": {
			const a = advancementData();
			const sizes = a.rows
				.filter((entry) => entry.type === "Size")
				.flatMap((entry) => strings(record(entry.configuration).sizes))
				.flatMap((code) => size(code) ?? []);
			const fallback = size(system.size);
			return draft(kind, {
				...base,
				...speciesChoices(system),
				sizes: sizes.length ? sizes : fallback ? [fallback] : [],
				movement: movement(system.movement),
				creatureType: text(type.value),
				darkvision: integer(record(system.senses).darkvision),
				features: grants(a.rows),
			});
		}
		case "background": {
			const a = advancementData();
			const asi = a.rows.find(
				(entry) => entry.type === "AbilityScoreImprovement",
			);
			const locked = strings(record(asi?.configuration).locked);
			return draft(kind, {
				...base,
				abilities: asi
					? dnd5e.ABILITIES.filter((ability) => !locked.includes(ability))
					: strings(system.abilities),
				proficiencies: a.proficiencies,
				feat: grants(a.rows)[0],
				startingOptions: startingOptions(system),
				startingEquipment: array(system.startingEquipment).flatMap((raw) =>
					record(raw).type === "linked" ? (uuidRef(record(raw).key) ?? []) : [],
				),
			});
		}
		case "feat": {
			const code = text(type.value) ?? "";
			const category =
				oneOf(type.subtype, [
					"origin",
					"general",
					"fightingStyle",
					"epicBoon",
				]) ??
				(type.subtype === "fighting"
					? "fightingStyle"
					: type.subtype === "epic"
						? "epicBoon"
						: undefined) ??
				(Object.hasOwn(categories, code) ? categories[code] : "other");
			return draft(kind, {
				...base,
				uses: item.uses,
				category,
				prerequisite: plain(system.requirements),
				minLevel: positive(record(system.prerequisites).level),
				repeatable: bool(record(system.prerequisites).repeatable),
			});
		}
		case "weapon": {
			const code = text(type.value) ?? "";
			const attackType = code.endsWith("R")
				? "ranged"
				: (converted.activities?.find((activity) => activity.type === "attack")
						?.attack.type ?? "melee");
			const baseDamage = record(record(system.damage).base);
			const versatile = record(record(system.damage).versatile);
			const diceCount = positive(versatile.number);
			const faces = positive(versatile.denomination);
			const damageType = strings(baseDamage.types)[0];
			return draft(kind, {
				...item,
				category: code.startsWith("simple")
					? "simple"
					: code.startsWith("martial")
						? "martial"
						: code === "natural"
							? "natural"
							: "improvised",
				attackType,
				properties: strings(system.properties),

				versatileDamage:
					diceCount && faces && damageType
						? { formula: diceCount + "d" + faces, type: damageType }
						: undefined,
				range: range(system.range),
			});
		}
		case "equipment":
			return draft(kind, {
				...item,
				category:
					oneOf(type.value, [
						"light",
						"medium",
						"heavy",
						"shield",
						"trinket",
						"vehicle",
					]) ??
					(
						{
							lightArmor: "light",
							mediumArmor: "medium",
							heavyArmor: "heavy",
						} as Row
					)[String(type.value)] ??
					"gear",
				armorClass: integer(record(system.armor).value),
				dexterityCap: integer(record(system.armor).dex),
				strengthRequirement: positive(system.strength),
				stealthDisadvantage:
					bool(system.stealth) ??
					strings(system.properties).includes("stealthDisadvantage"),
			});
		case "consumable":
			return draft(kind, {
				...item,
				category:
					oneOf(type.value, [
						"ammo",
						"food",
						"poison",
						"potion",
						"scroll",
						"wand",
					]) ?? "other",
				destroyOnDepletion: bool(record(system.uses).autoDestroy),
			});
		case "tool":
			return draft(kind, {
				...item,
				category:
					type.value === "art"
						? "artisan"
						: type.value === "game"
							? "gaming"
							: type.value === "music"
								? "musical"
								: "other",
				ability: oneOf(system.ability, dnd5e.ABILITIES),
			});
		case "loot":
			return draft(kind, {
				...item,
				category:
					oneOf(type.value, ["art", "gem", "material", "treasure"]) ?? "other",
			});
		case "container": {
			const capacity = record(system.capacity);
			return draft(kind, {
				...item,
				capacity: {
					weightLb:
						capacity.type === "weight" ? positive(capacity.value) : undefined,
					volumeFt3:
						capacity.type === "volume" ? positive(capacity.value) : undefined,
					items:
						capacity.type === "items" ? positive(capacity.value) : undefined,
				},
				weightlessContents: bool(capacity.weightless),
				currency: Object.fromEntries(
					["pp", "gp", "ep", "sp", "cp"].flatMap((key) =>
						integer(record(system.currency)[key]) === undefined
							? []
							: [[key, integer(record(system.currency)[key])]],
					),
				),
			});
		}
		case "monster":
			return {
				...draft(kind, {
					...base,
					...monster(doc, system, requireSrdLicense),
				}),
				id: typeof id === "string" ? "actor-" + id : id,
			};
		default:
			throw new Error(
				"Unsupported Foundry document type: " + (text(sourceType) ?? "missing"),
			);
	}
}
