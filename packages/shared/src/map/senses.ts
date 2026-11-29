import type { WallSense } from "./geometry";

export interface SenseDefinition {
	id: string;
	label: string;
	/** Omit wallSense to detect through walls. */
	wallSense?: WallSense;
	light: "basic" | "ignore";
	seesInvisible?: boolean;
	revealsIllusions?: boolean;
	groundContact?: boolean;
	filter?: "grayscale-in-darkness";
	lighting?: "amplify" | "pierce";
	blocksMagicalDarkness?: boolean;
}

export interface RuleSenses {
	vision: readonly SenseDefinition[];
	detection: readonly SenseDefinition[];
	invisibleStatuses?: readonly string[];
}

export const BASIC_VISION = { id: "basic", label: "基础视觉", wallSense: "sight", light: "basic" } as const satisfies SenseDefinition;
export const BASIC_SENSES: RuleSenses = { vision: [BASIC_VISION], detection: [] };
