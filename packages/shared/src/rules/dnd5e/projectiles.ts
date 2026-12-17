import { z } from "zod";
import { legacyCatalogIds } from "./legacy-catalog-ids";
import type { ActivityChoice } from "./runtime-activities";

export const ProjectileKind = z.enum(["dart", "ray", "beam"]);
export type ProjectileKind = z.infer<typeof ProjectileKind>;

export interface ProjectileProfile {
	kind: ProjectileKind;
	count: number;
	separateAttack: boolean;
	allowSameTarget: true;
	blockedByShield: boolean;
}

const MAGIC_MISSILE_ENTRY_ID = legacyCatalogIds.spellIds["magic-missile"];
const SCORCHING_RAY_ENTRY_ID = legacyCatalogIds.spellIds["scorching-ray"];
const ELDRITCH_BLAST_ENTRY_ID = legacyCatalogIds.spellIds["eldritch-blast"];

function normalizedName(choice: ActivityChoice): string {
	return choice.row.name.trim().toLowerCase();
}

export function cantripBeamCount(characterLevel: number): number {
	const level = Math.max(1, Math.floor(characterLevel));
	return 1 + [5, 11, 17].filter((tier) => level >= tier).length;
}

export function activityProjectiles(
	choice: ActivityChoice,
	options: { characterLevel: number; slotLevel?: number },
): ProjectileProfile | undefined {
	const entryId = choice.row.entryId;
	const name = normalizedName(choice);

	if (
		choice.activity.type === "damage" &&
		(entryId === MAGIC_MISSILE_ENTRY_ID || name === "magic missile")
	) {
		const slot = Math.max(1, options.slotLevel ?? choice.spellLevel ?? 1);
		return {
			kind: "dart",
			count: 3 + Math.max(0, slot - 1),
			separateAttack: false,
			allowSameTarget: true,
			blockedByShield: true,
		};
	}

	if (
		choice.activity.type === "attack" &&
		(entryId === SCORCHING_RAY_ENTRY_ID || name === "scorching ray")
	) {
		const slot = Math.max(2, options.slotLevel ?? choice.spellLevel ?? 2);
		return {
			kind: "ray",
			count: 3 + Math.max(0, slot - 2),
			separateAttack: true,
			allowSameTarget: true,
			blockedByShield: false,
		};
	}

	if (
		choice.activity.type === "attack" &&
		(entryId === ELDRITCH_BLAST_ENTRY_ID || name === "eldritch blast")
	) {
		return {
			kind: "beam",
			count: cantripBeamCount(options.characterLevel),
			separateAttack: true,
			allowSameTarget: true,
			blockedByShield: false,
		};
	}

	return undefined;
}
