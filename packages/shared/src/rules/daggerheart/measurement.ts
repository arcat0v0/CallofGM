import type { MeasurementPolicy } from "../../map/types";
import type { RangeBand } from "./definitions";

export const RANGE_PROFILES = [
	{ id: "defined-ranges", label: "daggerheart.rangeProfile.defined" },
	{ id: "foundry-feet", label: "daggerheart.rangeProfile.foundry" },
] as const;

export function rangeBandForDistance(
	distance: number,
	thresholds: readonly [number, number, number, number],
): RangeBand {
	if (distance <= thresholds[0]) return "melee";
	if (distance <= thresholds[1]) return "veryClose";
	if (distance <= thresholds[2]) return "close";
	if (distance <= thresholds[3]) return "far";
	return "veryFar";
}

export const daggerheartMeasurementPolicy: MeasurementPolicy = {
	diagonals: "equidistant",
	selectableDiagonals: ["equidistant", "exact"],
	defaultUnits: "ft",
	defaultDistance: 5,
	templateCoverage: "center",
	movementCost: ({ distance, terrainMultiplier }) => distance * terrainMultiplier,
	rangeProfiles: RANGE_PROFILES,
	rangeBand(distance, scene) {
		const band =
			scene?.rangeProfile === "foundry-feet"
				? rangeBandForDistance(distance, [5, 15, 30, 60])
				: rangeBandForDistance(
						distance / (scene?.gridDistance ?? 5),
						[1, 3, 6, 12],
					);
		return `daggerheart.range.${band}`;
	},
};
