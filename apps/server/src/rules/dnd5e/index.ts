import {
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

function damageCharacter(
	character: Character,
	amount: number,
	type?: dnd5e.DamageType,
	critical = false,
): State {
	const { state, sheet } = character;
	if (state.deathSaves.dead || amount === 0) return state;
	const profile = deriveCharacter(sheet);
	const petrified = state.conditions.includes("petrified");
	if (
		type &&
		(profile.immunities.includes(type) || (petrified && type === "poison"))
	)
		return state;
	if (petrified || (type && profile.resistances.includes(type)))
		amount = Math.floor(amount / 2);
	if (type && profile.vulnerabilities.includes(type)) amount *= 2;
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
	const { conditions, exhaustion } = character.state;
	const effects = exhaustionEffects(exhaustion);
	const attacking = key.startsWith("attack:");
	const abilityCheck =
		key.startsWith("ability:") ||
		key.startsWith("skill:") ||
		key === "initiative";
	const targetConditions = target?.state.conditions ?? [];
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
	const disadvantage =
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
	return advantage === disadvantage
		? "normal"
		: advantage
			? "advantage"
			: "disadvantage";
}

export class Dnd5eRuleSystem extends RuleSystem<Sheet, State> {
	readonly id = "dnd5e";
	readonly senses = dnd5e.senses;
	readonly defaultTokenSight = dnd5e.defaultTokenSight;
	readonly metadata = {
		id: this.id,
		name: "D&D 5e（2014）",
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

	validateCreationSheet(sheet: unknown, result: unknown) {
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
			hp: Math.min(state.hp, effectiveMaxHp(next.maxHp, state.exhaustion)),
			maxHp: effectiveMaxHp(next.maxHp, state.exhaustion),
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
				? { conditions: state.conditions, exhaustion: state.exhaustion }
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
			edit.hp !== undefined ? Math.min(state.maxHp, edit.hp) : state.hp;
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
		const profile = deriveCharacter(character.sheet);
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
		if (kind === "attack") {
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
		}
		if ((kind === "death" || kind === "initiative") && input.dc !== undefined)
			ruleError("This roll does not accept a DC");
		if (input.targetId) {
			if (input.dc !== undefined || input.targetId === character.id)
				ruleError("Choose a target or manual AC");

			if (!runtime.isGm && !runtime.requested)
				throw new AppError(
					"FORBIDDEN",
					"Only the GM can select an attack target",
					403,
				);
			if (!(await runtime.findCharacter(input.targetId)))
				ruleError("Target is unavailable in this session");
		}
		return input;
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
		const profile = deriveCharacter(character.sheet);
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
		const target = input.targetId
			? ((await runtime.findCharacter(input.targetId)) ?? undefined)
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
				state.conditions.some((condition) =>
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
		const weaponDisadvantage =
			(properties.includes("heavy") &&
				dnd5e.RACES[character.sheet.raceId]?.size === "small") ||
			(properties.includes("close-range-disadvantage") &&
				input.distanceFeet !== undefined &&
				input.distanceFeet <= 5);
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
		const modifier = attack
			? attack.attackBonus + abilityDelta
			: kind === "skill"
				? profile.skillModifiers[key as dnd5e.Skill]
				: kind === "save"
					? profile.savingThrows[key as dnd5e.Ability]
					: kind === "initiative"
						? profile.initiative
						: profile.abilityModifiers[ability];
		const total = dice.roll + modifier;
		const dc = target
			? deriveCharacter(target.sheet).armorClass
			: (input.dc ?? null);
		const incapacitatedSave =
			kind === "save" &&
			(ability === "str" || ability === "dex") &&
			state.conditions.some((condition) =>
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
		};
		if (!attack || success === false) return { result };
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
		return {
			result,
			mutations: [
				{
					characterId: target.id,
					state: damageCharacter(target, damage, attack.damage.type, critical),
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

	async applyRuleAction(
		command: RuleActionCommand,
		runtime: Runtime,
	): Promise<RuleActionResult<State>> {
		if (!dnd5e.ACTION_NAMES.includes(command.action)) unsupportedRuleAction();
		const parsed = dnd5e.Action.safeParse(command);
		if (!parsed.success) throw validationFailed(parsed.error);
		const action = parsed.data;
		if (isEncounterAction(action))
			return this.applyEncounterAction(action, runtime);
		const character = await runtime.findCharacter(action.characterId);
		if (!character) ruleError("Character is unavailable in this session");
		const { state } = character;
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
		let next: State;
		switch (action.action) {
			case "damage":
				next = damageCharacter(
					character,
					action.input.amount,
					action.input.type,
					action.input.critical,
				);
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
				const profile = deriveCharacter(character.sheet);
				let healing = 0;
				for (let i = 0; i < dice; i++)
					healing += Math.max(
						0,
						runtime.random.randomInt(1, profile.hitDie) +
							profile.abilityModifiers.con,
					);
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
				const maxHp = effectiveMaxHp(profile.maxHp, exhaustion);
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
					pactSlots: state.maxPactSlots.slice(),
					resources,
					exhaustion,
					conditions: exhaustion
						? state.conditions
						: state.conditions.filter(
								(condition) => condition !== "exhaustion",
							),
				};
				break;
			}
		}
		return {
			mutations: [{ characterId: character.id, state: next, hints: [] }],
		};
	}

	/** 创建参战者；先攻值缺省由服务端掷出（d20 + 先攻调整，按状态应用优劣势） */
	private async rollCombatant(
		runtime: Runtime,
		characterId: string,
		options: { initiative?: number; hidden?: boolean },
	): Promise<dnd5e.EncounterCombatant> {
		const character = await runtime.findCharacter(characterId);
		if (!character) ruleError("Encounter character is unavailable");
		const profile = deriveCharacter(character.sheet);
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
