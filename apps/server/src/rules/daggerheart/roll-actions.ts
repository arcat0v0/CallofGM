import { automateDamage } from "./automated-damage";
import { daggerheart as dh, type RuleActionCommand } from "@cogm/shared";
import {
	unsupportedRuleAction,
	type CheckInput,
	type RuleActionResult,
} from "../rule-system";
import {
	type Character,
	type Runtime,
	experienceModifier,
	invalid,
	parse,
	participant,
	requireGm,
	rollDamage,
	rollDuality,
	settleDuality,
	spendHope,
} from "./roll";
import { canAct, terminal, viewConditions } from "./resources";
import { effectiveCharacter, spendModifierUse } from "./activities";

export async function adversary(character: Character, runtime: Runtime) {
	const entry = character.sheet.adversary;
	if (!entry) return null;
	return parse(
		dh.AdversaryEntry,
		"custom" in entry
			? entry.custom.data
			: await runtime.findContentEntry?.(
					entry.packId,
					entry.entryId,
					"adversary",
				),
	);
}

async function prepareAttack(
	character: Character,
	runtime: Runtime,
	targetId: string,
	slot: "primary" | "secondary",
	options: dh.RollOptions,
	spellcastSource?: "primary" | "multiclass",
) {
	const entry =
		slot === "primary"
			? character.sheet.primaryWeapon
			: character.sheet.secondaryWeapon;
	if (!entry) invalid("No weapon equipped");
	const weapon = parse(
		dh.WeaponEntry,
		"custom" in entry
			? entry.custom.data
			: await runtime.findContentEntry?.(entry.packId, entry.entryId, "weapon"),
	);
	let trait: dh.Trait;
	if (weapon.trait === "spellcast") {
		const choices = spellcastSource === "primary"
			? [character.sheet.subclass]
			: spellcastSource === "multiclass"
				? [character.sheet.multiclass?.subclass]
				: [character.sheet.subclass, character.sheet.multiclass?.subclass];
		const possibleTraits = await Promise.all(choices.map(async subclass => {
			if (!subclass) return undefined;
			const raw = "custom" in subclass
				? subclass.custom.data
				: await runtime.findContentEntry?.(subclass.packId, subclass.entryId, "subclass");
			const data = dh.SubclassEntry.safeParse(raw);
			return data.success ? data.data.spellcastTrait : undefined;
		}));
		trait = options.trait && possibleTraits.includes(options.trait)
			? options.trait
			: possibleTraits.find(candidate => candidate !== undefined) ?? invalid("A spellcasting trait is required");
	} else trait = weapon.trait;
	const target = effectiveCharacter(
		await participant(runtime, targetId),
		runtime,
	);
	if (terminal(target.state) || target.state.deathStatus === "unconscious")
		invalid("The target cannot be attacked");
	const conditions = viewConditions(target.state);
	const enemy = target.kind === "npc" ? await adversary(target, runtime) : null;
	const expression = dh.parseDamageExpression(weapon.damageDice);
	if (!expression) invalid("Invalid weapon damage");
	const damage = parse(dh.TypedDamageInput, {
		...expression,
		count: character.sheet.proficiency * expression.count,
		damageType: weapon.damageType,
	});
	return {
		options: {
			...options,
			advantage: options.advantage + Number(conditions.includes("vulnerable")),
			disadvantage:
				options.disadvantage + Number(conditions.includes("hidden")),
			trait,
			difficulty: enemy?.difficulty ?? target.sheet.evasion,
		},
		damage,
		target,
		thresholds: enemy?.thresholds ?? target.sheet.damageThresholds,
	};
}

export async function prepareCheck(
	character: Character,
	skillKey: string,
	input: CheckInput,
	runtime: Runtime,
) {
	if (!canAct(character.state)) invalid("This character cannot act");
	if (skillKey === "attack") {
		const { targetId, weapon, spellcastSource, ...options } = parse(
			dh.AttackInput,
			input?.options,
		);
		experienceModifier(character, options);
		return {
			mode: skillKey,
			...(await prepareAttack(character, runtime, targetId, weapon, options, spellcastSource)),
		} as const;
	}
	if (skillKey !== "action" && skillKey !== "reaction") unsupportedRuleAction();
	const options = parse(dh.RollOptions, input?.options ?? {});
	experienceModifier(character, options);
	return { mode: skillKey, options, damage: null } as const;
}

export async function resolveDaggerheartCheck(
	character: Character,
	skillKey: string,
	input: CheckInput,
	runtime: Runtime,
) {
	const prepared = await prepareCheck(character, skillKey, input, runtime);
	const rolled = rollDuality(
		character,
		prepared.mode,
		prepared.options,
		runtime.random,
	);
	if (rolled.success && prepared.damage) {
		rolled.damage = {
			...rollDamage(
				prepared.damage,
				runtime.random,
				rolled.outcome === "critical",
			),
			damageType: prepared.damage.damageType,
		};
	}
	const state = parse(dh.RuleState, runtime.ruleState ?? {});
	const settled = settleDuality(rolled, character, state);
	const auto = prepared.mode === "attack" && rolled.damage
		? automateDamage(prepared.target.id === character.id ? { ...prepared.target, state: settled.mutation.state } : prepared.target,
			{ amount: rolled.damage.total, type: prepared.damage.damageType }, runtime, prepared.thresholds)
		: {};
	return {
		...auto,
		result: settled.result,
		mutations: [...[settled.mutation].filter((entry) => !auto.mutations?.some(({ characterId }) => entry.characterId === characterId)), ...auto.mutations ?? []],
		ruleState: settled.ruleState !== state ? settled.ruleState : undefined,
	};
}

function checkEvent(character: Character, result: dh.DualityResult) {
	return {
		kind: "check",
		characterId: character.id,
		skillKey: result.mode,
		result,
	} as const;
}

function customEvent(ruleKind: string, character: Character, payload: unknown) {
	return {
		kind: "rule",
		ruleKind,
		characterId: character.id,
		payload,
	} as const;
}

async function otherPcs(runtime: Runtime, leader: Character, ids: string[]) {
	if (
		leader.kind !== "pc" ||
		ids.includes(leader.id) ||
		new Set(ids).size !== ids.length
	)
		invalid("Expected distinct player characters");
	const others = await Promise.all(
		ids.map(async (id) =>
			effectiveCharacter(await participant(runtime, id), runtime),
		),
	);
	if (others.some((other) => other.kind !== "pc" || !canAct(other.state)))
		invalid("Expected player characters");
	return others;
}

export async function applyRollAction(
	command: RuleActionCommand,
	runtime: Runtime,
): Promise<RuleActionResult<dh.SessionState>> {
	if (
		!dh.RollAction.options.some(
			(option) => option.shape.action.value === command.action,
		)
	)
		unsupportedRuleAction();
	const action = parse(dh.RollAction, command);
	const character = effectiveCharacter(
		await participant(runtime, command.characterId),
		runtime,
	);
	if (!canAct(character.state)) invalid("This character cannot act");
	if (action.action === "damage-roll") {
		const damage = rollDamage(action.input, runtime.random);
		return { events: [customEvent("damage-rolled", character, damage)] };
	}
	if (action.action === "adversary-attack") {
		requireGm(runtime);
		const target = effectiveCharacter(
			await participant(runtime, action.input.targetId),
			runtime,
		);
		if (character.kind !== "npc" || target.kind !== "pc")
			invalid("Expected an adversary attacking a PC");
		if (terminal(target.state) || target.state.deathStatus === "unconscious")
			invalid("The target cannot be attacked");
		const enemy = await adversary(character, runtime);
		const die = runtime.random.randomInt(1, 20);
		const total = die + (enemy?.attackModifier ?? action.input.bonus);
		const success = total >= target.sheet.evasion;
		const attack = enemy?.attack;
		const damageInput = attack
			? dh.parseDamageExpression(attack.damageDice)
			: action.input.damage;
		if (attack && !damageInput) invalid("Invalid adversary damage");
		const damage =
			success && damageInput
				? {
						...rollDamage(damageInput, runtime.random),
						damageType: attack?.damageType,
					}
				: undefined;
		const auto = damage ? automateDamage(target, { amount: damage.total, type: damage.damageType ?? "physical" }, runtime) : {};
		const mutations = [
			...(character.state.modifiers.length ? [{
				characterId: character.id, state: spendModifierUse(character.state, runtime), hints: [],
			}] : []),
			...auto.mutations ?? [],
		];
		return {
			...auto,
			mutations: mutations.length ? mutations : undefined,
			events: [
				...auto.events ?? [],
				customEvent("adversary-attack-rolled", character, {
					die,
					total,
					target: target.sheet.evasion,
					success,
					damage,
				}),
			],
		};
	}

	const state = parse(dh.RuleState, runtime.ruleState ?? {});
	if (action.action === "tag-team-choose") {
		const pending = Object.hasOwn(state.pendingTagTeams, character.id)
			? state.pendingTagTeams[character.id]
			: undefined;
		if (!pending) invalid("No pending Tag Team roll");
		const partner = await participant(runtime, pending.partnerId);
		const selected = pending[action.input.choice];
		const first = settleDuality(selected, character, state, 0);
		const second = settleDuality(selected, partner, first.ruleState, 0);
		const next = {
			...second.ruleState,
			pendingTagTeams: { ...state.pendingTagTeams },
		};
		delete next.pendingTagTeams[character.id];
		const pair = pending.damage;
		const damageType =
			pair?.[0].damageType === pair?.[1].damageType
				? pair?.[0].damageType
				: action.input.damageType;
		if (pair && selected.success && !damageType)
			invalid("Choose a damage type for the combined attack");
		const damage =
			pair && selected.success
				? {
						parts: pair.map((input) =>
							rollDamage(
								input,
								runtime.random,
								selected.outcome === "critical",
							),
						),
						damageType,
					}
				: undefined;
		return {
			ruleState: next,
			mutations: [first.mutation, second.mutation],
			events: [
				customEvent("tag-team-resolved", character, {
					result: {
						...first.result,
						fearDelta: first.result.fearDelta + second.result.fearDelta,
					},
					partnerHopeDelta: second.result.hopeDelta,
					selected: action.input.choice,
					damage: damage && {
						...damage,
						total: damage.parts.reduce((sum, part) => sum + part.total, 0),
					},
				}),
			],
		};
	}

	requireGm(runtime);
	if (action.action === "tag-team-start") {
		if (state.tagTeamUsed.includes(character.id))
			invalid("This character already initiated a Tag Team roll");
		const [partner] = await otherPcs(runtime, character, [
			action.input.partnerId,
		]);
		if (!partner) invalid("Expected a partner");
		const attack = action.input.attack;
		const [left, right] = await Promise.all([
			attack
				? prepareAttack(
						character,
						runtime,
						attack.targetId,
						attack.initiatorWeapon,
						action.input.initiator,
					)
				: { options: action.input.initiator, damage: undefined },
			attack
				? prepareAttack(
						partner,
						runtime,
						attack.targetId,
						attack.partnerWeapon,
						action.input.partner,
					)
				: { options: action.input.partner, damage: undefined },
		]);
		const difficulty = left.options.difficulty ?? right.options.difficulty;
		if (
			left.options.difficulty !== undefined &&
			right.options.difficulty !== undefined &&
			left.options.difficulty !== right.options.difficulty
		)
			invalid("Tag Team rolls share a difficulty");
		experienceModifier(character, left.options, 3);
		experienceModifier(partner, right.options);
		const initiator = rollDuality(
			character,
			attack ? "attack" : "action",
			{ ...left.options, difficulty },
			runtime.random,
		);
		const partnerRoll = rollDuality(
			partner,
			attack ? "attack" : "action",
			{ ...right.options, difficulty },
			runtime.random,
		);
		const pending = {
			initiator,
			partner: partnerRoll,
			partnerId: partner.id,
			damage:
				left.damage && right.damage
					? ([left.damage, right.damage] as const)
					: undefined,
		};
		return {
			mutations: [
				spendHope(
					{ ...character, state: spendModifierUse(character.state, runtime) },
					3 + initiator.experienceCost,
				),
				spendHope(
					{ ...partner, state: spendModifierUse(partner.state, runtime) },
					partnerRoll.experienceCost,
				),
			],
			ruleState: {
				...state,
				tagTeamUsed: [...state.tagTeamUsed, character.id],
				pendingTagTeams: { ...state.pendingTagTeams, [character.id]: pending },
			},
			events: [customEvent("tag-team-started", character, pending)],
			replyPayload: pending,
		};
	}

	const { leader } = action.input;
	experienceModifier(character, leader);
	const helpers =
		action.action === "help-roll"
			? await otherPcs(runtime, character, action.input.helperIds)
			: [];
	if (helpers.some((helper) => helper.state.hope < 1))
		invalid("A helper has insufficient Hope");
	const helperDice = helpers.map(() => runtime.random.randomInt(1, 6));
	const reactions = [];
	if (action.action === "group-roll") {
		const pcs = await otherPcs(
			runtime,
			character,
			action.input.participants.map((entry) => entry.characterId),
		);
		for (const [index, pc] of pcs.entries()) {
			const options = action.input.participants[index]!.options;
			const difficulty = options.difficulty ?? leader.difficulty;
			if (difficulty === undefined)
				invalid("Group reactions require a difficulty");
			const rolled = rollDuality(
				pc,
				"reaction",
				{ ...options, difficulty },
				runtime.random,
			);
			reactions.push({ pc, ...settleDuality(rolled, pc, state) });
		}
	}
	const groupModifier = reactions.reduce(
		(sum, member) => sum + (member.result.success ? 1 : -1),
		0,
	);
	const rolled = rollDuality(
		character,
		"action",
		leader,
		runtime.random,
		helperDice,
		groupModifier,
	);
	const settled = settleDuality(rolled, character, state);
	return {
		ruleState: settled.ruleState !== state ? settled.ruleState : undefined,
		mutations: [
			...helpers.map((helper) => spendHope(helper, 1)),
			...reactions.map(({ mutation }) => ({
				...mutation,
				state: spendModifierUse(mutation.state, runtime),
			})),
			{
				...settled.mutation,
				state: spendModifierUse(settled.mutation.state, runtime),
			},
		],
		events: [
			...reactions.map((member) => checkEvent(member.pc, member.result)),
			checkEvent(character, settled.result),
			customEvent(
				action.action === "group-roll" ? "group-rolled" : "help-rolled",
				character,
				{ groupModifier, helperDice },
			),
		],
	};
}
