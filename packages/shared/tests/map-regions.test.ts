import { expect, test } from "bun:test";
import { RegionDoc, regionMovementCost, regionMovementTransitions, suppressWeatherAt } from "../src";
const a = { x: 0, y: 5 }, b = { x: 100, y: 5 };
const rect = RegionDoc.parse({ id: "rect", shapes: [{ type: "rect", x: 20, y: 0, width: 40, height: 10 }],
	behaviors: [{ type: "difficultTerrain", multiplier: 2 }, { type: "suppressWeather" }] });
const oval = RegionDoc.parse({ id: "oval", shapes: [{ type: "ellipse", x: 40, y: 5, radiusX: 10, radiusY: 5 }] });

test("region crossings are ordered by segment distance and honor elevation", () => {
	expect(regionMovementTransitions([oval, rect], a, b, 0).map(({ region, type }) => [region.id, type]))
		.toEqual([["rect", "enter"], ["oval", "enter"], ["oval", "leave"], ["rect", "leave"]]);
	expect(regionMovementTransitions([{ ...rect, elevation: { min: 10, max: 12 } }], a, b, 0)).toEqual([]);
});

test("movement cost policy receives only the affected fraction and weather uses region shapes", () => {
	const policy = { movementCost: ({ distance, terrainMultiplier }: { distance: number; terrainMultiplier: number }) => distance * terrainMultiplier };
	expect(regionMovementCost(policy, { from: a, to: b, distance: 10 }, [rect])).toBeCloseTo(14);
	expect(suppressWeatherAt({ regions: [rect] }, { x: 30, y: 5 })).toBe(true);
	expect(suppressWeatherAt({ regions: [rect] }, a)).toBe(false);
});
