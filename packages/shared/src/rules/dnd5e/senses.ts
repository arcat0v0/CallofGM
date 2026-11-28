import {
	BASIC_VISION,
	type RuleSenses,
	type SenseDefinition,
} from "../../map/senses";
import { TokenSight } from "../../map/docs";
import { RACES } from "./catalog";
import type { CharacterSheet } from "./sheet";

const darkvision = {
	id: "darkvision",
	label: "黑暗视觉",
	wallSense: "sight",
	light: "ignore",
	filter: "grayscale-in-darkness",
	lighting: "amplify",
	blocksMagicalDarkness: true,
} as const satisfies SenseDefinition;
const blindsight = {
	id: "blindsight",
	label: "盲视",
	wallSense: "sight",
	light: "ignore",
	seesInvisible: true,
} as const satisfies SenseDefinition;
const truesight = {
	id: "truesight",
	label: "真实视觉",
	wallSense: "sight",
	light: "ignore",
	seesInvisible: true,
	revealsIllusions: true,
	lighting: "pierce",
} as const satisfies SenseDefinition;

/** SRD 5.1 senses, in the map engine's shared vision and detection format. */
export const senses: RuleSenses = {
	vision: [BASIC_VISION, darkvision, blindsight, truesight],
	detection: [
		blindsight,
		{
			id: "tremorsense",
			label: "震颤感知",
			light: "ignore",
			groundContact: true,
			seesInvisible: true,
		},
		truesight,
	],
	invisibleStatuses: ["invisible"],
};

export function defaultTokenSight(
	sheet: Pick<CharacterSheet, "raceId" | "creatureId">,
	units: string,
): TokenSight | undefined {
	const feet = sheet.creatureId ? undefined : RACES[sheet.raceId]?.darkvision;
	if (!feet) return undefined;
	const conversion = units === "m" ? 0.3048 : units === "yd" ? 1 / 3 : 1;
	return TokenSight.parse({
		enabled: true,
		range: feet * conversion,
		visionMode: darkvision.id,
	});
}
