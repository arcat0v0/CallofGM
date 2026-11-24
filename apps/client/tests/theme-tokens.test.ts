import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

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

function ruleBody(opener: string): string {
	const start = css.indexOf(opener);
	if (start < 0) {
		throw new Error(`rule not found: ${opener}`);
	}
	const open = css.indexOf("{", start);
	let depth = 0;
	for (let i = open; i < css.length; i++) {
		if (css[i] === "{") depth++;
		if (css[i] === "}" && --depth === 0) {
			return css.slice(open + 1, i);
		}
	}
	throw new Error(`unterminated rule: ${opener}`);
}

const base = parseDecls(ruleBody("@theme {"));
const light = parseDecls(ruleBody(':root[data-scheme="light"] {'));
const island = parseDecls(ruleBody('[data-scheme-island="dark"] {'));

const isFixed = (name: string) => name.includes("-fixed");
const dependsOnRoles = (value: string) => value.includes("var(--color-md-");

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
			if (name.startsWith("--color-md-") || name.startsWith("--color-dossier-")) {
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
