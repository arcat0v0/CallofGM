import { dnd5r } from "@cogm/shared";
import { AppError } from "@/platform/errors/app-error";
import type { RandomSource } from "@/platform/ports";
import { parseDiceExpression, rollDice } from "@/rules/dice-engine";
import type {
	RuleActionResult,
	RuleRuntime,
	RuntimeCharacter,
} from "../rule-system";

type State = dnd5r.SessionState;
type Character = RuntimeCharacter<dnd5r.CharacterSheet, State>;
type Runtime = RuleRuntime<dnd5r.CharacterSheet, State>;
type Action = Extract<dnd5r.Action, { action: "activity-use" }>;
type Roll = dnd5r.ActivityCard["rolls"][number];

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
		const parsed = parseDiceExpression(term);
		const count = parsed.count * repeat * (critical ? 2 : 1);
		if (count > 100) invalid("Too many dice in activity formula");
		const rolled = rollDice({ ...parsed, count }, random);
		dice.push(...rolled.rolls);
		total += sign * rolled.total;
	}
	return { dice, total };
}

function checkConsumption(
	choice: dnd5r.ActivityChoice,
	actor: Character,
	catalog: dnd5r.DndCatalog,
	slotLevel: number,
) {
	const spent = new Map<string, number>();
	for (const cost of choice.activity.consumption ?? []) {
		const local = choice.row.entryId;
		const ref = "item" in cost ? cost.item : undefined;
		const source =
			ref &&
			catalog.entries.get(
				(ref.packId ?? choice.row.packId) + "/" + ref.entryId,
			);
		const usesKey =
			cost.type === "uses" && cost.pool === "activity"
				? choice.id
				: (ref?.entryId ?? local);
		const [key, available] =
			cost.type === "spellSlot"
				? [
						"slot:" +
							(choice.spellLevel ? slotLevel : (cost.level ?? slotLevel)),
						actor.state.spellSlots[
							(choice.spellLevel ? slotLevel : (cost.level ?? slotLevel)) - 1
						] ?? 0,
					]
				: cost.type === "ammo"
					? [
							"ammo:" + (source?.name ?? ""),
							source
								? actor.sheet.inventory
										.filter(({ name }) => name === source.name)
										.reduce((total, item) => total + item.quantity, 0)
								: 0,
						]
					: cost.type === "resource"
						? [
								cost.resourceId,
								actor.state.resources[cost.resourceId]?.current ?? 0,
							]
						: [usesKey, actor.state.resources[usesKey]?.current ?? 0];
		const needed = (spent.get(key) ?? 0) + cost.amount;
		if (needed > available) invalid("Activity has insufficient " + cost.type);
		spent.set(key, needed);
	}
}

export async function executeActivity(
	action: Action,
	actor: Character,
	runtime: Runtime,
	catalog: dnd5r.DndCatalog,
	modeForAttack: (
		target: Character | undefined,
		ability: dnd5r.Ability,
	) => dnd5r.RollMode,
): Promise<RuleActionResult<State>> {
	const { source, activityId, templateId } = action.input;
	const choice = dnd5r
		.sheetActivities(actor.sheet, catalog)
		.find(
			({ row, id }) =>
				row.packId === source.packId &&
				row.entryId === source.entryId &&
				id === activityId,
		);
	if (!choice) invalid("This activity does not belong to the character");
	const { activity } = choice;
	if (activity.type === "summon")
		invalid("Summoning requires manual resolution");
	const profile = dnd5r.deriveCharacter(actor.sheet, catalog, actor.state);
	if (
		profile.actionBlocked ||
		actor.state.deathSaves.dead ||
		actor.state.hp === 0
	)
		invalid("The character cannot act");
	const baseLevel = choice.spellLevel ?? 0;
	const slotLevel = action.input.slotLevel ?? baseLevel;
	if (slotLevel < baseLevel || (action.input.slotLevel && !baseLevel))
		invalid("Invalid slot level");
	if (
		slotLevel > baseLevel &&
		!activity.consumption?.some(({ type }) => type === "spellSlot")
	)
		invalid("Upcasting requires a spell slot");
	if (baseLevel && !profile.armorTrained)
		invalid("Spellcasting requires armor training");
	checkConsumption(choice, actor, catalog, slotLevel);
	const expected = dnd5r.activityTemplate(activity);
	const scoped = await runtime.mapTargets?.({ templateId, expected });
	if (templateId && (!expected || !scoped))
		invalid("The template does not match this activity");
	if (expected && scoped && !templateId)
		invalid("Place the activity template first");
	const encounter = dnd5r.EncounterState.safeParse(runtime.ruleState).data;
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
		targets.push(target);
	}
	const card: dnd5r.ActivityCard = {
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
	let damageAbility: dnd5r.Ability | undefined;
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
				? (profile.spellcastingAbility ?? "int")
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
		const modifier =
			dnd5r
				.effectValues(actor.state.effects)
				.number(
					"attackBonus",
					profile.abilityModifiers[ability] +
						(activity.attack.proficient === false
							? 0
							: profile.proficiencyBonus) +
						bonus,
				) + profile.exhaustionPenalty;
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
				? dnd5r.deriveCharacter(target.sheet, catalog, target.state).armorClass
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
						? (profile.spellSaveDc ??
							8 + profile.proficiencyBonus + profile.abilityModifiers.int)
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
		damageAbility ??
		(choice.spellLevel !== undefined ? profile.spellcastingAbility : null);
	const variables = {
		"@mod": formulaAbility ? profile.abilityModifiers[formulaAbility] : 0,
		"@prof": profile.proficiencyBonus,
		"@item.level": slotLevel,
	};
	for (const part of damage) {
		const bands = card.attacks.length
			? [...new Set(card.attacks.map(({ critical }) => critical))]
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
			const total = dnd5r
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
		checkRequests: notifications,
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
