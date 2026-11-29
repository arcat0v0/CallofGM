import { liveReactionCharacter } from "./reactions";
import { dnd5e } from "@cogm/shared";
import { AppError } from "@/platform/errors/app-error";
import type { RandomSource } from "@/platform/ports";
import { parseDiceExpression, rollDice } from "@/rules/dice-engine";
import type {
	RuleActionResult,
	RuleRuntime,
	RuntimeCharacter,
} from "../rule-system";

type State = dnd5e.SessionState;
type Character = RuntimeCharacter<dnd5e.CharacterSheet, State>;
type Runtime = RuleRuntime<dnd5e.CharacterSheet, State>;
type Action = Extract<dnd5e.Action, { action: "activity-use" }>;
type Roll = dnd5e.ActivityCard["rolls"][number];

function invalid(message: string): never {
	throw new AppError("DND_ACTIVITY_INVALID", message, 400);
}

function integerFormula(formula: string, variables: Record<string, number>) {
	const substituted = formula
		.replace(/@[a-z.]+/gi, (name) => {
			if (!Object.hasOwn(variables, name))
				invalid("Activity formula needs manual resolution");
			return String(variables[name]);
		})
		.replace(/\s/g, "")
		.replace(/\+\-/g, "-");
	if (substituted.length > 128) invalid("Activity formula is too long");
	return substituted;
}

export function rollActivityFormula(
	formula: string,
	random: RandomSource,
	variables: Record<string, number> = {},
	critical = false,
	repeat = 1,
): Pick<Roll, "dice" | "total"> {
	const value = integerFormula(formula, variables);
	const terms = value.match(/[+-]?[^+-]+/g) ?? [];
	if (!terms.length || terms.length > 8 || terms.join("") !== value)
		invalid("Invalid activity formula");
	const dice: number[] = [];
	let total = 0;
	for (const signed of terms) {
		const sign = signed.startsWith("-") ? -1 : 1;
		const term = signed.replace(/^[+-]/, "");
		if (/^\d{1,4}$/.test(term)) {
			total += sign * Number(term) * repeat;
			continue;
		}
		const [parsed] = parseDiceExpression(term);
		if (!parsed || !("count" in parsed)) invalid("Invalid activity dice term");
		const count = parsed.count * repeat * (critical ? 2 : 1);
		if (count > 100) invalid("Too many dice in activity formula");
		const rolled = rollDice([{ ...parsed, count }], random);
		dice.push(...rolled.rolls);
		total += sign * rolled.total;
	}
	return { dice, total };
}

type Uses = NonNullable<dnd5e.ActivityChoice["activity"]["uses"]>;

function usesFor(row: dnd5e.CatalogRow): Uses | undefined {
	return (row.data as { uses?: Uses }).uses;
}

function actorVariables(
	actor: Character,
	profile: dnd5e.DerivedCharacter,
	catalog: dnd5e.DndCatalog,
) {
	return {
		"@prof": profile.proficiencyBonus,
		...Object.fromEntries(
			dnd5e
				.classProgress(actor.sheet)
				.map(({ classId, level }) => [
					"@classes." + classId + ".levels",
					level,
				]),
		),
		...Object.fromEntries(
			Object.entries(profile.abilityModifiers).map(([ability, mod]) => [
				"@abilities." + ability + ".mod",
				mod,
			]),
		),
	};
}

function capacity(uses: Uses, actor: Character, catalog: dnd5e.DndCatalog) {
	if (typeof uses.max === "number") return uses.max;
	const profile = dnd5e.deriveCharacter(actor.sheet, actor.state);
	const formula = integerFormula(
		uses.max,
		actorVariables(actor, profile, catalog),
	);
	const limit = /^(max|min)\((-?\d{1,4}),(-?\d{1,4})\)$/.exec(formula);
	if (limit) {
		const calculate = limit[1] === "max" ? Math.max : Math.min;
		return Math.max(0, calculate(Number(limit[2]), Number(limit[3])));
	}
	if (!/^-?\d{1,4}(?:[+-]\d{1,4})*$/.test(formula))
		invalid("Item use capacity requires manual resolution");
	return Math.max(
		0,
		(formula.match(/[+-]?\d+/g) ?? []).reduce(
			(sum, term) => sum + Number(term),
			0,
		),
	);
}

export function spendActivityCosts(
	choice: dnd5e.ActivityChoice,
	actor: Character,
	catalog: dnd5e.DndCatalog,
	slotLevel: number,
	override: boolean,
	pool: "spell" | "pact" = "spell",
): State {
	const costs = choice.activity.consumption;
	if (override || !costs?.length) return actor.state;
	const next = {
		...actor.state,
		spellSlots: actor.state.spellSlots.slice(),
		resources: { ...actor.state.resources },
	};
	function spend(current: number, cost: NonNullable<typeof costs>[number]) {
		if (current < cost.amount)
			invalid("Activity has insufficient " + cost.type);
		return current - cost.amount;
	}
	for (const cost of costs) {
		if (cost.type === "spellSlot") {
			const index =
				(choice.spellLevel ? slotLevel : (cost.level ?? slotLevel)) - 1;
			if (pool === "pact") {
				const slots = next.pactSlots?.slice() ?? [];
				slots[index] = spend(slots[index] ?? 0, cost);
				next.pactSlots = slots;
			} else next.spellSlots[index] = spend(next.spellSlots[index] ?? 0, cost);
		} else if (cost.type === "resource") {
			const resource = Object.hasOwn(next.resources, cost.resourceId)
				? next.resources[cost.resourceId]
				: undefined;
			if (!resource) invalid("Activity resource is unavailable");
			next.resources[cost.resourceId] = {
				...resource,
				current: spend(resource.current, cost),
			};
		} else {
			const ref = cost.item;
			const row = ref
				? catalog.entries.get(
						(ref.packId ?? choice.row.packId) + "/" + ref.entryId,
					)
				: choice.row;
			if (!row || (cost.type === "ammo" && !ref))
				invalid("Activity item is unavailable");
			const itemKey = row.packId + "/" + row.entryId;
			if (cost.type === "ammo") {
				const quantity = dnd5e
					.remainingInventory(actor.sheet, catalog, next.ammoSpent)
					.filter(({ name }) => name === row.name)
					.reduce((sum, item) => sum + item.quantity, 0);
				const spent = next.ammoSpent?.[itemKey] ?? 0;
				spend(quantity, cost);
				next.ammoSpent = { ...next.ammoSpent, [itemKey]: spent + cost.amount };
			} else {
				const resourceKey = row.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
				const resource =
					row.type === "feat" &&
					cost.pool === "item" &&
					Object.hasOwn(next.resources, resourceKey)
						? next.resources[resourceKey]
						: undefined;
				if (resource) {
					next.resources[resourceKey] = {
						...resource,
						current: spend(resource.current, cost),
					};
					continue;
				}
				const activityPool = cost.pool === "activity";
				const key = activityPool ? itemKey + "/" + choice.id : itemKey;
				const uses = activityPool ? choice.activity.uses : usesFor(row);
				if (!uses) invalid("Activity uses pool is unavailable");
				const current = next.itemUses?.[key] ?? capacity(uses, actor, catalog);
				next.itemUses = { ...next.itemUses, [key]: spend(current, cost) };
			}
		}
	}
	return next;
}

export function recoverItemUses(
	actor: Character,
	catalog: dnd5e.DndCatalog,
	random: RandomSource,
	period: "shortRest" | "longRest" | dnd5e.ItemRechargePeriod,
) {
	if (!actor.state.itemUses) return undefined;
	const definitions = new Map<string, Uses>();
	for (const row of catalog.entries.values()) {
		const uses = usesFor(row);
		if (uses) definitions.set(row.packId + "/" + row.entryId, uses);
	}
	for (const { row, id, activity } of dnd5e.sheetActivities(
		actor.sheet,
		catalog,
	)) {
		if (activity.uses)
			definitions.set(row.packId + "/" + row.entryId + "/" + id, activity.uses);
	}
	return Object.fromEntries(
		Object.entries(actor.state.itemUses).map(([key, current]) => {
			const uses = definitions.get(key);
			if (!uses) return [key, current];
			const periods = [uses.recharge, ...(uses.additionalRecharge ?? [])];
			const recharge =
				periods.find((rule) => rule?.type === period) ??
				(period === "longRest"
					? periods.find((rule) => rule?.type === "shortRest")
					: undefined);
			if (!recharge) return [key, current];
			const max = capacity(uses, actor, catalog);
			if (current >= max) return [key, max];
			if (recharge.type === "roll")
				return [
					key,
					random.randomInt(1, 6) >= recharge.minimum ? max : current,
				];
			const recovered = recharge.formula
				? rollActivityFormula(
						recharge.formula,
						random,
						actorVariables(
							actor,
							dnd5e.deriveCharacter(actor.sheet, actor.state),
							catalog,
						),
					).total
				: max;
			return [key, Math.min(max, current + Math.max(0, recovered))];
		}),
	);
}

export async function executeActivity(
	action: Action,
	actor: Character,
	runtime: Runtime,
	catalog: dnd5e.DndCatalog,
	modeForAttack: (
		target: Character | undefined,
		ability: dnd5e.Ability,
	) => dnd5e.RollMode,
): Promise<
	RuleActionResult<State> & {
		choice: dnd5e.ActivityChoice;
		targets: Character[];
		card: dnd5e.ActivityCard;
	}
> {
	const { source, activityId, templateId } = action.input;
	const choice = dnd5e
		.sheetActivities(actor.sheet, catalog)
		.find(
			({ row, id }) =>
				row.packId === source.packId &&
				row.entryId === source.entryId &&
				id === activityId,
		);
	if (!choice) invalid("This activity does not belong to the character");
	const { activity } = choice;
	if (
		choice.spellLevel !== undefined &&
		activity.duration?.concentration &&
		actor.state.concentration &&
		!action.input.replaceConcentration
	)
		invalid("Confirm replacing the existing concentration");
	if (activity.type === "summon")
		invalid("Summoning requires manual resolution");
	const profile = dnd5e.deriveCharacter(actor.sheet, actor.state);
	const spellId = dnd5e.selectionId("spellIds", choice.row);
	const owningClass = actor.sheet.spellIds.includes(spellId)
		? actor.sheet.classId
		: actor.sheet.levelHistory.find(({ spellIds }) =>
				spellIds.includes(spellId),
			)?.classId;
	const spellAbility =
		actor.sheet.spellcastingAbility ??
		(owningClass
			? dnd5e.CLASSES[owningClass]?.spellcastingAbility
			: undefined) ??
		profile.spellcastingAbility;
	if (
		profile.actionBlocked ||
		actor.state.deathSaves.dead ||
		actor.state.hp === 0
	)
		invalid("The character cannot act");
	const baseLevel = choice.spellLevel ?? 0;
	const usesSlot = activity.consumption?.some(
		({ type }) => type === "spellSlot",
	);
	const pactLevel =
		profile.pactMagic && baseLevel && usesSlot
			? (actor.state.maxPactSlots.length
					? actor.state.maxPactSlots
					: actor.state.maxSpellSlots
				).findIndex((max) => max > 0) + 1
			: 0;
	const slotLevel = action.input.slotLevel ?? Math.max(pactLevel, baseLevel);
	if (slotLevel < baseLevel || (action.input.slotLevel && !baseLevel))
		invalid("Invalid slot level");
	if (slotLevel > baseLevel && !usesSlot)
		invalid("Upcasting requires a spell slot");
	if (baseLevel && !profile.armorTrained)
		invalid("Spellcasting requires armor training");
	if (action.input.overrideCosts && !runtime.isGm)
		throw new AppError(
			"FORBIDDEN",
			"Only the GM may override activity costs",
			403,
		);
	const pool =
		action.input.slotPool ??
		(actor.state.pactSlots?.[slotLevel - 1] &&
		!actor.state.spellSlots[slotLevel - 1]
			? "pact"
			: "spell");
	const spent = spendActivityCosts(
		choice,
		actor,
		catalog,
		slotLevel,
		!!action.input.overrideCosts,
		pool,
	);
	const expected = dnd5e.activityTemplate(activity);
	const scoped = await runtime.mapTargets?.({ templateId, expected });
	if (templateId && (!expected || !scoped))
		invalid("The template does not match this activity");
	if (expected && scoped && !templateId)
		invalid("Place the activity template first");
	const encounter = dnd5e.EncounterState.safeParse(runtime.ruleState).data;
	const ids =
		activity.target?.type === "self"
			? [actor.id]
			: templateId && scoped
				? scoped.covered.filter(
						(id) =>
							runtime.isGm ||
							!encounter?.combatants.some(
								(entry) => entry.characterId === id && entry.hidden,
							),
					)
				: action.input.targetIds;
	const targetIds = [...new Set(ids)];
	if (
		targetIds.length > 100 ||
		(activity.target?.count && targetIds.length > activity.target.count)
	)
		invalid("Too many activity targets");
	const targets: Character[] = [];
	for (const id of targetIds) {
		const target = await runtime.findCharacter(id);
		const combatant = encounter?.combatants.find(
			({ characterId }) => characterId === id,
		);
		if (
			!target ||
			(!runtime.isGm &&
				id !== actor.id &&
				(combatant?.hidden ||
					(target.kind === "npc" &&
						(scoped ? !scoped.visible.includes(id) : !combatant))))
		)
			invalid("An activity target is unavailable");
		targets.push(liveReactionCharacter(target, runtime));
	}
	const card: dnd5e.ActivityCard = {
		targets: targets.map(({ id, name }) => ({ id, name })),
		actor: actor.name,
		entry: choice.row.name,
		activity: activity.name ?? activity.type,
		type: activity.type,
		description: activity.description,
		slotLevel: baseLevel ? slotLevel : undefined,
		onSave: activity.type === "save" ? activity.save.onSuccess : undefined,
		attacks: [],
		rolls: [],
		requests: [],
	};
	const notifications: NonNullable<RuleActionResult<State>["checkRequests"]> =
		[];
	let damageAbility: dnd5e.Ability | undefined;
	const damage =
		activity.type === "attack" ||
		activity.type === "damage" ||
		activity.type === "save"
			? (activity.damage ?? [])
			: [];
	if (activity.type === "attack") {
		const knownWeapon = Object.values(catalog.weapons).find(
			({ name }) => name === (activity.name ?? choice.row.name),
		);
		const finesse = knownWeapon?.properties.includes("finesse");
		const ability =
			activity.attack.ability ??
			(activity.attack.source === "spell"
				? (spellAbility ?? "int")
				: activity.attack.type === "ranged" ||
					  (finesse &&
							profile.abilityModifiers.dex > profile.abilityModifiers.str)
					? "dex"
					: "str");
		damageAbility =
			activity.attack.source === "weapon" ||
			activity.attack.source === "unarmed"
				? ability
				: undefined;
		const bonus =
			typeof activity.attack.bonus === "number"
				? activity.attack.bonus
				: typeof activity.attack.bonus === "string" &&
					  /^[+-]?\d+$/.test(activity.attack.bonus)
					? Number(activity.attack.bonus)
					: 0;
		const modifier = dnd5e
			.effectValues(actor.state.effects)
			.number(
				"attackBonus",
				profile.abilityModifiers[ability] +
					(activity.attack.proficient === false
						? 0
						: profile.proficiencyBonus) +
					bonus,
			);
		for (const target of targets.length ? targets : [undefined]) {
			if (
				target &&
				actor.state.effects?.some(
					(effect) =>
						effect.originActorId === target.id &&
						effect.statuses?.includes("charmed"),
				)
			) {
				invalid("A charmed character cannot attack its charmer");
			}
			const mode = modeForAttack(target, ability);
			const rolls = Array.from({ length: mode === "normal" ? 1 : 2 }, () =>
				runtime.random.randomInt(1, 20),
			);
			const roll =
				mode === "disadvantage" ? Math.min(...rolls) : Math.max(...rolls);
			const total = roll + modifier;
			const critical = roll === 20;
			const ac = target
				? dnd5e.deriveCharacter(target.sheet, target.state).armorClass
				: undefined;
			const hit =
				ac === undefined ? undefined : critical || (roll !== 1 && total >= ac);
			card.attacks.push({
				characterId: target?.id,
				name: target?.name,
				rolls,
				total,
				hit,
				critical,
			});
		}
	}
	if (activity.type === "check" || activity.type === "save") {
		if (activity.type === "save" && !targets.length)
			invalid("A saving throw needs a target");
		const dcFormula =
			activity.type === "save" ? activity.save.dc : activity.check.dc;
		const dc =
			typeof dcFormula === "number"
				? dcFormula
				: typeof dcFormula === "string" && /^\d+$/.test(dcFormula)
					? Number(dcFormula)
					: activity.type === "save"
						? 8 +
							profile.proficiencyBonus +
							profile.abilityModifiers[spellAbility ?? "int"]
						: undefined;
		if (dc !== undefined && (!Number.isInteger(dc) || dc < 1 || dc > 40))
			invalid("Activity DC is outside the supported range");
		const skillKey =
			activity.type === "save"
				? "save:" + activity.save.abilities[0]
				: activity.check.skills?.length
					? "skill:" + activity.check.skills[0]
					: "ability:" + activity.check.abilities[0];
		for (const target of targets.length ? targets : [actor]) {
			const id = runtime.newId?.() ?? crypto.randomUUID();
			card.requests.push({
				id,
				characterId: target.id,
				name: target.name,
				skillKey,
				dc,
			});
			notifications.push({
				id,
				characterId: target.id,
				skillKey,
				options: dc === undefined ? undefined : { dc },
			});
		}
	}
	const formulaAbility =
		damageAbility ?? (choice.spellLevel !== undefined ? spellAbility : null);
	const variables = {
		...actorVariables(actor, profile, catalog),
		"@mod": formulaAbility ? profile.abilityModifiers[formulaAbility] : 0,
		"@item.level": slotLevel,
	};
	for (const part of damage) {
		const bands = card.attacks.length
			? [
					...new Set(
						card.attacks
							.filter(
								({ hit }) =>
									runtime.automationLevel !== "full" || hit !== false,
							)
							.map(({ critical }) => critical),
					),
				]
			: [false];
		for (const critical of bands) {
			const base = rollActivityFormula(
				part.formula,
				runtime.random,
				variables,
				critical,
			);
			const scaling = part.scaling;
			const extra =
				scaling?.type === "spellLevel"
					? slotLevel - baseLevel
					: scaling?.type === "characterLevel"
						? [5, 11, 17].filter((level) => actor.sheet.level >= level).length
						: 0;
			const scaled =
				scaling && extra > 0
					? rollActivityFormula(
							scaling.formula,
							runtime.random,
							variables,
							critical,
							extra,
						)
					: { dice: [], total: 0 };
			const mod =
				damageAbility && !part.formula.includes("@mod")
					? profile.abilityModifiers[damageAbility]
					: 0;
			const total = dnd5e
				.effectValues(actor.state.effects)
				.number("damageBonus", base.total + scaled.total + mod);
			card.rolls.push({
				type: part.type,
				dice: [...base.dice, ...scaled.dice],
				total: Math.max(0, total),
				critical,
			});
		}
	}
	if (activity.type === "heal")
		card.rolls.push({
			type: activity.healing.type,
			...rollActivityFormula(
				activity.healing.formula,
				runtime.random,
				variables,
			),
		});
	if (activity.type === "utility" && activity.roll)
		card.rolls.push({
			type: "utility",
			...rollActivityFormula(activity.roll, runtime.random, variables),
		});
	return {
		choice,
		targets,
		card,
		checkRequests: notifications,
		mutations:
			spent === actor.state
				? undefined
				: [{ characterId: actor.id, state: spent, hints: [] }],
		events: [
			{
				kind: "rule",
				ruleKind: "activity-used",
				characterId: actor.id,
				payload: card,
			},
		],
	};
}
