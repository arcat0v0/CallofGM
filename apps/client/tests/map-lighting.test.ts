import { expect, test } from "bun:test";
import { defaultMapConfig, LightDoc, PrototypeToken, TokenData, WallDoc, type SceneDoc } from "@cogm/shared";
import { RenderScheduler } from "../src/features/map/engine/render-scheduler";
import {
	activeLight, animationEnabled, compositeIllumination, illuminated, LIGHT_ANIMATIONS, LIGHT_QUALITY,
	LightAnimationHold, lightFalloff, LightFieldCache,
} from "../src/features/map/lighting/light-model";
import { TokenVisionCache, visionContains } from "../src/features/map/vision/vision-model";

const config = defaultMapConfig({ darkness: 0.8, grid: { ...defaultMapConfig().grid, size: 50, distance: 5 } });
const light = LightDoc.parse({ id: "a", x: 40, y: 50, bright: 5, dim: 40 });
const first = WallDoc.parse({ id: "first", c: [100, -300, 100, 400], light: "limited" });
const second = WallDoc.parse({ id: "second", c: [200, -300, 200, 400], light: "limited" });

test("light sweeps allow one limited wall, clip at the second, and respect the walls flag", () => {
	const cache = new LightFieldCache();
	const target = { x: 250, y: 50 };
	expect(illuminated(cache.get(config, [first], [light], []), target)).toBe(true);
	expect(illuminated(cache.get(config, [first, second], [light], []), target)).toBe(false);
	expect(illuminated(cache.get(config, [first, second], [{ ...light, walls: false }], []), target)).toBe(true);
	expect(illuminated(cache.get(config, [{ ...first, light: "normal" }], [light], []), target)).toBe(false);
});

test("cones rotate and sources respect inclusive darkness bounds", () => {
	const cone = { ...light, angle: 45, rotation: 90, darkness: { min: 0.7, max: 0.8 } };
	expect(activeLight(cone, 0.8)).toBe(true);
	expect(activeLight(cone, 0.7)).toBe(true);
	expect(activeLight(cone, 0.81)).toBe(false);
	const field = new LightFieldCache().get(config, [], [cone], []);
	expect(illuminated(field, { x: 40, y: 150 })).toBe(true);
	expect(illuminated(field, { x: 140, y: 50 })).toBe(false);
});

test("darkness subtracts from global and local illumination without changing personal sight range", () => {
	const cache = new LightFieldCache();
	const vision = new TokenVisionCache();
	const point = { x: 100, y: 75 };
	const dark = { ...light, id: "dark", x: 100, y: 75, bright: 3, dim: 5, luminosity: -1 };
	const token: SceneDoc<"tokens"> = {
		id: "t", hidden: false, createdBy: null, sort: 0,
		...TokenData.parse({ x: -5, y: 25, sight: { enabled: true } }),
	};
	const global = { ...config, globalLight: { enabled: true, threshold: 1 } };
	vision.configure(config, []);
	const normal = vision.get(token)!;
	expect(visionContains([normal], point, cache.get(config, [], [], []))).toBe(false);
	expect(visionContains([normal], point, cache.get(config, [], [light], []))).toBe(true);
	expect(visionContains([normal], point, cache.get(global, [], [light, dark], []))).toBe(false);
	expect(visionContains(
		[vision.get({ ...token, sight: { ...token.sight, range: 15 } })!],
		point,
		cache.get(config, [], [dark], []),
	)).toBe(true);
});

test("prepared token emissions use grid units and are inherited through the prototype schema", () => {
	const proto = PrototypeToken.parse({ light: { bright: 10, dim: 20, color: "#ffaa33", animation: { type: "torch" } } });
	const token: SceneDoc<"tokens"> = { id: "token", hidden: false, createdBy: null, sort: 0, ...TokenData.parse({ x: 5, y: 10, ...proto }) };
	const cache = new LightFieldCache();
	const walls: SceneDoc<"walls">[] = [];
	const field = cache.get(config, walls, [], [token]);
	expect(field.positive[0]).toMatchObject({ origin: { x: 30, y: 35 }, radius: 200, bright: 100, animation: 1 });
	expect(cache.get(config, walls, [], [{ ...token, name: "renamed" }])).toBe(field);
	expect(cache.get(config, [], [], [{ ...token, hidden: true }]).positive).toHaveLength(0);
	expect(TokenData.parse({ x: 0, y: 0 }).light.bright).toBe(0);
});

test("radial envelope and additive/subtractive compositing reach their intended endpoints", () => {
	expect(lightFalloff(2, 10, 30)).toBeCloseTo(1);
	expect(lightFalloff(20, 10, 30)).toBeGreaterThan(0);
	expect(lightFalloff(20, 10, 30)).toBeLessThan(0.45);
	expect(lightFalloff(30, 10, 30)).toBe(0);
	expect(compositeIllumination(0.2, 1, 0)).toBe(1);
	expect(compositeIllumination(0.2, 1, 0.5)).toBe(0.5);
	expect(compositeIllumination(0.2, 0, 1)).toBe(0.035);
});

test("animation obeys quality, tab visibility, and reduced motion, and releases its scheduler hold", () => {
	expect(LIGHT_ANIMATIONS).toHaveLength(8);
	expect(LIGHT_QUALITY).toEqual({
		high: { scale: 1, animation: 2 }, medium: { scale: 0.5, animation: 1 }, low: { scale: 0.25, animation: 0 },
	});
	expect(animationEnabled("medium", true, false)).toBe(true);
	expect(animationEnabled("low", true, false)).toBe(false);
	expect(animationEnabled("high", false, false)).toBe(false);
	expect(animationEnabled("high", true, true)).toBe(false);
	let holds = 0;
	const scheduler = new RenderScheduler({ now: () => 0, onWake: () => {}, onSleep: () => {} });
	const animation = new LightAnimationHold(() => { holds++; return scheduler.hold(); });
	animation.setActive(true);
	animation.setActive(true);
	expect(holds).toBe(1);
	expect(scheduler.frame()).toBe(true);
	expect(scheduler.frame()).toBe(true);
	animation.setActive(false);
	expect(scheduler.frame()).toBe(true); // Final static repaint requested by release.
	expect(scheduler.frame()).toBe(false);
	expect(scheduler.isAwake).toBe(false);
});
