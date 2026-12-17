import { coc7e } from "@cogm/shared";
import { AppError } from "@/platform/errors/app-error";
import { evaluateLossExpression } from "@/rules/dice-engine";
import type {
	RuleActionResult,
	RuleRuntime,
	RuntimeCharacter,
} from "@/rules/rule-system";
import {
	applySanCheckToState,
	ensureSanityTracker,
	nextSanityFlowId,
	sanityNow,
} from "./sanity";

type Character = RuntimeCharacter<
	coc7e.Coc7eCharacterSheet,
	coc7e.CharacterSessionState
>;
type Runtime = RuleRuntime<
	coc7e.Coc7eCharacterSheet,
	coc7e.CharacterSessionState
>;

export type Coc7eSpellAction = Extract<
	coc7e.Coc7eRuleAction,
	{
		action:
			| "spell-cast"
			| "spell-resolve"
			| "spell-dismiss"
			| "spell-revert";
	}
>;

function forbidden(message: string): never {
	throw new AppError("FORBIDDEN", message, 403);
}

function conflict(message: string): never {
	throw new AppError("SPELL_CAST_CONFLICT", message, 409);
}

function clamp(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, Math.trunc(value)));
}

function ensureSpellState(
	state: coc7e.CharacterSessionState,
): coc7e.Coc7eSpellState {
	return state.spellState ?? { history: [] };
}

function resolveLearnedSpell(
	sheet: coc7e.Coc7eCharacterSheet,
	input: coc7e.SpellCastActionInput,
): { index: number; spell: coc7e.Coc7eSpell } {
	if (input.spellIndex !== undefined) {
		const spell = sheet.spells[input.spellIndex];
		if (!spell) {
			throw new AppError(
				"VALIDATION_FAILED",
				"Spell not found on character sheet",
				400,
			);
		}
		if (
			input.spellName !== undefined &&
			spell.name.trim() !== input.spellName.trim()
		) {
			throw new AppError(
				"VALIDATION_FAILED",
				"Spell name does not match character sheet index",
				400,
			);
		}
		return { index: input.spellIndex, spell };
	}
	if (input.spellName !== undefined) {
		const target = input.spellName.trim();
		const index = sheet.spells.findIndex(
			(item) => item.name.trim() === target,
		);
		const spell = index >= 0 ? sheet.spells[index] : undefined;
		if (!spell) {
			throw new AppError(
				"VALIDATION_FAILED",
				"Spell not found on character sheet",
				400,
			);
		}
		return { index, spell };
	}
	throw new AppError(
		"VALIDATION_FAILED",
		"Either spellIndex or spellName is required",
		400,
	);
}

function evaluateSingleCost(
	field: "mp" | "san" | "hp",
	raw: string,
	override: number | null | undefined,
	runtime: Runtime,
): number {
	if (override !== undefined && override !== null) {
		return clamp(override, 0, 99);
	}
	const parsed = coc7e.parseCoc7eSpellCostExpression(raw);
	if (parsed.kind === "none") return 0;
	if (parsed.kind === "fixed") return clamp(parsed.amount, 0, 99);
	if (parsed.kind === "dice") {
		return clamp(
			Math.max(0, evaluateLossExpression(parsed.expression, runtime.random)),
			0,
			99,
		);
	}
	throw new AppError(
		"SPELL_COST_MANUAL_REQUIRED",
		`Spell ${field.toUpperCase()} cost "${raw}" requires manual GM adjudication`,
		400,
		{ field, raw },
	);
}

export function applySpellAction(
	action: Coc7eSpellAction,
	character: Character,
	runtime: Runtime,
): RuleActionResult<coc7e.CharacterSessionState> {
	switch (action.action) {
		case "spell-cast":
			return runSpellCast(character, action.input, runtime);
		case "spell-resolve":
			return runSpellResolve(character, action.input, runtime);
		case "spell-dismiss":
			return runSpellDismiss(character, action.input, runtime);
		case "spell-revert":
			return runSpellRevert(character, action.input, runtime);
	}
}

function runSpellCast(
	character: Character,
	input: coc7e.SpellCastActionInput,
	runtime: Runtime,
): RuleActionResult<coc7e.CharacterSessionState> {
	const hidden = input.hidden === true;
	if (hidden && !runtime.isGm) {
		forbidden("Only the GM can cast hidden spells");
	}
	const { index, spell } = resolveLearnedSpell(character.sheet, input);
	const now = sanityNow(runtime);
	const id = nextSanityFlowId(runtime);
	const note = input.note?.trim() || undefined;
	const record: coc7e.Coc7eSpellCastRecord = {
		id,
		spellIndex: index,
		spellName: spell.name,
		castingTime: spell.castingTime,
		effect: spell.effect,
		mpCostRaw: spell.mpCost,
		sanCostRaw: spell.sanCost,
		hpCostRaw: input.hpCostRaw?.trim() ?? "",
		powCostRaw: input.powCostRaw?.trim() ?? "",
		...(note ? { note } : {}),
		status: "pending",
		hidden,
		createdAt: now,
		applied: null,
		before: null,
		after: null,
	};

	const currentSpellState = ensureSpellState(character.state);
	const nextHistory = [record, ...currentSpellState.history].slice(
		0,
		coc7e.COC7E_SPELL_HISTORY_LIMIT,
	);
	const nextState = coc7e.CharacterSessionState.parse({
		...character.state,
		spellState: { history: nextHistory },
	});

	return {
		hidden,
		events: [
			{
				kind: "rule",
				ruleKind: coc7e.SPELL_CAST_EVENT_KIND,
				characterId: character.id,
				hidden,
				payload: {
					characterId: character.id,
					characterName: character.name,
					step: "cast",
					record,
				} satisfies coc7e.SpellCastEventPayload,
			},
		],
		mutations: [{ characterId: character.id, state: nextState, hints: [] }],
		replyPayload: { ok: true, castId: id, record },
	};
}

function runSpellResolve(
	character: Character,
	input: coc7e.SpellResolveActionInput,
	runtime: Runtime,
): RuleActionResult<coc7e.CharacterSessionState> {
	if (!runtime.isGm) {
		forbidden("Only the GM can resolve spell costs");
	}
	const currentSpellState = ensureSpellState(character.state);
	const targetIndex = currentSpellState.history.findIndex(
		(entry) => entry.id === input.castId,
	);
	const existing =
		targetIndex >= 0 ? currentSpellState.history[targetIndex] : undefined;
	if (!existing || existing.status !== "pending") {
		conflict("This spell cast is not pending resolution");
	}

	const hidden = input.hidden ?? existing.hidden;
	const mpCost = evaluateSingleCost(
		"mp",
		existing.mpCostRaw,
		input.mpOverride,
		runtime,
	);
	const sanCost = evaluateSingleCost(
		"san",
		existing.sanCostRaw,
		input.sanOverride,
		runtime,
	);
	const hpCost = evaluateSingleCost(
		"hp",
		existing.hpCostRaw,
		input.hpOverride,
		runtime,
	);
	const powCost = clamp(input.powCost ?? 0, 0, 99);
	const manualNote = input.manualNote?.trim() || undefined;

	const sanityBefore = ensureSanityTracker(character.state);
	const before: coc7e.Coc7eSpellResourceSnapshot = {
		hp: character.state.hp,
		mp: character.state.mp,
		san: character.state.san,
		dailyLoss: sanityBefore.dailyLoss,
		maxSan: character.state.maxSan,
	};

	const now = sanityNow(runtime);
	const hints: string[] = [];
	const nextHp = clamp(character.state.hp - hpCost, 0, character.state.maxHp);
	const nextMp = clamp(character.state.mp - mpCost, 0, character.state.maxMp);

	if (hpCost > 0 && hpCost * 2 >= character.state.maxHp) {
		hints.push(`单次施法生命代价 ${hpCost} 达到 HP 上限一半，考虑标记「重伤」`);
	}
	if (nextHp === 0 && character.state.hp > 0) {
		hints.push("HP 归零，考虑标记「濒死」或「死亡」");
	}

	let workingState = coc7e.CharacterSessionState.parse({
		...character.state,
		hp: nextHp,
		mp: nextMp,
	});

	let sanityTriggeredPhase: "pending_int" | "madness_pending" | null = null;
	let sanityInsanityKind: coc7e.Coc7eInsanityKind | null = null;
	if (sanCost > 0) {
		const sanApplied = applySanCheckToState(
			workingState,
			{
				characterId: character.id,
				sanBefore: workingState.san,
				roll: 100,
				success: false,
				lossExpression: existing.sanCostRaw || String(sanCost),
				loss: sanCost,
				sanAfter: Math.max(0, workingState.san - sanCost),
			},
			{
				reason: `施法：${existing.spellName}`,
				hidden,
				id: nextSanityFlowId(runtime),
				now,
			},
		);
		workingState = sanApplied.mutation.state;
		hints.push(...sanApplied.mutation.hints);
		sanityTriggeredPhase = sanApplied.result.triggeredPhase ?? null;
		sanityInsanityKind = sanApplied.result.insanityKind ?? null;
	}

	const sanityAfter = ensureSanityTracker(workingState);
	const after: coc7e.Coc7eSpellResourceSnapshot = {
		hp: workingState.hp,
		mp: workingState.mp,
		san: workingState.san,
		dailyLoss: sanityAfter.dailyLoss,
		maxSan: workingState.maxSan,
	};

	const resolvedRecord: coc7e.Coc7eSpellCastRecord = {
		...existing,
		status: "resolved",
		hidden,
		resolvedAt: now,
		applied: {
			mp: mpCost,
			san: sanCost,
			hp: hpCost,
			pow: powCost,
			...(manualNote ? { manualNote } : {}),
			sanityTriggeredPhase,
			sanityInsanityKind,
		},
		before,
		after,
	};

	const nextHistory = [...currentSpellState.history];
	nextHistory[targetIndex] = resolvedRecord;

	const finalState = coc7e.CharacterSessionState.parse({
		...workingState,
		spellState: { history: nextHistory },
	});

	return {
		hidden,
		events: [
			{
				kind: "rule",
				ruleKind: coc7e.SPELL_CAST_EVENT_KIND,
				characterId: character.id,
				hidden,
				payload: {
					characterId: character.id,
					characterName: character.name,
					step: "resolved",
					record: resolvedRecord,
				} satisfies coc7e.SpellCastEventPayload,
			},
		],
		mutations: [{ characterId: character.id, state: finalState, hints }],
		replyPayload: {
			ok: true,
			castId: resolvedRecord.id,
			applied: resolvedRecord.applied,
		},
	};
}

function runSpellDismiss(
	character: Character,
	input: coc7e.SpellDismissActionInput,
	runtime: Runtime,
): RuleActionResult<coc7e.CharacterSessionState> {
	if (!runtime.isGm) {
		forbidden("Only the GM can dismiss a pending spell cast");
	}
	const currentSpellState = ensureSpellState(character.state);
	const targetIndex = currentSpellState.history.findIndex(
		(entry) => entry.id === input.castId,
	);
	const existing =
		targetIndex >= 0 ? currentSpellState.history[targetIndex] : undefined;
	if (!existing || existing.status !== "pending") {
		conflict("This spell cast is not pending");
	}
	const hidden = input.hidden ?? existing.hidden;
	const dismissed: coc7e.Coc7eSpellCastRecord = {
		...existing,
		status: "dismissed",
		hidden,
		resolvedAt: sanityNow(runtime),
	};
	const nextHistory = [...currentSpellState.history];
	nextHistory[targetIndex] = dismissed;
	const nextState = coc7e.CharacterSessionState.parse({
		...character.state,
		spellState: { history: nextHistory },
	});

	return {
		hidden,
		events: [
			{
				kind: "rule",
				ruleKind: coc7e.SPELL_CAST_EVENT_KIND,
				characterId: character.id,
				hidden,
				payload: {
					characterId: character.id,
					characterName: character.name,
					step: "dismissed",
					record: dismissed,
				} satisfies coc7e.SpellCastEventPayload,
			},
		],
		mutations: [{ characterId: character.id, state: nextState, hints: [] }],
		replyPayload: { ok: true, castId: dismissed.id },
	};
}

function runSpellRevert(
	character: Character,
	input: coc7e.SpellRevertActionInput,
	runtime: Runtime,
): RuleActionResult<coc7e.CharacterSessionState> {
	if (!runtime.isGm) {
		forbidden("Only the GM can revert spell resolution");
	}
	const { scope } = input;
	if (!scope.mp && !scope.san && !scope.hp) {
		throw new AppError(
			"VALIDATION_FAILED",
			"At least one resource must be selected for revert",
			400,
		);
	}
	const currentSpellState = ensureSpellState(character.state);
	const targetIndex = currentSpellState.history.findIndex(
		(entry) => entry.id === input.castId,
	);
	const existing =
		targetIndex >= 0 ? currentSpellState.history[targetIndex] : undefined;
	if (
		!existing ||
		existing.status !== "resolved" ||
		existing.revertedAt !== undefined
	) {
		conflict("This spell cast cannot be reverted");
	}

	const tracker = ensureSanityTracker(character.state);
	const preview = coc7e.previewCoc7eSpellRevert(
		{
			hp: character.state.hp,
			maxHp: character.state.maxHp,
			mp: character.state.mp,
			maxMp: character.state.maxMp,
			san: character.state.san,
			maxSan: character.state.maxSan,
			dailyLoss: tracker.dailyLoss,
		},
		existing,
		input.mode,
		scope,
	);

	if (input.mode === "safe" && !preview.canApply) {
		throw new AppError(
			"SPELL_REVERT_DRIFT",
			"Resources changed after spell resolution; use delta revert or confirmed restore",
			409,
			{ driftedFields: preview.driftedFields },
		);
	}
	if (
		input.mode === "restore_before" &&
		preview.requiresOverwriteConfirm &&
		input.confirmOverwrite !== true
	) {
		throw new AppError(
			"SPELL_REVERT_OVERWRITE_REQUIRED",
			"Explicit overwrite confirmation is required when resources have changed",
			409,
			{ driftedFields: preview.driftedFields },
		);
	}

	const now = sanityNow(runtime);
	const revertedRecord: coc7e.Coc7eSpellCastRecord = {
		...existing,
		revertedAt: now,
		revertMode: input.mode,
		revertScope: scope,
	};
	const nextHistory = [...currentSpellState.history];
	nextHistory[targetIndex] = revertedRecord;

	const nextSanity =
		scope.san && character.state.sanity
			? {
					...character.state.sanity,
					dailyLoss: preview.after.dailyLoss,
				}
			: character.state.sanity;

	const nextState = coc7e.CharacterSessionState.parse({
		...character.state,
		hp: preview.after.hp,
		mp: preview.after.mp,
		san: preview.after.san,
		...(nextSanity ? { sanity: nextSanity } : {}),
		spellState: { history: nextHistory },
	});

	return {
		hidden: existing.hidden,
		events: [
			{
				kind: "rule",
				ruleKind: coc7e.SPELL_CAST_EVENT_KIND,
				characterId: character.id,
				hidden: existing.hidden,
				payload: {
					characterId: character.id,
					characterName: character.name,
					step: "reverted",
					record: revertedRecord,
				} satisfies coc7e.SpellCastEventPayload,
			},
		],
		mutations: [{ characterId: character.id, state: nextState, hints: [] }],
		replyPayload: {
			ok: true,
			castId: revertedRecord.id,
			mode: input.mode,
			after: preview.after,
		},
	};
}

export function viewSpellState(
	state: coc7e.CharacterSessionState,
	viewer: { hidden: boolean },
): coc7e.CharacterSessionState {
	if (viewer.hidden || !state.spellState) {
		return state;
	}
	return {
		...state,
		spellState: {
			history: state.spellState.history.filter((entry) => !entry.hidden),
		},
	};
}
