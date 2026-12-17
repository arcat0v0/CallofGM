import { concentrationDC, concentrationDuration } from "./concentration";
import { executeActivity, recoverItemUses } from "./activities";
import { resolveRelationCover, resolveRelationDistanceFeet } from "../dnd-map-spatial";
import { projectileDamageParts, sliceProjectileCard } from "./projectiles";
import {
	findShieldReaction,
	hasActiveShield,
	isMagicMissileEntry,
	liveReactionCharacter,
	shieldState,
	SHIELD_WINDOW_KIND,
} from "./reactions";
import {
	AUTOMATION_PROMPT_MS,
	type AutomationWindow,
	dnd5e,
	type RuleActionCommand,
	type RegionTriggerAction,
	type TurnTrackerView,
} from "@cogm/shared";
import { AppError } from "@/platform/errors/app-error";
import { validationFailed } from "@/platform/errors/validation";
import type { RandomSource } from "@/platform/ports";
import {
	activeCombatant,
	addCombatant,
	advanceTurn,
	encounterForPlayers,
	encounterTurnView,
	patchCombatant,
	removeCombatants,
	resumeCombatant,
	setInitiative,
	sortCombatants,
} from "./encounter";
import {
	type CheckInput,
	type PermanentFieldEditInput,
	RULE_API_VERSION,
	type RuleActionResult,
	type RuleMutation,
	type RuleCheckResult,
	type RuleRuntime,
	RuleSystem,
	type RuntimeCharacter,
	type SessionStateContext,
	unsupportedRuleAction,
} from "../rule-system";

const { deriveCharacter, effectiveMaxHp, exhaustionEffects } = dnd5e;
type Sheet = dnd5e.CharacterSheet;
type State = dnd5e.SessionState;
type Character = RuntimeCharacter<Sheet, State>;
type Runtime = RuleRuntime<Sheet, State>;
type Derived = dnd5e.DerivedCharacter;
const deathSaves = { successes: 0, failures: 0, stable: false, dead: false };

type EncounterAction = Extract<dnd5e.Action, { action: `encounter-${string}` }>;

function isEncounterAction(action: dnd5e.Action): action is EncounterAction {
	return action.action.startsWith("encounter-");
}

function ruleError(message: string): never {
	throw new AppError("VALIDATION_FAILED", message, 400);
}

function cleanDeathState(state: State, hp: number): State {
	return {
		...state,
		hp,
		deathSaves,
		conditions:
			state.hp === 0
				? state.conditions.filter((condition) => condition !== "unconscious")
				: state.conditions,
	};
}

function typedDamage(
	profile: Derived,
	state: State,
	amount: number,
	type?: dnd5e.DamageType,
) {
	const petrified = dnd5e
		.activeConditions(state)
		.conditions.includes("petrified");
	if (
		type &&
		(profile.immunities.includes(type) || (petrified && type === "poison"))
	)
		return 0;
	if (petrified || (type && profile.resistances.includes(type)))
		amount = Math.floor(amount / 2);
	return type && profile.vulnerabilities.includes(type) ? amount * 2 : amount;
}

function damageCharacter(
	character: Character,
	amount: number,
	type?: dnd5e.DamageType,
	critical = false,
	alreadyAdjusted = false,
): State {
	const { state, sheet } = character;
	if (state.deathSaves.dead || amount === 0) return state;
	if (!alreadyAdjusted)
		amount = typedDamage(deriveCharacter(sheet, state), state, amount, type);
	if (!amount) return state;
	const harm = Math.max(0, amount - state.tempHp);
	const tempHp = Math.max(0, state.tempHp - amount);
	if (harm === 0 || state.hp > harm)
		return { ...state, tempHp, hp: state.hp - harm };
	const dead = character.kind === "npc" || harm - state.hp >= state.maxHp;
	const failures =
		state.hp === 0
			? Math.min(3, state.deathSaves.failures + (critical ? 2 : 1))
			: 0;
	return {
		...state,
		hp: 0,
		tempHp,
		deathSaves: {
			successes: state.deathSaves.successes,
			failures,
			stable: false,
			dead: dead || failures === 3,
		},
		conditions: state.conditions.includes("unconscious")
			? state.conditions
			: [...state.conditions, "unconscious"],
	};
}

function rollD20(random: RandomSource, mode: dnd5e.RollMode) {
	const first = random.randomInt(1, 20);
	if (mode === "normal") return { rolls: [first], roll: first };
	const second = random.randomInt(1, 20);
	return {
		rolls: [first, second],
		roll:
			mode === "advantage" ? Math.max(first, second) : Math.min(first, second),
	};
}

function checkMode(
	character: Character,
	key: string,
	supplied: dnd5e.RollMode,
	profile: Derived,
	ability?: dnd5e.Ability,
	target?: Character,
	weaponDisadvantage = false,
	distanceFeet?: number,
): dnd5e.RollMode {
	const { conditions, exhaustion } = dnd5e.activeConditions(character.state);
	const effects = exhaustionEffects(exhaustion);
	const attacking = key.startsWith("attack:");
	const abilityCheck =
		key.startsWith("ability:") ||
		key.startsWith("skill:") ||
		key === "initiative";
	const targetConditions = target
		? dnd5e.activeConditions(target.state).conditions
		: [];
	const near = distanceFeet !== undefined && distanceFeet <= 5;
	const far = distanceFeet !== undefined && distanceFeet > 5;
	const advantage =
		supplied === "advantage" ||
		(attacking &&
			(conditions.includes("invisible") ||
				(near && targetConditions.includes("prone")) ||
				targetConditions.some(
					(condition) =>
						condition === "blinded" ||
						condition === "restrained" ||
						condition === "petrified" ||
						condition === "paralyzed" ||
						condition === "stunned" ||
						condition === "unconscious",
				)));
	const flags = dnd5e.effectValues(character.state.effects);
	const kind = attacking ? "attack" : abilityCheck ? "check" : "save";
	const disadvantage =
		flags.flag("disadvantage." + kind) ||
		supplied === "disadvantage" ||
		(abilityCheck && effects.abilityCheckDisadvantage) ||
		((attacking || key.startsWith("save:") || key === "death") &&
			effects.attackAndSaveDisadvantage) ||
		weaponDisadvantage ||
		(!profile.armorTrained && (ability === "str" || ability === "dex")) ||
		(key === "skill:stealth" && profile.stealthDisadvantage) ||
		((attacking || abilityCheck) && conditions.includes("poisoned")) ||
		(attacking &&
			(conditions.some(
				(condition) =>
					condition === "blinded" ||
					condition === "restrained" ||
					condition === "prone",
			) ||
				targetConditions.includes("invisible") ||
				(far && targetConditions.includes("prone")))) ||
		(key === "save:dex" && conditions.includes("restrained"));
	const hasAdvantage = advantage || flags.flag("advantage." + kind);
	return hasAdvantage === disadvantage
		? "normal"
		: hasAdvantage
			? "advantage"
			: "disadvantage";
}

export class Dnd5eRuleSystem extends RuleSystem<Sheet, State> {
	readonly id = "dnd5e";
	private catalog = dnd5e.emptyCatalog;

	loadCatalog(rows: readonly dnd5e.CatalogRow[]) {
		this.catalog = dnd5e.createCatalog(rows);
	}
	readonly senses = dnd5e.senses;
	readonly defaultTokenSight = dnd5e.defaultTokenSight;
	readonly metadata = {
		id: this.id,
		name: "D&D 5e（2014）",
		automationLevels: dnd5e.automationLevels,
		version: "1.0.0",
		apiVersion: RULE_API_VERSION,
		description: "2014 fifth-edition compatibility based on SRD 5.1",
		permanentSheetFields: dnd5e.ABILITIES.map(
			(ability) => `abilities.${ability}`,
		),
		permanentFieldRange: { min: 1, max: 30 },
	};
	readonly characterSheetSchema = dnd5e.CharacterSheet;
	readonly sessionStateSchema = dnd5e.SessionState;
	readonly contentEntrySchemas = dnd5e.contentEntrySchemas;
	readonly contentTranslatablePaths = dnd5e.contentTranslatablePaths;
	readonly measurement = dnd5e.dnd5eMeasurementPolicy;
	readonly publicStateFields = dnd5e.SESSION_PUBLIC_FIELDS;

	parseCreationOptions(input: unknown) {
		const result = dnd5e.CreationOptions.safeParse(input);
		if (!result.success) throw validationFailed(result.error);
		return result.data;
	}
	rollCreation(options: unknown, random: RandomSource) {
		this.parseCreationOptions(options);
		return dnd5e.rollAbilities(() => random.randomInt(1, 6));
	}
	creationChoiceCount(result: unknown) {
		dnd5e.CreationRoll.parse(result);
		return 1;
	}

	validateNewSheet(sheet: Sheet, result?: unknown) {
		if (result === undefined) return;
		const { abilities } = this.characterSheetSchema.parse(sheet);
		const { scores } = dnd5e.CreationRoll.parse(result);
		if (!dnd5e.matchesRolledAbilities(abilities, scores))
			ruleError(
				"The base ability scores must match the character creation roll",
			);
	}

	createEmptySheet() {
		return dnd5e.createBlankSheet();
	}

	initializeSessionState(sheet: Sheet, context?: SessionStateContext): State {
		const derived = deriveCharacter(sheet);
		return {
			hp: derived.maxHp,
			maxHp: derived.maxHp,
			tempHp: 0,
			conditions: [],
			exhaustion: 0,
			deathSaves,
			hitDice: derived.maxHitDice,
			maxHitDice: derived.maxHitDice,
			spellSlots: [...derived.spellSlots],
			maxSpellSlots: [...derived.spellSlots],
			pactSlots: [...derived.pactSlots],
			maxPactSlots: [...derived.pactSlots],
			resources: Object.fromEntries(
				derived.resources.map((resource) => [
					resource.id,
					{
						name: resource.name,
						max: resource.max,
						current: resource.max,
						recharge: resource.recharge,
					},
				]),
			),
			...context,
		};
	}

	recalculateStateOnSync(state: State, newSheet: Sheet): State {
		const next = this.initializeSessionState(newSheet);
		const preserveSpent = (max: number, oldMax: number, current: number) =>
			Math.max(0, Math.min(max, max - (oldMax - current)));
		const pureWarlock =
			newSheet.classId === "warlock" &&
			!newSheet.creatureId &&
			!newSheet.spellSlotsOverride;
		const oldPactInSpellSlots = pureWarlock && !state.maxPactSlots?.length;
		const oldPact = oldPactInSpellSlots ? state.spellSlots : state.pactSlots;
		const oldMaxPact = oldPactInSpellSlots
			? state.maxSpellSlots
			: state.maxPactSlots;
		const preservePact = (max: number) =>
			preserveSpent(
				max,
				Math.max(0, ...(oldMaxPact ?? [])),
				Math.max(0, ...(oldPact ?? [])),
			);
		return {
			...state,
			hp: Math.min(state.hp, deriveCharacter(newSheet, state).maxHp),
			maxHp: deriveCharacter(newSheet, state).maxHp,
			hitDice: preserveSpent(next.maxHitDice, state.maxHitDice, state.hitDice),
			maxHitDice: next.maxHitDice,
			spellSlots: next.maxSpellSlots.map((max, i) =>
				pureWarlock && !next.maxPactSlots.length
					? preservePact(max)
					: preserveSpent(
							max,
							oldPactInSpellSlots ? 0 : (state.maxSpellSlots[i] ?? 0),
							oldPactInSpellSlots ? 0 : (state.spellSlots[i] ?? 0),
						),
			),
			maxSpellSlots: next.maxSpellSlots,
			pactSlots: next.maxPactSlots.map(preservePact),
			maxPactSlots: next.maxPactSlots,
			resources: Object.fromEntries(
				Object.entries(next.resources).map(([id, resource]) => [
					id,
					{
						...resource,
						current: preserveSpent(
							resource.max,
							state.resources[id]?.max ?? 0,
							state.resources[id]?.current ?? 0,
						),
					},
				]),
			),
		};
	}

	projectSyncState(state: State) {
		return {
			hp: state.hp,
			maxHp: state.maxHp,
			tempHp: state.tempHp,
			hitDice: state.hitDice,
			maxHitDice: state.maxHitDice,
		};
	}

	projectPublicSheet(sheet: Sheet) {
		return { ...sheet, notes: "" };
	}
	mergeSheetPatch(base: Sheet, patch: unknown): Sheet {
		return this.characterSheetSchema.parse({ ...base, ...Object(patch) });
	}
	viewSessionState(state: State): State {
		return state;
	}

	projectPublicSessionState(state: State, fields: readonly string[]) {
		if (!fields.length) return null;
		return {
			...(fields.includes("hp") ? { hp: state.hp, maxHp: state.maxHp } : {}),
			...(fields.includes("tempHp") ? { tempHp: state.tempHp } : {}),
			...(fields.includes("conditions")
				? {
						...dnd5e.activeConditions(state),
						...(state.concentration ? { concentrating: true } : {}),
					}
				: {}),
		};
	}

	readPermanentFields(sheet: Sheet) {
		return Object.fromEntries(
			Object.entries(sheet.abilities).map(([ability, value]) => [
				`abilities.${ability}`,
				value,
			]),
		);
	}

	applyPermanentFieldEdit(sheet: Sheet, edit: PermanentFieldEditInput): Sheet {
		if (!this.metadata.permanentSheetFields.includes(edit.field))
			ruleError("Unknown ability score");
		return this.characterSheetSchema.parse({
			...sheet,
			abilities: { ...sheet.abilities, [edit.field.slice(10)]: edit.value },
		});
	}

	applyGmStateEdit(state: State, rawEdit: Record<string, unknown>) {
		const parsed = dnd5e.StateEditInput.safeParse(rawEdit);
		if (!parsed.success) throw validationFailed(parsed.error);
		const edit = parsed.data;
		const hp =
			edit.hp !== undefined
				? Math.min(state.maxHp, edit.hp)
				: edit.hpDelta !== undefined
					? Math.min(state.maxHp, Math.max(0, state.hp + edit.hpDelta))
					: state.hp;
		if (hp === state.hp) unsupportedRuleAction();
		if (state.deathSaves.dead)
			ruleError("A dead character cannot gain hit points");
		if (hp > 0) return { state: cleanDeathState(state, hp), hints: [] };
		return {
			state: {
				...state,
				hp,
				conditions: state.conditions.includes("unconscious")
					? state.conditions
					: ([...state.conditions, "unconscious"] as State["conditions"]),
			},
			hints: [],
		};
	}

	async validateCheckOptions(
		character: Character,
		skillKey: string,
		check: CheckInput,
		runtime: Runtime,
	) {
		const options = check && "options" in check ? check.options : undefined;
		const parsed = dnd5e.CheckOptions.safeParse(
			options === undefined ? {} : options,
		);
		if (!parsed.success) throw validationFailed(parsed.error);
		const input = parsed.data;
		const [kind, key, trailing] = skillKey.split(":");
		const profile = deriveCharacter(character.sheet, character.state);
		if (
			trailing !== undefined ||
			(kind === "ability" || kind === "save"
				? !dnd5e.Ability.safeParse(key).success
				: kind === "skill"
					? !dnd5e.Skill.safeParse(key).success
					: kind === "attack"
						? !profile.attacks.some((attack) => attack.id === key)
						: (kind !== "initiative" && kind !== "death") || key !== undefined)
		) {
			throw new AppError("SKILL_NOT_FOUND", "Unknown D&D test or attack", 400);
		}
		if (
			kind !== "attack" &&
			(input.targetId ||
				input.ability ||
				input.twoHanded ||
				input.distanceFeet !== undefined ||
				input.mounted !== undefined)
		)
			ruleError("Attack options require an attack");
		if (input.cover && kind !== "attack" && !(kind === "save" && key === "dex"))
			ruleError("Cover applies only to attacks and Dexterity saving throws");
		if ((kind === "death" || kind === "initiative") && input.dc !== undefined)
			ruleError("This roll does not accept a DC");
		if (input.targetId) {
			if (input.dc !== undefined || input.targetId === character.id)
				ruleError("Choose a target or manual AC");
			const encounter = dnd5e.EncounterState.safeParse(runtime.ruleState);
			if (
				!runtime.isGm &&
				!runtime.requested &&
				(!encounter.success ||
					!encounter.data.combatants.some(
						({ characterId, hidden }) =>
							characterId === input.targetId && !hidden,
					) ||
					!encounter.data.combatants.some(
						({ characterId }) => characterId === character.id,
					))
			)
				throw new AppError(
					"FORBIDDEN",
					"Targeted attacks require encounter membership",
					403,
				);
			if (!(await runtime.findCharacter(input.targetId)))
				ruleError("Target is unavailable in this session");
		}
		let effectiveDistanceFeet = input.distanceFeet;
		let effectiveCover = input.cover;
		if (kind === "attack") {
			if (input.targetId) {
				const spatial = await runtime.mapSpatial?.({
					originCharacterId: character.id,
					targetCharacterIds: [input.targetId],
				});
				const relation = spatial?.targets[input.targetId];
				effectiveDistanceFeet = resolveRelationDistanceFeet(
					relation,
					input.distanceFeet,
				);
				effectiveCover = resolveRelationCover(relation, input.cover);
			}
			if (effectiveCover === "total")
				ruleError("Total cover prevents direct targeting");
			const weapon = profile.attacks.find(
				(attack) => attack.id === key,
			)?.weapon;
			const needsTwoHands = Boolean(
				weapon?.properties.includes("two-handed") ||
				(weapon?.properties.includes("two-handed-unmounted") && !input.mounted),
			);
			if (input.twoHanded && !weapon?.versatileDie && !needsTwoHands)
				ruleError("This attack does not support a two-handed grip");
			if (
				(input.twoHanded || needsTwoHands) &&
				character.sheet.shield &&
				!character.sheet.creatureId
			)
				ruleError("A shield occupies one hand");
			if (effectiveDistanceFeet !== undefined && weapon) {
				if (weapon.kind === "ranged") {
					const maxRange = weapon.range?.long ?? weapon.range?.normal;
					if (maxRange !== undefined && effectiveDistanceFeet > maxRange)
						ruleError("Target is out of weapon range");
				} else if (weapon.properties.includes("thrown") && weapon.range) {
					const maxRange = weapon.range.long ?? weapon.range.normal;
					if (effectiveDistanceFeet > maxRange)
						ruleError("Target is out of weapon range");
				} else {
					const reach = weapon.properties.includes("reach") ? 10 : 5;
					if (effectiveDistanceFeet > reach)
						ruleError("Target is out of melee reach");
				}
			}
		}
		return {
			...input,
			...(effectiveDistanceFeet !== undefined
				? { distanceFeet: effectiveDistanceFeet }
				: {}),
			...(effectiveCover && (effectiveCover !== "none" || input.cover !== undefined)
				? { cover: effectiveCover }
				: {}),
		};
	}

	async resolveCheck(
		character: Character,
		skillKey: string,
		options: CheckInput,
		runtime: Runtime,
	): Promise<RuleCheckResult<State>> {
		const input = await this.validateCheckOptions(
			character,
			skillKey,
			options,
			runtime,
		);
		const [kind, key] = skillKey.split(":") as [
			dnd5e.CheckResult["kind"],
			string,
		];
		const { random } = runtime;
		const { state } = character;
		const profile = deriveCharacter(character.sheet, character.state);
		if (state.deathSaves.dead) ruleError("A dead character cannot roll tests");
		if (kind === "death") {
			if (state.hp !== 0 || state.deathSaves.stable || character.kind !== "pc")
				ruleError("Only a dying player character makes death saves");
			const mode = checkMode(
				character,
				skillKey,
				input.mode ?? "normal",
				profile,
			);
			const dice = rollD20(random, mode);
			const modifier = 0;
			const total = dice.roll + modifier;
			const success = dice.roll === 20 || (dice.roll !== 1 && total >= 10);
			const saves = {
				...state.deathSaves,
				successes: state.deathSaves.successes + Number(success),
				failures:
					state.deathSaves.failures + (dice.roll === 1 ? 2 : Number(!success)),
			};
			const outcome =
				dice.roll === 20
					? "revived"
					: saves.successes >= 3
						? "stable"
						: saves.failures >= 3
							? "dead"
							: success
								? "success"
								: "failure";
			const next =
				outcome === "revived"
					? cleanDeathState(state, 1)
					: {
							...state,
							deathSaves:
								outcome === "stable"
									? { ...deathSaves, stable: true }
									: {
											...saves,
											failures: Math.min(3, saves.failures),
											dead: outcome === "dead",
										},
						};
			const result: dnd5e.CheckResult = {
				ruleId: "dnd5e",
				kind,
				mode,
				...dice,
				modifier,
				total,
				dc: 10,
				outcome,
				success,
			};
			return {
				result,
				mutations: [{ characterId: character.id, state: next, hints: [] }],
			};
		}
		const selectedTarget = input.targetId
			? await runtime.findCharacter(input.targetId)
			: null;
		const target = selectedTarget
			? liveReactionCharacter(selectedTarget, runtime)
			: undefined;
		const attack =
			kind === "attack"
				? profile.attacks.find(({ id }) => id === key)
				: undefined;
		let ability =
			kind === "skill"
				? dnd5e.SKILLS[key as dnd5e.Skill]
				: kind === "initiative"
					? ("dex" as const)
					: (attack?.ability ?? (key as dnd5e.Ability));
		if (input.ability && attack) {
			if (
				!attack.abilityChoice ||
				(input.ability !== "str" && input.ability !== "dex")
			)
				ruleError("Only eligible attacks allow a Strength or Dexterity choice");
			ability = input.ability;
		}
		if (
			attack &&
			(state.hp === 0 ||
				dnd5e
					.activeConditions(state)
					.conditions.some((condition) =>
						[
							"incapacitated",
							"paralyzed",
							"petrified",
							"stunned",
							"unconscious",
						].includes(condition),
					))
		)
			ruleError("An incapacitated character cannot attack");
		const supplied = input.mode ?? "normal";
		const properties = attack?.weapon?.properties ?? [];
		let rangeBand: dnd5e.RangeBand | undefined;
		if (attack && input.distanceFeet !== undefined) {
			const weaponRange = attack.weapon?.range;
			if (weaponRange) {
				if (weaponRange.long !== undefined && input.distanceFeet > weaponRange.normal)
					rangeBand = "long";
				else if (attack.weapon?.kind === "ranged" && input.distanceFeet <= 5)
					rangeBand = "close";
				else
					rangeBand = "normal";
			} else if (attack.weapon?.kind === "ranged" && input.distanceFeet <= 5) {
				rangeBand = "close";
			}
		}
		const targetConditions = target
			? dnd5e.activeConditions(target.state).conditions
			: [];
		const closeRangedDisadvantage =
			rangeBand === "close" &&
			(!target || !targetConditions.includes("incapacitated"));
		const weaponDisadvantage =
			(properties.includes("heavy") &&
				dnd5e.RACES[character.sheet.raceId]?.size === "small") ||
			(properties.includes("close-range-disadvantage") &&
				input.distanceFeet !== undefined &&
				input.distanceFeet <= 5) ||
			rangeBand === "long" ||
			closeRangedDisadvantage;
		const mode = checkMode(
			character,
			skillKey,
			supplied,
			profile,
			ability,
			target,
			weaponDisadvantage,
			input.distanceFeet,
		);
		const dice = rollD20(random, mode);
		const abilityDelta = attack
			? profile.abilityModifiers[ability] -
				profile.abilityModifiers[attack.ability]
			: 0;
		const saveCoverBonus =
			kind === "save" && key === "dex" ? dnd5e.coverBonus(input.cover) : 0;
		const modifier = attack
			? attack.attackBonus + abilityDelta
			: kind === "skill"
				? profile.skillModifiers[key as dnd5e.Skill]
				: kind === "save"
					? profile.savingThrows[key as dnd5e.Ability] + saveCoverBonus
					: kind === "initiative"
						? profile.initiative
						: profile.abilityModifiers[ability];
		const total = dice.roll + modifier;
		const dc = target
			? deriveCharacter(target.sheet, target.state).armorClass +
				dnd5e.coverBonus(input.cover)
			: (input.dc ?? null);
		const incapacitatedSave =
			kind === "save" &&
			(ability === "str" || ability === "dex") &&
			dnd5e
				.activeConditions(state)
				.conditions.some((condition) =>
					["paralyzed", "petrified", "stunned", "unconscious"].includes(
						condition,
					),
				);
		const champion =
			character.sheet.classId === "fighter" &&
			dnd5e.classProgress(character.sheet)[0]?.subclass.toLowerCase() ===
				"champion";
		const criticalRoll =
			attack !== undefined &&
			dice.roll >=
				(champion && dnd5e.classProgress(character.sheet)[0]!.level >= 15
					? 18
					: champion && dnd5e.classProgress(character.sheet)[0]!.level >= 3
						? 19
						: 20);
		const success = incapacitatedSave
			? false
			: criticalRoll
				? true
				: attack && dice.roll === 1
					? false
					: dc === null
						? null
						: total >= dc;
		const critical =
			criticalRoll ||
			Boolean(
				success &&
				target &&
				input.distanceFeet !== undefined &&
				input.distanceFeet <= 5 &&
				target.state.conditions.some(
					(condition) =>
						condition === "paralyzed" || condition === "unconscious",
				),
			);
		const result: dnd5e.CheckResult = {
			ruleId: "dnd5e",
			kind,
			mode,
			...dice,
			modifier,
			total,
			dc: target ? null : dc,
			outcome: critical
				? "critical"
				: success === null
					? "rolled"
					: attack
						? success
							? "hit"
							: "miss"
						: success
							? "success"
							: "failure",
			success,
			...(target ? { targetId: target.id } : {}),
			...(input.distanceFeet !== undefined ? { distanceFeet: input.distanceFeet } : {}),
			...(input.cover && input.cover !== "none" ? { cover: input.cover } : {}),
			...(rangeBand ? { rangeBand } : {}),
		};
		if (!attack || success === false) {
			const update =
				kind === "save" && success !== null
					? await this.settleConcentrationSave(character, runtime, success)
					: {};
			return { ...update, result };
		}
		const sides = input.twoHanded
			? (attack.weapon?.versatileDie ?? attack.damage.sides)
			: attack.damage.sides;
		const rolls = Array.from(
			{ length: attack.damage.count * (critical ? 2 : 1) },
			() => random.randomInt(1, sides),
		);
		const damageModifier = attack.damageBonus + abilityDelta;
		const damage = Math.max(
			0,
			rolls.reduce((sum, value) => sum + value, damageModifier),
		);
		result.damage = {
			type: attack.damage.type,
			rolls,
			sides,
			modifier: damageModifier,
			total: damage,
		};
		if (!target || !success) return { result };
		if (runtime.automationLevel === "full" && damage > 0) {
			const hit = {
				characterId: target.id,
				name: target.name,
				rolls: dice.rolls,
				total,
				hit: true,
				critical,
				...(input.cover && input.cover !== "none" ? { cover: input.cover } : {}),
			};
			const window = this.shieldWindow(
				target,
				hit,
				{
					actor: character.name,
					entry: attack.name,
					activity: "attack",
					type: "attack",
					automated: true,
					attacks: [hit],
					rolls: [
						{ type: attack.damage.type, dice: rolls, total: damage, critical },
					],
					requests: [],
				},
				runtime,
				character.id,
			);
			if (window) return { result, automationWindows: [window] };
		}
		return {
			result,
			mutations: [
				{
					characterId: target.id,
					state: damageCharacter(target, damage, attack.damage.type, critical),
					damageTaken: typedDamage(
						deriveCharacter(target.sheet, target.state),
						target.state,
						damage,
						attack.damage.type,
					),
					hints: [],
				},
			],
		};
	}

	regionAction(
		action: Extract<
			RegionTriggerAction,
			{ type: "ruleAction" | "damage" | "status" }
		>,
		characterId: string | undefined,
	): RuleActionCommand | undefined {
		if (!characterId) return undefined;
		const command =
			action.type === "damage"
				? {
						action: "damage",
						characterId,
						input: { amount: action.amount, type: action.damageType },
					}
				: action.type === "status"
					? {
							action: "condition",
							characterId,
							input: {
								condition: action.statusId,
								active: action.operation === "add",
							},
						}
					: action.actionId === "long-rest"
						? { action: "long-rest", characterId }
						: undefined;
		const parsed = dnd5e.Action.safeParse(command);
		return parsed.success ? parsed.data : undefined;
	}

	ruleActionPolicy({ action }: RuleActionCommand) {
		return {
			ignorePhase: action === "concentration-end" || action === "rest-confirm",
		};
	}

	async applyRuleAction(
		command: RuleActionCommand,
		runtime: Runtime,
	): Promise<RuleActionResult<State>> {
		if (!dnd5e.ACTION_NAMES.includes(command.action)) unsupportedRuleAction();
		const parsed = dnd5e.Action.safeParse(command);
		if (!parsed.success) throw validationFailed(parsed.error);
		const action = parsed.data;
		if (isEncounterAction(action))
			return this.expireEncounterEffects(
				runtime,
				action.action,
				await this.applyEncounterAction(action, runtime),
			);
		if (action.action === "party-rest") {
			if (!runtime.isGm)
				throw new AppError(
					"FORBIDDEN",
					"Only the GM can initiate a party rest",
					403,
				);
			const result: RuleActionResult<State> = {
				mutations: [],
				events: [
					{
						kind: "rule",
						ruleKind: "party-rest",
						payload: { type: action.input.type },
					},
				],
			};
			for (const id of (await runtime.listCharacterIds?.()) ?? []) {
				const member = await runtime.findCharacter(id);
				if (
					!member ||
					member.kind !== "pc" ||
					!member.state.hp ||
					member.state.deathSaves.dead
				)
					continue;
				if (action.input.type === "short") {
					result.mutations!.push({
						characterId: id,
						state: { ...member.state, pendingRest: "short" },
						hints: [],
					});
				} else {
					const update = await this.applyRuleAction(
						{ action: "long-rest", characterId: id },
						runtime,
					);
					result.mutations!.push(...(update.mutations ?? []));
					result.events!.push(...(update.events ?? []));
				}
			}
			return result;
		}
		const character = await runtime.findCharacter(action.characterId);
		if (!character) ruleError("Character is unavailable in this session");
		const { state } = character;
		if (action.action === "activity-use") {
			const profile = deriveCharacter(character.sheet, state);
			const { choice, targets, card, ...result } = await executeActivity(
				action,
				character,
				runtime,
				this.catalog,
				(target, ability, options) =>
					checkMode(
						character,
						"attack:activity",
						options?.supplied ?? "normal",
						profile,
						ability,
						target,
						Boolean(options?.extraDisadvantage),
						options?.distanceFeet,
					),
			);
			if (runtime.automationLevel === "full")
				await this.automateActivity(card, targets, result, runtime, choice);
			if (
				choice.spellLevel !== undefined &&
				choice.activity.duration?.concentration
			)
				await this.beginConcentration(
					character,
					choice,
					targets,
					card,
					result,
					runtime,
				);
			return result;
		}
		if (action.action === "concentration-end") {
			if (!state.concentration)
				ruleError("This character is not concentrating");
			return this.endConcentration(character, state, runtime, "manual");
		}
		if (action.action === "rest-confirm") {
			if (state.pendingRest !== "short") ruleError("No short rest is pending");
			return this.applyRuleAction(
				{
					action: "short-rest",
					characterId: character.id,
					input: action.input,
				},
				{ ...runtime, isGm: true },
			);
		}
		if (
			!runtime.isGm &&
			!(action.action === "spell-slot" && !action.input.restore) &&
			!(action.action === "resource" && action.input.delta < 0)
		)
			throw new AppError(
				"FORBIDDEN",
				"Only the GM can manage this character state",
				403,
			);
		if (state.deathSaves.dead && action.action !== "condition")
			ruleError("A dead character cannot use this action");
		if (action.action === "effect-apply" || action.action === "effect-remove") {
			const effects = state.effects ?? [];
			if (action.action === "effect-remove") {
				return this.updateEffects(
					character,
					state,
					effects.filter(({ id }) => id !== action.input.effectId),
					"effect-removed",
				);
			}
			const { source, originActorId, effectId, concentrationId } = action.input;
			const origin = await runtime.findCharacter(originActorId);
			if (!origin) ruleError("Effect origin is unavailable");
			if (concentrationId && origin.state.concentration?.id !== concentrationId)
				ruleError("Effect concentration link is unavailable");
			const entry = this.catalog.entries.get(
				source.packId + "/" + source.entryId,
			);
			const definition = dnd5e.ActiveEffect.array().safeParse(
				(entry?.data as { effects?: unknown } | undefined)?.effects,
			);
			const effect = definition.success
				? definition.data.find(({ id }) => id === effectId)
				: undefined;
			if (!effect) ruleError("Effect definition is unavailable");
			const encounter = dnd5e.EncounterState.safeParse(runtime.ruleState).data;
			const instance = dnd5e.RuntimeEffect.parse({
				...effect,
				id: runtime.newId?.() ?? crypto.randomUUID(),
				origin: source,
				originActorId,
				concentrationId,
				startedAt: runtime.now ?? Date.now(),
				startRound: encounter?.round,
				startTurn: encounter?.turnIndex,
				startTick: encounter ? (encounter.turnTick ?? 0) : undefined,
			});
			if (effects.length >= 100) ruleError("Effect limit reached");
			return this.updateEffects(
				character,
				state,
				[...effects, instance],
				"effect-applied",
			);
		}
		let next: State;
		let outcome: Record<string, unknown> | undefined;
		let damageTaken = 0;
		switch (action.action) {
			case "apply-damage": {
				const { mode, parts, critical } = action.input;
				const profile = deriveCharacter(character.sheet, state);
				const subtotals = new Map<dnd5e.DamageType | undefined, number>();
				for (const { amount, type } of parts)
					subtotals.set(type, (subtotals.get(type) ?? 0) + amount);
				const total = [...subtotals].reduce((sum, [type, base]) => {
					if (mode === "heal" || mode === "temp-hp") return sum + base;
					const amount =
						mode === "half"
							? Math.floor(base / 2)
							: mode === "double"
								? base * 2
								: base;
					return sum + typedDamage(profile, state, amount, type);
				}, 0);
				if (mode === "heal")
					next = cleanDeathState(
						state,
						Math.min(state.maxHp, state.hp + total),
					);
				else if (mode === "temp-hp")
					next = {
						...state,
						tempHp: Math.min(9999, Math.max(state.tempHp, total)),
					};
				else {
					damageTaken = total;
					next = damageCharacter(character, total, undefined, critical, true);
				}
				outcome = { mode, total, hp: next.hp, tempHp: next.tempHp };
				break;
			}
			case "damage":
				damageTaken = typedDamage(
					deriveCharacter(character.sheet, state),
					state,
					action.input.amount,
					action.input.type,
				);
				next = damageCharacter(
					character,
					damageTaken,
					undefined,
					action.input.critical,
					true,
				);
				break;
			case "item-recharge":
				next = {
					...state,
					itemUses: recoverItemUses(
						character,
						this.catalog,
						runtime.random,
						action.input.period,
					),
				};
				break;
			case "heal":
				next = cleanDeathState(
					state,
					Math.min(state.maxHp, state.hp + action.input.amount),
				);
				break;
			case "temp-hp":
				next = {
					...state,
					tempHp: action.input.replace
						? action.input.amount
						: Math.max(state.tempHp, action.input.amount),
				};
				break;
			case "stabilize": {
				if (state.hp !== 0 || character.kind !== "pc")
					ruleError("Only a dying player character can be stabilized");
				next = { ...state, deathSaves: { ...deathSaves, stable: true } };
				break;
			}
			case "condition": {
				const { condition, active, level } = action.input;
				if (condition === "unconscious" && !active && state.hp === 0)
					ruleError("Heal the character to remove unconsciousness at zero HP");
				const exhaustion =
					condition === "exhaustion"
						? active
							? (level ?? Math.min(6, state.exhaustion + 1))
							: 0
						: state.exhaustion;
				const maxHp = effectiveMaxHp(
					deriveCharacter(character.sheet).maxHp,
					exhaustion,
				);
				const conditions = active
					? [...new Set([...state.conditions, condition])]
					: state.conditions.filter((current) => current !== condition);
				next = exhaustionEffects(exhaustion).dead
					? {
							...state,
							hp: 0,
							maxHp,
							conditions,
							exhaustion,
							deathSaves: { ...deathSaves, dead: true },
						}
					: {
							...state,
							hp: Math.min(state.hp, maxHp),
							maxHp,
							exhaustion,
							conditions,
						};
				break;
			}
			case "spell-slot": {
				const i = action.input.level - 1;
				const slots = action.input.pact ? state.pactSlots : state.spellSlots;
				const maxSlots = action.input.pact
					? state.maxPactSlots
					: state.maxSpellSlots;
				const value = (slots[i] ?? 0) + (action.input.restore ? 1 : -1);
				if (value < 0 || value > (maxSlots[i] ?? 0))
					ruleError("No available slot of that level");
				if (
					!action.input.restore &&
					!deriveCharacter(character.sheet).armorTrained
				)
					ruleError("Spellcasting requires armor training");
				const updated = slots.slice();
				updated[i] = value;
				next = {
					...state,
					[action.input.pact ? "pactSlots" : "spellSlots"]: updated,
				};
				break;
			}
			case "resource": {
				const { id, delta } = action.input;
				const resource = Object.hasOwn(state.resources, id)
					? state.resources[id]
					: undefined;
				if (
					!resource ||
					resource.current + delta < 0 ||
					resource.current + delta > resource.max
				)
					ruleError("Insufficient or unavailable resource");
				next = {
					...state,
					resources: {
						...state.resources,
						[id]: { ...resource, current: resource.current + delta },
					},
				};
				break;
			}
			case "short-rest":
			case "long-rest": {
				if (state.hp === 0) ruleError("Rest requires at least 1 HP");
				const long = action.action === "long-rest";
				const dice =
					action.action === "short-rest" ? (action.input?.hitDice ?? 0) : 0;
				if (dice > state.hitDice)
					ruleError("There are not enough unspent Hit Point Dice");
				const profile = deriveCharacter(character.sheet, character.state);
				const rolls: number[] = [];
				let healing = 0;
				for (let i = 0; i < dice; i++) {
					const roll = runtime.random.randomInt(1, profile.hitDie);
					rolls.push(roll);
					healing += Math.max(0, roll + profile.abilityModifiers.con);
				}
				const resources = Object.fromEntries(
					Object.entries(state.resources).map(([id, resource]) => {
						let current = resource.current;
						if (
							resource.recharge === "short" ||
							(long && resource.recharge === "long")
						)
							current = resource.max;
						return [id, { ...resource, current }];
					}),
				);
				const exhaustion = long
					? Math.max(0, state.exhaustion - 1)
					: state.exhaustion;
				const maxHp = deriveCharacter(character.sheet, {
					...state,
					exhaustion,
				}).maxHp;
				next = {
					...state,
					maxHp,
					hp: long ? maxHp : Math.min(maxHp, state.hp + healing),
					tempHp: long ? 0 : state.tempHp,
					hitDice: long
						? Math.min(
								state.maxHitDice,
								state.hitDice + Math.max(1, Math.floor(state.maxHitDice / 2)),
							)
						: state.hitDice - dice,
					spellSlots:
						long || profile.pactMagic
							? state.maxSpellSlots.slice()
							: state.spellSlots,
					pendingRest: undefined,
					pactSlots: state.maxPactSlots.slice(),
					...(state.itemUses
						? {
								itemUses: recoverItemUses(
									character,
									this.catalog,
									runtime.random,
									long ? "longRest" : "shortRest",
								),
							}
						: {}),
					resources,
					exhaustion,
					conditions: exhaustion
						? state.conditions
						: state.conditions.filter(
								(condition) => condition !== "exhaustion",
							),
				};
				outcome = { type: long ? "long" : "short", rolls, healing };
				break;
			}
		}
		const now = runtime.now ?? Date.now();
		let effects = next.effects ?? [];
		if (action.action === "condition") {
			const { condition, active } = action.input;
			const id = "condition-" + condition;
			effects = effects.filter((effect) => effect.id !== id);
			if (active)
				effects = [
					...effects,
					{
						id,
						name: condition,
						changes: [],
						statuses: [condition],
						originActorId: character.id,
						startedAt: now,
						...(condition === "exhaustion"
							? { conditionLevel: next.exhaustion }
							: {}),
					},
				];
		}
		if (action.action === "long-rest") {
			effects = effects.flatMap((effect) => {
				if (!effect.statuses?.includes("exhaustion")) return [effect];
				const level =
					effect.id === "condition-exhaustion"
						? next.exhaustion
						: (effect.conditionLevel ?? 1) - 1;
				if (level > 0) return [{ ...effect, conditionLevel: level }];
				const statuses = effect.statuses.filter(
					(condition) => condition !== "exhaustion",
				);
				return statuses.length || effect.changes.length
					? [{ ...effect, statuses, conditionLevel: undefined }]
					: [];
			});
		}
		if (action.action === "short-rest" || action.action === "long-rest") {
			effects = effects.filter(
				(effect) =>
					!dnd5e.effectExpired(effect, character.id, {
						now,
						special: "shortRest",
					}) &&
					(action.action !== "long-rest" ||
						!dnd5e.effectExpired(effect, character.id, {
							now,
							special: "longRest",
						})),
			);
		}
		effects = effects.filter(
			(effect) => !dnd5e.effectExpired(effect, character.id, { now }),
		);
		if (action.action === "long-rest")
			next.hp = deriveCharacter(character.sheet, { ...next, effects }).maxHp;
		const update = this.updateEffects(
			character,
			next,
			effects,
			action.action === "condition"
				? action.input.active
					? "effect-applied"
					: "effect-removed"
				: "effect-expired",
		);
		if (damageTaken && update.mutations?.[0])
			update.mutations[0].damageTaken = damageTaken;
		if (outcome)
			update.events?.push({
				kind: "rule",
				ruleKind:
					action.action === "apply-damage" ? "damage-applied" : "rest-resolved",
				characterId: character.id,
				payload: { name: character.name, ...outcome },
			});
		return update;
	}

	private async automateActivity(
		card: dnd5e.ActivityCard,
		targets: Character[],
		result: RuleActionResult<State>,
		runtime: Runtime,
		choice: dnd5e.ActivityChoice,
	) {
		if (!["attack", "damage", "save", "heal"].includes(card.type)) return;
		card.automated = true;
		card.resolved = [];
		const magicMissile =
			card.type === "damage" &&
			(isMagicMissileEntry(choice.row.entryId) || card.projectiles?.kind === "dart");
		for (const target of targets) {
			const state =
				result.mutations?.find(({ characterId }) => characterId === target.id)
					?.state ?? target.state;
			const character = { ...target, state };
			if (state.deathSaves.dead) continue;
			const outcome: NonNullable<dnd5e.ActivityCard["resolved"]>[number] = {
				characterId: target.id,
				name: target.name,
			};
			card.resolved.push(outcome);
			if (card.projectiles) {
				const targetItems = card.projectiles.items.filter(
					({ characterId }) => characterId === target.id,
				);
				if (!targetItems.length) continue;
				outcome.projectiles = targetItems.length;
				if (magicMissile) {
					if (hasActiveShield(character, runtime)) {
						outcome.hits = 0;
						outcome.damage = 0;
						outcome.reaction = "护盾术";
						continue;
					}
					const window = this.magicMissileShieldWindow(
						character,
						sliceProjectileCard(card, character),
						runtime,
						result.events?.[0]?.characterId,
					);
					if (window) {
						outcome.pending = true;
						outcome.windowId = window.id;
						card.stage = "initial";
						(result.automationWindows ??= []).push(window);
						continue;
					}
					const mutation = this.applyProjectileDamage(character, targetItems);
					outcome.hits = targetItems.length;
					outcome.damage = mutation.damageTaken ?? 0;
					this.mergeRuleUpdates(result, { mutations: [mutation] });
					continue;
				}
				const hitting = targetItems.filter((item) => item.attack?.hit !== false);
				outcome.hits = hitting.length;
				if (!hitting.length) {
					outcome.damage = 0;
					continue;
				}
				const window = !choice.activity.duration?.concentration
					? this.projectileShieldWindow(
							character,
							targetItems,
							card,
							runtime,
							result.events?.[0]?.characterId,
						)
					: undefined;
				if (window) {
					outcome.pending = true;
					outcome.windowId = window.id;
					card.stage = "initial";
					(result.automationWindows ??= []).push(window);
					continue;
				}
				const mutation = this.applyProjectileDamage(character, hitting);
				outcome.damage = mutation.damageTaken ?? 0;
				this.mergeRuleUpdates(result, { mutations: [mutation] });
				continue;
			}
			if (card.type === "heal") {
				const roll = card.rolls[0];
				if (!roll || roll.total <= 0) continue;
				if (roll.type === "tempHp") {
					const nextState = {
						...state,
						tempHp: Math.min(9999, Math.max(state.tempHp, roll.total)),
					};
					outcome.tempHp = nextState.tempHp;
					this.mergeRuleUpdates(result, {
						mutations: [{ characterId: target.id, state: nextState, hints: [] }],
					});
				} else {
					const nextState = cleanDeathState(
						state,
						Math.min(state.maxHp, state.hp + roll.total),
					);
					outcome.heal = Math.max(0, nextState.hp - state.hp);
					this.mergeRuleUpdates(result, {
						mutations: [{ characterId: target.id, state: nextState, hints: [] }],
					});
				}
				continue;
			}
			const attack = card.attacks.find(
				({ characterId }) => characterId === target.id,
			);
			if (attack?.hit === false) continue;
			const save =
				card.type === "save"
					? card.requests.find(({ characterId }) => characterId === target.id)
					: undefined;
			if (save) {
				const requestOpts = result.checkRequests?.find(({ id }) => id === save.id)
					?.options as { dc?: number; cover?: dnd5e.Cover } | undefined;
				if (requestOpts?.cover && requestOpts.cover !== "none")
					outcome.cover = requestOpts.cover;
				const check = await this.resolveCheck(
					character,
					save.skillKey,
					{ options: requestOpts ?? { dc: save.dc } },
					{ ...runtime, requested: true, resolvingRequestId: undefined },
				);
				const rolled = check.result as dnd5e.CheckResult;
				outcome.save = {
					total: rolled.total,
					success: rolled.success === true,
					dc: save.dc,
				};
			}
			const factor = outcome.save?.success
				? card.onSave === "half"
					? 0.5
					: card.onSave === "full"
						? 1
						: 0
				: 1;
			const parts = this.activityDamageParts(card, !!attack?.critical, factor);
			if (magicMissile && parts.length) {
				if (hasActiveShield(character, runtime)) {
					outcome.damage = 0;
					outcome.reaction = "护盾术";
					continue;
				}
				const window = this.magicMissileShieldWindow(
					character,
					card,
					runtime,
					result.events?.[0]?.characterId,
				);
				if (window) {
					outcome.pending = true;
					outcome.windowId = window.id;
					card.stage = "initial";
					(result.automationWindows ??= []).push(window);
					continue;
				}
			}
			const window =
				attack && parts.length && !choice.activity.duration?.concentration
					? this.shieldWindow(
							character,
							attack,
							card,
							runtime,
							result.events?.[0]?.characterId,
						)
					: undefined;
			if (window) {
				outcome.pending = true;
				outcome.windowId = window.id;
				card.stage = "initial";
				(result.automationWindows ??= []).push(window);
				continue;
			}
			const mutation = this.automatedDamage(
				character,
				parts,
				!!attack?.critical,
			);
			outcome.damage = mutation.damageTaken ?? 0;
			this.mergeRuleUpdates(result, { mutations: [mutation] });
		}
		if (card.type === "save") {
			result.checkRequests = [];
			card.requests = [];
		}
	}

	private magicMissileShieldWindow(
		character: Character,
		card: dnd5e.ActivityCard,
		runtime: Runtime,
		attackerId?: string,
	): AutomationWindow | undefined {
		if (runtime.hidden) return;
		const shield = findShieldReaction(character, null, runtime);
		if (!shield) return;
		return {
			id: runtime.newId?.() ?? crypto.randomUUID(),
			characterId: character.id,
			kind: SHIELD_WINDOW_KIND,
			label: shield.label,
			expiresAt: (runtime.now ?? Date.now()) + AUTOMATION_PROMPT_MS,
			data: JSON.parse(
				JSON.stringify({
					card: {
						...card,
						targets: [{ id: character.id, name: character.name }],
						requests: [],
						resolved: [],
					},
					attackerId,
					magicMissile: true,
				}),
			),
		};
	}

	private shieldWindow(
		character: Character,
		attack: dnd5e.ActivityCard["attacks"][number],
		card: dnd5e.ActivityCard,
		runtime: Runtime,
		attackerId?: string,
	): AutomationWindow | undefined {
		if (runtime.hidden || !attack.hit || attack.critical) return;
		const effectiveTotal = attack.total - dnd5e.coverBonus(attack.cover);
		const shield = findShieldReaction(character, effectiveTotal, runtime);
		if (!shield) return;
		return {
			id: runtime.newId?.() ?? crypto.randomUUID(),
			characterId: character.id,
			kind: SHIELD_WINDOW_KIND,
			label: shield.label,
			expiresAt: (runtime.now ?? Date.now()) + AUTOMATION_PROMPT_MS,
			data: JSON.parse(
				JSON.stringify({
					card: {
						...card,
						targets: [{ id: character.id, name: character.name }],
						attacks: [attack],
						rolls: card.rolls.filter(
							(roll) => !!roll.critical === !!attack.critical,
						),
						requests: [],
						resolved: [],
					},
					attackerId,
				}),
			),
		};
	}

	private projectileShieldWindow(
		character: Character,
		targetItems: NonNullable<dnd5e.ActivityCard["projectiles"]>["items"],
		card: dnd5e.ActivityCard,
		runtime: Runtime,
		attackerId?: string,
	): AutomationWindow | undefined {
		if (runtime.hidden) return;
		const shield = targetItems
			.filter((item) => item.attack?.hit && !item.attack.critical)
			.map((item) =>
				findShieldReaction(
					character,
					item.attack!.total - dnd5e.coverBonus(item.attack!.cover),
					runtime,
				),
			)
			.find(Boolean);
		if (!shield) return;
		return {
			id: runtime.newId?.() ?? crypto.randomUUID(),
			characterId: character.id,
			kind: SHIELD_WINDOW_KIND,
			label: shield.label,
			expiresAt: (runtime.now ?? Date.now()) + AUTOMATION_PROMPT_MS,
			data: JSON.parse(
				JSON.stringify({
					card: sliceProjectileCard(card, character),
					attackerId,
				}),
			),
		};
	}

	private applyProjectileDamage(
		target: Character,
		items: NonNullable<dnd5e.ActivityCard["projectiles"]>["items"],
	): RuleMutation<State> {
		let state = target.state;
		let totalDamage = 0;
		for (const item of items) {
			const parts = projectileDamageParts(item);
			if (!parts.length) continue;
			const step = this.automatedDamage(
				{ ...target, state },
				parts,
				Boolean(item.attack?.critical),
			);
			state = step.state;
			totalDamage += step.damageTaken ?? 0;
		}
		return {
			characterId: target.id,
			state,
			damageTaken: totalDamage,
			hints: [],
		};
	}

	private activityDamageParts(
		card: dnd5e.ActivityCard,
		critical: boolean,
		factor: number,
	) {
		const parts = new Map<dnd5e.DamageType, number>();
		for (const roll of card.rolls) {
			const type = dnd5e.DamageType.safeParse(roll.type).data;
			if (type && !!roll.critical === critical)
				parts.set(type, (parts.get(type) ?? 0) + roll.total);
		}
		return [...parts].map(([type, amount]) => ({
			type,
			amount: Math.floor(amount * factor),
		}));
	}

	private automatedDamage(
		target: Character,
		parts: { type: dnd5e.DamageType; amount: number }[],
		critical: boolean,
	): RuleMutation<State> {
		const profile = deriveCharacter(target.sheet, target.state);
		const total = target.state.deathSaves.dead
			? 0
			: parts.reduce(
					(sum, { amount, type }) =>
						sum + typedDamage(profile, target.state, amount, type),
					0,
				);
		return {
			characterId: target.id,
			state: damageCharacter(target, total, undefined, critical, true),
			damageTaken: total,
			hints: [],
		};
	}

	async resolveAutomationWindow(
		window: AutomationWindow,
		accepted: boolean,
		runtime: Runtime,
	): Promise<RuleActionResult<State>> {
		if (window.kind !== SHIELD_WINDOW_KIND) return {};
		const stored = window.data as {
			card?: unknown;
			attackerId?: string;
			magicMissile?: boolean;
		};
		const card = dnd5e.ActivityCard.parse(stored.card);
		const receiver = await runtime.findCharacter(window.characterId);
		const target = receiver ? liveReactionCharacter(receiver, runtime) : null;
		if (!target || target.state.deathSaves.dead) return {};
		card.stage = "resolution";
		card.reactionWindowId = window.id;
		delete card.ammoSpent;
		delete card.slotLevel;
		if (stored.magicMissile) {
			const reaction = accepted
				? findShieldReaction(target, null, runtime)
				: undefined;
			const state = reaction
				? shieldState(target, reaction, runtime)
				: target.state;
			const blocked = Boolean(reaction || hasActiveShield(target, runtime));
			const items = card.projectiles?.items ?? [];
			const mutation = card.projectiles
				? blocked
					? { characterId: target.id, state, damageTaken: 0, hints: [] }
					: this.applyProjectileDamage({ ...target, state }, items)
				: this.automatedDamage(
						{ ...target, state },
						blocked ? [] : this.activityDamageParts(card, false, 1),
						false,
					);
			card.resolved = [
				{
					characterId: target.id,
					name: target.name,
					...(card.projectiles
						? { projectiles: items.length, hits: blocked ? 0 : items.length }
						: {}),
					damage: mutation.damageTaken,
					windowId: window.id,
					reaction: reaction?.label ?? (blocked ? "护盾术" : undefined),
				},
			];
			return {
				mutations: [mutation],
				events: [
					{
						kind: "rule",
						ruleKind: "activity-used",
						characterId: stored.attackerId,
						payload: card,
					},
				],
			};
		}
		if (card.projectiles) {
			const items = card.projectiles.items;
			const reaction = accepted
				? items
						.filter((item) => item.attack?.hit && !item.attack.critical)
						.map((item) =>
							findShieldReaction(
								target,
								item.attack!.total - dnd5e.coverBonus(item.attack!.cover),
								runtime,
							),
						)
						.find(Boolean)
				: undefined;
			const state = reaction
				? shieldState(target, reaction, runtime)
				: target.state;
			const armorClass = deriveCharacter(target.sheet, state).armorClass;
			for (let i = 0; i < items.length; i++) {
				const item = items[i]!;
				if (item.attack && !item.attack.critical) {
					item.attack.hit =
						item.attack.total >= armorClass + dnd5e.coverBonus(item.attack.cover);
					if (card.attacks[i]) card.attacks[i]!.hit = item.attack.hit;
				}
			}
			const hitting = items.filter((item) => item.attack?.hit);
			const mutation = this.applyProjectileDamage({ ...target, state }, hitting);
			card.resolved = [
				{
					characterId: target.id,
					name: target.name,
					projectiles: items.length,
					hits: hitting.length,
					damage: mutation.damageTaken,
					windowId: window.id,
					reaction: reaction?.label,
				},
			];
			return {
				mutations: [mutation],
				events: [
					{
						kind: "rule",
						ruleKind: "activity-used",
						characterId: stored.attackerId,
						payload: card,
					},
				],
			};
		}
		const attack = card.attacks[0];
		if (!attack) return {};
		const effectiveTotal = attack.total - dnd5e.coverBonus(attack.cover);
		const reaction = accepted
			? findShieldReaction(target, effectiveTotal, runtime)
			: undefined;
		const state = reaction
			? shieldState(target, reaction, runtime)
			: target.state;
		if (!attack.critical)
			attack.hit =
				attack.total >=
				deriveCharacter(target.sheet, state).armorClass +
					dnd5e.coverBonus(attack.cover);
		const mutation = this.automatedDamage(
			{ ...target, state },
			attack.hit ? this.activityDamageParts(card, attack.critical, 1) : [],
			attack.critical,
		);
		card.resolved = [
			{
				characterId: target.id,
				name: target.name,
				damage: mutation.damageTaken,
				windowId: window.id,
				reaction: reaction?.label,
			},
		];
		return {
			mutations: [mutation],
			events: [
				{
					kind: "rule",
					ruleKind: "activity-used",
					characterId: stored.attackerId,
					payload: card,
				},
			],
		};
	}

	async settleRuleMutations(
		mutations: RuleMutation<State>[],
		runtime: Runtime,
	): Promise<RuleActionResult<State>> {
		const result: Required<
			Pick<RuleActionResult<State>, "mutations" | "events" | "checkRequests">
		> = {
			mutations: [...mutations],
			events: [],
			checkRequests: [],
		};
		for (const mutation of mutations) {
			const caster = await runtime.findCharacter(mutation.characterId);
			const state = result.mutations.find(
				({ characterId }) => characterId === mutation.characterId,
			)?.state;
			const concentration = state?.concentration;
			if (!caster || !state || !concentration) continue;
			const inactive =
				!state.hp ||
				state.deathSaves.dead ||
				dnd5e.activeConditions(state).conditions.includes("incapacitated");
			const root = state.effects?.find(({ id }) => id === concentration.id);
			const expired =
				!root ||
				dnd5e.effectExpired(root, caster.id, {
					now: runtime.now ?? Date.now(),
				});
			if (inactive || expired) {
				this.mergeRuleUpdates(
					result,
					await this.endConcentration(
						caster,
						state,
						runtime,
						inactive ? "incapacitated" : "expired",
						result.mutations,
					),
				);
			} else if (mutation.damageTaken && runtime.automationLevel === "full") {
				const dc = concentrationDC(mutation.damageTaken);
				const check = await this.resolveCheck(
					{ ...caster, state },
					"save:con",
					{ options: { dc } },
					{ ...runtime, requested: true, resolvingRequestId: undefined },
				);
				const rolled = check.result as dnd5e.CheckResult;
				result.events.push({
					kind: "check",
					characterId: caster.id,
					skillKey: "save:con",
					result: rolled,
				});
				if (!rolled.success)
					this.mergeRuleUpdates(
						result,
						await this.endConcentration(
							caster,
							state,
							runtime,
							"failed-save",
							result.mutations,
						),
					);
			} else if (mutation.damageTaken) {
				const id = runtime.newId?.() ?? crypto.randomUUID();
				const dc = concentrationDC(mutation.damageTaken);
				result.mutations = result.mutations.map((current) =>
					current.characterId === caster.id
						? {
								...current,
								state: {
									...state,
									concentration: {
										...concentration,
										saves: [...(concentration.saves ?? []), id],
									},
								},
							}
						: current,
				);
				result.checkRequests.push({
					id,
					characterId: caster.id,
					skillKey: "save:con",
					options: { dc },
				});
				result.events.push({
					kind: "rule",
					ruleKind: "concentration-check",
					characterId: caster.id,
					payload: { name: caster.name, spell: concentration.name, dc },
				});
			}
		}
		return result;
	}

	private mergeRuleUpdates(
		result: RuleActionResult<State>,
		update: RuleActionResult<State>,
	) {
		const byActor = new Map(
			result.mutations?.map((mutation) => [mutation.characterId, mutation]),
		);
		for (const mutation of update.mutations ?? []) {
			const existing = byActor.get(mutation.characterId);
			byActor.set(mutation.characterId, {
				...existing,
				...mutation,
				hints: [...(existing?.hints ?? []), ...mutation.hints],
			});
		}
		result.mutations = [...byActor.values()];
		result.events = [...(result.events ?? []), ...(update.events ?? [])];
	}

	private async beginConcentration(
		caster: Character,
		choice: dnd5e.ActivityChoice,
		targets: Character[],
		card: dnd5e.ActivityCard,
		result: RuleActionResult<State>,
		runtime: Runtime,
	) {
		const duration = choice.activity.duration;
		if (!duration) return;
		const state =
			result.mutations?.find(({ characterId }) => characterId === caster.id)
				?.state ?? caster.state;
		if (state.concentration)
			this.mergeRuleUpdates(
				result,
				await this.endConcentration(
					caster,
					state,
					runtime,
					"replaced",
					result.mutations,
				),
			);
		const draft = (actor: Character) =>
			result.mutations?.find(({ characterId }) => characterId === actor.id)
				?.state ?? actor.state;
		const source = { packId: choice.row.packId, entryId: choice.row.entryId };
		const encounter = dnd5e.EncounterState.safeParse(runtime.ruleState).data;
		const nextId = () => runtime.newId?.() ?? crypto.randomUUID();
		const id = nextId();
		const clock = {
			origin: source,
			originActorId: caster.id,
			concentrationId: id,
			startedAt: runtime.now ?? Date.now(),
			startRound: encounter?.round,
			startTurn: encounter?.turnIndex,
			startTick: encounter ? (encounter.turnTick ?? 0) : undefined,
		};
		const root: dnd5e.RuntimeEffect = {
			...clock,
			id,
			name: choice.row.name,
			changes: [],
			concentration: true,
			duration: concentrationDuration(duration),
		};
		const definitions =
			dnd5e.ActiveEffect.array().safeParse(
				(choice.row.data as { effects?: unknown }).effects,
			).data ?? [];
		const applied = definitions.filter(
			(effect) =>
				choice.activity.effectIds?.includes(effect.id) ??
				effect.concentration === true,
		);
		const affected = targets.length ? targets : [caster];
		const pendingEffects: NonNullable<
			NonNullable<State["concentration"]>["pendingEffects"]
		> = [];
		for (const target of affected) {
			if (
				card.attacks.some(
					(attack) => attack.characterId === target.id && attack.hit === false,
				) ||
				card.resolved?.some(
					({ characterId, save }) => characterId === target.id && save?.success,
				)
			)
				continue;
			const effects = applied.map((effect) => ({
				...effect,
				...clock,
				id: nextId(),
			}));
			if (!effects.length) continue;
			const request =
				choice.activity.type === "save" &&
				card.requests.find(({ characterId }) => characterId === target.id);
			if (request) {
				pendingEffects.push({
					requestId: request.id,
					targetId: target.id,
					instances: effects,
				});
			} else {
				const current = draft(target);
				this.mergeRuleUpdates(
					result,
					this.updateEffects(
						target,
						current,
						[...(current.effects ?? []), ...effects],
						"effect-applied",
					),
				);
			}
		}
		const current = draft(caster);
		const next = {
			...current,
			concentration: {
				id,
				source,
				name: choice.row.name,
				...(pendingEffects.length ? { pendingEffects } : {}),
			},
		};
		this.mergeRuleUpdates(
			result,
			this.updateEffects(
				caster,
				next,
				[...(current.effects ?? []), root],
				"effect-applied",
			),
		);
		result.events?.push({
			kind: "rule",
			ruleKind: "concentration-started",
			characterId: caster.id,
			payload: { name: caster.name, spell: choice.row.name, id },
		});
	}

	private async endConcentration(
		caster: Character,
		state: State,
		runtime: Runtime,
		reason: string,
		drafts: RuleMutation<State>[] = [],
	): Promise<RuleActionResult<State>> {
		const concentration = state.concentration;
		if (!concentration) return {};
		const ids = new Set([
			caster.id,
			...((await runtime.listCharacterIds?.()) ?? []),
			...drafts.map(({ characterId }) => characterId),
		]);
		const result: RuleActionResult<State> = {};
		for (const id of ids) {
			const target =
				id === caster.id ? caster : await runtime.findCharacter(id);
			if (!target) continue;
			const draft =
				id === caster.id
					? state
					: (drafts.find(({ characterId }) => characterId === id)?.state ??
						target.state);
			const effects = (draft.effects ?? []).filter(
				(effect) =>
					effect.concentrationId !== concentration.id ||
					effect.originActorId !== caster.id,
			);
			if (id === caster.id || effects.length !== (draft.effects?.length ?? 0))
				this.mergeRuleUpdates(
					result,
					this.updateEffects(
						target,
						id === caster.id ? { ...draft, concentration: undefined } : draft,
						effects,
						"effect-removed",
					),
				);
		}
		result.events?.push({
			kind: "rule",
			ruleKind: "concentration-ended",
			characterId: caster.id,
			payload: { name: caster.name, spell: concentration.name, reason },
		});
		return result;
	}

	private async settleConcentrationSave(
		target: Character,
		runtime: Runtime,
		success: boolean,
	): Promise<RuleActionResult<State>> {
		const requestId = runtime.resolvingRequestId;
		if (!requestId) return {};
		const result: RuleActionResult<State> = {};
		const { concentration } = target.state;
		if (concentration?.saves?.includes(requestId)) {
			if (!success)
				return this.endConcentration(
					target,
					target.state,
					runtime,
					"failed-save",
				);
			return {
				mutations: [
					{
						characterId: target.id,
						hints: [],
						state: {
							...target.state,
							concentration: {
								...concentration,
								saves: concentration.saves.filter((id) => id !== requestId),
							},
						},
					},
				],
			};
		}
		for (const id of new Set([
			target.id,
			...((await runtime.listCharacterIds?.()) ?? []),
		])) {
			const caster =
				id === target.id ? target : await runtime.findCharacter(id);
			const spell = caster?.state.concentration;
			const effect = spell?.pendingEffects?.find(
				(pending) =>
					pending.requestId === requestId && pending.targetId === target.id,
			);
			if (!caster || !spell || !effect) continue;
			const casterState = {
				...caster.state,
				concentration: {
					...spell,
					pendingEffects: spell.pendingEffects?.filter(
						(pending) => pending !== effect,
					),
				},
			};
			result.mutations = [{ characterId: id, state: casterState, hints: [] }];
			if (!success) {
				const targetState =
					caster.id === target.id ? casterState : target.state;
				this.mergeRuleUpdates(
					result,
					this.updateEffects(
						target,
						targetState,
						[...(targetState.effects ?? []), ...effect.instances],
						"effect-applied",
					),
				);
			}
			break;
		}
		return result;
	}

	private updateEffects(
		character: Character,
		state: State,
		effects: dnd5e.RuntimeEffect[],
		kind: string,
	): RuleActionResult<State> {
		if (effects.length > 100) ruleError("Effect limit reached");
		const before = character.state.effects ?? [];
		const removed = before.filter(
			({ id }) => !effects.some((effect) => effect.id === id),
		);
		const added = effects.filter(
			({ id }) => !before.some((effect) => effect.id === id),
		);
		const changed = kind === "effect-applied" ? added : removed;
		const next = {
			...state,
			...(state.effects || effects.length ? { effects } : {}),
		};
		const derived = deriveCharacter(character.sheet, next);
		next.maxHp = derived.maxHp;
		next.hp = Math.min(next.hp, next.maxHp);
		if (dnd5e.activeConditions(next).exhaustion >= 6) {
			next.hp = 0;
			next.deathSaves = { ...deathSaves, dead: true };
		}
		return {
			mutations: [{ characterId: character.id, state: next, hints: [] }],
			events: changed.length
				? [
						{
							kind: "rule",
							ruleKind: kind,
							characterId: character.id,
							payload: {
								name: character.name,
								effectIds: changed.map(({ id }) => id),
								effects: changed.map(({ name }) => name),
							},
						},
					]
				: [],
		};
	}

	private async expireEncounterEffects(
		runtime: Runtime,
		action: string,
		result: RuleActionResult<State>,
	) {
		if (
			![
				"encounter-next",
				"encounter-delay",
				"encounter-remove",
				"encounter-end",
			].includes(action)
		)
			return result;
		const before = dnd5e.EncounterState.safeParse(runtime.ruleState).data;
		const next = dnd5e.EncounterState.safeParse(result.ruleState).data;
		if (!before) return result;
		const previousActor = activeCombatant(before)?.characterId;
		const nextActor = next && activeCombatant(next)?.characterId;
		if (next && action === "encounter-remove") {
			if (previousActor === nextActor) return result;
			next.turnTick = (before.turnTick ?? 0) + 1;
			result.ruleState = next;
		}
		const now = runtime.now ?? Date.now();
		const boundaries: dnd5e.EffectBoundary[] = [
			{ now, actorId: previousActor, phase: "end" },
			next
				? {
						now,
						actorId: nextActor,
						phase: "start",
						round: next.round,
						tick: next.turnTick ?? 0,
					}
				: { now, special: "combatEnd" },
		];
		for (const id of await (runtime.listCharacterIds?.() ??
			Promise.resolve(
				before.combatants.map(({ characterId }) => characterId),
			))) {
			const target = await runtime.findCharacter(id);
			if (!target?.state.effects?.length) continue;
			const remaining = target.state.effects.filter(
				(effect) =>
					!boundaries.some((boundary) =>
						dnd5e.effectExpired(effect, id, boundary),
					),
			);
			if (remaining.length === target.state.effects.length) continue;
			const update = this.updateEffects(
				target,
				target.state,
				remaining,
				"effect-expired",
			);
			(result.mutations ??= []).push(...(update.mutations ?? []));
			(result.events ??= []).push(...(update.events ?? []));
		}
		return result;
	}

	/** 创建参战者；先攻值缺省由服务端掷出（d20 + 先攻调整，按状态应用优劣势） */
	private async rollCombatant(
		runtime: Runtime,
		characterId: string,
		options: { initiative?: number; hidden?: boolean },
	): Promise<dnd5e.EncounterCombatant> {
		const character = await runtime.findCharacter(characterId);
		if (!character) ruleError("Encounter character is unavailable");
		const profile = deriveCharacter(character.sheet, character.state);
		const initiative =
			options.initiative ??
			rollD20(
				runtime.random,
				checkMode(character, "initiative", "normal", profile, "dex"),
			).roll + profile.initiative;
		return {
			characterId,
			name: character.name,
			kind: character.kind,
			initiative,
			dex: profile.abilities.dex,
			hidden: options.hidden === true,
			delayed: false,
		};
	}

	/** 遭遇管理（开始、推进、结束、增删、重排、隐藏、延迟）：仅 GM，结果写入团规则运行态 */
	private async applyEncounterAction(
		action: EncounterAction,
		runtime: Runtime,
	): Promise<RuleActionResult<State>> {
		if (!runtime.isGm)
			throw new AppError(
				"FORBIDDEN",
				"Only the GM can manage an encounter",
				403,
			);
		if (action.action === "encounter-start") {
			const ids = [...new Set(action.input.characterIds)];
			const hiddenIds = new Set(action.input.hiddenCharacterIds ?? []);
			const combatants: dnd5e.EncounterCombatant[] = [];
			for (const characterId of ids) {
				combatants.push(
					await this.rollCombatant(runtime, characterId, {
						initiative: action.input.initiatives?.[characterId],
						hidden: hiddenIds.has(characterId),
					}),
				);
			}
			return {
				ruleState: {
					round: 1,
					turnIndex: 0,
					combatants: sortCombatants(combatants),
				} satisfies dnd5e.EncounterState,
			};
		}
		if (action.action === "encounter-end") return { ruleState: null };
		const parsed = dnd5e.EncounterState.safeParse(runtime.ruleState);
		if (!parsed.success) ruleError("There is no active encounter");
		const encounter = parsed.data;
		const present = (characterId: string) =>
			encounter.combatants.find((item) => item.characterId === characterId);
		switch (action.action) {
			case "encounter-next": {
				const next = advanceTurn(encounter);
				if (!next) ruleError("There is no combatant able to act");
				return { ruleState: next };
			}
			case "encounter-add": {
				if (encounter.combatants.length >= 100)
					ruleError("Too many combatants");
				if (present(action.characterId))
					ruleError("The character is already in the encounter");
				const combatant = await this.rollCombatant(
					runtime,
					action.characterId,
					action.input ?? {},
				);
				return { ruleState: addCombatant(encounter, combatant) };
			}
			case "encounter-remove": {
				if (!present(action.characterId))
					ruleError("The character is not in the encounter");
				return {
					ruleState: removeCombatants(
						encounter,
						({ characterId }) => characterId === action.characterId,
					),
				};
			}
			case "encounter-set-order": {
				if (!present(action.characterId))
					ruleError("The character is not in the encounter");
				return {
					ruleState: setInitiative(
						encounter,
						action.characterId,
						action.input.initiative,
					),
				};
			}
			case "encounter-hide": {
				if (!present(action.characterId))
					ruleError("The character is not in the encounter");
				return {
					ruleState: patchCombatant(encounter, action.characterId, {
						hidden: action.input.hidden,
					}),
				};
			}
			case "encounter-delay": {
				if (activeCombatant(encounter)?.characterId !== action.characterId)
					ruleError("Only the acting combatant can delay");
				const delayed = patchCombatant(encounter, action.characterId, {
					delayed: true,
				});
				const next = advanceTurn(delayed);
				if (!next || next.turnIndex === encounter.turnIndex)
					ruleError("There is no other combatant able to act");
				return { ruleState: next };
			}
			case "encounter-resume": {
				if (!present(action.characterId)?.delayed)
					ruleError("The combatant is not delayed");
				return { ruleState: resumeCombatant(encounter, action.characterId) };
			}
		}
	}

	reconcileRuleState(
		state: unknown,
		isEnrolled: (characterId: string) => boolean,
	) {
		const parsed = dnd5e.EncounterState.safeParse(state);
		if (!parsed.success) return null;
		const reconciled = removeCombatants(
			parsed.data,
			({ characterId }) => !isEnrolled(characterId),
		);
		return reconciled === parsed.data ? state : reconciled;
	}

	/** 非 GM 看到去掉隐藏参战者的遭遇状态；GM 看到完整状态 */
	viewRuleState(
		state: unknown,
		viewer: { isGm: boolean; characterIds: readonly string[] },
	) {
		const parsed = dnd5e.EncounterState.safeParse(state);
		if (!parsed.success) return null;
		return viewer.isGm ? parsed.data : encounterForPlayers(parsed.data);
	}

	viewTurnTracker(
		state: unknown,
		viewer: { isGm: boolean; characterIds: readonly string[] },
	): TurnTrackerView | null {
		const parsed = dnd5e.EncounterState.safeParse(state);
		return parsed.success ? encounterTurnView(parsed.data, viewer.isGm) : null;
	}
}
