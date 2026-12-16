import { describe, expect, test } from "bun:test";
import {
	FALLBACK_COLOR,
	MAP_COLOR_VARS,
	MapColorResolver,
	type ResolvedColor,
	parseCssColor,
} from "../src/features/map/engine/colors";

describe("parseCssColor", () => {
	test("hex in all lengths", () => {
		expect(parseCssColor("#ff8000")).toEqual({ color: 0xff8000, alpha: 1 });
		expect(parseCssColor("#f80")).toEqual({ color: 0xff8800, alpha: 1 });
		expect(parseCssColor("#ff800080")?.alpha).toBeCloseTo(128 / 255, 5);
		expect(parseCssColor("#f808")?.color).toBe(0xff8800);
	});

	test("rgb and rgba, comma and space syntax", () => {
		expect(parseCssColor("rgb(18, 20, 14)")).toEqual({ color: 0x12140e, alpha: 1 });
		expect(parseCssColor("rgb(18 20 14 / 50%)")).toEqual({ color: 0x12140e, alpha: 0.5 });
		expect(parseCssColor("rgba(0, 0, 0, 0.25)")).toEqual({ color: 0, alpha: 0.25 });
		expect(parseCssColor("rgb(100% 0% 0%)")).toEqual({ color: 0xff0000, alpha: 1 });
	});

	test("color(srgb ...) as returned by getComputedStyle for color-mix", () => {
		expect(parseCssColor("color(srgb 1 0.5 0)")).toEqual({
			color: 0xff8000,
			alpha: 1,
		});
		expect(parseCssColor("color(srgb 0 0 1 / 0.8)")).toEqual({
			color: 0x0000ff,
			alpha: 0.8,
		});
		expect(parseCssColor("color(display-p3 1 0 0)")).toBeNull();
	});

	test("hsl, as sent by the server for peer colours", () => {
		const red = parseCssColor("hsl(0 100% 50%)");
		expect(red).toEqual({ color: 0xff0000, alpha: 1 });
		const green = parseCssColor("hsl(120, 100%, 50%)");
		expect(green).toEqual({ color: 0x00ff00, alpha: 1 });
		const peer = parseCssColor("hsl(210 75% 62%)");
		expect(peer).not.toBeNull();
		expect(peer?.alpha).toBe(1);
	});

	test("transparent, whitespace, case", () => {
		expect(parseCssColor("transparent")).toEqual({ color: 0, alpha: 0 });
		expect(parseCssColor("  RGB(1, 2, 3)  ")).toEqual({ color: 0x010203, alpha: 1 });
	});

	test("rejects what it cannot read (caller falls back to canvas)", () => {
		expect(parseCssColor("")).toBeNull();
		expect(parseCssColor("oklch(0.7 0.1 120)")).toBeNull();
		expect(parseCssColor("not-a-colour")).toBeNull();
		expect(parseCssColor("#12")).toBeNull();
		expect(parseCssColor("rgb(1, 2)")).toBeNull();
	});
});

describe("MapColorResolver (scheme changes)", () => {
	test("the color probe disables transitions even when global reduced motion styles set a duration", () => {
		const host = document.createElement("div");
		document.body.appendChild(host);
		const resolver = new MapColorResolver(host);
		try {
			resolver.get("plate");
			expect(host.querySelector("span")?.style.transition).toBe("none");
		} finally {
			resolver.dispose();
			host.remove();
		}
	});

	function resolverWith(values: Record<string, ResolvedColor>) {
		const host = document.createElement("div");
		document.body.appendChild(host);
		const resolver = new MapColorResolver(host);
		// happy-dom 不解析自定义属性，换成可控的读取来验证缓存与通知逻辑
		(
			resolver as unknown as {
				read: (css: string, variable: string | null) => ResolvedColor | null;
			}
		).read = (_css, variable) => (variable ? (values[variable] ?? null) : null);
		return { resolver, values, dispose: () => resolver.dispose() };
	}

	test("maps semantic names to the CSS variables declared in theme.css", () => {
		const selection = MAP_COLOR_VARS.selection;
		const { resolver, dispose } = resolverWith({
			[selection]: { color: 0xb4d087, alpha: 1 },
		});
		expect(resolver.get("selection")).toEqual({ color: 0xb4d087, alpha: 1 });
		// 没定义的变量退回中性灰，不会画出黑块
		expect(resolver.get("target")).toEqual(FALLBACK_COLOR);
		dispose();
	});

	test("results are cached until invalidated", () => {
		const { resolver, values, dispose } = resolverWith({
			"--color-map-selection": { color: 1, alpha: 1 },
		});
		expect(resolver.get("selection").color).toBe(1);
		values["--color-map-selection"] = { color: 2, alpha: 1 };
		expect(resolver.get("selection").color).toBe(1);
		dispose();
	});

	test("a light/dark switch re-resolves and notifies only when a colour changed", () => {
		const { resolver, values, dispose } = resolverWith({
			"--color-map-selection": { color: 0xb4d087, alpha: 1 },
			"--color-map-target": { color: 0xffb4a6, alpha: 1 },
		});
		resolver.get("selection");
		resolver.get("target");
		let notified = 0;
		const off = resolver.onChange(() => {
			notified += 1;
		});
		// 无关的属性变化：取值没变，不通知
		resolver.invalidate();
		expect(notified).toBe(0);
		// 切到浅色：角色色值变了，通知一次并拿到新值
		values["--color-map-selection"] = { color: 0x4e6629, alpha: 1 };
		resolver.invalidate();
		expect(notified).toBe(1);
		expect(resolver.get("selection").color).toBe(0x4e6629);
		off();
		values["--color-map-target"] = { color: 0xba1c06, alpha: 1 };
		resolver.invalidate();
		expect(notified).toBe(1);
		dispose();
	});

	test("peer colours sent by the server resolve through the pure parser", () => {
		const { resolver, dispose } = resolverWith({});
		expect(resolver.resolveValue("hsl(0 100% 50%)").color).toBe(0xff0000);
		dispose();
	});
});
