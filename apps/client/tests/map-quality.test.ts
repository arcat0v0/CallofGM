import { afterEach, describe, expect, test } from "bun:test";
import {
	detectQualityTier,
	isMapQualityPreference,
	MAP_QUALITY_TIERS,
	QUALITY_PROFILES,
	qualityProfile,
	resolveQualityTier,
	resolveResolution,
} from "../src/features/map/engine/quality";
import {
	readStoredQualityPreference,
	useMapQualityStore,
} from "../src/stores/map-quality-store";

describe("map quality tier detection", () => {
	test("a many-core, high-memory desktop is high", () => {
		expect(
			detectQualityTier({
				devicePixelRatio: 1,
				hardwareConcurrency: 16,
				deviceMemory: 8,
				coarsePointer: false,
			}),
		).toBe("high");
	});

	test("desktop browsers without deviceMemory still reach high on core count", () => {
		expect(
			detectQualityTier({
				devicePixelRatio: 2,
				hardwareConcurrency: 8,
				coarsePointer: false,
			}),
		).toBe("high");
	});

	test("a modest desktop lands on medium", () => {
		expect(
			detectQualityTier({
				devicePixelRatio: 1,
				hardwareConcurrency: 6,
				deviceMemory: 4,
				coarsePointer: false,
			}),
		).toBe("medium");
	});

	test("a flagship phone is medium, never high", () => {
		expect(
			detectQualityTier({
				devicePixelRatio: 3,
				hardwareConcurrency: 8,
				deviceMemory: 8,
				coarsePointer: true,
			}),
		).toBe("medium");
	});

	test("a low-end phone is low", () => {
		expect(
			detectQualityTier({
				devicePixelRatio: 2,
				hardwareConcurrency: 4,
				deviceMemory: 2,
				coarsePointer: true,
			}),
		).toBe("low");
	});

	test("an iPhone-like device without deviceMemory is medium", () => {
		expect(
			detectQualityTier({
				devicePixelRatio: 3,
				hardwareConcurrency: 6,
				coarsePointer: true,
			}),
		).toBe("medium");
	});

	test("no signals at all defaults to medium", () => {
		expect(
			detectQualityTier({ devicePixelRatio: 1, coarsePointer: false }),
		).toBe("medium");
	});
});

describe("map quality preference and profiles", () => {
	const signals = {
		devicePixelRatio: 1,
		hardwareConcurrency: 16,
		deviceMemory: 8,
		coarsePointer: false,
	};

	test("auto follows detection, manual overrides it", () => {
		expect(resolveQualityTier("auto", signals)).toBe("high");
		expect(resolveQualityTier("low", signals)).toBe("low");
		expect(resolveQualityTier("medium", signals)).toBe("medium");
	});

	test("preference validation", () => {
		for (const value of ["auto", "low", "medium", "high"]) {
			expect(isMapQualityPreference(value)).toBe(true);
		}
		expect(isMapQualityPreference("ultra")).toBe(false);
		expect(isMapQualityPreference(null)).toBe(false);
	});

	test("every tier has a profile whose limits grow with the tier", () => {
		for (const tier of MAP_QUALITY_TIERS) {
			expect(qualityProfile(tier).tier).toBe(tier);
		}
		expect(QUALITY_PROFILES.low.previewOnly).toBe(true);
		expect(QUALITY_PROFILES.low.tileCache).toBe(0);
		expect(QUALITY_PROFILES.medium.previewOnly).toBe(false);
		expect(QUALITY_PROFILES.low.maxResolution).toBeLessThan(
			QUALITY_PROFILES.medium.maxResolution,
		);
		expect(QUALITY_PROFILES.medium.maxResolution).toBeLessThan(
			QUALITY_PROFILES.high.maxResolution,
		);
		expect(QUALITY_PROFILES.high.antialias).toBe(true);
		expect(QUALITY_PROFILES.low.maxFps).toBeGreaterThan(0);
	});

	test("resolution is the device pixel ratio capped by the tier, never below 1", () => {
		expect(resolveResolution(QUALITY_PROFILES.low, 3)).toBe(1);
		expect(resolveResolution(QUALITY_PROFILES.medium, 3)).toBe(1.5);
		expect(resolveResolution(QUALITY_PROFILES.high, 3)).toBe(2);
		expect(resolveResolution(QUALITY_PROFILES.high, 1.25)).toBe(1.25);
		expect(resolveResolution(QUALITY_PROFILES.high, 0.5)).toBe(1);
	});
});

describe("map quality store persistence", () => {
	afterEach(() => {
		localStorage.clear();
		useMapQualityStore.setState({ preference: "auto" });
	});

	test("defaults to auto and ignores garbage in storage", () => {
		expect(readStoredQualityPreference()).toBe("auto");
		localStorage.setItem("cogm.mapQuality", "ultra");
		expect(readStoredQualityPreference()).toBe("auto");
	});

	test("manual override is written to localStorage and read back", () => {
		useMapQualityStore.getState().setPreference("low");
		expect(useMapQualityStore.getState().preference).toBe("low");
		expect(localStorage.getItem("cogm.mapQuality")).toBe("low");
		expect(readStoredQualityPreference()).toBe("low");
	});
});
