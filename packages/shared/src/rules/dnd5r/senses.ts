import { BASIC_VISION, type RuleSenses } from "../../map/senses";

/** D&D SRD 5.2.1, Rules Glossary. See docs/dnd5r-srd.md for attribution. */
export const senses: RuleSenses = {
	vision: [
		BASIC_VISION,
		{ id: "darkvision", label: "黑暗视觉", wallSense: "sight", light: "ignore", filter: "grayscale-in-darkness", lighting: "amplify", blocksMagicalDarkness: true },
		{ id: "blindsight", label: "盲视", wallSense: "sight", light: "ignore", seesInvisible: true },
		{ id: "truesight", label: "真实视觉", wallSense: "sight", light: "ignore", seesInvisible: true, revealsIllusions: true, lighting: "pierce" },
	],
	detection: [
		{ id: "blindsight", label: "盲视", wallSense: "sight", light: "ignore", seesInvisible: true },
		{ id: "tremorsense", label: "震颤感知", light: "ignore", groundContact: true, seesInvisible: true },
		{ id: "truesight", label: "真实视觉", wallSense: "sight", light: "ignore", seesInvisible: true, revealsIllusions: true },
	],
	invisibleStatuses: ["invisible"],
};
