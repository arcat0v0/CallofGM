import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
	type ColorSchemeInputs,
	resolveColorScheme,
} from "../src/lib/color-scheme";
import {
	hydrateColorSchemePreference,
	resetColorSchemeSync,
	saveColorSchemePreference,
} from "../src/lib/color-scheme-sync";
import { COLOR_SCHEME_KEY } from "../src/lib/storage";
import {
	startColorScheme,
	useColorSchemeStore,
} from "../src/stores/color-scheme-store";
import { useIdentityStore } from "../src/stores/identity-store";

const html = readFileSync(join(import.meta.dir, "../index.html"), "utf8");
const themeCss = readFileSync(
	join(import.meta.dir, "../src/styles/theme.css"),
	"utf8",
);

type MediaListener = (event: { matches: boolean }) => void;
let systemDark = false;
let mediaListeners = new Set<MediaListener>();
const originalMatchMedia = window.matchMedia;

function stubMatchMedia(): void {
	window.matchMedia = ((query: string) => ({
		get matches() {
			return query.includes("dark") ? systemDark : false;
		},
		media: query,
		addEventListener: (_: string, listener: MediaListener) =>
			mediaListeners.add(listener),
		removeEventListener: (_: string, listener: MediaListener) =>
			mediaListeners.delete(listener),
	})) as unknown as typeof window.matchMedia;
}

function setSystemDark(value: boolean): void {
	systemDark = value;
	for (const listener of mediaListeners) {
		listener({ matches: value });
	}
}

function resetDocument(): void {
	const root = document.documentElement;
	root.removeAttribute("data-scheme");
	root.removeAttribute("data-cogm-theme-color");
	root.style.colorScheme = "";
	document.querySelector('meta[name="theme-color"]')?.remove();
	localStorage.clear();
}

beforeEach(() => {
	systemDark = false;
	mediaListeners = new Set();
	stubMatchMedia();
	resetDocument();
	resetColorSchemeSync();
	useIdentityStore.setState({ account: null });
});

afterEach(() => {
	window.matchMedia = originalMatchMedia;
	resetDocument();
});

describe("resolveColorScheme priority", () => {
	const cases: Array<[Partial<ColorSchemeInputs>, "light" | "dark"]> = [
		[{ preference: "light", systemScheme: "dark" }, "light"],
		[{ preference: "dark", systemScheme: "light" }, "dark"],
		[{ preference: "system", systemScheme: "dark" }, "dark"],
		[{ preference: "system", systemScheme: "light" }, "light"],
		[{ preference: "light", systemScheme: "light", themeLock: "dark" }, "dark"],
		[{ preference: "dark", systemScheme: "dark", themeLock: "light" }, "light"],
		[{ preference: "system", systemScheme: "light", themeLock: "dark" }, "dark"],
	];
	for (const [inputs, expected] of cases) {
		test(`${JSON.stringify(inputs)} -> ${expected}`, () => {
			expect(
				resolveColorScheme({
					preference: "system",
					systemScheme: "dark",
					themeLock: null,
					...inputs,
				}),
			).toBe(expected);
		});
	}
});

describe("first-frame boot script", () => {
	const script = /<script id="cogm-scheme-boot">([\s\S]*?)<\/script>/.exec(
		html,
	)?.[1];

	function boot(): void {
		document.head.insertAdjacentHTML(
			"beforeend",
			'<meta name="theme-color" content="#12140e" />',
		);
		new Function(script ?? "")();
	}

	test("exists in index.html", () => {
		expect(script).toBeTruthy();
	});

	const matrix: Array<[string | null, boolean]> = [
		[null, false],
		[null, true],
		["system", false],
		["system", true],
		["light", true],
		["dark", false],
		["garbage", true],
	];
	for (const [cached, dark] of matrix) {
		test(`agrees with resolveColorScheme (cache=${cached}, system dark=${dark})`, () => {
			systemDark = dark;
			if (cached !== null) {
				localStorage.setItem(COLOR_SCHEME_KEY, cached);
			}
			boot();
			const preference =
				cached === "light" || cached === "dark" ? cached : "system";
			const expected = resolveColorScheme({
				preference,
				systemScheme: dark ? "dark" : "light",
				themeLock: null,
			});
			const root = document.documentElement;
			expect(root.getAttribute("data-scheme")).toBe(expected);
			expect(root.style.colorScheme).toBe(expected);
		});
	}

	test("theme-color literals match the surface tokens in theme.css", () => {
		const darkSurface = /--color-md-surface:\s*(#[0-9a-f]{6});/i.exec(themeCss);
		const lightBlock = /:root\[data-scheme="light"\]\s*\{[\s\S]*?\n\}/.exec(
			themeCss,
		)?.[0];
		const lightSurface = /--color-md-surface:\s*(#[0-9a-f]{6});/i.exec(
			lightBlock ?? "",
		);
		expect(darkSurface?.[1]).toBeTruthy();
		expect(lightSurface?.[1]).toBeTruthy();
		expect(html).toContain(`content="${darkSurface?.[1]}"`);
		expect(script).toContain(`"${darkSurface?.[1]}"`);
		expect(script).toContain(`"${lightSurface?.[1]}"`);
	});
});

describe("color scheme store", () => {
	test("writes data-scheme, color-scheme and theme-color for the resolved scheme", () => {
		localStorage.setItem(COLOR_SCHEME_KEY, "light");
		const stop = startColorScheme();
		const root = document.documentElement;
		expect(root.getAttribute("data-scheme")).toBe("light");
		expect(root.style.colorScheme).toBe("light");
		stop();
	});

	test("setPreference updates DOM and caches the choice", () => {
		const stop = startColorScheme();
		expect(document.documentElement.getAttribute("data-scheme")).toBe("light");
		useColorSchemeStore.getState().setPreference("dark");
		expect(document.documentElement.getAttribute("data-scheme")).toBe("dark");
		expect(localStorage.getItem(COLOR_SCHEME_KEY)).toBe("dark");
		stop();
	});

	test("system preference follows prefers-color-scheme changes", () => {
		systemDark = true;
		const stop = startColorScheme();
		expect(useColorSchemeStore.getState().preference).toBe("system");
		expect(document.documentElement.getAttribute("data-scheme")).toBe("dark");
		setSystemDark(false);
		expect(document.documentElement.getAttribute("data-scheme")).toBe("light");
		stop();
		setSystemDark(true);
		expect(document.documentElement.getAttribute("data-scheme")).toBe("light");
	});

	test("an explicit preference ignores system changes", () => {
		localStorage.setItem(COLOR_SCHEME_KEY, "dark");
		const stop = startColorScheme();
		setSystemDark(false);
		expect(document.documentElement.getAttribute("data-scheme")).toBe("dark");
		stop();
	});

	test("theme lock overrides the preference and releasing it restores it", () => {
		localStorage.setItem(COLOR_SCHEME_KEY, "light");
		const stop = startColorScheme();
		const store = useColorSchemeStore.getState();
		store.setThemeLock("dark");
		expect(useColorSchemeStore.getState().resolved).toBe("dark");
		expect(document.documentElement.getAttribute("data-scheme")).toBe("dark");
		expect(useColorSchemeStore.getState().preference).toBe("light");
		store.setThemeLock(null);
		expect(document.documentElement.getAttribute("data-scheme")).toBe("light");
		stop();
	});

	test("does not touch a theme-color set by a theme plugin", () => {
		document.head.insertAdjacentHTML(
			"beforeend",
			'<meta name="theme-color" content="#123456" />',
		);
		document.documentElement.setAttribute("data-cogm-theme-color", "test");
		const stop = startColorScheme();
		useColorSchemeStore.getState().setPreference("dark");
		expect(
			document
				.querySelector('meta[name="theme-color"]')
				?.getAttribute("content"),
		).toBe("#123456");
		stop();
	});
});

describe("server preference sync", () => {
	const calls: Array<{ url: string; method: string; body?: string }> = [];
	let remote: "light" | "dark" | "system" = "dark";
	const originalFetch = globalThis.fetch;

	beforeEach(() => {
		calls.length = 0;
		remote = "dark";
		globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
			calls.push({
				url: String(input),
				method: init?.method ?? "GET",
				body: init?.body as string | undefined,
			});
			if (init?.method === "PUT") {
				remote = JSON.parse(String(init.body)).colorScheme;
			}
			return new Response(JSON.stringify({ colorScheme: remote }), {
				status: 200,
				headers: { "Content-Type": "application/json" },
			});
		}) as unknown as typeof fetch;
		useColorSchemeStore.getState().setPreference("system");
	});

	afterEach(() => {
		globalThis.fetch = originalFetch;
	});

	test("hydrate takes the server value, caches it, and fetches once per account", async () => {
		await hydrateColorSchemePreference("user-1");
		await hydrateColorSchemePreference("user-1");
		expect(calls.filter((call) => call.method === "GET")).toHaveLength(1);
		expect(useColorSchemeStore.getState().preference).toBe("dark");
		expect(localStorage.getItem(COLOR_SCHEME_KEY)).toBe("dark");
		await hydrateColorSchemePreference("user-2");
		expect(calls.filter((call) => call.method === "GET")).toHaveLength(2);
	});

	test("save is local-only for anonymous visitors", async () => {
		await saveColorSchemePreference("light");
		expect(useColorSchemeStore.getState().preference).toBe("light");
		expect(localStorage.getItem(COLOR_SCHEME_KEY)).toBe("light");
		expect(calls).toHaveLength(0);
	});

	test("save writes through to the server for signed-in accounts", async () => {
		useIdentityStore.setState({
			account: { userId: "user-1", username: "kp", role: "gm" },
		});
		await saveColorSchemePreference("light");
		expect(calls).toHaveLength(1);
		expect(calls[0]?.method).toBe("PUT");
		expect(calls[0]?.url).toBe("/api/v1/me/preferences");
		expect(JSON.parse(calls[0]?.body ?? "{}")).toEqual({ colorScheme: "light" });
		expect(useColorSchemeStore.getState().preference).toBe("light");
	});
});
