import { dnd5e } from "@cogm/shared";
import {
	array,
	bool,
	integer,
	number,
	oneOf,
	paragraphs,
	plain,
	positive,
	record,
	strings,
	text,
	uuidRef,
	values,
	type Row,
} from "./common";

const units: Row = { ft: "foot", mi: "mile", m: "meter", km: "kilometer" };
const times: Row = {
	inst: "instant",
	perm: "permanent",
	spec: "special",
	turn: "turn",
	round: "round",
	second: "second",
	minute: "minute",
	hour: "hour",
	day: "day",
	week: "week",
	month: "month",
	year: "year",
};
const activationTypes: Row = {
	bonus: "bonusAction",
	action: "action",
	reaction: "reaction",
	legendary: "legendary",
	lair: "lair",
	special: "special",
	free: "free",
	minute: "minute",
	hour: "hour",
	day: "day",
};
export function activation(value: unknown) {
	const row = record(value);
	const key = text(row.type);
	const type =
		key && Object.hasOwn(activationTypes, key)
			? activationTypes[key]
			: undefined;
	return type
		? { type, cost: positive(row.value), condition: plain(row.condition) }
		: undefined;
}

export function range(value: unknown) {
	const row = record(value);
	const unit = text(row.units);
	const length = positive(row.value ?? row.reach);
	if (unit && Object.hasOwn(units, unit) && length)
		return {
			type: "distance",
			value: length,
			long: positive(row.long),
			unit: units[unit],
		};
	const type = oneOf(
		unit === "spec" ? "special" : unit === "any" ? "unlimited" : unit,
		["self", "touch", "sight", "unlimited", "special"],
	);
	return type ? { type } : undefined;
}

export function spellConcentration(system: Row) {
	return (
		bool(record(system.duration).concentration) ??
		(strings(system.properties).includes("concentration") || undefined)
	);
}

export function duration(value: unknown, inheritedConcentration?: boolean) {
	const row = record(value);
	const key = text(row.units);
	const unit = key && Object.hasOwn(times, key) ? times[key] : undefined;
	if (!unit) return undefined;
	const valueInUnits = positive(row.value);
	const fixed =
		unit === "instant" || unit === "permanent" || unit === "special";
	return {
		unit: valueInUnits || fixed ? unit : "special",
		value: fixed ? undefined : valueInUnits,
		concentration: bool(row.concentration) ?? inheritedConcentration,
	};
}

export function target(value: unknown) {
	const row = record(value);
	const affect = record(row.affects);
	const template = record(row.template);
	const size = positive(template.size);
	const unit = text(template.units);
	const shape = oneOf(
		template.type === "rect"
			? "rectangle"
			: template.type === "ray"
				? "line"
				: template.type,
		[
			"circle",
			"cone",
			"cube",
			"cylinder",
			"line",
			"rectangle",
			"sphere",
			"square",
			"wall",
		],
	);
	const type = oneOf(affect.type, [
		"self",
		"creature",
		"ally",
		"enemy",
		"object",
		"point",
		"space",
	]);
	const area =
		size && unit && Object.hasOwn(units, unit) && shape
			? {
					size,
					shape,
					unit: units[unit],
					width: positive(template.width),
					height: positive(template.height),
				}
			: undefined;
	const count = positive(affect.count);
	return type || count || area ? { type, count, template: area } : undefined;
}

export function uses(value: unknown) {
	const row = record(value);
	const max = positive(row.max) ?? text(row.max);
	if (!max) return undefined;
	const periods: Row = {
		sr: "shortRest",
		lr: "longRest",
		dawn: "dawn",
		dusk: "dusk",
		day: "day",
	};
	const [recharge, ...additionalRecharge] = array(row.recovery).flatMap<Row>(
		(value) => {
			const recovery = record(value);
			const period = text(recovery.period);
			const minimum = integer(recovery.formula);
			if (period === "recharge" && minimum && minimum >= 2 && minimum <= 6)
				return [{ type: "roll", minimum }];
			if (period && Object.hasOwn(periods, period))
				return [
					{
						type: periods[period],
						formula:
							recovery.type === "formula" ? text(recovery.formula) : undefined,
					},
				];
			return [];
		},
	);
	return {
		max,
		recharge,
		additionalRecharge: additionalRecharge.length
			? additionalRecharge
			: undefined,
	};
}

function dice(row: Row) {
	const count = integer(row.number);
	const faces = integer(row.denomination);
	const bonus = text(row.bonus);
	return (
		text(record(row.custom).formula) ??
		text(
			[count && faces ? count + "d" + faces : undefined, bonus]
				.filter(Boolean)
				.join(" + "),
		)
	);
}

function damage(value: unknown, base: unknown, spell: boolean) {
	const row = record(value);
	return [
		...(row.includeBase === true ? [base] : []),
		...array(row.parts),
	].flatMap((part) => {
		const raw = record(part);
		const formula = dice(raw);
		const type = oneOf(strings(raw.types)[0], dnd5e.DAMAGE_TYPES);
		const scaling = record(raw.scaling);
		const increment =
			text(scaling.formula) ??
			(positive(scaling.number) && positive(raw.denomination)
				? scaling.number + "d" + raw.denomination
				: undefined);
		return formula && type
			? [
					{
						type,
						formula,
						scaling:
							scaling.mode === "whole" && increment
								? {
										type: spell ? "spellLevel" : "characterLevel",
										formula: increment,
									}
								: undefined,
					},
				]
			: [];
	});
}

const ammunitionEntries: Record<string, string> = {
	arrow: "phbamoArrows0000",
	crossbowBolt: "phbamoBolts00000",
	slingBullet: "phbamoBulletsSli",
	firearmBullet: "phbamoBulletsFir",
	blowgunNeedle: "phbamoNeedles000",
};

function consumption(value: unknown, spell: boolean, ammoEntry?: string) {
	const row = record(value);
	const result: unknown[] = [];
	if (spell && row.spellSlot !== false)
		result.push({ type: "spellSlot", amount: 1 });
	for (const raw of array(row.targets)) {
		const item = record(raw);
		const amount = positive(item.value);
		if (!amount) continue;
		if (item.type === "attribute" && text(item.target))
			result.push({ type: "resource", resourceId: item.target, amount });
		if (item.type === "ammo")
			result.push({
				type: "ammo",
				item:
					uuidRef(item.target) ??
					(ammoEntry ? { entryId: ammoEntry } : undefined),
				amount,
			});
		if (item.type === "spellSlots") result.push({ type: "spellSlot", amount });
		if (item.type === "activityUses" || item.type === "itemUses")
			result.push({
				type: "uses",
				pool: item.type === "activityUses" ? "activity" : "item",
				item: uuidRef(item.target),
				amount,
			});
	}
	if (
		ammoEntry &&
		!array(row.targets).some((target) => record(target).type === "ammo")
	)
		result.push({ type: "ammo", item: { entryId: ammoEntry }, amount: 1 });
	return result.length ? result : undefined;
}

export function activities(
	system: Row,
	spell = false,
	inferAmmunition = false,
) {
	const activities: dnd5e.Activity[] = [];
	const notes: string[] = [];
	for (const [key, raw] of Object.entries(record(system.activities))) {
		const row = record(raw);
		const id = text(row._id) ?? key;
		const type = text(row.type);
		const description = plain(
			record(row.description).chatFlavor ?? row.description,
		);
		const own = (field: string) =>
			record(row[field]).override === false && system[field] !== undefined
				? system[field]
				: (row[field] ?? system[field]);
		const parts = damage(row.damage, record(system.damage).base, spell);
		if (array(record(row.damage).parts).length > parts.length)
			notes.push(
				"Some damage from " +
					(text(row.name) ?? type ?? id) +
					" requires manual resolution.",
			);
		const save = record(row.save);
		const check = record(row.check);
		const attack = record(row.attack);
		const attackType = record(attack.type);
		const classification =
			oneOf(attackType.classification, ["spell", "weapon", "unarmed"]) ??
			(spell ? "spell" : "weapon");
		const weaponType = text(record(system.type).value);
		const attackKind =
			oneOf(attackType.value, ["melee", "ranged"]) ??
			(weaponType?.endsWith("R")
				? "ranged"
				: weaponType?.endsWith("M") || weaponType === "natural"
					? "melee"
					: undefined);
		const ammunitionType = text(record(system.ammunition).type);
		const ammunitionEntry =
			inferAmmunition &&
			type === "attack" &&
			ammunitionType &&
			Object.hasOwn(ammunitionEntries, ammunitionType)
				? ammunitionEntries[ammunitionType]
				: undefined;
		const heal = record(row.healing);
		const abilityList = (value: unknown) =>
			typeof value === "string" ? [value] : strings(value);
		const variant = {
			attack: {
				attack: {
					type: attackKind,
					source: classification,
					ability: oneOf(attack.ability, dnd5e.ABILITIES),
					bonus: text(attack.bonus) ?? number(attack.bonus),
				},
				damage: parts.length ? parts : undefined,
			},
			damage: { damage: parts },
			save: {
				save: {
					abilities: abilityList(save.ability),
					dc:
						positive(record(save.dc).formula) ?? text(record(save.dc).formula),
					onSuccess: oneOf(record(row.damage).onSave, ["half", "full", "none"]),
				},
				damage: parts.length ? parts : undefined,
			},
			check: {
				check: {
					abilities: abilityList(check.ability ?? check.associated).filter(
						(ability) => dnd5e.ABILITIES.some((key) => key === ability),
					),
					dc:
						positive(record(check.dc).formula) ??
						text(record(check.dc).formula),
				},
			},
			heal: {
				healing: {
					type: strings(heal.types).includes("temphp") ? "tempHp" : "hp",
					formula: dice(heal),
				},
			},
			utility: { roll: text(record(row.roll).formula) },
			summon: {
				summons: array(row.profiles).map((profile) => ({
					creature: uuidRef(record(profile).uuid),
					count:
						positive(record(profile).count) ?? text(record(profile).count) ?? 1,
				})),
			},
		};
		const parsed = dnd5e.Activity.safeParse({
			id,
			type,
			name: text(row.name),
			description,
			activation: activation(own("activation")),
			duration: duration(
				own("duration"),
				spell && own("duration") === system.duration
					? spellConcentration(system)
					: undefined,
			),
			range: range(own("range")),
			target: target(own("target")),
			consumption: consumption(
				row.consumption,
				spell && number(system.level) !== 0,
				ammunitionEntry,
			),
			uses: uses(row.uses),
			effectIds: array(row.effects).flatMap(
				(value) => text(record(value)._id ?? value) ?? [],
			),
			...(type && Object.hasOwn(variant, type)
				? variant[type as keyof typeof variant]
				: {}),
		});
		if (parsed.success) activities.push(parsed.data);
		else
			notes.push(
				paragraphs(
					"Manual activity: " + (text(row.name) ?? type ?? id),
					description,
				) ?? "",
			);
	}
	return { activities: activities.length ? activities : undefined, notes };
}

const effectModes = [
	"custom",
	"multiply",
	"add",
	"downgrade",
	"upgrade",
	"override",
] as const;
export function effects(value: unknown, concentration: boolean) {
	const results: dnd5e.ActiveEffect[] = [];
	const notes: string[] = [];
	for (const raw of values(value)) {
		const row = record(raw);
		const clock = record(row.duration);
		const changes = array(row.changes).flatMap((change) => {
			const part = record(change);
			const mode = effectModes[integer(part.mode) ?? -1];
			const rawKey = text(part.key);
			const aliases = new Map([
				["movement.walk", "speed"],
				["system.attributes.movement.walk", "speed"],
				["system.attributes.ac.bonus", "armorClass"],
				["system.attributes.hp.max", "maxHp"],
			]);
			const key = rawKey
				? (aliases.get(rawKey) ??
					rawKey.replace(
						/^system\.abilities\.([a-z]+)\.value$/,
						"abilities.$1",
					))
				: undefined;
			const value =
				typeof part.value === "boolean" ? part.value : number(part.value);
			const parsed = dnd5e.EffectChange.safeParse({
				key,
				mode,
				value,
				priority: integer(part.priority),
			});
			return parsed.success ? [parsed.data] : [];
		});
		if (changes.length !== array(row.changes).length)
			notes.push(
				"Some changes from " +
					(text(row.name) ?? "an effect") +
					" require manual resolution.",
			);
		const parsed = dnd5e.ActiveEffect.safeParse({
			id: row._id,
			name: row.name,
			changes,
			origin: uuidRef(row.origin),
			duration: {
				turns: positive(clock.turns),
				rounds: positive(clock.rounds),
				seconds: positive(clock.seconds),
			},
			statuses: strings(row.statuses).filter((status) =>
				dnd5e.CONDITIONS.some((condition) => condition === status),
			),
			concentration: concentration || undefined,
		});
		if (parsed.success) {
			results.push(parsed.data);
			const description = plain(row.description);
			if (description) notes.push(parsed.data.name + ": " + description);
		} else
			notes.push(
				paragraphs(
					"Manual effect: " + (text(row.name) ?? "unnamed"),
					plain(row.description),
				) ?? "",
			);
	}
	return { effects: results.length ? results : undefined, notes };
}
