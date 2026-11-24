import { describe, expect, test } from "bun:test";
import {
	ThemeManifest,
	ThemeSummaryDto,
	themeColorSchemes,
	themeSchemeTokens,
} from "../src/themes";

const base = {
	formatVersion: 1,
	id: "arcat.sample",
	name: "Sample",
	version: "1.0.0",
	apiVersion: 1,
	entry: "bundle.js",
	bundleHash: `sha256:${"a".repeat(64)}`,
};

describe("ThemeManifest tokens", () => {
	test("keeps accepting legacy flat tokens", () => {
		const manifest = ThemeManifest.parse({
			...base,
			tokens: { "md-primary": "#123456", accent: "var(--color-md-secondary)" },
		});
		expect(manifest.tokens).toEqual({
			"md-primary": "#123456",
			accent: "var(--color-md-secondary)",
		});
		expect(themeColorSchemes(manifest)).toEqual(["dark"]);
		expect(themeSchemeTokens(manifest, "dark")).toEqual(manifest.tokens);
		expect(themeSchemeTokens(manifest, "light")).toBeUndefined();
	});

	test("flat tokens apply to the declared colorScheme", () => {
		const manifest = ThemeManifest.parse({
			...base,
			colorScheme: "light",
			tokens: { "md-primary": "#123456" },
		});
		expect(themeColorSchemes(manifest)).toEqual(["light"]);
		expect(themeSchemeTokens(manifest, "light")).toEqual({
			"md-primary": "#123456",
		});
		expect(themeSchemeTokens(manifest, "dark")).toBeUndefined();
	});

	test("parses { light, dark } tokens", () => {
		const manifest = ThemeManifest.parse({
			...base,
			tokens: {
				light: { "md-primary": "#111111" },
				dark: { "md-primary": "#eeeeee" },
			},
		});
		expect(themeColorSchemes(manifest)).toEqual(["light", "dark"]);
		expect(themeSchemeTokens(manifest, "light")).toEqual({
			"md-primary": "#111111",
		});
		expect(themeSchemeTokens(manifest, "dark")).toEqual({
			"md-primary": "#eeeeee",
		});
	});

	test("a single declared scheme means a single supported scheme", () => {
		const manifest = ThemeManifest.parse({
			...base,
			colorScheme: "dark",
			tokens: { light: { "md-primary": "#111111" } },
		});
		expect(themeColorSchemes(manifest)).toEqual(["light"]);
		expect(themeSchemeTokens(manifest, "dark")).toBeUndefined();
	});

	test("empty records still declare support", () => {
		const manifest = ThemeManifest.parse({
			...base,
			tokens: { light: {}, dark: {} },
		});
		expect(themeColorSchemes(manifest)).toEqual(["light", "dark"]);
	});

	test("themes without tokens or colorScheme are treated as dark-only", () => {
		expect(themeColorSchemes(ThemeManifest.parse(base))).toEqual(["dark"]);
		expect(
			themeColorSchemes(ThemeManifest.parse({ ...base, colorScheme: "light" })),
		).toEqual(["light"]);
	});

	test("rejects malformed token shapes and unsafe values", () => {
		expect(
			ThemeManifest.safeParse({ ...base, tokens: { light: "#fff", extra: {} } })
				.success,
		).toBe(false);
		expect(
			ThemeManifest.safeParse({
				...base,
				tokens: { light: { "md-primary": "#111111" }, sepia: {} },
			}).success,
		).toBe(false);
		expect(
			ThemeManifest.safeParse({
				...base,
				tokens: { "md-primary": "red;}body{display:none" },
			}).success,
		).toBe(false);
		expect(
			ThemeManifest.safeParse({
				...base,
				tokens: { dark: { "Bad_Key": "#111111" } },
			}).success,
		).toBe(false);
		expect(
			ThemeManifest.safeParse({
				...base,
				tokens: { light: { "md-primary": "red/* x */" } },
			}).success,
		).toBe(false);
	});

	test("summary exposes supported color schemes", () => {
		const summary = {
			id: "arcat.sample",
			name: "Sample",
			version: "1.0.0",
			apiVersion: 1,
			description: null,
			author: null,
			repository: null,
			colorScheme: null,
			colorSchemes: ["dark"],
			slots: null,
			previewUrl: null,
			digest: "d",
			installedAt: 1,
			usedByModules: 0,
			usedByGmUi: false,
		};
		expect(ThemeSummaryDto.parse(summary).colorSchemes).toEqual(["dark"]);
		expect(
			ThemeSummaryDto.safeParse({ ...summary, colorSchemes: ["sepia"] })
				.success,
		).toBe(false);
	});
});
