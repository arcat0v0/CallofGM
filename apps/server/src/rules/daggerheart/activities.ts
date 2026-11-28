import { daggerheart as dh, type RuleActionCommand } from "@cogm/shared";
import type { z } from "zod";
import {
	applyDamage,
	canAct,
	changeStress,
	conditionChange,
	markHp,
	restoredHp,
	terminal,
} from "./resources";
import {
	invalid,
	parse,
	participant,
	requireGm,
	rollDamage,
	type Character,
	type Runtime,
} from "./roll";

export function liveModifiers(state: dh.SessionState, runtime: Runtime) {
	const clocks = dh.RuleState.safeParse(runtime.ruleState ?? {});
	return state.modifiers.filter(({ duration, sceneId }) => {
		if (duration.kind === "scene")
			return sceneId !== null && sceneId === sceneActivation(runtime);
		if (duration.kind === "countdown")
			return (
				clocks.success &&
				clocks.data.countdowns.some(
					(clock) => clock.id === duration.countdownId && clock.current > 0,
				)
			);
		return true;
	});
}

function sceneActivation(runtime: Runtime) {
	return runtime.sceneActivationId
		? runtime.sceneActivationId()
		: runtime.sceneId;
}

export function effectiveCharacter(
	character: Character,
	runtime: Runtime,
): Character {
	return {
		...character,
		sheet: dh.applyModifiers(
			character.sheet,
			liveModifiers(character.state, runtime),
		),
	};
}

export function spendModifierUse(state: dh.SessionState, runtime: Runtime) {
	return {
		...state,
		modifiers: liveModifiers(state, runtime).flatMap((modifier) => {
			const { duration } = modifier;
			if (duration.kind !== "uses") return [modifier];
			return duration.remaining <= 1
				? []
				: [
						{
							...modifier,
							duration: { ...duration, remaining: duration.remaining - 1 },
						},
					];
		}),
	};
}

type Source = z.infer<typeof dh.ActivitySource>;
type Effect = z.infer<typeof dh.Effect>;
type Feature = z.infer<typeof dh.Feature>;
type Activity = z.infer<typeof dh.Activity>;
type Choice = dh.EntryReference | { custom: { name: string; data: unknown } };
type Loaded = {
	name?: string;
	description: string;
	effects: Effect[];
	activities: Activity[];
	features?: Feature[];
	hopeFeature?: Feature;
	foundation?: Feature[];
	specialization?: Feature[];
	mastery?: Feature[];
	recallCost?: number;
};

async function sourceData(
	character: Character,
	source: Source,
	runtime: Runtime,
) {
	const { sheet } = character;
	let choice: Choice | null | undefined;
	let type: keyof typeof dh.contentEntrySchemas;
	switch (source.kind) {
		case "domainCard":
			type = "domainCard";
			choice = [...sheet.domainCards.loadout, ...sheet.domainCards.vault].find(
				(card) => dh.domainCardKey(card) === source.key,
			);
			break;
		case "ancestry":
			type = "ancestry";
			choice = sheet.ancestry[source.index]?.entry;
			break;
		case "inventory": {
			const item = sheet.inventory[source.index]?.item;
			if (!item) invalid("Item is not in inventory");
			type = item.type;
			choice = item.entry;
			break;
		}
		case "class":
		case "subclass":
			type = source.kind;
			choice = source.multiclass ? sheet.multiclass?.[type] : sheet[type];
			break;
		default:
			type = source.kind;
			choice = sheet[type];
	}
	if (!choice) invalid("Activity source is not owned by the character");
	const raw =
		"custom" in choice
			? choice.custom.data
			: await runtime.findContentEntry?.(choice.packId, choice.entryId, type);
	return {
		data: parse(dh.contentEntrySchemas[type] as z.ZodType<Loaded>, raw),
		name: "custom" in choice ? choice.custom.name : choice.entryId,
	};
}

function resolveFeature(
	data: Loaded,
	id: string,
	actor: Character,
	source: Source,
) {
	const ancestryFeature =
		source.kind === "ancestry"
			? actor.sheet.ancestry[source.index]?.featureId
			: undefined;
	if (ancestryFeature && ancestryFeature !== id)
		invalid("Ancestry feature is not selected");
	const available = [
		...(data.features ?? []),
		...(data.foundation ?? []),
		...(data.hopeFeature && !(source.kind === "class" && source.multiclass) ? [data.hopeFeature] : []),
	];
	if (source.kind === "subclass" && !source.multiclass) {
		if (actor.sheet.subclassRank !== "foundation") available.push(...(data.specialization ?? []));
		if (actor.sheet.subclassRank === "mastery") available.push(...(data.mastery ?? []));
	}
	return (
		available.find((feature) => feature.id === id) ??
		invalid("Feature is not available")
	);
}

export const isActivityAction = (name: string) =>
	name === "use-activity" || name === "recall-domain-card";

export async function applyActivity(
	command: RuleActionCommand,
	runtime: Runtime,
) {
	const action = parse(dh.ActivityAction, command);
	const base = await participant(runtime, command.characterId);
	if (base.kind === "npc") requireGm(runtime);
	if (!canAct(base.state)) invalid("This character cannot act");
	const actor = effectiveCharacter(base, runtime);
	const state = parse(dh.RuleState, runtime.ruleState ?? {});
	let fear = state.fear.current;
	const changes = new Map<string, Character>([[actor.id, actor]]);
	const result: z.infer<typeof dh.ActivityResolved> = {
		name: "",
		description: "",
		targets: [],
		results: [],
	};
	function write(character: Character, next: dh.SessionState) {
		changes.set(character.id, { ...character, state: next });
	}
	if (action.action === "recall-domain-card") {
		const { key, replace } = action.input;
		const { domainCardStatus } = actor.state;
		if (
			!Object.hasOwn(domainCardStatus, key) ||
			domainCardStatus[key]?.location !== "vault"
		)
			invalid("Card is not in the vault");
		const { data, name } = await sourceData(
			actor,
			{ kind: "domainCard", key },
			runtime,
		);
		const cost = data.recallCost ?? 0;
		if (actor.state.stressMarked + cost > actor.state.stressSlots)
			invalid("Insufficient Stress slots");
		const equipped = Object.keys(domainCardStatus).filter(
			(id) => domainCardStatus[id]?.location === "loadout",
		);
		if (replace && !equipped.includes(replace))
			invalid("Replacement is not in the loadout");
		if (!replace && equipped.length >= 5) invalid("The loadout is full");
		const next = changeStress(actor, cost).state;
		write(actor, {
			...next,
			domainCardStatus: {
				...domainCardStatus,
				[key]: { ...domainCardStatus[key]!, location: "loadout" },
				...(replace
					? {
							[replace]: {
								...domainCardStatus[replace]!,
								location: "vault" as const,
							},
						}
					: {}),
			},
		});
		result.name = name;
		result.results.push({ kind: "recall", amount: cost, target: actor.name });
	} else {
		const { source, featureId, activityId, targetIds } = action.input;
		if (source.kind === "adversary" && actor.kind !== "npc")
			invalid("Adversary activity requires an NPC");
		if (
			source.kind === "domainCard" &&
			(!Object.hasOwn(actor.state.domainCardStatus, source.key) ||
				actor.state.domainCardStatus[source.key]?.location !== "loadout" ||
				actor.state.domainCardStatus[source.key]?.cooldown)
		)
			invalid("The domain card is unavailable");
		const { data, name } = await sourceData(actor, source, runtime);
		if (
			source.kind === "ancestry" &&
			actor.sheet.ancestry[source.index]?.featureId &&
			!featureId
		)
			invalid("Choose the selected ancestry feature");
		const feature = featureId
			? resolveFeature(data, featureId, actor, source)
			: undefined;
		const entry = feature ?? data;
		const activity = activityId
			? entry.activities.find((item) => item.id === activityId)
			: undefined;
		if ((activityId && !activity) || (!activityId && entry.activities.length))
			invalid("Choose an available activity");
		const hope = activity?.cost?.hope ?? feature?.hopeCost ?? 0;
		const stress = activity?.cost?.stress ?? 0;
		const fearCost = activity?.cost?.fear ?? feature?.fearCost ?? 0;
		if (fearCost) requireGm(runtime);
		if (
			hope > actor.state.hope ||
			actor.state.stressMarked + stress > actor.state.stressSlots ||
			fearCost > fear
		)
			invalid("Insufficient activity resources");
		fear -= fearCost;
		const spent = spendModifierUse(changeStress(actor, stress).state, runtime);
		write(actor, { ...spent, hope: spent.hope - hope });
		result.name = activity?.name ?? feature?.name ?? name;
		result.description = activity?.description || entry.description;
		const ids = targetIds.length ? targetIds : [actor.id];
		for (const id of ids) {
			const target =
				changes.get(id) ??
				effectiveCharacter(await participant(runtime, id), runtime);
			if (terminal(target.state))
				invalid("Activity target is no longer active");
			changes.set(id, target);
			result.targets.push(target.name);
		}
		// Source effects are defaults; an explicitly structured activity supplies its own effects.
		for (const effect of activity?.effects.length
			? activity.effects
			: entry.effects) {
			if (effect.type === "resource" && effect.resource === "fear") {
				if (effect.delta < 0) requireGm(runtime);
				if (fear + effect.delta < 0) invalid("Insufficient Fear");
				fear = Math.min(12, fear + effect.delta);
				continue;
			}
			const damage =
				effect.type === "damage"
					? parseDamage(effect, actor, runtime)
					: undefined;
			for (const id of ids) {
				const target = changes.get(id)!;
				const outcome = await applyEffect(
					effect,
					target,
					runtime,
					state,
					damage,
				);
				write(target, outcome.state);
				result.results.push({
					kind: effect.type,
					target: target.name,
					amount: outcome.amount,
				});
			}
		}
	}
	return {
		mutations: [...changes.values()].map((character) => ({
			characterId: character.id,
			state: character.state,
			hints: [],
		})),
		ruleState:
			fear === state.fear.current
				? undefined
				: { ...state, fear: { ...state.fear, current: fear } },
		events: [
			{ kind: "rule" as const, ruleKind: "activity-resolved", payload: result },
		],
	};
}

function parseDamage(
	effect: Extract<Effect, { type: "damage" }>,
	actor: Character,
	runtime: Runtime,
) {
	const input = dh.parseDamageExpression(effect.dice);
	if (!input) invalid("Invalid activity damage expression");
	return rollDamage(
		parse(dh.DamageInput, {
			...input,
			count: input.count * (effect.proficiency ? actor.sheet.proficiency : 1),
		}),
		runtime.random,
	).total;
}

async function applyEffect(
	effect: Effect,
	target: Character,
	runtime: Runtime,
	ruleState: dh.RuleState,
	damage?: number,
): Promise<{ state: dh.SessionState; amount?: number }> {
	const { state } = target;
	switch (effect.type) {
		case "damage": {
			const enemy =
				target.kind === "npc"
					? await sourceData(target, { kind: "adversary" }, runtime).catch(
							(error) => {
								if (target.sheet.adversary) throw error;
								return null;
							},
						)
					: null;
			const thresholds = enemy
				? dh.AdversaryEntry.parse(enemy.data).thresholds
				: target.sheet.damageThresholds;
			const applied = applyDamage(
				target,
				{
					amount: damage ?? 0,
					type: effect.damageType,
					direct: effect.direct,
					armor: false,
				},
				thresholds,
				ruleState.massiveDamage && target.kind === "pc",
			);
			return { state: applied.state, amount: applied.result.hpMarked };
		}
		case "heal": {
			const next = restoredHp(state, effect.amount);
			return { state: next, amount: state.hpMarked - next.hpMarked };
		}
		case "condition":
			return {
				state: conditionChange(state, {
					kind: "standard",
					condition: effect.condition,
					active: !effect.remove,
				}),
			};
		case "modifier": {
			if (effect.duration.kind === "scene" && !sceneActivation(runtime))
				invalid("Scene duration requires an active scene");
			if (
				effect.duration.kind === "countdown" &&
				!ruleState.countdowns.some(
					(clock) =>
						clock.id ===
							(effect.duration as { countdownId: string }).countdownId &&
						clock.current > 0 &&
						clock.type !== "looping",
				)
			)
				invalid("Choose an active non-looping countdown");
			const modifiers = liveModifiers(state, runtime);
			if (modifiers.length >= 100) invalid("Too many active modifiers");
			return {
				state: {
					...state,
					modifiers: [
						...modifiers,
						{
							field: effect.field,
							delta: effect.delta,
							duration: effect.duration,
							sceneId: sceneActivation(runtime) ?? null,
						},
					],
				},
				amount: effect.delta,
			};
		}
		case "resource": {
			const { delta, resource } = effect;
			switch (resource) {
				case "stress": {
					const next = changeStress(target, delta);
					return { state: next.state, amount: next.result.delta };
				}
				case "hp":
					return {
						state:
							delta >= 0 ? markHp(target, delta) : restoredHp(state, -delta),
						amount: delta,
					};
				case "hope": {
					if (state.hope + delta < 0) invalid("Insufficient Hope");
					const hope = Math.min(state.maxHope, state.hope + delta);
					return { state: { ...state, hope }, amount: hope - state.hope };
				}
				case "armor": {
					const armorSlotsUsed = Math.max(
						0,
						Math.min(state.armorSlots, state.armorSlotsUsed + delta),
					);
					return {
						state: { ...state, armorSlotsUsed },
						amount: armorSlotsUsed - state.armorSlotsUsed,
					};
				}
				case "fear":
					return { state };
			}
		}
	}
}
