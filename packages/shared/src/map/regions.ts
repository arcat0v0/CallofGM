import type { RegionData, RegionShape, SceneDoc } from "./docs";
import { regionContainsPoint, segmentRegionTransitions } from "./geometry/region";
import type { MapPoint, MeasureSegment, MeasurementPolicy } from "./types";

export function regionAt(region: RegionData, point: MapPoint, elevation = 0, includeBoundary = true): boolean {
	const { min, max } = region.elevation;
	return (min === null || elevation >= min) && (max === null || elevation <= max) &&
		region.shapes.some((shape) => regionContainsPoint(shape, point, includeBoundary));
}

export function suppressWeatherAt(scene: { regions: readonly RegionData[] }, point: MapPoint, elevation = 0): boolean {
	return scene.regions.some((region) =>
		region.behaviors.some(({ type }) => type === "suppressWeather") && regionAt(region, point, elevation));
}

const interpolate = (from: MapPoint, to: MapPoint, t: number) => ({
	x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t,
});

export function regionBreaks(shapes: readonly RegionShape[], from: MapPoint, to: MapPoint): number[] {
	return [...new Set([0, 1, ...shapes.flatMap((shape) => segmentRegionTransitions(from, to, shape).map(({ t }) => t))])]
		.sort((a, b) => a - b);
}

export function regionMovementTransitions(
	regions: readonly SceneDoc<"regions">[], from: MapPoint, to: MapPoint, elevation: number,
) {
	return regions.flatMap((region) => {
		const breaks = regionBreaks(region.shapes, from, to);
		const before = regionAt(region, from, elevation, false);
		let inside = before;
		return breaks.flatMap((t, i) => {
			const next = breaks[i + 1];
			const entered = regionAt(region, interpolate(from, to, next === undefined ? t : (t + next) / 2), elevation, false);
			if (entered === inside) return [];
			inside = entered;
			return [{ region, type: entered ? "enter" as const : "leave" as const, t, point: interpolate(from, to, t) }];
		});
	}).sort((a, b) => a.t - b.t || a.region.sort - b.region.sort || a.region.id.localeCompare(b.region.id));
}

export function regionMovementCost(
	policy: Pick<MeasurementPolicy, "movementCost">,
	segment: Pick<MeasureSegment, "from" | "to" | "distance">,
	regions: readonly RegionData[], elevation = 0,
): number {
	if (!policy.movementCost) return segment.distance;
	const terrain = regions.filter((region) => region.behaviors.some(({ type }) => type === "difficultTerrain"));
	const { from, to, distance } = segment;
	const cuts = regionBreaks(terrain.flatMap(({ shapes }) => shapes), from, to);
	let cost = 0;
	for (let i = 1; i < cuts.length; i++) {
		const start = cuts[i - 1]!;
		const end = cuts[i]!;
		const point = interpolate(from, to, (start + end) / 2);
		const multiplier = terrain.reduce((largest, region) => regionAt(region, point, elevation)
			? Math.max(largest, ...region.behaviors.flatMap((behavior) => behavior.type === "difficultTerrain" ? [behavior.multiplier] : []))
			: largest, 1);
		cost += policy.movementCost({ distance: distance * (end - start), terrainMultiplier: multiplier });
	}
	return cost;
}
