import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { compile } from "tailwindcss";

const css = readFileSync(
	join(import.meta.dir, "../src/styles/theme.css"),
	"utf8",
);

type Decls = Map<string, string>;

function parseDecls(body: string): Decls {
	const decls: Decls = new Map();
	const re = /^\s*(--[a-z0-9-]+):([\s\S]*?);\s*$/gm;
	let match: RegExpExecArray | null = re.exec(body);
	while (match) {
		decls.set(match[1] ?? "", (match[2] ?? "").replace(/\s+/g, " ").trim());
		match = re.exec(body);
	}
	return decls;
}

function ruleBody(opener: string, source = css): string {
	const start = source.indexOf(opener);
	if (start < 0) {
		throw new Error(`rule not found: ${opener}`);
	}
	const open = source.indexOf("{", start);
	let depth = 0;
	for (let i = open; i < source.length; i++) {
		if (source[i] === "{") depth++;
		if (source[i] === "}" && --depth === 0) {
			return source.slice(open + 1, i);
		}
	}
	throw new Error(`unterminated rule: ${opener}`);
}

const base = parseDecls(ruleBody("@theme {"));
const light = parseDecls(ruleBody(':root[data-scheme="light"] {'));
const island = parseDecls(ruleBody('[data-scheme-island="dark"] {'));

const isFixed = (name: string) => name.includes("-fixed");
const dependsOnRoles = (value: string) => value.includes("var(--color-md-");

function luminance(color: string) {
	const channel = (start: number) => {
		const value = Number.parseInt(color.slice(start, start + 2), 16) / 255;
		return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
	};
	return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

function contrastRatio(first: string, second: string) {
	const a = luminance(first);
	const b = luminance(second);
	return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

describe("shared brand palette", () => {
	test("each scheme provides eight distinct seat colors independent of actions", () => {
		for (const scheme of [base, light]) {
			const seats = [...scheme].filter(([key]) =>
				key.startsWith("--color-seat-"),
			);
			expect(seats).toHaveLength(8);
			expect(new Set(seats.map(([, color]) => color)).size).toBe(8);
		}
		expect(light.get("--color-seat-apricot")).not.toBe(
			light.get("--color-md-primary"),
		);
	});

	test("metric utilities resolve the tint on each card", async () => {
		const utilities = [
			"bg-metric-surface",
			"text-metric-icon",
			"text-metric-value",
		];
		const compiler = await compile(`${css}\n@tailwind utilities;`);
		const output = compiler.build(utilities);
		for (const utility of utilities) {
			const rule = ruleBody(`.${utility} {`, output);
			expect(rule).toMatch(/color-mix\(\s*in srgb,\s*var\(--metric-tint\)/);
		}
	});

	test("actions and fields use global UI roles", () => {
		expect(base.get("--color-accent")).toBe("var(--color-md-primary)");
		expect(base.get("--color-segment")).toBe(
			"var(--color-md-secondary-container)",
		);
		expect(base.get("--color-segment-foreground")).toBe(
			"var(--color-md-on-secondary-container)",
		);
		expect(base.get("--color-field")).toBe(
			"var(--color-md-surface-container-high)",
		);
		expect(base.get("--color-field-placeholder")).toBe(
			"var(--color-md-outline)",
		);
	});

	for (const [name, scheme] of [
		["dark", base],
		["light", light],
	] as const) {
		test(`${name} stage controls stay readable over the opposite backdrop`, () => {
			expect(base.get("--color-stage-glass")).toContain(
				"var(--color-md-surface-container-low) var(--stage-glass-opacity)",
			);
			const opacity = Number.parseFloat(scheme.get("--stage-glass-opacity") ?? "") / 100;
			const surface = scheme.get("--color-md-surface-container-low") ?? "";
			const backdrop = name === "light" ? 0 : 255;
			const mixed = surface.replace(/[a-f\d]{2}/gi, (hex) =>
				Math.round(Number.parseInt(hex, 16) * opacity + backdrop * (1 - opacity))
					.toString(16)
					.padStart(2, "0"),
			);
			for (const role of ["on-surface-variant", "secondary", "tertiary"]) {
				const foreground = scheme.get(`--color-md-${role}`) ?? "";
				expect(contrastRatio(foreground, mixed), role).toBeGreaterThanOrEqual(4.5);
			}
		});

		test(`${name} text, placeholders and actions meet 4.5:1 contrast`, () => {
			const check = (text: string, background: string) => {
				const ratio = contrastRatio(
					scheme.get(`--color-md-${text}`) ?? "",
					scheme.get(`--color-md-${background}`) ?? "",
				);
				expect(ratio, `${text} on ${background}`).toBeGreaterThanOrEqual(4.5);
			};
			for (const role of ["primary", "secondary", "tertiary"]) {
				check(`on-${role}`, role);
				check(`on-${role}-container`, `${role}-container`);
				check(role, "surface");
			}
			check("inverse-on-surface", "inverse-surface");
			check("inverse-primary", "inverse-surface");
			for (const text of [
				"on-surface",
				"on-surface-variant",
				"outline",
				"primary",
				"secondary",
				"tertiary",
			]) {
				check(text, "surface-container-high");
			}
		});
	}
});

describe("light scheme tokens", () => {
	test("only override tokens defined in @theme and never fixed roles", () => {
		for (const name of light.keys()) {
			expect(base.has(name)).toBe(true);
			expect(isFixed(name)).toBe(false);
		}
	});

	test("cover every non-fixed MD3 role", () => {
		const roles = [...base.keys()].filter(
			(name) => name.startsWith("--color-md-") && !isFixed(name),
		);
		expect(roles.length).toBeGreaterThan(40);
		for (const name of roles) {
			expect(light.has(name)).toBe(true);
		}
	});

	test("do not redefine role-derived aliases (they follow roles via var())", () => {
		for (const name of light.keys()) {
			if (
				name.startsWith("--color-md-") ||
				name.startsWith("--color-dossier-")
			) {
				continue;
			}
			expect(dependsOnRoles(base.get(name) ?? "")).toBe(false);
		}
	});
});

describe("dark island tokens", () => {
	test("restore @theme dark value for every role and role-derived alias", () => {
		for (const [name, value] of base) {
			if (!name.startsWith("--color-")) continue;
			const isRole = name.startsWith("--color-md-") && !isFixed(name);
			if (isRole || dependsOnRoles(value)) {
				expect({ name, value: island.get(name) }).toEqual({ name, value });
			}
		}
	});

	test("restore dark value for everything the light scheme overrides", () => {
		for (const name of light.keys()) {
			expect({ name, value: island.get(name) }).toEqual({
				name,
				value: base.get(name),
			});
		}
	});

	test("declare nothing that @theme does not define", () => {
		for (const name of island.keys()) {
			expect(base.has(name)).toBe(true);
		}
	});
});
