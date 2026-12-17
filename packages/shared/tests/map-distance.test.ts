import { expect, test } from "bun:test";
import { mapDistance } from "../src/map/distance-unit";

test("range units convert directly to each rule's units before rounding", () => {
	expect(mapDistance({ distance: 50, units: "FT." }, "m")).toBe(15.24);
	expect(mapDistance({ distance: 1, units: "米" }, "ft")).toBe(3.28);
	expect(mapDistance({ distance: 2, units: " yards " }, "ft")).toBe(6);
	expect(mapDistance({ distance: 1, units: "英里" }, "ft")).toBe(5280);
	expect(mapDistance({ distance: 0.0025, units: "km" }, "m")).toBe(2.5);
	expect(mapDistance({ distance: 0, units: "ft" }, "m")).toBe(0);
});

test("missing measurements and unknown units do not imply zero range", () => {
	for (const unit of ["m", "ft"] as const) {
		expect(mapDistance({ distance: 1.234, units: "" }, unit)).toBe(1.23);
		expect(mapDistance({ distance: 5, units: "hex" }, unit)).toBeUndefined();
		expect(mapDistance({ distance: -1, units: "米" }, unit)).toBeUndefined();
		expect(mapDistance({ distance: NaN, units: "米" }, unit)).toBeUndefined();
		expect(mapDistance(undefined, unit)).toBeUndefined();
	}
});
