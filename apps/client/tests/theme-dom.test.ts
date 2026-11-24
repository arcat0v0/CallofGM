import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { ThemeManifest } from "@cogm/shared";
import { COLOR_SCHEME_KEY } from "../src/lib/storage";
import {
	startColorScheme,
	useColorSchemeStore,
} from "../src/stores/color-scheme-store";
import {
	applyThemeDom,
	resetThemeDom,
	themeTokenCss,
} from "../src/themes/runtime/theme-dom";

const base: ThemeManifest = {
	formatVersion: 1,
	id: "test.theme",
	name: "Test",
	version: "1.0.0",
	apiVersion: 1,
	entry: "bundle.js",
	styles: [],
	defaultLocale: "zh-CN",
	locales: [],
	bundleHash: `sha256:${"0".repeat(64)}`,
};

const legacyLight: ThemeManifest = {
	...base,
	colorScheme: "light",
	themeColor: "#ffffff",
	icon: "assets/icon.svg",
	tokens: { "md-primary": "#123456" },
};

function tokenStyle(): string {
	return (
		document.querySelector("style[data-cogm-theme-tokens]")?.textContent ?? ""
	);
}

let stopScheme: () => void = () => undefined;

beforeEach(() => {
	localStorage.clear();
	stopScheme = startColorScheme();
});

afterEach(() => {
	resetThemeDom();
	stopScheme();
	document.documentElement.removeAttribute("data-scheme");
	document.documentElement.style.colorScheme = "";
	document.querySelector('meta[name="theme-color"]')?.remove();
	localStorage.clear();
});

describe("theme DOM application", () => {
	test("applies tokens, styles, theme color and icon for a legacy light theme", () => {
		applyThemeDom(legacyLight);
		const root = document.documentElement;
		expect(root.getAttribute("data-cogm-theme")).toBe("test.theme");
		expect(tokenStyle()).toBe(
			':root[data-cogm-theme][data-scheme="light"]{--color-md-primary:#123456}',
		);
		// token 不再写成 :root 内联样式（会压过明暗规则与孤岛）
		expect(root.style.getPropertyValue("--color-md-primary")).toBe("");
		expect(
			document
				.querySelector('meta[name="theme-color"]')
				?.getAttribute("content"),
		).toBe("#ffffff");
		expect(
			document.querySelector('link[rel="icon"]')?.getAttribute("href"),
		).toContain("assets/icon.svg");
	});

	test("removes all overrides on reset", () => {
		applyThemeDom(legacyLight);
		resetThemeDom();
		const root = document.documentElement;
		expect(root.hasAttribute("data-cogm-theme")).toBe(false);
		expect(root.hasAttribute("data-cogm-theme-color")).toBe(false);
		expect(document.querySelector("style[data-cogm-theme-tokens]")).toBeNull();
		expect(document.querySelector("link[data-cogm-theme-style]")).toBeNull();
		expect(useColorSchemeStore.getState().themeLock).toBeNull();
	});

	test("legacy flat tokens without colorScheme are dark-only and also reach dark islands", () => {
		applyThemeDom({ ...base, tokens: { "md-primary": "#abcdef" } });
		expect(tokenStyle()).toBe(
			':root[data-cogm-theme][data-scheme="dark"],:root[data-cogm-theme] [data-scheme-island="dark"]{--color-md-primary:#abcdef}',
		);
		expect(useColorSchemeStore.getState().themeLock).toBe("dark");
	});

	test("a dark-only theme locks the scheme even when the user prefers light", () => {
		localStorage.setItem(COLOR_SCHEME_KEY, "light");
		stopScheme();
		stopScheme = startColorScheme();
		expect(document.documentElement.getAttribute("data-scheme")).toBe("light");
		applyThemeDom({ ...base, tokens: { "md-primary": "#abcdef" } });
		expect(document.documentElement.getAttribute("data-scheme")).toBe("dark");
		expect(useColorSchemeStore.getState().preference).toBe("light");
		resetThemeDom();
		expect(document.documentElement.getAttribute("data-scheme")).toBe("light");
	});

	test("light/dark tokens support both schemes and leave the choice to the user", () => {
		applyThemeDom({
			...base,
			tokens: {
				light: { "md-primary": "#111111" },
				dark: { "md-primary": "#eeeeee", "md-surface": "#222222" },
			},
		});
		expect(tokenStyle()).toBe(
			[
				':root[data-cogm-theme][data-scheme="light"]{--color-md-primary:#111111}',
				':root[data-cogm-theme][data-scheme="dark"],:root[data-cogm-theme] [data-scheme-island="dark"]{--color-md-primary:#eeeeee;--color-md-surface:#222222}',
			].join("\n"),
		);
		expect(useColorSchemeStore.getState().themeLock).toBeNull();
	});

	test("declaring a single scheme in light/dark tokens locks to it", () => {
		applyThemeDom({ ...base, tokens: { light: { "md-primary": "#111111" } } });
		expect(tokenStyle()).not.toContain('data-scheme="dark"');
		expect(useColorSchemeStore.getState().themeLock).toBe("light");
		expect(document.documentElement.getAttribute("data-scheme")).toBe("light");
	});

	test("empty light/dark records declare support without overriding anything", () => {
		applyThemeDom({ ...base, tokens: { light: {}, dark: {} } });
		expect(tokenStyle()).toBe("");
		expect(useColorSchemeStore.getState().themeLock).toBeNull();
	});

	test("skips token values that could escape the declaration block", () => {
		const css = themeTokenCss({
			...base,
			tokens: {
				"md-primary": "#123456",
				"md-error": "red;}body{display:none",
				"md-surface": "red/*",
			},
		});
		expect(css).toContain("--color-md-primary:#123456");
		expect(css).not.toContain("display:none");
		expect(css).not.toContain("md-surface");
	});

	test("a theme with explicit themeColor keeps it across scheme changes and restores the token-derived color on reset", () => {
		applyThemeDom({ ...base, themeColor: "#654321", tokens: { light: {}, dark: {} } });
		useColorSchemeStore.getState().setPreference("light");
		expect(
			document
				.querySelector('meta[name="theme-color"]')
				?.getAttribute("content"),
		).toBe("#654321");
		resetThemeDom();
		expect(document.documentElement.hasAttribute("data-cogm-theme-color")).toBe(
			false,
		);
	});
});
