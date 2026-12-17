import { liveReactionCharacter } from "./reactions";
import {
	coverFromOcclusion,
	resolveRelationCover,
	resolveRelationDistanceFeet,
} from "../dnd-map-spatial";
import { expandProjectileTargets, resolveProjectilePlan } from "./projectiles";
import { dnd5r } from "@cogm/shared";
import { AppError } from "@/platform/errors/app-error";
import type { RandomSource } from "@/platform/ports";
import { activityCapacity, rollActivityFormula } from "../dnd-activity-formula";
export { rollActivityFormula } from "../dnd-activity-formula";
import type {
	RuleActionResult,
	RuleRuntime,
	RuntimeCharacter,
} from "../rule-system";

type State = dnd5r.SessionState;
type Character = RuntimeCharacter<dnd5r.CharacterSheet, State>;
type Runtime = RuleRuntime<dnd5r.CharacterSheet, State>;
type Action = Extract<dnd5r.Action, { action: "activity-use" }>;

function invalid(message: string): never {
	throw new AppError("DND_ACTIVITY_INVALID", message, 400);
}

const SRD_HEALING_UPCAST: Record<string, string> = {
	aid: "5",
	"conjure celestial": "1d12",
	"cure wounds": "2d8",
	"false life": "5",
	heal: "10",
	"healing word": "2d4",
	"mass cure wounds": "1d8",
	"mass healing word": "1d4",
	"prayer of healing": "1d8",
};

function scalingExtra(
	scaling: dnd5r.DamagePart["scaling"] | undefined,
	baseFormula: string,
	slotLevel: number,
	baseLevel: number,
	characterLevel: number,
): number {
	if (!scaling) return 0;
	if (scaling.type === "spellLevel") {
		if (/@item\.level\b/i.test(baseFormula)) return 0;
		return Math.max(0, slotLevel - baseLevel);
	}
	return [5, 11, 17].filter((level) => characterLevel >= level).length;
}

function srdHealingScaling(
	choice: dnd5r.ActivityChoice,
): dnd5r.DamagePart["scaling"] | undefined {
	if (choice.spellLevel === undefined) return undefined;
	const key = (choice.row.originalName ?? choice.row.name).trim().toLowerCase();
	const formula = SRD_HEALING_UPCAST[key];
	return formula ? { type: "spellLevel", formula } : undefined;
}

type Uses = NonNullable<dnd5r.ActivityChoice["activity"]["uses"]>;

function usesFor(row: dnd5r.CatalogRow): Uses | undefined {
	return (row.data as { uses?: Uses }).uses;
}

function actorVariables(actor: Character, profile: dnd5r.DerivedCharacter, catalog: dnd5r.DndCatalog) {
	const classes = dnd5r.classProfiles(actor.sheet, catalog);
	return {
		"@prof": profile.proficiencyBonus,
		...(classes.length ? Object.fromEntries(classes.map(({ row, selection }) =>
			["@classes." + row.name.toLowerCase() + ".levels", selection.level]))
			: { ["@classes." + actor.sheet.classId + ".levels"]: actor.sheet.level }),
		...Object.fromEntries(Object.entries(profile.abilityModifiers)
			.map(([ability, mod]) => ["@abilities." + ability + ".mod", mod])),
	};
}

function capacity(uses: Uses, actor: Character, catalog: dnd5r.DndCatalog) {
	if (typeof uses.max === "number") return uses.max;
	const profile = dnd5r.deriveCharacter(actor.sheet, catalog, actor.state);
	return activityCapacity(uses.max, actorVariables(actor, profile, catalog));
}

export function spendActivityCosts(
	choice: dnd5r.ActivityChoice,
	actor: Character,
	catalog: dnd5r.DndCatalog,
	slotLevel: number,
	override: boolean,
	pool: "spell" | "pact" = "spell",
	ammoMultiplier = 1,
): { state: State; ammoSpent?: dnd5r.ActivityCard["ammoSpent"] } {
	const costs = choice.activity.consumption;
	if (override || !costs?.length) return { state: actor.state };
	const next = { ...actor.state, spellSlots: actor.state.spellSlots.slice(), resources: { ...actor.state.resources } };
	let ammoSummary: dnd5r.ActivityCard["ammoSpent"];
	function spend(current: number, cost: NonNullable<typeof costs>[number], amount = cost.amount) {
		if (current < amount) invalid("Activity has insufficient " + cost.type);
		return current - amount;
	}
	for (const cost of costs) {
		if (cost.type === "spellSlot") {
			const index = (choice.spellLevel ? slotLevel : (cost.level ?? slotLevel)) - 1;
			if (pool === "pact") {
				const slots = next.pactSlots?.slice() ?? [];
				slots[index] = spend(slots[index] ?? 0, cost);
				next.pactSlots = slots;
			} else next.spellSlots[index] = spend(next.spellSlots[index] ?? 0, cost);
		} else if (cost.type === "resource") {
			const resource = Object.hasOwn(next.resources, cost.resourceId) ? next.resources[cost.resourceId] : undefined;
			if (!resource) invalid("Activity resource is unavailable");
			next.resources[cost.resourceId] = { ...resource, current: spend(resource.current, cost) };
		} else {
			const ref = cost.item;
			const row = ref ? catalog.entries.get((ref.packId ?? choice.row.packId) + "/" + ref.entryId) : choice.row;
			if (!row || (cost.type === "ammo" && !ref)) invalid("Activity item is unavailable");
			const itemKey = row.packId + "/" + row.entryId;
			if (cost.type === "ammo") {
				const original = row.originalName ?? row.name;
				const quantity = dnd5r.remainingInventory(actor.sheet, catalog, next.ammoSpent)
					.filter(({ name }) => name === row.name || name === original)
					.reduce((sum, item) => sum + item.quantity, 0);
				const required = cost.amount * Math.max(1, ammoMultiplier);
				const remaining = spend(quantity, cost, required);
				const spent = next.ammoSpent?.[itemKey] ?? 0;
				next.ammoSpent = { ...next.ammoSpent, [itemKey]: spent + required };
				ammoSummary = { name: row.name, amount: required, remaining };
			} else {
				const resourceKey = (row.originalName ?? row.name).toLowerCase().replace(/[^a-z0-9]+/g, "-");
				const resource = row.type === "feat" && cost.pool === "item" && Object.hasOwn(next.resources, resourceKey)
					? next.resources[resourceKey]
					: undefined;
				if (resource) {
					next.resources[resourceKey] = { ...resource, current: spend(resource.current, cost) };
					continue;
				}
				const activityPool = cost.pool === "activity";
				const key = activityPool ? itemKey + "/" + choice.id : itemKey;
				const uses = activityPool ? choice.activity.uses : usesFor(row);
				if (!uses) {
					if (!activityPool && dnd5r.isRuntimeSpellPoolEntry(row.entryId)) {
						const current = next.itemUses?.[key] ?? 0;
						next.itemUses = { ...next.itemUses, [key]: spend(current, cost) };
						continue;
					}
					invalid("Activity uses pool is unavailable");
				}
				const current = next.itemUses?.[key] ?? capacity(uses, actor, catalog);
				next.itemUses = { ...next.itemUses, [key]: spend(current, cost) };
			}
		}
	}
	return { state: next, ammoSpent: ammoSummary };
}

export function recoverItemUses(
	actor: Character,
	catalog: dnd5r.DndCatalog,
	random: RandomSource,
	period: "shortRest" | "longRest" | dnd5r.ItemRechargePeriod,
) {
	if (!actor.state.itemUses) return undefined;
	const definitions = new Map<string, Uses>();
	for (const row of catalog.entries.values()) {
		const uses = usesFor(row);
		if (uses) definitions.set(row.packId + "/" + row.entryId, uses);
	}
	for (const { row, id, activity } of dnd5r.sheetActivities(actor.sheet, catalog)) {
		if (activity.uses) definitions.set(row.packId + "/" + row.entryId + "/" + id, activity.uses);
	}
	return Object.fromEntries(Object.entries(actor.state.itemUses).map(([key, current]) => {
		const uses = definitions.get(key);
		if (!uses) return [key, current];
		const periods = [uses.recharge, ...uses.additionalRecharge ?? []];
		const recharge = periods.find((rule) => rule?.type === period)
			?? (period === "longRest" ? periods.find((rule) => rule?.type === "shortRest") : undefined);
		if (!recharge) return [key, current];
		const max = capacity(uses, actor, catalog);
		if (current >= max) return [key, max];
		if (recharge.type === "roll")
			return [key, random.randomInt(1, 6) >= recharge.minimum ? max : current];
		const recovered = recharge.formula
			? rollActivityFormula(recharge.formula, random, actorVariables(actor, dnd5r.deriveCharacter(actor.sheet, catalog, actor.state), catalog)).total
			: max;
		return [key, Math.min(max, current + Math.max(0, recovered))];
	}));
}

export async function executeActivity(
	action: Action,
	actor: Character,
	runtime: Runtime,
	catalog: dnd5r.DndCatalog,
	modeForAttack: (
		target: Character | undefined,
		ability: dnd5r.Ability,
		options?: {
			supplied?: dnd5r.RollMode;
			distanceFeet?: number;
			extraDisadvantage?: boolean;
		},
	) => dnd5r.RollMode,
): Promise<RuleActionResult<State> & {
	choice: dnd5r.ActivityChoice;
	targets: Character[];
	card: dnd5r.ActivityCard;
}> {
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
	if (choice.spellLevel !== undefined && activity.duration?.concentration
		&& actor.state.concentration && !action.input.replaceConcentration)
		invalid("Confirm replacing the existing concentration");
	const lifecycle = dnd5r.activityLifecycleStatus(choice, actor.state);
	if (lifecycle && !lifecycle.ready) {
		if (lifecycle.reason === "maxRounds")
			invalid("Delayed Blast Fireball has reached its maximum duration");
		if (lifecycle.reason === "noDuplicates")
			invalid("No illusory duplicates remain");
		if (lifecycle.reason === "exhausted")
			invalid("Activity has no remaining uses");
		invalid("Cast the spell first before using this activity");
	}
	const profile = dnd5r.deriveCharacter(actor.sheet, catalog, actor.state);
	const spellAbility = dnd5r.classProfiles(actor.sheet, catalog).find(({ selection }) =>
		selection.spells?.some((ref) => dnd5r.entryKey(ref) === dnd5r.entryKey(choice.row)))?.progress?.ability
		?? profile.spellcastingAbility;
	if (
		profile.actionBlocked ||
		actor.state.deathSaves.dead ||
		actor.state.hp === 0
	)
		invalid("The character cannot act");
	const baseLevel = choice.spellLevel ?? 0;
	const usesSlot = activity.consumption?.some(({ type }) => type === "spellSlot");
	const pactLevel = profile.pactMagic && baseLevel && usesSlot
		? (actor.state.maxPactSlots ?? actor.state.maxSpellSlots).findIndex((max) => max > 0) + 1
		: 0;
	const slotLevel = action.input.slotLevel ?? Math.max(pactLevel, baseLevel);
	if (slotLevel < baseLevel || (action.input.slotLevel && !baseLevel))
		invalid("Invalid slot level");
	if (slotLevel > baseLevel && !usesSlot)
		invalid("Upcasting requires a spell slot");
	if (baseLevel && !profile.armorTrained)
		invalid("Spellcasting requires armor training");
	if (action.input.overrideCosts && !runtime.isGm)
		throw new AppError("FORBIDDEN", "Only the GM may override activity costs", 403);
	const pool = action.input.slotPool
		?? (actor.state.pactSlots?.[slotLevel - 1] && !actor.state.spellSlots[slotLevel - 1] ? "pact" : "spell");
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
	const projectilePlan =
		activity.target?.type !== "self" && !(templateId && scoped)
			? resolveProjectilePlan(choice, actor, slotLevel, action.input.allocations, ids)
			: undefined;
	const targetIds = projectilePlan ? projectilePlan.targetIds : [...new Set(ids)];
	if (
		targetIds.length > 100 ||
		(!projectilePlan && activity.target?.count && targetIds.length > activity.target.count)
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
	const spatial =
		targets.length || templateId
			? await runtime.mapSpatial?.({
					originCharacterId: actor.id,
					targetCharacterIds: targets.map(({ id }) => id),
					templateId,
				})
			: null;
	const range = dnd5r.rangeInFeet(activity.range);
	const isRangedAttack =
		activity.type === "attack" && activity.attack.type === "ranged";
	const classifyRange = (
		distance: number | undefined,
		enforceRange: boolean,
	): dnd5r.RangeBand | undefined => {
		if (distance === undefined) return undefined;
		if (range) {
			const maxRange = range.long ?? range.normal;
			if (enforceRange && distance > maxRange)
				invalid("Target is out of activity range");
			if (range.long !== undefined && distance > range.normal) return "long";
			if (isRangedAttack && distance <= 5) return "close";
			return "normal";
		}
		if (isRangedAttack && distance <= 5) return "close";
		return undefined;
	};
	const distanceFor = (targetId?: string): number | undefined =>
		templateId
			? resolveRelationDistanceFeet(spatial?.templateOrigin, action.input.distanceFeet)
			: resolveRelationDistanceFeet(
					targetId ? spatial?.targets[targetId] : undefined,
					action.input.distanceFeet,
				);
	const rangeBandFor = (targetId?: string): dnd5r.RangeBand | undefined =>
		classifyRange(
			distanceFor(targetId),
			!templateId || activity.range?.type !== "self",
		);
	if (templateId) {
		classifyRange(distanceFor(), activity.range?.type !== "self");
		if (
			activity.range?.type !== "self" &&
			spatial?.templateOrigin &&
			coverFromOcclusion(spatial.templateOrigin.occlusion) === "total"
		) {
			invalid("Total cover prevents direct targeting");
		}
	} else if (targets.length) {
		for (const target of targets) {
			rangeBandFor(target.id);
		}
	} else {
		rangeBandFor();
	}
	const uniqueDistances = targets.length
		? [...new Set(targets.map(({ id }) => distanceFor(id)))]
		: [distanceFor()];
	const distanceFeet =
		uniqueDistances.length === 1 ? uniqueDistances[0] : undefined;
	const uniqueBands = targets.length
		? [...new Set(targets.map(({ id }) => rangeBandFor(id)))]
		: [rangeBandFor()];
	const rangeBand = uniqueBands.length === 1 ? uniqueBands[0] : undefined;
	const coverFor = (targetId?: string): dnd5r.Cover | undefined => {
		const manual =
			(targetId ? action.input.targetCover?.[targetId] : undefined) ??
			action.input.cover;
		return resolveRelationCover(
			targetId ? spatial?.targets[targetId] : undefined,
			manual,
		);
	};
	const directTargeted = !templateId && activity.target?.type !== "self" && ["attack", "save", "damage"].includes(activity.type);
	if (directTargeted) {
		const covers = targets.length ? targets.map(({ id }) => coverFor(id)) : [coverFor()];
		if (covers.some((cover) => cover === "total"))
			invalid("Total cover prevents direct targeting");
	}
	const uniqueCovers = targets.length
		? [...new Set(targets.map(({ id }) => coverFor(id)))]
		: [coverFor()];
	const cardCover =
		uniqueCovers.length === 1 && uniqueCovers[0] && uniqueCovers[0] !== "none"
			? uniqueCovers[0]
			: action.input.cover && action.input.cover !== "none"
				? action.input.cover
				: undefined;
	const ammoMultiplier = activity.type === "attack" ? Math.max(1, targets.length) : 1;
	const { state: spent, ammoSpent } = spendActivityCosts(
		choice, actor, catalog, slotLevel, !!action.input.overrideCosts, pool, ammoMultiplier,
	);
	const card: dnd5r.ActivityCard = {
		targets: targets.map(({ id, name }) => ({ id, name })),
		actor: actor.name,
		entry: choice.row.name,
		entryKey: dnd5r.entryKey(choice.row),
		activityId: choice.id,
		activity: activity.name ?? activity.type,
		type: activity.type,
		description: activity.description,
		slotLevel: baseLevel ? slotLevel : undefined,
		...(action.input.mode && action.input.mode !== "normal" ? { mode: action.input.mode } : {}),
		...(distanceFeet !== undefined ? { distanceFeet } : {}),
		...(cardCover ? { cover: cardCover } : {}),
		...(rangeBand ? { rangeBand } : {}),
		...(ammoSpent ? { ammoSpent } : {}),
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
			({ name, originalName }) =>
				name === (activity.name ?? choice.row.name) ||
				originalName === (choice.row.originalName ?? choice.row.name),
		);
		const finesse = knownWeapon?.properties.includes("finesse");
		const heavy =
			knownWeapon?.properties.includes("heavy") &&
			profile.abilities[knownWeapon.kind === "melee" ? "str" : "dex"] < 13;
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
		const attackTargets = projectilePlan
			? expandProjectileTargets(projectilePlan, targets)
			: targets.length
				? targets
				: [undefined];
		for (let attackIndex = 0; attackIndex < attackTargets.length; attackIndex++) {
			const target = attackTargets[attackIndex];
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
			const targetDistanceFeet = distanceFor(target?.id);
			const targetRangeBand = rangeBandFor(target?.id);
			const targetConditions = target ? dnd5r.activeConditions(target.state).conditions : [];
			const closeRangedDisadvantage =
				targetRangeBand === "close" &&
				(!target || !targetConditions.includes("incapacitated"));
			const mode = modeForAttack(target, ability, {
				supplied: action.input.mode ?? "normal",
				distanceFeet: targetDistanceFeet,
				extraDisadvantage: Boolean(heavy || targetRangeBand === "long" || closeRangedDisadvantage),
			});
			const rolls = Array.from({ length: mode === "normal" ? 1 : 2 }, () =>
				runtime.random.randomInt(1, 20),
			);
			const roll =
				mode === "disadvantage" ? Math.min(...rolls) : Math.max(...rolls);
			const total = roll + modifier;
			const targetCover = coverFor(target?.id);
			const baseAc = target
				? dnd5r.deriveCharacter(target.sheet, catalog, target.state).armorClass
				: undefined;
			const ac = baseAc === undefined ? undefined : baseAc + dnd5r.coverBonus(targetCover);
			const hit =
				ac === undefined ? undefined : roll === 20 || (roll !== 1 && total >= ac);
			const critical =
				roll === 20 ||
				Boolean(
					hit &&
					target &&
					targetDistanceFeet !== undefined &&
					targetDistanceFeet <= 5 &&
					targetConditions.some((condition) =>
						condition === "paralyzed" || condition === "unconscious",
					),
				);
			card.attacks.push({
				characterId: target?.id,
				name: target?.name,
				...(projectilePlan ? { projectileIndex: attackIndex + 1 } : {}),
				rolls,
				total,
				hit,
				critical,
				...(mode !== "normal" ? { mode } : {}),
				...(targetCover && targetCover !== "none" ? { cover: targetCover } : {}),
				...(targetRangeBand ? { rangeBand: targetRangeBand } : {}),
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
						? (8 + profile.proficiencyBonus + profile.abilityModifiers[spellAbility ?? "int"])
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
			const targetCover = activity.type === "save" && skillKey === "save:dex" ? coverFor(target.id) : undefined;
			const options =
				dc === undefined && (!targetCover || targetCover === "none")
					? undefined
					: {
							...(dc !== undefined ? { dc } : {}),
							...(targetCover && targetCover !== "none" ? { cover: targetCover } : {}),
						};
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
				options,
			});
		}
	}
	const formulaAbility =
		damageAbility ??
		(choice.spellLevel !== undefined ? spellAbility : null);
	const itemUsesDef = usesFor(choice.row);
	const itemKey = choice.row.packId + "/" + choice.row.entryId;
	const itemUsesVars: Record<string, number> = {};
	if (itemUsesDef) {
		try {
			const maxUses = capacity(itemUsesDef, actor, catalog);
			const remainingUses =
				spent.itemUses?.[itemKey] ?? actor.state.itemUses?.[itemKey] ?? maxUses;
			itemUsesVars["@item.uses.value"] = remainingUses;
			itemUsesVars["@item.uses.spent"] = Math.max(0, maxUses - remainingUses);
			itemUsesVars["@item.uses.max"] = maxUses;
		} catch {
			// Leave @item.uses.* unresolved when item capacity needs manual resolution.
		}
	} else if (dnd5r.isRuntimeSpellPoolEntry(choice.row.entryId)) {
		const remainingUses =
			spent.itemUses?.[itemKey] ?? actor.state.itemUses?.[itemKey] ?? 0;
		itemUsesVars["@item.uses.value"] = remainingUses;
	}
	const spells = dnd5r.DND5R_LIFECYCLE_SPELLS;
	const dbfBead = actor.state.spellTrackers?.delayedBlastFireball;
	if (choice.row.entryId === spells.delayedBlastFireball.entryId && dbfBead) {
		itemUsesVars["@item.uses.value"] = dbfBead.rounds;
	}
	const mirrorImageVars: Record<string, number> = {};
	if (choice.row.entryId === spells.mirrorImage.entryId) {
		if (choice.id === spells.mirrorImage.castActivityId) {
			mirrorImageVars["@flags.dnd-players-handbook.mirrorImages"] =
				spells.mirrorImage.maxDuplicates;
		} else if (
			choice.id === spells.mirrorImage.deflectActivityId &&
			(actor.state.spellTrackers?.mirrorImages ?? 0) > 0
		) {
			mirrorImageVars["@flags.dnd-players-handbook.mirrorImages"] =
				actor.state.spellTrackers!.mirrorImages!;
		}
	}
	const effectiveSlotLevel =
		choice.row.entryId === spells.delayedBlastFireball.entryId &&
		choice.id === spells.delayedBlastFireball.explodeActivityId &&
		dbfBead
			? dbfBead.slotLevel
			: slotLevel;
	const pactSlotLevel = (actor.state.maxPactSlots ?? []).findIndex((max) => max > 0) + 1;
	const consumedScale =
		choice.spellLevel !== undefined
			? Math.max(0, effectiveSlotLevel - baseLevel)
			: activity.consumption?.find(
					(cost) => cost.type === "uses" || cost.type === "resource",
				)?.amount;
	const variables: Record<string, number> = {
		...actorVariables(actor, profile, catalog),
		...itemUsesVars,
		...mirrorImageVars,
		...(pactSlotLevel > 0 ? { "@spells.pact.level": pactSlotLevel } : {}),
		...(consumedScale !== undefined ? { "@scaling": consumedScale } : {}),
		"@mod": formulaAbility ? profile.abilityModifiers[formulaAbility] : 0,
		"@attributes.spell.mod": spellAbility ? profile.abilityModifiers[spellAbility] : 0,
		"@item.level": effectiveSlotLevel,
	};
	if (projectilePlan) {
		const shotTargets = expandProjectileTargets(projectilePlan, targets);
		const items: NonNullable<dnd5r.ActivityCard["projectiles"]>["items"] = [];
		for (let i = 0; i < shotTargets.length; i++) {
			const target = shotTargets[i];
			const attack = projectilePlan.profile.separateAttack ? card.attacks[i] : undefined;
			const shouldRoll = !attack || attack.hit !== false;
			const critical = Boolean(attack?.critical);
			const shotRolls: NonNullable<dnd5r.ActivityCard["projectiles"]>["items"][number]["rolls"] = [];
			if (shouldRoll) {
				for (const part of damage) {
					const base = rollActivityFormula(part.formula, runtime.random, variables, critical);
					const mod =
						damageAbility && !part.formula.includes("@mod")
							? profile.abilityModifiers[damageAbility]
							: 0;
					const total = Math.max(
						0,
						dnd5r
							.effectValues(actor.state.effects)
							.number("damageBonus", base.total + mod),
					);
					const entry = {
						type: part.type,
						dice: base.dice,
						total,
						critical,
					};
					shotRolls.push(entry);
					card.rolls.push(entry);
				}
			}
			items.push({
				index: i + 1,
				characterId: target?.id,
				name: target?.name,
				...(attack
					? {
							attack: {
								rolls: attack.rolls,
								total: attack.total,
								hit: attack.hit,
								critical: attack.critical,
								...(attack.mode ? { mode: attack.mode } : {}),
								...(attack.cover ? { cover: attack.cover } : {}),
								...(attack.rangeBand ? { rangeBand: attack.rangeBand } : {}),
							},
						}
					: {}),
				rolls: shotRolls,
				totalDamage: shotRolls.reduce((sum, roll) => sum + roll.total, 0),
			});
		}
		card.projectiles = {
			kind: projectilePlan.profile.kind,
			maxCount: projectilePlan.profile.count,
			allocated: projectilePlan.allocated,
			items,
		};
	} else for (const part of damage) {
		const bands = card.attacks.length
			? [...new Set(card.attacks.filter(({ hit }) => runtime.automationLevel !== "full" || hit !== false).map(({ critical }) => critical))]
			: [false];
		for (const critical of bands) {
			const base = rollActivityFormula(
				part.formula,
				runtime.random,
				variables,
				critical,
			);
			const scaling = part.scaling;
			const extra = scalingExtra(
				scaling,
				part.formula,
				effectiveSlotLevel,
				baseLevel,
				actor.sheet.level,
			);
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
	if (activity.type === "heal") {
		const base = rollActivityFormula(
			activity.healing.formula,
			runtime.random,
			variables,
		);
		const scaling = activity.healing.scaling ?? srdHealingScaling(choice);
		const extra = scalingExtra(
			scaling,
			activity.healing.formula,
			slotLevel,
			baseLevel,
			actor.sheet.level,
		);
		const scaled =
			scaling && extra > 0
				? rollActivityFormula(
						scaling.formula,
						runtime.random,
						variables,
						false,
						extra,
					)
				: { dice: [], total: 0 };
		card.rolls.push({
			type: activity.healing.type,
			dice: [...base.dice, ...scaled.dice],
			total: Math.max(0, base.total + scaled.total),
		});
	}
	if (activity.type === "utility" && activity.roll)
		card.rolls.push({
			type: "utility",
			...rollActivityFormula(activity.roll, runtime.random, variables),
		});
	if (activity.type === "summon") {
		const evaluated = activity.summons.map((entry) => {
			const refPackId = entry.creature.packId ?? choice.row.packId;
			const creatureRow = catalog.entries.get(`${refPackId}/${entry.creature.entryId}`);
			const rawCount =
				typeof entry.count === "number"
					? entry.count
					: rollActivityFormula(entry.count, runtime.random, variables).total;
			if (!Number.isFinite(rawCount) || rawCount > 100)
				invalid("Invalid summon count");
			return {
				entryId: entry.creature.entryId,
				packId: refPackId,
				name: creatureRow?.name ?? entry.creature.entryId,
				count: Math.max(0, Math.floor(rawCount)),
				availableInCatalog: Boolean(creatureRow),
				usesLevel: typeof entry.count === "string" && /@item\.level\b/i.test(entry.count),
			};
		});
		const available = evaluated.filter((item) => item.count > 0);
		const summons = available.length
			? available
			: evaluated.some((item) => item.usesLevel)
				? []
				: evaluated.map((item) => ({ ...item, count: 1 }));
		if (!summons.length)
			invalid("No summon candidates are available at this slot level");
		card.manualResolution = { kind: "summon", requiresGmPlacement: true };
		card.summons = summons.map(({ usesLevel: _u, ...rest }) => rest);
	} else if (choice.id === "srd-gm-adjudicate") {
		card.manualResolution = { kind: "gm-adjudication" };
	}
	let nextState = spent;
	const ensureNextState = () => {
		if (nextState === actor.state) {
			nextState = {
				...actor.state,
				...(actor.state.itemUses ? { itemUses: { ...actor.state.itemUses } } : {}),
				...(actor.state.spellTrackers
					? { spellTrackers: { ...actor.state.spellTrackers } }
					: {}),
			};
		} else {
			nextState = {
				...nextState,
				...(nextState.itemUses ? { itemUses: { ...nextState.itemUses } } : {}),
				...(nextState.spellTrackers
					? { spellTrackers: { ...nextState.spellTrackers } }
					: {}),
			};
		}
		return nextState;
	};
	if (
		choice.row.entryId === spells.instantSummons.entryId &&
		choice.id === spells.instantSummons.setupActivityId
	) {
		const updated = ensureNextState();
		const current = updated.itemUses?.[itemKey] ?? 0;
		updated.itemUses = {
			...updated.itemUses,
			[itemKey]: Math.min(spells.instantSummons.maxUses, current + 1),
		};
	} else if (
		choice.row.entryId === spells.heroesFeast.entryId &&
		choice.id === spells.heroesFeast.setupActivityId
	) {
		const updated = ensureNextState();
		updated.itemUses = {
			...updated.itemUses,
			[itemKey]: spells.heroesFeast.maxUses,
		};
	} else if (
		choice.row.entryId === spells.freezingSphere.entryId &&
		choice.id === spells.freezingSphere.setupActivityId
	) {
		const updated = ensureNextState();
		updated.itemUses = {
			...updated.itemUses,
			[itemKey]: spells.freezingSphere.maxUses,
		};
	} else if (
		choice.row.entryId === spells.tsunami.entryId &&
		choice.id === spells.tsunami.setupActivityId
	) {
		const updated = ensureNextState();
		updated.itemUses = {
			...updated.itemUses,
			[itemKey]: spells.tsunami.maxUses,
		};
	} else if (choice.row.entryId === spells.delayedBlastFireball.entryId) {
		if (choice.id === spells.delayedBlastFireball.createActivityId) {
			const updated = ensureNextState();
			updated.spellTrackers = {
				...updated.spellTrackers,
				delayedBlastFireball: { rounds: 0, slotLevel },
			};
		} else if (
			choice.id === spells.delayedBlastFireball.increaseActivityId &&
			dbfBead
		) {
			const updated = ensureNextState();
			updated.spellTrackers = {
				...updated.spellTrackers,
				delayedBlastFireball: {
					...dbfBead,
					rounds: Math.min(
						spells.delayedBlastFireball.maxRounds,
						dbfBead.rounds + 1,
					),
				},
			};
		} else if (choice.id === spells.delayedBlastFireball.explodeActivityId) {
			const updated = ensureNextState();
			updated.spellTrackers = {
				...updated.spellTrackers,
				delayedBlastFireball: undefined,
			};
		}
	} else if (choice.row.entryId === spells.mirrorImage.entryId) {
		if (choice.id === spells.mirrorImage.castActivityId) {
			const updated = ensureNextState();
			updated.spellTrackers = {
				...updated.spellTrackers,
				mirrorImages: spells.mirrorImage.maxDuplicates,
			};
		} else if (choice.id === spells.mirrorImage.deflectActivityId) {
			const deflectRoll = card.rolls.at(-1);
			const current = actor.state.spellTrackers?.mirrorImages ?? 0;
			if (deflectRoll && deflectRoll.total >= 3 && current > 0) {
				const updated = ensureNextState();
				const remaining = current - 1;
				updated.spellTrackers = {
					...updated.spellTrackers,
					mirrorImages: remaining > 0 ? remaining : undefined,
				};
			}
		}
	}
	return {
		choice, targets, card,
		checkRequests: notifications,
		mutations: nextState === actor.state ? undefined : [{ characterId: actor.id, state: nextState, hints: [] }],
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
