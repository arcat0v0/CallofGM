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
	AUTOMATION_PROMPT_MS, dnd5r, type AutomationWindow,
	type RegionTriggerAction,
	type RuleActionCommand,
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
	type RuleMutation,
	RuleSystem,
	type RuntimeCharacter,
	type SessionStateContext,
	unsupportedRuleAction,
} from "../rule-system";

type Sheet = dnd5r.CharacterSheet;
type State = dnd5r.SessionState;
type Character = RuntimeCharacter<Sheet, State>;
type Runtime = RuleRuntime<Sheet, State>;
type Derived = dnd5r.DerivedCharacter;
const deathSaves = { successes: 0, failures: 0, stable: false, dead: false };

type EncounterAction = Extract<dnd5r.Action, { action: `encounter-${string}` }>;

function isEncounterAction(action: dnd5r.Action): action is EncounterAction {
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

function typedDamage(profile: Derived, amount: number, type?: dnd5r.DamageType) {
	if (!type) return amount;
	if (profile.immunities.includes(type)) return 0;
	if (profile.resistances.includes(type)) amount = Math.floor(amount / 2);
	return profile.vulnerabilities.includes(type) ? amount * 2 : amount;
}

function damageCharacter(
	catalog: dnd5r.DndCatalog,
	character: Character,
	amount: number,
	type?: dnd5r.DamageType,
	critical = false,
): State {
	const { state, sheet } = character;
	if (state.deathSaves.dead || amount === 0) return state;
	if (type) amount = typedDamage(dnd5r.deriveCharacter(sheet, catalog, state), amount, type);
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

function rollD20(random: RandomSource, mode: dnd5r.RollMode) {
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
	supplied: dnd5r.RollMode,
	profile: Derived,
	ability?: dnd5r.Ability,
	target?: Character,
	heavy = false,
	distanceFeet?: number,
): dnd5r.RollMode {
	const { conditions } = profile;
	const attacking = key.startsWith("attack:");
	const targetConditions = target ? dnd5r.activeConditions(target.state).conditions : [];
	const near = distanceFeet !== undefined && distanceFeet <= 5;
	const far = distanceFeet !== undefined && distanceFeet > 5;
	const flags = profile.rollFlags[attacking ? "attack" : key.startsWith("save:") ? "save" : "check"];
	const advantage =
		flags.advantage || supplied === "advantage" ||
		(attacking && (
			(near && targetConditions.includes("prone")) ||
			targetConditions.some((condition) =>
				["blinded", "restrained", "paralyzed", "stunned", "unconscious"].includes(condition),
			)
		));
	const disadvantage =
		flags.disadvantage || supplied === "disadvantage" || heavy ||
		(!profile.armorTrained && (ability === "str" || ability === "dex")) ||
		(key === "skill:stealth" && profile.stealthDisadvantage) ||
		(attacking && (
			targetConditions.includes("invisible") ||
			(far && targetConditions.includes("prone"))
		)) ||
		(key === "save:dex" && conditions.includes("restrained"));
	return advantage === disadvantage
		? "normal"
		: advantage
			? "advantage"
			: "disadvantage";
}

export class Dnd5rRuleSystem extends RuleSystem<Sheet, State> {
	readonly senses = dnd5r.senses;
	readonly id = "dnd5r";
	readonly metadata = {
		id: this.id,
		name: "D&D 5e（2024）",
		automationLevels: dnd5r.automationLevels,
		version: "1.0.0",
		apiVersion: RULE_API_VERSION,
		description: "2024 fifth-edition compatibility based on SRD 5.2.1",
		permanentSheetFields: dnd5r.ABILITIES.map(
			(ability) => `abilities.${ability}`,
		),
		permanentFieldRange: { min: 1, max: 30 },
	};
	readonly characterSheetSchema = dnd5r.CharacterSheet.superRefine((sheet, ctx) => {
		for (const message of dnd5r.multiclassIssues(sheet, this.catalog))
			ctx.addIssue({ code: "custom", path: ["classLevels"], message });
		const skills = this.deriveCharacter(sheet).skillProficiencies;
		if (sheet.expertise.some((skill) => !skills.includes(skill))) {
			ctx.addIssue({ code: "custom", path: ["expertise"], message: "Expertise requires skill proficiency" });
		}
	});
	readonly sessionStateSchema = dnd5r.SessionState;
	readonly contentEntrySchemas = dnd5r.contentEntrySchemas;
	readonly contentTranslatablePaths = dnd5r.contentTranslatablePaths;
	readonly measurement = dnd5r.dnd5rMeasurementPolicy;
	readonly publicStateFields = dnd5r.SESSION_PUBLIC_FIELDS;

	constructor(private catalog = dnd5r.emptyCatalog) {
		super();
	}

	loadCatalog(rows: readonly dnd5r.CatalogRow[]) {
		this.catalog = dnd5r.createCatalog(rows);
	}

	private deriveCharacter(sheet: Sheet, state?: State) {
		return dnd5r.deriveCharacter(sheet, this.catalog, state);
	}

	createEmptySheet() {
		return dnd5r.createBlankSheet();
	}

	parseCreationOptions(input: unknown) {
		const parsed = dnd5r.CreationRollOptions.safeParse(input);
		if (!parsed.success) throw validationFailed(parsed.error);
		return parsed.data;
	}

	rollCreation(options: unknown, random: RandomSource) {
		this.parseCreationOptions(options);
		const dice = Array.from({ length: 6 }, () => Array.from({ length: 4 }, () => random.randomInt(1, 6)));
		const scores = dice.map((roll) => roll.reduce((sum, value) => sum + value, 0) - Math.min(...roll));
		return { dice, scores };
	}

	creationChoiceCount() { return 1; }

	validateNewSheet(sheet: Sheet, roll?: unknown) {
		if (sheet.levelHistory?.length) ruleError("New sheets cannot contain level history");
		const plan = sheet.creationPlan;
		if (!plan) return;
		if (plan.method === "rolled") {
			const result = dnd5r.CreationRollResult.safeParse(roll).data;
			if (!result || [...result.scores].sort().join() !== Object.values(plan.scores).sort().join())
				ruleError("Use the recorded creation roll scores");
		}
		try {
			const expected = dnd5r.buildGuidedSheet(plan, this.catalog);
			for (const key of ["level", "classLevels", "abilities", "skills", "languages", "feats", "inventory", "gold", "resistances", "catalogRefs"] as const)
				if (JSON.stringify(sheet[key]) !== JSON.stringify(expected[key])) ruleError("Sheet values do not match the creation choices");
		} catch (error) {
			ruleError(error instanceof Error ? error.message : "Invalid creation choices");
		}
	}

	validateSheetUpdate(before: Sheet, after: Sheet) {
		const guided = before.creationPlan || before.classLevels || before.levelHistory?.length;
		if (guided && (before.level !== after.level || JSON.stringify(before.classLevels) !== JSON.stringify(after.classLevels)))
			ruleError("Use guided advancement to change class levels");
		if (JSON.stringify(before.levelHistory ?? []) !== JSON.stringify(after.levelHistory ?? []))
			ruleError("Level history is managed by guided advancement");
	}

	applySheetAction(sheet: Sheet, input: unknown, random: RandomSource) {
		const parsed = dnd5r.AdvancementAction.safeParse(input);
		if (!parsed.success) throw validationFailed(parsed.error);
		try {
			const next = parsed.data.action === "undo-level" ? dnd5r.undoLevel(sheet)
				: dnd5r.advanceLevel(sheet, parsed.data, this.catalog, (faces) => random.randomInt(1, faces));
			return this.characterSheetSchema.parse(next);
		} catch (error) {
			ruleError(error instanceof Error ? error.message : "Invalid advancement choices");
		}
	}

	initializeSessionState(sheet: Sheet, context?: SessionStateContext): State {
		const derived = this.deriveCharacter(sheet);
		return {
			hp: derived.maxHp,
			maxHp: derived.maxHp,
			tempHp: 0,
			conditions: [],
			exhaustion: 0,
			deathSaves,
			hitDice: derived.maxHitDice,
			maxHitDice: derived.maxHitDice,
			...(sheet.classLevels ? { hitDicePools: derived.hitDicePools, maxHitDicePools: derived.hitDicePools } : {}),
			...(sheet.classLevels && derived.pactSlots.length ? { pactSlots: [...derived.pactSlots], maxPactSlots: [...derived.pactSlots] } : {}),
			spellSlots: [...derived.spellSlots],
			maxSpellSlots: [...derived.spellSlots],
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
		const next = { ...this.initializeSessionState(newSheet), maxHp: this.deriveCharacter(newSheet, state).maxHp };
		const preserveSpent = (max: number, oldMax: number, current: number) =>
			Math.max(0, Math.min(max, max - (oldMax - current)));
		const pactSlot =
			newSheet.classId === "warlock" &&
			!state.maxPactSlots &&
			!newSheet.creatureId &&
			!newSheet.spellSlotsOverride
				? state.maxSpellSlots.findIndex((max) => max > 0)
				: -1;
		const maxHitDicePools = next.maxHitDicePools;
		const hitDicePools = maxHitDicePools && Object.fromEntries(Object.entries(maxHitDicePools).map(([die, max]) => {
			const key = die as keyof NonNullable<State["hitDicePools"]>;
			const oldMax = state.maxHitDicePools?.[key] ?? (Number(die) === this.deriveCharacter(newSheet).hitDie ? state.maxHitDice : 0);
			const current = state.hitDicePools?.[key] ?? (oldMax && !state.hitDicePools ? state.hitDice : 0);
			return [die, preserveSpent(max, oldMax, current)];
		}));
		const previousPactMax = state.maxPactSlots ?? (pactSlot >= 0 ? state.maxSpellSlots : []);
		const previousPact = state.pactSlots ?? (pactSlot >= 0 ? state.spellSlots : []);
		const oldRank = previousPactMax.findIndex((value) => value > 0);
		return {
			...state,
			hitDicePools,
			maxHitDicePools,
			pactSlots: next.maxPactSlots?.map((value) => preserveSpent(value, previousPactMax[oldRank] ?? 0, previousPact[oldRank] ?? 0)),
			maxPactSlots: next.maxPactSlots,
			hp: Math.min(state.hp, next.maxHp),
			maxHp: next.maxHp,
			hitDice: preserveSpent(next.maxHitDice, state.maxHitDice, state.hitDice),
			maxHitDice: next.maxHitDice,
			spellSlots: next.maxSpellSlots.map((max, i) =>
				preserveSpent(
					max,
					state.maxSpellSlots[pactSlot >= 0 ? pactSlot : i] ?? 0,
					state.spellSlots[pactSlot >= 0 ? pactSlot : i] ?? 0,
				),
			),
			maxSpellSlots: next.maxSpellSlots,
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
				? { ...dnd5r.activeConditions(state), ...(state.concentration ? { concentrating: true } : {}) }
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
		const parsed = dnd5r.StateEditInput.safeParse(rawEdit);
		if (!parsed.success) throw validationFailed(parsed.error);
		const edit = parsed.data;
		const hp =
			edit.hp !== undefined
				? Math.min(state.maxHp, edit.hp)
				: edit.hpDelta !== undefined
					? Math.min(state.maxHp, Math.max(0, state.hp + edit.hpDelta))
					: state.hp;
		if (hp === state.hp) unsupportedRuleAction();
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
		const parsed = dnd5r.CheckOptions.safeParse(
			options === undefined ? {} : options,
		);
		if (!parsed.success) throw validationFailed(parsed.error);
		const input = parsed.data;
		const [kind, key, trailing] = skillKey.split(":");
		const profile = this.deriveCharacter(character.sheet, character.state);
		if (
			trailing !== undefined ||
			(kind === "ability" || kind === "save"
				? !dnd5r.Ability.safeParse(key).success
				: kind === "skill"
					? !dnd5r.Skill.safeParse(key).success
					: kind === "attack"
						? !profile.attacks.some((attack) => attack.id === key)
						: (kind !== "initiative" && kind !== "death") || key !== undefined)
		) {
			throw new AppError("SKILL_NOT_FOUND", "Unknown D&D test or attack", 400);
		}
		if (
			kind !== "attack" &&
			(input.targetId || input.ability || input.twoHanded || input.distanceFeet !== undefined)
		)
			ruleError("Attack options require an attack");
		if (input.cover && kind !== "attack" && !(kind === "save" && key === "dex"))
			ruleError("Cover applies only to attacks and Dexterity saving throws");
		if ((kind === "death" || kind === "initiative") && input.dc !== undefined)
			ruleError("This roll does not accept a DC");
		if (input.targetId) {
			if (input.dc !== undefined || input.targetId === character.id)
				ruleError("Choose a target or manual AC");
			const encounter = dnd5r.EncounterState.safeParse(runtime.ruleState);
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
			) {
				throw new AppError(
					"FORBIDDEN",
					"Targeted attacks require encounter membership",
					403,
				);
			}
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
					weapon?.properties.includes("two-handed-unmounted"),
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
			dnd5r.CheckResult["kind"],
			string,
		];
		const { random } = runtime;
		const { state } = character;
		const profile = this.deriveCharacter(character.sheet, character.state);
		if (state.deathSaves.dead || profile.exhaustionPenalty === -12) ruleError("A dead character cannot roll tests");
		if (kind === "death") {
			if (state.hp !== 0 || state.deathSaves.stable || character.kind !== "pc")
				ruleError("Only a dying player character makes death saves");
			const mode = input.mode ?? "normal";
			const dice = rollD20(random, mode);
			const modifier = profile.exhaustionPenalty;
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
			const result: dnd5r.CheckResult = {
				ruleId: "dnd5r",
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
		const selectedTarget = input.targetId ? await runtime.findCharacter(input.targetId) : null;
		const target = selectedTarget ? liveReactionCharacter(selectedTarget, runtime) : undefined;
		const attack =
			kind === "attack"
				? profile.attacks.find(({ id }) => id === key)
				: undefined;
		let ability =
			kind === "skill"
				? dnd5r.SKILLS[key as dnd5r.Skill]
				: kind === "initiative"
					? ("dex" as const)
					: (attack?.ability ?? (key as dnd5r.Ability));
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
				profile.conditions.some((condition) =>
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
		if (attack && target && state.effects?.some((effect) => effect.originActorId === target.id && effect.statuses?.includes("charmed"))) {
			ruleError("A charmed character cannot attack its charmer");
		}
		const supplied = input.mode ?? "normal";
		const heavy =
			attack?.weapon?.properties.includes("heavy") &&
			profile.abilities[attack.weapon.kind === "melee" ? "str" : "dex"] < 13;
		let rangeBand: dnd5r.RangeBand | undefined;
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
		const targetConditions = target ? dnd5r.activeConditions(target.state).conditions : [];
		const closeRangedDisadvantage =
			rangeBand === "close" &&
			(!target || !targetConditions.includes("incapacitated"));
		const mode = checkMode(
			character,
			skillKey,
			supplied,
			profile,
			ability,
			target,
			Boolean(heavy || rangeBand === "long" || closeRangedDisadvantage),
			input.distanceFeet,
		);
		const dice = rollD20(random, mode);
		const abilityDelta = attack
			? profile.abilityModifiers[ability] -
				profile.abilityModifiers[attack.ability]
			: 0;
		const saveCoverBonus =
			kind === "save" && key === "dex" ? dnd5r.coverBonus(input.cover) : 0;
		const modifier =
			(attack
				? attack.attackBonus + abilityDelta
				: kind === "skill"
					? profile.skillModifiers[key as dnd5r.Skill]
					: kind === "save"
						? profile.savingThrows[key as dnd5r.Ability] + saveCoverBonus
						: kind === "initiative"
							? profile.initiative
							: profile.abilityModifiers[ability]) +
			profile.exhaustionPenalty;
		const total = dice.roll + modifier;
		const dc = target
			? this.deriveCharacter(target.sheet, target.state).armorClass + dnd5r.coverBonus(input.cover)
			: (input.dc ?? null);
		const incapacitatedSave =
			kind === "save" &&
			(ability === "str" || ability === "dex") &&
			profile.conditions.some((condition) =>
				["paralyzed", "petrified", "stunned", "unconscious"].includes(
					condition,
				),
			);
		const champion =
			character.sheet.classId === "fighter" &&
			character.sheet.subclass.toLowerCase() === "champion";
		const criticalRoll =
			attack !== undefined &&
			dice.roll >=
				(champion && character.sheet.level >= 15
					? 18
					: champion && character.sheet.level >= 3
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
				targetConditions.some(
					(condition) =>
						condition === "paralyzed" || condition === "unconscious",
				),
			);
		const result: dnd5r.CheckResult = {
			ruleId: "dnd5r",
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
		if (kind === "save" && runtime.resolvingRequestId)
			return { result, ...await this.settleConcentrationSave(character, runtime, success === true) };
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
			const window = this.shieldWindow(target, hit, {
				actor: character.name, entry: attack.name, activity: "attack", type: "attack",
				automated: true, attacks: [hit], rolls: [{ type: attack.damage.type, dice: rolls, total: damage, critical }], requests: [],
			}, runtime, character.id);
			if (window) return { result, automationWindows: [window] };
		}
		return {
			result,
			mutations: [
				{
					characterId: target.id,
					state: damageCharacter(this.catalog, target, damage, attack.damage.type, critical),
					damageTaken: target.state.deathSaves.dead ? 0 : typedDamage(
						this.deriveCharacter(target.sheet, target.state), damage, attack.damage.type,
					),
					hints: [],
				},
			],
		};
	}

	regionAction(action: Extract<RegionTriggerAction, { type: "ruleAction" | "damage" | "status" }>, characterId: string | undefined): RuleActionCommand | undefined {
		if (!characterId) return undefined;
		const command = action.type === "damage"
			? { action: "damage", characterId, input: { amount: action.amount, type: action.damageType } }
			: action.type === "status"
				? { action: "condition", characterId, input: { condition: action.statusId, active: action.operation === "add" } }
				: action.actionId === "long-rest" ? { action: "long-rest", characterId } : undefined;
		const parsed = dnd5r.Action.safeParse(command);
		return parsed.success ? parsed.data : undefined;
	}

	ruleActionPolicy({ action }: RuleActionCommand) {
		return { ignorePhase: action === "concentration-end" || action === "rest-confirm" };
	}

	async applyRuleAction(
		command: RuleActionCommand,
		runtime: Runtime,
	): Promise<RuleActionResult<State>> {
		if (!dnd5r.ACTION_NAMES.includes(command.action)) unsupportedRuleAction();
		const parsed = dnd5r.Action.safeParse(command);
		if (!parsed.success) throw validationFailed(parsed.error);
		const action = parsed.data;
		if (isEncounterAction(action)) {
			const result = await this.applyEncounterAction(action, runtime);
			return this.expireEncounterEffects(runtime, action.action, result);
		}
		if (action.action === "party-rest") {
			if (!runtime.isGm) throw new AppError("FORBIDDEN", "Only the GM can initiate a party rest", 403);
			const result: RuleActionResult<State> = { mutations: [], events: [{
				kind: "rule", ruleKind: "party-rest", payload: { type: action.input.type },
			}] };
			for (const id of await runtime.listCharacterIds?.() ?? []) {
				const member = await runtime.findCharacter(id);
				if (!member || member.kind !== "pc" || !member.state.hp || member.state.deathSaves.dead) continue;
				if (action.input.type === "short") {
					result.mutations!.push({ characterId: id, state: { ...member.state, pendingRest: "short" }, hints: [] });
				} else {
					const update = await this.applyRuleAction({ action: "long-rest", characterId: id, input: { recoverHalfHitDice: action.input.recoverHalfHitDice } }, runtime);
					result.mutations!.push(...update.mutations ?? []);
					result.events!.push(...update.events ?? []);
				}
			}
			return result;
		}
		if (!("characterId" in action)) unsupportedRuleAction();
		const character = await runtime.findCharacter(action.characterId);
		if (!character) ruleError("Character is unavailable in this session");
		const { state } = character;
		if (action.action === "activity-use") {
			const profile = this.deriveCharacter(character.sheet, state);
			const { choice, targets, card, ...result } = await executeActivity(action, character, runtime, this.catalog,
				(target, ability, options) => checkMode(
					character,
					"attack:activity",
					options?.supplied ?? "normal",
					profile,
					ability,
					target,
					Boolean(options?.extraDisadvantage),
					options?.distanceFeet,
				));
			if (runtime.automationLevel === "full") await this.automateActivity(card, targets, result, runtime, choice);
			if (
				choice.row.entryId === dnd5r.DND5R_LIFECYCLE_SPELLS.delayedBlastFireball.entryId &&
				choice.id === dnd5r.DND5R_LIFECYCLE_SPELLS.delayedBlastFireball.explodeActivityId &&
				character.state.concentration?.source.entryId ===
					dnd5r.DND5R_LIFECYCLE_SPELLS.delayedBlastFireball.entryId
			) {
				const currentCaster =
					result.mutations?.find(({ characterId }) => characterId === character.id)?.state ??
					character.state;
				this.mergeRuleUpdates(
					result,
					await this.endConcentration(character, currentCaster, runtime, "detonated", result.mutations),
				);
			}
			if (choice.spellLevel !== undefined && choice.activity.duration?.concentration)
				await this.beginConcentration(character, choice, targets, card, result, runtime);
			return result;
		}
		if (action.action === "concentration-end") {
			if (!state.concentration) ruleError("This character is not concentrating");
			return this.endConcentration(character, state, runtime, "manual");
		}
		if (action.action === "rest-confirm") {
			if (state.pendingRest !== "short") ruleError("No short rest is pending");
			return this.applyRuleAction({ action: "short-rest", characterId: character.id, input: action.input }, { ...runtime, isGm: true });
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
				return this.updateEffects(character, state, effects.filter(({ id }) => id !== action.input.effectId), "effect-removed");
			}
			const { source, originActorId, effectId, concentrationId } = action.input;
			const origin = await runtime.findCharacter(originActorId);
			if (!origin) ruleError("Effect origin is unavailable");
			if (concentrationId && origin.state.concentration?.id !== concentrationId)
				ruleError("Effect concentration link is unavailable");
			const entry = this.catalog.entries.get(source.packId + "/" + source.entryId);
			const definition = dnd5r.ActiveEffect.array().safeParse((entry?.data as { effects?: unknown } | undefined)?.effects);
			const effect = definition.success ? definition.data.find(({ id }) => id === effectId) : undefined;
			if (!effect) ruleError("Effect definition is unavailable");
			const encounter = dnd5r.EncounterState.safeParse(runtime.ruleState).data;
			const instance = dnd5r.RuntimeEffect.parse({
				...effect, id: runtime.newId?.() ?? crypto.randomUUID(), origin: source, originActorId,
				concentrationId, startedAt: runtime.now ?? Date.now(), startRound: encounter?.round,
				startTurn: encounter?.turnIndex, startTick: encounter ? encounter.turnTick ?? 0 : undefined,
			});
			if (effects.length >= 100) ruleError("Effect limit reached");
			return this.updateEffects(character, state, [...effects, instance], "effect-applied");
		}
		let next: State;
		let outcome: Record<string, unknown> | undefined;
		let damageTaken = 0;
		switch (action.action) {
			case "apply-damage": {
				const { mode, parts, critical } = action.input;
				const profile = this.deriveCharacter(character.sheet, state);
				const subtotals = new Map<dnd5r.DamageType | undefined, number>();
				for (const { amount, type } of parts) subtotals.set(type, (subtotals.get(type) ?? 0) + amount);
				const total = [...subtotals].reduce((sum, [type, base]) => {
					if (mode === "heal" || mode === "temp-hp") return sum + base;
					const amount = mode === "half" ? Math.floor(base / 2) : mode === "double" ? base * 2 : base;
					return sum + typedDamage(profile, amount, type);
				}, 0);
				if (mode === "heal") next = cleanDeathState(state, Math.min(state.maxHp, state.hp + total));
				else if (mode === "temp-hp") next = { ...state, tempHp: Math.min(9999, Math.max(state.tempHp, total)) };
				else {
					damageTaken = total;
					next = damageCharacter(this.catalog, character, total, undefined, critical);
				}
				outcome = { mode, total, hp: next.hp, tempHp: next.tempHp };
				break;
			}
			case "damage":
				damageTaken = typedDamage(this.deriveCharacter(character.sheet, state), action.input.amount, action.input.type);
				next = damageCharacter(this.catalog, character, damageTaken, undefined, action.input.critical);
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
				const conditions = active
					? [...new Set([...state.conditions, condition])]
					: state.conditions.filter((current) => current !== condition);
				next =
					exhaustion === 6
						? {
								...state,
								hp: 0,
								conditions,
								exhaustion,
								deathSaves: { ...deathSaves, dead: true },
							}
						: { ...state, exhaustion, conditions };
				const id = "condition-" + condition;
				next.effects = (state.effects ?? []).filter((effect) => effect.id !== id);
				if (active) next.effects.push({
					id, name: condition, changes: [], statuses: [condition], originActorId: character.id,
					startedAt: runtime.now ?? Date.now(), conditionLevel: condition === "exhaustion" ? exhaustion : undefined,
				});
				break;
			}
			case "spell-slot": {
				const i = action.input.level - 1;
				const value =
					(state.spellSlots[i] ?? 0) + (action.input.restore ? 1 : -1);
				if (value < 0 || value > (state.maxSpellSlots[i] ?? 0))
					ruleError("No available slot of that level");
				if (
					!action.input.restore &&
					!this.deriveCharacter(character.sheet, character.state).armorTrained
				)
					ruleError("Spellcasting requires armor training");
				const spellSlots = state.spellSlots.slice();
				spellSlots[i] = value;
				next = { ...state, spellSlots };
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
			case "item-recharge":
				next = state.itemUses ? {
					...state, itemUses: recoverItemUses(character, this.catalog, runtime.random, action.input.period),
				} : state;
				break;
			case "short-rest":
			case "long-rest": {
				if (state.hp === 0) ruleError("Rest requires at least 1 HP");
				const long = action.action === "long-rest";
				const dice =
					action.action === "short-rest" ? (action.input?.hitDice ?? 0) : 0;
				if (dice > state.hitDice)
					ruleError("There are not enough unspent Hit Point Dice");
				const profile = this.deriveCharacter(character.sheet, character.state);
				const pools = state.hitDicePools && { ...state.hitDicePools };
				const maxima = state.maxHitDicePools;
				const explicit = action.action === "short-rest" ? action.input?.dice : undefined;
				const faces = explicit ?? Array.from({ length: dice }, () => profile.hitDie);
				if (!long && (faces.length !== dice || (explicit && !pools))) ruleError("Invalid Hit Dice selection");
				if (pools && maxima) {
					if (long) {
						let recover = action.input?.recoverHalfHitDice ? Math.max(1, Math.floor(state.maxHitDice / 2)) : state.maxHitDice;
						for (const die of [12, 10, 8, 6] as const) {
							const amount = Math.min(recover, (maxima[die] ?? 0) - (pools[die] ?? 0));
							if (amount > 0) pools[die] = (pools[die] ?? 0) + amount;
							recover -= Math.max(0, amount);
						}
					} else {
						for (const die of faces) {
							if (!(pools[die] ?? 0)) ruleError("That Hit Die is unavailable");
							pools[die] = pools[die]! - 1;
						}
					}
				}
				const rolls = faces.map((die) => runtime.random.randomInt(1, die));
				const healing = rolls.reduce((sum, value) => sum + Math.max(0, value + profile.abilityModifiers.con), 0);
				outcome = { type: long ? "long" : "short", rolls, healing };
				const resources = Object.fromEntries(
					Object.entries(state.resources).map(([id, resource]) => {
						let current = resource.current;
						if (
							resource.recharge === "short" ||
							(long && resource.recharge === "long")
						)
							current = resource.max;
						else if (
							!long &&
							((id === "second-wind" &&
								character.sheet.classId === "fighter") ||
								(id === "rage" && character.sheet.classId === "barbarian"))
						)
							current = Math.min(resource.max, current + 1);
						return [id, { ...resource, current }];
					}),
				);
				const exhaustion = long
					? Math.max(0, state.exhaustion - 1)
					: state.exhaustion;
				next = {
					...state,
					hp: long ? state.maxHp : Math.min(state.maxHp, state.hp + healing),
					tempHp: long ? 0 : state.tempHp,
					...(pools ? { hitDicePools: pools } : {}),
					...(state.maxPactSlots ? { pactSlots: state.maxPactSlots.slice() } : {}),
					hitDice: pools ? Object.values(pools).reduce((sum, value) => sum + value, 0)
						: !long ? state.hitDice - dice
						: action.input?.recoverHalfHitDice
							? Math.min(state.maxHitDice, state.hitDice + Math.max(1, Math.floor(state.maxHitDice / 2)))
							: state.maxHitDice,
					...(state.pendingRest ? { pendingRest: undefined } : {}),
					...(state.itemUses ? { itemUses: recoverItemUses(character, this.catalog, runtime.random, long ? "longRest" : "shortRest") } : {}),
					spellSlots:
						long || (profile.pactMagic && !state.maxPactSlots)
							? state.maxSpellSlots.slice()
							: state.spellSlots,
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
		const now = runtime.now ?? Date.now();
		let effects = next.effects ?? [];
		if (action.action === "long-rest") {
			effects = effects.flatMap((effect) => {
				if (!effect.statuses?.includes("exhaustion")) return [effect];
				const level = effect.id === "condition-exhaustion" ? next.exhaustion : (effect.conditionLevel ?? 1) - 1;
				if (level > 0) return [{ ...effect, conditionLevel: level }];
				const statuses = effect.statuses.filter((condition) => condition !== "exhaustion");
				return statuses.length || effect.changes.length ? [{ ...effect, statuses, conditionLevel: undefined }] : [];
			});
		}
		if (action.action === "short-rest" || action.action === "long-rest") {
			effects = effects.filter((effect) => !dnd5r.effectExpired(effect, character.id, { now, special: "shortRest" })
				&& (action.action !== "long-rest" || !dnd5r.effectExpired(effect, character.id, { now, special: "longRest" })));
		}
		effects = effects.filter((effect) => !dnd5r.effectExpired(effect, character.id, { now }));
		const update = this.updateEffects(character, next, effects,
			action.action === "condition" ? (action.input.active ? "effect-applied" : "effect-removed") : "effect-expired");
		if (damageTaken && update.mutations?.[0]) update.mutations[0].damageTaken = damageTaken;
		if (outcome) update.events?.push({
			kind: "rule", ruleKind: action.action === "apply-damage" ? "damage-applied" : "rest-resolved",
			characterId: character.id, payload: { name: character.name, ...outcome },
		});
		return update;
	}

	private async automateActivity(
		card: dnd5r.ActivityCard, targets: Character[], result: RuleActionResult<State>,
		runtime: Runtime, choice: dnd5r.ActivityChoice,
	) {
		if (!["attack", "damage", "save", "heal"].includes(card.type)) return;
		card.automated = true;
		card.resolved = [];
		const magicMissile = card.type === "damage" && (isMagicMissileEntry(choice.row.entryId) || card.projectiles?.kind === "dart");
		for (const target of targets) {
			const state = result.mutations?.find(({ characterId }) => characterId === target.id)?.state ?? target.state;
			const character = { ...target, state };
			if (state.deathSaves.dead) continue;
			const outcome: NonNullable<dnd5r.ActivityCard["resolved"]>[number] = { characterId: target.id, name: target.name };
			card.resolved.push(outcome);
			if (card.projectiles) {
				const targetItems = card.projectiles.items.filter(({ characterId }) => characterId === target.id);
				if (!targetItems.length) continue;
				outcome.projectiles = targetItems.length;
				if (magicMissile) {
					if (hasActiveShield(character, runtime)) {
						outcome.hits = 0;
						outcome.damage = 0;
						outcome.reaction = "护盾术";
						continue;
					}
					const window = this.magicMissileShieldWindow(character, sliceProjectileCard(card, character), runtime, result.events?.[0]?.characterId);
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
					? this.projectileShieldWindow(character, targetItems, card, runtime, result.events?.[0]?.characterId)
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
					const nextState = { ...state, tempHp: Math.min(9999, Math.max(state.tempHp, roll.total)) };
					outcome.tempHp = nextState.tempHp;
					this.mergeRuleUpdates(result, { mutations: [{ characterId: target.id, state: nextState, hints: [] }] });
				} else {
					const nextState = cleanDeathState(state, Math.min(state.maxHp, state.hp + roll.total));
					outcome.heal = Math.max(0, nextState.hp - state.hp);
					this.mergeRuleUpdates(result, { mutations: [{ characterId: target.id, state: nextState, hints: [] }] });
				}
				continue;
			}
			const attack = card.attacks.find(({ characterId }) => characterId === target.id);
			if (attack?.hit === false) continue;
			const save = card.type === "save" ? card.requests.find(({ characterId }) => characterId === target.id) : undefined;
			if (save) {
				const requestOpts = result.checkRequests?.find(({ id }) => id === save.id)?.options as { dc?: number; cover?: dnd5r.Cover } | undefined;
				if (requestOpts?.cover && requestOpts.cover !== "none") outcome.cover = requestOpts.cover;
				const check = await this.resolveCheck(character, save.skillKey, { options: requestOpts ?? { dc: save.dc } },
					{ ...runtime, requested: true, resolvingRequestId: undefined });
				const rolled = check.result as dnd5r.CheckResult;
				outcome.save = { total: rolled.total, success: rolled.success === true, dc: save.dc };
			}
			const factor = outcome.save?.success ? card.onSave === "half" ? 0.5 : card.onSave === "full" ? 1 : 0 : 1;
			const parts = this.activityDamageParts(card, !!attack?.critical, factor);
			if (magicMissile && parts.length) {
				if (hasActiveShield(character, runtime)) {
					outcome.damage = 0;
					outcome.reaction = "护盾术";
					continue;
				}
				const window = this.magicMissileShieldWindow(character, card, runtime, result.events?.[0]?.characterId);
				if (window) {
					outcome.pending = true;
					outcome.windowId = window.id;
					card.stage = "initial";
					(result.automationWindows ??= []).push(window);
					continue;
				}
			}
			const window = attack && parts.length && !choice.activity.duration?.concentration
				? this.shieldWindow(character, attack, card, runtime, result.events?.[0]?.characterId)
				: undefined;
			if (window) {
				outcome.pending = true;
				outcome.windowId = window.id;
				card.stage = "initial";
				(result.automationWindows ??= []).push(window);
				continue;
			}
			const mutation = this.automatedDamage(character, parts, !!attack?.critical);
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
		card: dnd5r.ActivityCard,
		runtime: Runtime,
		attackerId?: string,
	): AutomationWindow | undefined {
		if (runtime.hidden) return;
		const shield = findShieldReaction(character, this.catalog, null, runtime);
		if (!shield) return;
		return {
			id: runtime.newId?.() ?? crypto.randomUUID(),
			characterId: character.id,
			kind: SHIELD_WINDOW_KIND,
			label: shield.label,
			expiresAt: (runtime.now ?? Date.now()) + AUTOMATION_PROMPT_MS,
			data: JSON.parse(JSON.stringify({
				card: {
					...card,
					targets: [{ id: character.id, name: character.name }],
					requests: [],
					resolved: [],
				},
				attackerId,
				magicMissile: true,
			})),
		};
	}

	private shieldWindow(
		character: Character, attack: dnd5r.ActivityCard["attacks"][number], card: dnd5r.ActivityCard,
		runtime: Runtime, attackerId?: string,
	): AutomationWindow | undefined {
		if (runtime.hidden || !attack.hit || attack.critical) return;
		const effectiveTotal = attack.total - dnd5r.coverBonus(attack.cover);
		const shield = findShieldReaction(character, this.catalog, effectiveTotal, runtime);
		if (!shield) return;
		return {
			id: runtime.newId?.() ?? crypto.randomUUID(), characterId: character.id, kind: SHIELD_WINDOW_KIND,
			label: shield.label, expiresAt: (runtime.now ?? Date.now()) + AUTOMATION_PROMPT_MS,
			data: JSON.parse(JSON.stringify({ card: {
				...card, targets: [{ id: character.id, name: character.name }], attacks: [attack],
				rolls: card.rolls.filter((roll) => !!roll.critical === !!attack.critical),
				requests: [], resolved: [],
			}, attackerId })),
		};
	}

	private projectileShieldWindow(
		character: Character,
		targetItems: NonNullable<dnd5r.ActivityCard["projectiles"]>["items"],
		card: dnd5r.ActivityCard,
		runtime: Runtime,
		attackerId?: string,
	): AutomationWindow | undefined {
		if (runtime.hidden) return;
		const shield = targetItems
			.filter((item) => item.attack?.hit && !item.attack.critical)
			.map((item) => findShieldReaction(character, this.catalog, item.attack!.total - dnd5r.coverBonus(item.attack!.cover), runtime))
			.find(Boolean);
		if (!shield) return;
		return {
			id: runtime.newId?.() ?? crypto.randomUUID(),
			characterId: character.id,
			kind: SHIELD_WINDOW_KIND,
			label: shield.label,
			expiresAt: (runtime.now ?? Date.now()) + AUTOMATION_PROMPT_MS,
			data: JSON.parse(JSON.stringify({ card: sliceProjectileCard(card, character), attackerId })),
		};
	}

	private applyProjectileDamage(
		target: Character,
		items: NonNullable<dnd5r.ActivityCard["projectiles"]>["items"],
	): RuleMutation<State> {
		let state = target.state;
		let totalDamage = 0;
		for (const item of items) {
			const parts = projectileDamageParts(item);
			if (!parts.length) continue;
			const step = this.automatedDamage({ ...target, state }, parts, Boolean(item.attack?.critical));
			state = step.state;
			totalDamage += step.damageTaken ?? 0;
		}
		return { characterId: target.id, state, damageTaken: totalDamage, hints: [] };
	}

	private activityDamageParts(card: dnd5r.ActivityCard, critical: boolean, factor: number) {
		const parts = new Map<dnd5r.DamageType, number>();
		for (const roll of card.rolls) {
			const type = dnd5r.DamageType.safeParse(roll.type).data;
			if (type && !!roll.critical === critical) parts.set(type, (parts.get(type) ?? 0) + roll.total);
		}
		return [...parts].map(([type, amount]) => ({ type, amount: Math.floor(amount * factor) }));
	}

	private automatedDamage(target: Character, parts: { type: dnd5r.DamageType; amount: number }[], critical: boolean): RuleMutation<State> {
		const profile = this.deriveCharacter(target.sheet, target.state);
		const total = target.state.deathSaves.dead ? 0 : parts.reduce((sum, { amount, type }) => sum + typedDamage(profile, amount, type), 0);
		return { characterId: target.id, state: damageCharacter(this.catalog, target, total, undefined, critical), damageTaken: total, hints: [] };
	}

	async resolveAutomationWindow(window: AutomationWindow, accepted: boolean, runtime: Runtime): Promise<RuleActionResult<State>> {
		if (window.kind !== SHIELD_WINDOW_KIND) return {};
		const stored = window.data as { card?: unknown; attackerId?: string; magicMissile?: boolean };
		const card = dnd5r.ActivityCard.parse(stored.card);
		const receiver = await runtime.findCharacter(window.characterId);
		const target = receiver ? liveReactionCharacter(receiver, runtime) : null;
		if (!target || target.state.deathSaves.dead) return {};
		card.stage = "resolution";
		card.reactionWindowId = window.id;
		delete card.ammoSpent;
		delete card.slotLevel;
		if (stored.magicMissile) {
			const reaction = accepted ? findShieldReaction(target, this.catalog, null, runtime) : undefined;
			const state = reaction ? shieldState(target, reaction, runtime) : target.state;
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
			card.resolved = [{
				characterId: target.id,
				name: target.name,
				...(card.projectiles ? { projectiles: items.length, hits: blocked ? 0 : items.length } : {}),
				damage: mutation.damageTaken,
				windowId: window.id,
				reaction: reaction?.label ?? (blocked ? "护盾术" : undefined),
			}];
			return { mutations: [mutation], events: [{ kind: "rule", ruleKind: "activity-used", characterId: stored.attackerId, payload: card }] };
		}
		if (card.projectiles) {
			const items = card.projectiles.items;
			const reaction = accepted
				? items
						.filter((item) => item.attack?.hit && !item.attack.critical)
						.map((item) => findShieldReaction(target, this.catalog, item.attack!.total - dnd5r.coverBonus(item.attack!.cover), runtime))
						.find(Boolean)
				: undefined;
			const state = reaction ? shieldState(target, reaction, runtime) : target.state;
			const armorClass = this.deriveCharacter(target.sheet, state).armorClass;
			for (let i = 0; i < items.length; i++) {
				const item = items[i]!;
				if (item.attack && !item.attack.critical) {
					item.attack.hit = item.attack.total >= armorClass + dnd5r.coverBonus(item.attack.cover);
					if (card.attacks[i]) card.attacks[i]!.hit = item.attack.hit;
				}
			}
			const hitting = items.filter((item) => item.attack?.hit);
			const mutation = this.applyProjectileDamage({ ...target, state }, hitting);
			card.resolved = [{
				characterId: target.id,
				name: target.name,
				projectiles: items.length,
				hits: hitting.length,
				damage: mutation.damageTaken,
				windowId: window.id,
				reaction: reaction?.label,
			}];
			return { mutations: [mutation], events: [{ kind: "rule", ruleKind: "activity-used", characterId: stored.attackerId, payload: card }] };
		}
		const attack = card.attacks[0];
		if (!attack) return {};
		const effectiveTotal = attack.total - dnd5r.coverBonus(attack.cover);
		const reaction = accepted ? findShieldReaction(target, this.catalog, effectiveTotal, runtime) : undefined;
		const state = reaction ? shieldState(target, reaction, runtime) : target.state;
		if (!attack.critical) attack.hit = attack.total >= this.deriveCharacter(target.sheet, state).armorClass + dnd5r.coverBonus(attack.cover);
		const mutation = this.automatedDamage({ ...target, state },
			attack.hit ? this.activityDamageParts(card, attack.critical, 1) : [], attack.critical);
		card.resolved = [{ characterId: target.id, name: target.name, damage: mutation.damageTaken, windowId: window.id, reaction: reaction?.label }];
		return { mutations: [mutation], events: [{ kind: "rule", ruleKind: "activity-used", characterId: stored.attackerId, payload: card }] };
	}

	async settleRuleMutations(mutations: RuleMutation<State>[], runtime: Runtime): Promise<RuleActionResult<State>> {
		const result: Required<Pick<RuleActionResult<State>, "mutations" | "events" | "checkRequests">> = {
			mutations: [...mutations], events: [], checkRequests: [],
		};
		for (const mutation of mutations) {
			const caster = await runtime.findCharacter(mutation.characterId);
			const state = result.mutations.find(({ characterId }) => characterId === mutation.characterId)?.state;
			const concentration = state?.concentration;
			if (!caster || !state || !concentration) continue;
			const inactive = !state.hp || state.deathSaves.dead
				|| dnd5r.activeConditions(state).conditions.includes("incapacitated");
			const root = state.effects?.find(({ id }) => id === concentration.id);
			const expired = !root || dnd5r.effectExpired(root, caster.id, { now: runtime.now ?? Date.now() });
			if (inactive || expired) {
				this.mergeRuleUpdates(result, await this.endConcentration(caster, state, runtime,
					inactive ? "incapacitated" : "expired", result.mutations));
			} else if (mutation.damageTaken && runtime.automationLevel === "full") {
				const dc = concentrationDC(mutation.damageTaken);
				const check = await this.resolveCheck({ ...caster, state }, "save:con", { options: { dc } },
					{ ...runtime, requested: true, resolvingRequestId: undefined });
				const rolled = check.result as dnd5r.CheckResult;
				result.events.push({ kind: "check", characterId: caster.id, skillKey: "save:con", result: rolled });
				if (!rolled.success) this.mergeRuleUpdates(result,
					await this.endConcentration(caster, state, runtime, "failed-save", result.mutations));
			} else if (mutation.damageTaken) {
				const id = runtime.newId?.() ?? crypto.randomUUID();
				const dc = concentrationDC(mutation.damageTaken);
				result.mutations = result.mutations.map((current) => current.characterId === caster.id
					? { ...current, state: { ...state, concentration: {
						...concentration, saves: [...concentration.saves ?? [], id],
					} } } : current);
				result.checkRequests.push({ id, characterId: caster.id, skillKey: "save:con", options: { dc } });
				result.events.push({ kind: "rule", ruleKind: "concentration-check", characterId: caster.id,
					payload: { name: caster.name, spell: concentration.name, dc } });
			}
		}
		return result;
	}

	private mergeRuleUpdates(result: RuleActionResult<State>, update: RuleActionResult<State>) {
		const byActor = new Map(result.mutations?.map((mutation) => [mutation.characterId, mutation]));
		for (const mutation of update.mutations ?? []) {
			const existing = byActor.get(mutation.characterId);
			byActor.set(mutation.characterId, {
				...existing, ...mutation, hints: [...(existing?.hints ?? []), ...mutation.hints],
			});
		}
		result.mutations = [...byActor.values()];
		result.events = [...result.events ?? [], ...update.events ?? []];
	}

	private async beginConcentration(caster: Character, choice: dnd5r.ActivityChoice, targets: Character[],
		card: dnd5r.ActivityCard, result: RuleActionResult<State>, runtime: Runtime) {
		const duration = choice.activity.duration;
		if (!duration) return;
		const state = result.mutations?.find(({ characterId }) => characterId === caster.id)?.state ?? caster.state;
		if (state.concentration) this.mergeRuleUpdates(result,
			await this.endConcentration(caster, state, runtime, "replaced", result.mutations, choice.row.entryId));
		const draft = (actor: Character) => result.mutations?.find(({ characterId }) => characterId === actor.id)?.state ?? actor.state;
		const source = { packId: choice.row.packId, entryId: choice.row.entryId };
		const encounter = dnd5r.EncounterState.safeParse(runtime.ruleState).data;
		const nextId = () => runtime.newId?.() ?? crypto.randomUUID();
		const id = nextId();
		const clock = {
			origin: source, originActorId: caster.id, concentrationId: id,
			startedAt: runtime.now ?? Date.now(), startRound: encounter?.round,
			startTurn: encounter?.turnIndex, startTick: encounter ? encounter.turnTick ?? 0 : undefined,
		};
		const root: dnd5r.RuntimeEffect = {
			...clock, id, name: choice.row.name, changes: [], concentration: true,
			duration: concentrationDuration(duration),
		};
		const definitions = dnd5r.ActiveEffect.array().safeParse((choice.row.data as { effects?: unknown }).effects).data ?? [];
		const applied = definitions.filter((effect) =>
			choice.activity.effectIds?.includes(effect.id) ?? effect.concentration === true);
		const affected = targets.length ? targets : [caster];
		const pendingEffects: NonNullable<NonNullable<State["concentration"]>["pendingEffects"]> = [];
		for (const target of affected) {
			if (card.attacks.some((attack) => attack.characterId === target.id && attack.hit === false) ||
				card.resolved?.some(({ characterId, save }) => characterId === target.id && save?.success)) continue;
			const effects = applied.map((effect) => ({ ...effect, ...clock, id: nextId() }));
			if (!effects.length) continue;
			const request = choice.activity.type === "save" && card.requests.find(({ characterId }) => characterId === target.id);
			if (request) {
				pendingEffects.push({ requestId: request.id, targetId: target.id, instances: effects });
			} else {
				const current = draft(target);
				this.mergeRuleUpdates(result, this.updateEffects(target, current, [...current.effects ?? [], ...effects], "effect-applied"));
			}
		}
		const current = draft(caster);
		const next = { ...current, concentration: {
			id, source, name: choice.row.name, ...(pendingEffects.length ? { pendingEffects } : {}),
		} };
		this.mergeRuleUpdates(result, this.updateEffects(caster, next, [...current.effects ?? [], root], "effect-applied"));
		result.events?.push({ kind: "rule", ruleKind: "concentration-started", characterId: caster.id,
			payload: { name: caster.name, spell: choice.row.name, id } });
	}

	private async endConcentration(caster: Character, state: State, runtime: Runtime, reason: string,
		drafts: RuleMutation<State>[] = [], replacingEntryId?: string): Promise<RuleActionResult<State>> {
		const concentration = state.concentration;
		if (!concentration) return {};
		const ids = new Set([caster.id, ...(await runtime.listCharacterIds?.() ?? []), ...drafts.map(({ characterId }) => characterId)]);
		const result: RuleActionResult<State> = {};
		for (const id of ids) {
			const target = id === caster.id ? caster : await runtime.findCharacter(id);
			if (!target) continue;
			const draft = id === caster.id ? state : drafts.find(({ characterId }) => characterId === id)?.state ?? target.state;
			const effects = (draft.effects ?? []).filter((effect) =>
				effect.concentrationId !== concentration.id || effect.originActorId !== caster.id);
			let nextDraft = id === caster.id ? { ...draft, concentration: undefined } : draft;
			if (id === caster.id) {
				const spells = dnd5r.DND5R_LIFECYCLE_SPELLS;
				if (
					concentration.source.entryId === spells.tsunami.entryId &&
					replacingEntryId !== spells.tsunami.entryId &&
					nextDraft.itemUses
				) {
					const tsunamiKey = `${concentration.source.packId}/${concentration.source.entryId}`;
					if (Object.hasOwn(nextDraft.itemUses, tsunamiKey)) {
						nextDraft = {
							...nextDraft,
							itemUses: { ...nextDraft.itemUses, [tsunamiKey]: 0 },
						};
					}
				}
				if (
					concentration.source.entryId === spells.delayedBlastFireball.entryId &&
					replacingEntryId !== spells.delayedBlastFireball.entryId &&
					nextDraft.spellTrackers?.delayedBlastFireball
				) {
					nextDraft = {
						...nextDraft,
						spellTrackers: {
							...nextDraft.spellTrackers,
							delayedBlastFireball: undefined,
						},
					};
				}
			}
			if (id === caster.id || effects.length !== (draft.effects?.length ?? 0))
				this.mergeRuleUpdates(result, this.updateEffects(target,
					nextDraft, effects, "effect-removed"));
		}
		result.events?.push({ kind: "rule", ruleKind: "concentration-ended", characterId: caster.id,
			payload: { name: caster.name, spell: concentration.name, reason } });
		return result;
	}

	private async settleConcentrationSave(target: Character, runtime: Runtime, success: boolean): Promise<RuleActionResult<State>> {
		const requestId = runtime.resolvingRequestId;
		if (!requestId) return {};
		const result: RuleActionResult<State> = {};
		const { concentration } = target.state;
		if (concentration?.saves?.includes(requestId)) {
			if (!success) return this.endConcentration(target, target.state, runtime, "failed-save");
			return { mutations: [{ characterId: target.id, hints: [], state: { ...target.state,
				concentration: { ...concentration, saves: concentration.saves.filter((id) => id !== requestId) },
			} }] };
		}
		for (const id of new Set([target.id, ...(await runtime.listCharacterIds?.() ?? [])])) {
			const caster = id === target.id ? target : await runtime.findCharacter(id);
			const spell = caster?.state.concentration;
			const effect = spell?.pendingEffects?.find((pending) => pending.requestId === requestId && pending.targetId === target.id);
			if (!caster || !spell || !effect) continue;
			const casterState = { ...caster.state, concentration: { ...spell,
				pendingEffects: spell.pendingEffects?.filter((pending) => pending !== effect),
			} };
			result.mutations = [{ characterId: id, state: casterState, hints: [] }];
			if (!success) {
				const targetState = caster.id === target.id ? casterState : target.state;
				this.mergeRuleUpdates(result, this.updateEffects(target, targetState,
					[...targetState.effects ?? [], ...effect.instances], "effect-applied"));
			}
			break;
		}
		return result;
	}

	private updateEffects(character: Character, state: State, effects: dnd5r.RuntimeEffect[], kind: string): RuleActionResult<State> {
		if (effects.length > 100) ruleError("Effect limit reached");
		const before = character.state.effects ?? [];
		const removed = before.filter(({ id }) => !effects.some((effect) => effect.id === id));
		const added = effects.filter(({ id }) => !before.some((effect) => effect.id === id));
		const changed = kind === "effect-applied" ? added : removed;
		const next = { ...state, ...(state.effects || effects.length ? { effects } : {}) };
		const derived = this.deriveCharacter(character.sheet, next);
		if (before.length || effects.length) {
			next.maxHp = derived.maxHp;
			next.hp = Math.min(next.hp, next.maxHp);
		}
		if (derived.exhaustionPenalty === -12) {
			next.hp = 0;
			next.deathSaves = { ...deathSaves, dead: true };
		}
		return {
			mutations: [{ characterId: character.id, state: next, hints: [] }],
			events: changed.length ? [{
				kind: "rule", ruleKind: kind, characterId: character.id,
				payload: { name: character.name, effectIds: changed.map(({ id }) => id), effects: changed.map(({ name }) => name) },
			}] : [],
		};
	}

	private async expireEncounterEffects(runtime: Runtime, action: string, result: RuleActionResult<State>) {
		if (!["encounter-next", "encounter-delay", "encounter-remove", "encounter-end"].includes(action)) return result;
		const before = dnd5r.EncounterState.safeParse(runtime.ruleState).data;
		const next = dnd5r.EncounterState.safeParse(result.ruleState).data;
		if (!before) return result;
		const previousActor = activeCombatant(before)?.characterId;
		const nextActor = next && activeCombatant(next)?.characterId;
		if (next && action === "encounter-remove") {
			if (previousActor === nextActor) return result;
			next.turnTick = (before.turnTick ?? 0) + 1;
			result.ruleState = next;
		}
		const now = runtime.now ?? Date.now();
		const boundaries: dnd5r.EffectBoundary[] = [
			{ now, actorId: previousActor, phase: "end" },
			next ? { now, actorId: nextActor, phase: "start", round: next.round, tick: next.turnTick ?? 0 }
				: { now, special: "combatEnd" },
		];
		for (const id of await (runtime.listCharacterIds?.() ?? Promise.resolve(before.combatants.map(({ characterId }) => characterId)))) {
			const target = await runtime.findCharacter(id);
			if (!target?.state.effects?.length) continue;
			const remaining = target.state.effects.filter((effect) => !boundaries.some((boundary) => dnd5r.effectExpired(effect, id, boundary)));
			if (remaining.length === target.state.effects.length) continue;
			const update = this.updateEffects(target, target.state, remaining, "effect-expired");
			(result.mutations ??= []).push(...update.mutations ?? []);
			(result.events ??= []).push(...update.events ?? []);
		}
		return result;
	}

	/** 创建参战者；先攻值缺省由服务端掷出（d20 + 先攻调整 - 力竭惩罚） */
	private async rollCombatant(
		runtime: Runtime,
		characterId: string,
		options: { initiative?: number; hidden?: boolean },
	): Promise<dnd5r.EncounterCombatant> {
		const character = await runtime.findCharacter(characterId);
		if (!character) ruleError("Encounter character is unavailable");
		const profile = this.deriveCharacter(character.sheet, character.state);
		const initiative =
			options.initiative ??
			runtime.random.randomInt(1, 20) +
				profile.initiative +
				profile.exhaustionPenalty;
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
			const combatants: dnd5r.EncounterCombatant[] = [];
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
				} satisfies dnd5r.EncounterState,
			};
		}
		if (action.action === "encounter-end") return { ruleState: null };
		const parsed = dnd5r.EncounterState.safeParse(runtime.ruleState);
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
		const parsed = dnd5r.EncounterState.safeParse(state);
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
		const parsed = dnd5r.EncounterState.safeParse(state);
		if (!parsed.success) return null;
		return viewer.isGm ? parsed.data : encounterForPlayers(parsed.data);
	}

	viewTurnTracker(
		state: unknown,
		viewer: { isGm: boolean; characterIds: readonly string[] },
	): TurnTrackerView | null {
		const parsed = dnd5r.EncounterState.safeParse(state);
		return parsed.success ? encounterTurnView(parsed.data, viewer.isGm) : null;
	}
}
