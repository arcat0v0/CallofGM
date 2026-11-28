import { expect, test } from "bun:test";
import { dnd5e, RuleId } from "../src";

test("exports the 2014 rule namespace, SRD content shapes, and measurement policy", () => {
	expect(RuleId.parse("dnd5e")).toBe("dnd5e");
	expect(Object.keys(dnd5e.contentEntrySchemas)).toEqual([
		"reference",
		"race",
		"background",
		"spell",
		"monster",
	]);
	expect(
		dnd5e.contentEntrySchemas.spell.safeParse({ level: 1, school: "Evocation" })
			.success,
	).toBe(true);
	expect(
		dnd5e.contentEntrySchemas.background.safeParse({
			skills: [],
			abilityIncreases: { wis: 2 },
		}).success,
	).toBe(false);
	expect(dnd5e.dnd5eMeasurementPolicy).toMatchObject({
		defaultUnits: "ft",
		defaultDistance: 5,
		diagonals: "equidistant",
		selectableDiagonals: ["equidistant", "alternating-1-2-1", "exact"],
	});
});

test("2014 senses carry token range, visibility and rendering requirements", () => {
	expect(dnd5e.visionModes.darkvision).toEqual({
		range: "token",
		needsLight: false,
		throughWalls: false,
		seesInvisible: false,
		renderFilter: "grayscale",
	});
	expect(dnd5e.detectionModes.blindsight).toMatchObject({
		seesInvisible: true,
		throughWalls: false,
	});
	expect(dnd5e.detectionModes.tremorsense).toMatchObject({
		requiresSharedMedium: true,
	});
	expect(dnd5e.visionModes.truesight).toMatchObject({
		seesInvisible: true,
		needsLight: false,
	});
});
