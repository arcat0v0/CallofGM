import { dnd5e } from "@cogm/shared";
import type { RuleRuntime, RuntimeCharacter } from "../rule-system";

type Character = RuntimeCharacter<dnd5e.CharacterSheet, dnd5e.SessionState>;
type Runtime = RuleRuntime<dnd5e.CharacterSheet, dnd5e.SessionState>;

export const SHIELD_WINDOW_KIND = "dnd5e-armor-reaction";
const MAGIC_MISSILE_ENTRY_ID = dnd5e.legacyCatalogIds.spellIds["magic-missile"];

const protectionReactions = [
	{
		source: {
			packId: dnd5e.SRD_PACK_ID,
			entryId: dnd5e.legacyCatalogIds.spellIds.shield,
		},
		label: "护盾术",
		armorBonus: 5,
		spellLevel: 1,
	},
];

export function isMagicMissileEntry(entryId: string): boolean {
	return entryId === MAGIC_MISSILE_ENTRY_ID;
}

export function hasActiveShield(character: Character, runtime: Runtime): boolean {
	const live = liveReactionCharacter(character, runtime);
	return live.state.effects?.some(
		(effect) =>
			protectionReactions.some(
				({ source }) =>
					effect.origin?.packId === source.packId &&
					effect.origin.entryId === source.entryId,
			) &&
			!dnd5e.effectExpired(effect, live.id, {
				now: runtime.now ?? Date.now(),
			}),
	) ?? false;
}

export function liveReactionCharacter(
	character: Character,
	runtime: Runtime,
): Character {
	if (runtime.automationLevel !== "full" || !character.state.effects?.length)
		return character;
	const effects = character.state.effects.filter(
		(effect) =>
			!protectionReactions.some(
				({ source }) =>
					effect.origin?.packId === source.packId &&
					effect.origin.entryId === source.entryId,
			) ||
			!dnd5e.effectExpired(effect, character.id, {
				now: runtime.now ?? Date.now(),
			}),
	);
	return effects.length === character.state.effects.length
		? character
		: { ...character, state: { ...character.state, effects } };
}

export function findShieldReaction(
	character: Character,
	attackTotal: number | null,
	runtime: Runtime,
) {
	character = liveReactionCharacter(character, runtime);
	const profile = dnd5e.deriveCharacter(character.sheet, character.state);
	if (profile.actionBlocked || !profile.armorTrained || character.state.hp <= 0)
		return;
	const refs = [
		...character.sheet.spellIds,
		...character.sheet.levelHistory.flatMap(({ spellIds }) => spellIds),
	].map((id) => dnd5e.catalogRef("spellIds", id));
	return protectionReactions.find(
		({ source, armorBonus, spellLevel }) =>
			(attackTotal === null ||
				(attackTotal >= profile.armorClass &&
					attackTotal < profile.armorClass + armorBonus)) &&
			refs.some(
				(ref) =>
					ref &&
					"packId" in ref &&
					ref.packId === source.packId &&
					ref.entryId === source.entryId,
			) &&
			[character.state.spellSlots, character.state.pactSlots].some((pool) =>
				pool.some((slots, index) => index >= spellLevel - 1 && slots > 0),
			) &&
			!character.state.effects?.some(
				(effect) =>
					effect.origin &&
					effect.origin.packId === source.packId &&
					effect.origin.entryId === source.entryId &&
					!dnd5e.effectExpired(effect, character.id, {
						now: runtime.now ?? Date.now(),
					}),
			),
	);
}

export function shieldState(
	character: Character,
	reaction: (typeof protectionReactions)[number],
	runtime: Runtime,
) {
	const now = runtime.now ?? Date.now();
	const encounter = dnd5e.EncounterState.safeParse(runtime.ruleState).data;
	const spellSlots = [...character.state.spellSlots];
	const pactSlots = [...(character.state.pactSlots ?? [])];
	const available = (slots: number[]) =>
		slots.findIndex(
			(count, index) => index >= reaction.spellLevel - 1 && count > 0,
		);
	const index = available(spellSlots);
	if (index >= 0) spellSlots[index]!--;
	else pactSlots[available(pactSlots)]!--;
	const effect = dnd5e.RuntimeEffect.parse({
		id: runtime.newId?.() ?? crypto.randomUUID(),
		name: reaction.label,
		origin: reaction.source,
		changes: [{ key: "armorClass", mode: "add", value: reaction.armorBonus }],
		originActorId: character.id,
		startedAt: now,
		duration: encounter
			? { special: ["startOfTargetTurn", "combatEnd"] }
			: { seconds: 6 },
		startRound: encounter?.round,
		startTurn: encounter?.turnIndex,
		startTick: encounter?.turnTick ?? 0,
	});
	return {
		...character.state,
		spellSlots,
		pactSlots,
		effects: [
			...(character.state.effects ?? []).filter(
				(current) => !dnd5e.effectExpired(current, character.id, { now }),
			),
			effect,
		],
	};
}
