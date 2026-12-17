import type { ActivityChoice } from "./runtime-activities";
import type { SessionState } from "./state";

export const DND5R_LIFECYCLE_SPELLS = {
	instantSummons: {
		entryId: "phbsplDrawmijsIn",
		setupActivityId: "GdcuXUpcT61NmgSw",
		consumeActivityId: "ASO8TzkhkDzSNQAD",
		maxUses: 20,
	},
	heroesFeast: {
		entryId: "phbsplHeroesFeas",
		setupActivityId: "ooQ2IAF9MIDJssGp",
		consumeActivityId: "6GsLAWV31TuE6ysp",
		maxUses: 12,
	},
	freezingSphere: {
		entryId: "phbsplOtilukesFr",
		setupActivityId: "v9chdKbduV5WVr97",
		consumeActivityId: "NKBsnjBBIgsaOPaY",
		maxUses: 1,
	},
	tsunami: {
		entryId: "phbsplTsunami000",
		setupActivityId: "XrJhKOVyHfLOkJ8b",
		consumeActivityId: "o7MOuS6uL1ZV3dhe",
		maxUses: 6,
	},
	delayedBlastFireball: {
		entryId: "phbsplDelayedBla",
		createActivityId: "9yLyrnGNwM8EL6Uy",
		touchActivityId: "iWd7zKpQIgWofJAp",
		increaseActivityId: "9i14Jmun9em69EnX",
		explodeActivityId: "M15GlfjeWy7Cdiqn",
		maxRounds: 10,
	},
	mirrorImage: {
		entryId: "phbsplMirrorImag",
		castActivityId: "dnd5eactivity000",
		deflectActivityId: "mirror-image-deflect",
		maxDuplicates: 3,
	},
} as const;

export type SpellLifecycleReason =
	| "requiresCast"
	| "maxRounds"
	| "noDuplicates"
	| "exhausted";

export type SpellLifecycleKind =
	| "marks"
	| "feast"
	| "globe"
	| "tsunami"
	| "bead"
	| "mirrorImages";

export interface ActivityLifecycleStatus {
	ready: boolean;
	kind: SpellLifecycleKind;
	reason?: SpellLifecycleReason;
	current: number;
	max: number;
}

const POOL_SPELLS = [
	{ ...DND5R_LIFECYCLE_SPELLS.instantSummons, kind: "marks" as const },
	{ ...DND5R_LIFECYCLE_SPELLS.heroesFeast, kind: "feast" as const },
	{ ...DND5R_LIFECYCLE_SPELLS.freezingSphere, kind: "globe" as const },
	{ ...DND5R_LIFECYCLE_SPELLS.tsunami, kind: "tsunami" as const },
] as const;

export function isRuntimeSpellPoolEntry(entryId: string): boolean {
	return POOL_SPELLS.some((spell) => spell.entryId === entryId);
}

export function activityLifecycleStatus(
	choice: ActivityChoice,
	state: SessionState | undefined,
): ActivityLifecycleStatus | undefined {
	const { entryId, packId } = choice.row;
	const itemKey = `${packId}/${entryId}`;

	for (const spell of POOL_SPELLS) {
		if (entryId !== spell.entryId) continue;
		const current = state?.itemUses?.[itemKey] ?? 0;
		if (choice.id === spell.setupActivityId) {
			return { ready: true, kind: spell.kind, current, max: spell.maxUses };
		}
		if (choice.id === spell.consumeActivityId) {
			if (current <= 0) {
				const reason: SpellLifecycleReason =
					state?.itemUses && Object.hasOwn(state.itemUses, itemKey)
						? "exhausted"
						: "requiresCast";
				return {
					ready: false,
					kind: spell.kind,
					reason,
					current: 0,
					max: spell.maxUses,
				};
			}
			return { ready: true, kind: spell.kind, current, max: spell.maxUses };
		}
		return undefined;
	}

	const dbf = DND5R_LIFECYCLE_SPELLS.delayedBlastFireball;
	if (entryId === dbf.entryId) {
		const bead = state?.spellTrackers?.delayedBlastFireball;
		if (choice.id === dbf.createActivityId) {
			return {
				ready: true,
				kind: "bead",
				current: bead?.rounds ?? 0,
				max: dbf.maxRounds,
			};
		}
		if (
			choice.id === dbf.touchActivityId ||
			choice.id === dbf.increaseActivityId ||
			choice.id === dbf.explodeActivityId
		) {
			if (!bead) {
				return {
					ready: false,
					kind: "bead",
					reason: "requiresCast",
					current: 0,
					max: dbf.maxRounds,
				};
			}
			if (choice.id === dbf.increaseActivityId && bead.rounds >= dbf.maxRounds) {
				return {
					ready: false,
					kind: "bead",
					reason: "maxRounds",
					current: bead.rounds,
					max: dbf.maxRounds,
				};
			}
			return {
				ready: true,
				kind: "bead",
				current: bead.rounds,
				max: dbf.maxRounds,
			};
		}
		return undefined;
	}

	const mirror = DND5R_LIFECYCLE_SPELLS.mirrorImage;
	if (entryId === mirror.entryId) {
		const duplicates = state?.spellTrackers?.mirrorImages ?? 0;
		if (choice.id === mirror.castActivityId) {
			return {
				ready: true,
				kind: "mirrorImages",
				current: duplicates,
				max: mirror.maxDuplicates,
			};
		}
		if (choice.id === mirror.deflectActivityId) {
			if (duplicates <= 0) {
				return {
					ready: false,
					kind: "mirrorImages",
					reason: "noDuplicates",
					current: 0,
					max: mirror.maxDuplicates,
				};
			}
			return {
				ready: true,
				kind: "mirrorImages",
				current: duplicates,
				max: mirror.maxDuplicates,
			};
		}
	}

	return undefined;
}
