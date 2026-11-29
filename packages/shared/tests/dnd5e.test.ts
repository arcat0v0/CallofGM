import { expect, test } from "bun:test";
import { dnd5e, RegionData, regionMovementCost, RuleId } from "../src";

test("exports the 2014 rule namespace, SRD content shapes, and measurement policy", () => {
	expect(RuleId.parse("dnd5e")).toBe("dnd5e");
	expect(Object.keys(dnd5e.contentEntrySchemas)).toEqual(
		expect.arrayContaining([
			"reference",
			"species",
			"background",
			"spell",
			"monster",
		]),
	);
	expect(
		dnd5e.contentEntrySchemas.spell.safeParse({ level: 1, school: "evocation" })
			.success,
	).toBe(true);
	expect(
		dnd5e.contentEntrySchemas.background.safeParse({
			skills: [],
			abilities: ["wis"],
		}).success,
	).toBe(false);
	expect(dnd5e.dnd5eMeasurementPolicy).toMatchObject({
		defaultUnits: "ft",
		defaultDistance: 5,
		diagonals: "equidistant",
		selectableDiagonals: ["equidistant", "alternating-1-2-1", "exact"],
	});
});

test("2014 racial darkvision provides scene-unit sight defaults", () => {
	const sheet = dnd5e.createBlankSheet();
	expect(dnd5e.defaultTokenSight(sheet, "ft")).toBeUndefined();
	const elf = { ...sheet, raceId: "high-elf" };
	expect(dnd5e.defaultTokenSight(elf, "ft")).toMatchObject({
		enabled: true,
		range: 60,
		visionMode: "darkvision",
	});
	expect(dnd5e.defaultTokenSight(elf, "m")?.range).toBeCloseTo(18.288);
});

test("2014 difficult terrain costs one additional foot per foot in the region", () => {
	const region = RegionData.parse({
		shapes: [{ type: "rect", x: 5, y: 0, width: 10, height: 10 }],
		behaviors: [{ type: "difficultTerrain", multiplier: 2 }],
	});
	expect(
		regionMovementCost(
			dnd5e.dnd5eMeasurementPolicy,
			{
				from: { x: 0, y: 5 },
				to: { x: 20, y: 5 },
				distance: 20,
			},
			[region, region],
		),
	).toBe(30);
});

test("built-in character choices resolve to bundled catalog entries", () => {
	for (const [field, choices] of Object.entries({
		classId: dnd5e.CLASSES, speciesId: dnd5e.RACES, backgroundId: dnd5e.BACKGROUNDS,
		armorId: dnd5e.ARMORS, weaponIds: dnd5e.WEAPONS, spellIds: dnd5e.SPELLS, creatureId: dnd5e.CREATURES,
	}) as [keyof typeof dnd5e.legacyCatalogIds, Record<string, unknown>][]) {
		for (const id of Object.keys(choices)) {
			const ref = dnd5e.catalogRef(field, id);
			expect(ref).toMatchObject({ packId: dnd5e.SRD_PACK_ID });
			expect(dnd5e.selectionId(field, ref)).toBe(id);
		}
	}
});
