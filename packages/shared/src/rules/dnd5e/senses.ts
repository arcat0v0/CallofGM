export interface SenseMode {
	/** The range in feet is supplied by the creature or token. */
	range: "token";
	needsLight: boolean;
	throughWalls: boolean;
	seesInvisible: boolean;
	renderFilter: "none" | "grayscale";
}

export const visionModes = {
	darkvision: {
		range: "token",
		needsLight: false,
		throughWalls: false,
		seesInvisible: false,
		renderFilter: "grayscale",
	},
	truesight: {
		range: "token",
		needsLight: false,
		throughWalls: false,
		seesInvisible: true,
		renderFilter: "none",
	},
} as const satisfies Record<string, SenseMode>;

export const detectionModes = {
	blindsight: {
		range: "token",
		needsLight: false,
		throughWalls: false,
		seesInvisible: true,
		renderFilter: "none",
	},
	// Vibration depends on a shared surface or medium. The map consumer must check it.
	tremorsense: {
		range: "token",
		needsLight: false,
		throughWalls: true,
		seesInvisible: true,
		renderFilter: "none",
		requiresSharedMedium: true,
	},
	truesight: visionModes.truesight,
} as const satisfies Record<
	string,
	SenseMode & { requiresSharedMedium?: boolean }
>;
