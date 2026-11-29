import { describe, expect, test } from "bun:test";
import {
	coc7e,
	dnd5r,
	dnd5e,
	daggerheart,
	defaultMapConfig,
	TokenData,
	WallDoc,
	LightDoc,
	type SceneDoc,
} from "@cogm/shared";
import { LightFieldCache } from "../src/features/map/lighting/light-model";
import {
	TokenVisionCache,
	visionContains,
} from "../src/features/map/vision/vision-model";

import { getRuleComponent } from "../src/rules/registry";

const config = defaultMapConfig({ darkness: 1, tokenVision: true });
const observer = (
	visionMode: string,
	detection?: string,
): SceneDoc<"tokens"> => ({
	id: "observer",
	sort: 0,
	hidden: false,
	createdBy: null,
	...TokenData.parse({
		x: 0,
		y: 0,
		sight: { enabled: true, range: 10, visionMode },
		detectionModes: detection ? [{ id: detection, range: 10 }] : [],
	}),
});
const target: SceneDoc<"tokens"> = {
	...observer("basic"),
	id: "target",
	x: 100,
	statusIds: ["invisible"],
};
const walls = [WallDoc.parse({ id: "wall", c: [100, -100, 100, 200] })];
const light = new LightFieldCache();
const dark = light.get(config, [], [], []);
const center = { x: 150, y: 50 };

test("2014 registers scene senses and a localized long rest action", () => {
	const rule = getRuleComponent("dnd5e");
	expect(rule?.senses).toBe(dnd5e.senses);
	expect(rule?.regionActions).toContainEqual({ id: "long-rest", label: "长休" });
});

test("basic rules provide no special modes", () => {
	expect(coc7e.senses.vision.map(({ id }) => id)).toEqual(["basic"]);
	expect(daggerheart.senses.detection).toEqual([]);
});

for (const [edition, senses] of [
	["2024", dnd5r.senses],
	["2014", dnd5e.senses],
] as const) {
	describe(edition, () => {
		test("darkvision sees in ordinary darkness in range and remains blocked by walls and magical darkness", () => {
			const cache = new TokenVisionCache();
			cache.configure(config, [], senses);
			const source = cache.get(observer("darkvision"))!;
			expect(source.mode?.filter).toBe("grayscale-in-darkness");
			expect(visionContains([source], center, dark)).toBe(true);
			expect(visionContains([source], { x: 350, y: 50 }, dark)).toBe(false);
			expect(
				visionContains(
					[source],
					center,
					light.get(
						config,
						[],
						[
							LightDoc.parse({
								id: "dark",
								x: 150,
								y: 50,
								dim: 5,
								luminosity: -1,
							}),
						],
						[],
					),
				),
			).toBe(false);
			cache.configure(config, walls, senses);
			expect(
				visionContains([cache.get(observer("darkvision"))!], center, dark),
			).toBe(false);
		});

		test("blindsight detects invisible targets in darkness but cannot pass a wall", () => {
			const cache = new TokenVisionCache();
			const source = observer("basic", "blindsight");
			cache.configure(config, [], senses);
			expect(cache.detects(source, target, dark)?.id).toBe("blindsight");
			cache.configure(config, walls, senses);
			expect(cache.detects(source, target, dark)).toBeUndefined();
		});

		test("tremorsense detects across walls only while both tokens are grounded", () => {
			const cache = new TokenVisionCache();
			cache.configure(config, walls, senses);
			expect(
				cache.detects(observer("basic", "tremorsense"), target, dark)?.id,
			).toBe("tremorsense");
			expect(
				cache.detects(
					observer("basic", "tremorsense"),
					{ ...target, elevation: 1 },
					dark,
				),
			).toBeUndefined();
		});

		test("truesight ignores darkness and identifies an invisible illusion", () => {
			const cache = new TokenVisionCache();
			cache.configure(config, [], senses);
			const source = observer("truesight", "truesight");
			expect(cache.detects(source, target, dark)?.revealsIllusions).toBe(true);
			expect(visionContains([cache.get(source)!], center, dark)).toBe(true);
		});
	});
}
