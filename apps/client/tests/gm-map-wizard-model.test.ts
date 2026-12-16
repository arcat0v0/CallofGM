import { describe, expect, test } from "bun:test";
import { CreateSceneRequest, defaultMapConfig, type SceneDto } from "@cogm/shared";
import {
	backgroundFromMeta,
	blankGridDraft,
	buildCreateSceneRequest,
	buildMapConfig,
	canAdvance,
	collectBackgroundCandidates,
	createDraft,
	defaultGridDraft,
	needsBrowserDecode,
	nextSortOrder,
	nextStep,
	previousStep,
	tryBuildMapConfig,
	validateBackground,
	validateGrid,
	type WizardDraft,
} from "../src/features/gm-modules/map-wizard/wizard-model";
import { listRuleComponents } from "../src/rules/registry";

const IMAGE = { assetId: "asset-1", kind: "image", width: 2400, height: 1800 } as const;

function draftWith(patch: Partial<WizardDraft> = {}): WizardDraft {
	return { ...createDraft(null), background: IMAGE, ...patch };
}

describe("default grid from the rule's measurement policy", () => {
	test("distance and units follow the policy", () => {
		const grid = defaultGridDraft({ defaultDistance: 1.5, defaultUnits: "m" });
		expect(grid).toMatchObject({ type: "square", distance: 1.5, units: "m", size: 100 });
		expect(grid.offsetX).toBe(0);
		expect(grid.offsetY).toBe(0);
	});

	test("every registered rule yields a grid that validates", () => {
		const rules = listRuleComponents().filter((rule) => rule.measurementPolicy);
		expect(rules.length).toBeGreaterThan(0);
		for (const rule of rules) {
			const policy = rule.measurementPolicy!;
			const grid = defaultGridDraft(policy);
			expect(grid.distance).toBe(policy.defaultDistance);
			expect(grid.units).toBe(policy.defaultUnits);
			expect(validateGrid(grid, 0.25)).toEqual({});
		}
	});

	test("an unknown rule falls back to the generic defaults", () => {
		const fallback = defaultMapConfig().grid;
		const grid = defaultGridDraft(null);
		expect(grid.distance).toBe(fallback.distance);
		expect(grid.units).toBe(fallback.units);
		expect(createDraft(undefined).grid).toEqual(grid);
	});
});

describe("step validation", () => {
	test("explicit blank map keeps the rule scale and validates the grid without an upload", () => {
		const draft = createDraft({ defaultDistance: 1, defaultUnits: "m" });
		expect(canAdvance("review", draft)).toBe(false);
		const blank = blankGridDraft(draft);
		expect(canAdvance("review", blank)).toBe(true);
		expect(buildMapConfig(blank)).toMatchObject({
			background: null,
			grid: { type: "square", distance: 1, units: "m" },
		});
		expect(canAdvance("review", { ...blank, grid: { ...blank.grid, size: 0 } })).toBe(false);
	});

	test("background step needs a chosen asset with a known size", () => {
		expect(validateBackground(null)).toBe("missing");
		expect(validateBackground(IMAGE)).toBeNull();
		expect(validateBackground({ ...IMAGE, width: 0 })).toBe("size");
		expect(validateBackground({ ...IMAGE, height: 1.5 })).toBe("size");
		expect(validateBackground({ ...IMAGE, width: 40_000 })).toBe("size");
		expect(canAdvance("background", createDraft(null))).toBe(false);
		expect(canAdvance("background", draftWith())).toBe(true);
	});

	test("grid step reports each invalid field", () => {
		const base = defaultGridDraft(null);
		expect(validateGrid(base, 0.25)).toEqual({});
		expect(validateGrid({ ...base, size: 5 }, 0.25)).toEqual({ size: "range" });
		expect(validateGrid({ ...base, size: 1001 }, 0.25)).toEqual({ size: "range" });
		expect(validateGrid({ ...base, size: Number.NaN }, 0.25)).toEqual({ size: "required" });
		expect(validateGrid({ ...base, distance: 0 }, 0.25)).toEqual({ distance: "range" });
		expect(validateGrid({ ...base, units: "  " }, 0.25)).toEqual({ units: "required" });
		expect(validateGrid({ ...base, units: "x".repeat(17) }, 0.25)).toEqual({
			units: "range",
		});
		expect(validateGrid({ ...base, color: "red" }, 0.25)).toEqual({ color: "color" });
		expect(validateGrid({ ...base, alpha: 1.2 }, 0.25)).toEqual({ alpha: "range" });
		expect(validateGrid({ ...base, offsetX: Number.NaN }, 0.25)).toEqual({
			offsetX: "required",
		});
		expect(validateGrid(base, 0.7)).toEqual({ padding: "range" });
	});

	test("the grid step blocks while any field is invalid", () => {
		const draft = draftWith();
		expect(canAdvance("grid", draft)).toBe(true);
		expect(canAdvance("grid", { ...draft, grid: { ...draft.grid, size: 0 } })).toBe(false);
	});

	test("the review step needs both earlier steps to still hold", () => {
		expect(canAdvance("review", draftWith())).toBe(true);
		expect(canAdvance("review", createDraft(null))).toBe(false);
	});

	test("steps move forward and back but stay within bounds", () => {
		expect(nextStep("background")).toBe("grid");
		expect(nextStep("grid")).toBe("review");
		expect(nextStep("review")).toBe("review");
		expect(previousStep("review")).toBe("grid");
		expect(previousStep("background")).toBe("background");
	});
});

describe("map configuration and request", () => {
	test("builds a valid MapConfig from the draft and trims the units", () => {
		const draft = draftWith({
			grid: { ...defaultGridDraft(null), type: "hex-cols-odd", size: 64, units: " m ", offsetX: 12.5 },
			padding: 0.1,
		});
		const config = buildMapConfig(draft);
		expect(config.grid).toMatchObject({ type: "hex-cols-odd", size: 64, units: "m", offsetX: 12.5 });
		expect(config.background).toEqual(IMAGE);
		expect(config.padding).toBe(0.1);
		expect(config.fog.enabled).toBe(false);
	});

	test("an invalid draft yields null for the live preview instead of throwing", () => {
		const draft = draftWith({ grid: { ...defaultGridDraft(null), size: Number.NaN } });
		expect(tryBuildMapConfig(draft)).toBeNull();
		expect(() => buildMapConfig(draft)).toThrow();
	});

	test("the create request matches the shared schema", () => {
		const request = buildCreateSceneRequest(draftWith({ name: "  地下城  " }), {
			sortOrder: 7,
			fallbackName: "未命名地图",
		});
		expect(request).toMatchObject({ name: "地下城", sortOrder: 7, kind: "map" });
		expect(CreateSceneRequest.safeParse(request).success).toBe(true);
		const unnamed = buildCreateSceneRequest(draftWith(), {
			sortOrder: 0,
			fallbackName: "未命名地图",
		});
		expect(unnamed.name).toBe("未命名地图");
	});

	test("sort order goes after the existing scenes", () => {
		expect(nextSortOrder([])).toBe(0);
		expect(nextSortOrder([{ sortOrder: 3 }, { sortOrder: 9 }, { sortOrder: 1 }])).toBe(10);
	});
});

describe("reading the background size", () => {
	test("server metadata wins and carries the media kind", () => {
		expect(
			backgroundFromMeta("a1", { kind: "image", width: 4000, height: 3000 }, {
				kind: "video",
				size: { width: 1, height: 1 },
			}),
		).toEqual({ assetId: "a1", kind: "image", width: 4000, height: 3000 });
		expect(
			backgroundFromMeta("a2", { kind: "video", width: 1920, height: 1080 }),
		).toEqual({ assetId: "a2", kind: "video", width: 1920, height: 1080 });
	});

	test("images fall back to the size decoded in the browser", () => {
		expect(backgroundFromMeta("a3", {}, { kind: "image", size: { width: 800, height: 600 } })).toEqual(
			{ assetId: "a3", kind: "image", width: 800, height: 600 },
		);
		expect(
			backgroundFromMeta("a4", { kind: "image" }, { size: { width: 800, height: 600 } }),
		).toEqual({ assetId: "a4", kind: "image", width: 800, height: 600 });
		expect(backgroundFromMeta("a5", null, { kind: "image", size: { width: 10, height: 20 } })).toEqual(
			{ assetId: "a5", kind: "image", width: 10, height: 20 },
		);
	});

	test("unknown size, unknown kind or non-visual media give null", () => {
		expect(backgroundFromMeta("a6", null)).toBeNull();
		expect(backgroundFromMeta("a7", { kind: "video" })).toBeNull();
		expect(backgroundFromMeta("a8", { width: 10, height: 10 })).toBeNull();
		expect(backgroundFromMeta("a9", { kind: "audio", width: 10, height: 10 })).toBeNull();
		expect(backgroundFromMeta("b1", { kind: "other" }, { kind: "image", size: { width: 1, height: 1 } })).toBeNull();
	});

	test("only images without server dimensions need the browser decode", () => {
		expect(needsBrowserDecode({ width: 10, height: 10 }, "image")).toBe(false);
		expect(needsBrowserDecode({}, "image")).toBe(true);
		expect(needsBrowserDecode(null, null)).toBe(true);
		expect(needsBrowserDecode({}, "video")).toBe(false);
	});
});

describe("reusing assets already in the module", () => {
	const stage = (id: string, name: string, bgAssetId: string | null) =>
		({ id, name, kind: "stage", bgAssetId, map: null }) as Pick<
			SceneDto,
			"id" | "name" | "kind" | "bgAssetId" | "map"
		>;
	const map = (id: string, name: string, kind: "image" | "video", assetId: string) =>
		({
			id,
			name,
			kind: "map",
			bgAssetId: kind === "image" ? assetId : null,
			map: defaultMapConfig({
				background: { assetId, kind, width: 640, height: 480 },
			}),
		}) as Pick<SceneDto, "id" | "name" | "kind" | "bgAssetId" | "map">;

	test("lists map backgrounds first with their known size, then stage images", () => {
		const list = collectBackgroundCandidates([
			stage("s1", "酒馆", "stage-img"),
			map("m1", "洞穴", "image", "cave-img"),
			map("m2", "动态地图", "video", "rain-video"),
			stage("s2", "空场景", null),
		]);
		expect(list.map((item) => item.assetId)).toEqual([
			"cave-img",
			"rain-video",
			"stage-img",
		]);
		expect(list[0]).toEqual({
			assetId: "cave-img",
			sceneName: "洞穴",
			kind: "image",
			size: { width: 640, height: 480 },
		});
		expect(list[1]?.kind).toBe("video");
		expect(list[2]).toEqual({
			assetId: "stage-img",
			sceneName: "酒馆",
			kind: "image",
			size: null,
		});
	});

	test("each asset is listed once even when several scenes share it", () => {
		const list = collectBackgroundCandidates([
			stage("s1", "酒馆", "shared"),
			map("m1", "同图地图", "image", "shared"),
			stage("s2", "又一处", "shared"),
		]);
		expect(list).toHaveLength(1);
		// 地图底图带着已知尺寸，优先于只有 id 的舞台背景
		expect(list[0]?.sceneName).toBe("同图地图");
		expect(list[0]?.size).toEqual({ width: 640, height: 480 });
	});

	test("an empty module has nothing to reuse", () => {
		expect(collectBackgroundCandidates([])).toEqual([]);
	});
});
