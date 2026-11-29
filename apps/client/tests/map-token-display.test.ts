import { describe, expect, test } from "bun:test";
import { coc7e, TokenDisplayMode } from "@cogm/shared";
import {
	barRatio,
	canViewDisplayMode,
	DISPOSITION_COLOR,
	formatElevation,
	nameplateText,
	TONE_COLOR,
} from "../src/features/map/tokens/token-display";
import {
	resolveTokenBars,
	resolveTokenStatuses,
} from "../src/features/map/tokens/token-resources";
import { getRuleComponent } from "../src/rules/registry";

const MODES = TokenDisplayMode.options;

function visibleFor(owner: boolean, hovered: boolean, selected: boolean) {
	return MODES.filter((mode) =>
		canViewDisplayMode(mode, { isOwner: owner, hovered, selected }),
	);
}

describe("nameplate / bar visibility modes", () => {
	test("idle: only always for everyone, owner additionally for owners", () => {
		expect(visibleFor(false, false, false)).toEqual(["always"]);
		expect(visibleFor(true, false, false)).toEqual(["owner", "always"]);
	});

	test("hovering reveals hover for all and owner-hover for owners only", () => {
		expect(visibleFor(false, true, false)).toEqual(["hover", "always"]);
		expect(visibleFor(true, true, false)).toEqual([
			"owner-hover",
			"hover",
			"owner",
			"always",
		]);
	});

	test("selecting counts as controlling and as hovering (touch has no hover)", () => {
		expect(visibleFor(false, false, true)).toEqual(["control", "hover", "always"]);
		expect(visibleFor(true, false, true)).toEqual([
			"control",
			"owner-hover",
			"hover",
			"owner",
			"always",
		]);
	});

	test("none is never visible", () => {
		for (const owner of [true, false]) {
			for (const hovered of [true, false]) {
				for (const selected of [true, false]) {
					expect(
						canViewDisplayMode("none", { isOwner: owner, hovered, selected }),
					).toBe(false);
				}
			}
		}
	});
});

describe("display helpers", () => {
	test("elevation label", () => {
		expect(formatElevation(0, "ft")).toBeNull();
		expect(formatElevation(10, "ft")).toBe("+10 ft");
		expect(formatElevation(-5, "")).toBe("-5");
		expect(formatElevation(2.5, "m")).toBe("+2.5 m");
	});

	test("nameplate text trims and hides empty names", () => {
		expect(nameplateText("  Ada ")).toBe("Ada");
		expect(nameplateText("   ")).toBeNull();
	});

	test("bar ratio is clamped and tolerates a zero max", () => {
		expect(barRatio(5, 10)).toBe(0.5);
		expect(barRatio(15, 10)).toBe(1);
		expect(barRatio(-1, 10)).toBe(0);
		expect(barRatio(1, 0)).toBe(0);
	});

	test("every disposition and tone maps to a colour name", () => {
		expect(Object.keys(DISPOSITION_COLOR).sort()).toEqual([
			"friendly",
			"hostile",
			"neutral",
			"secret",
		]);
		expect(Object.keys(TONE_COLOR).sort()).toEqual([
			"accent",
			"danger",
			"info",
			"success",
			"tertiary",
			"warning",
		]);
	});
});

const cocState = coc7e.CharacterSessionState.parse({
	sessionId: "s",
	characterId: "c",
	hp: 7,
	maxHp: 14,
	mp: 10,
	maxMp: 12,
	san: 40,
	maxSan: 80,
	statuses: ["major_wound", "dying"],
	tags: [],
	growthMarks: [],
});

describe("resolving token resources through rule hooks", () => {
	const coc = getRuleComponent("coc7e");

	test("bars follow the token's selected keys and skip unreadable ones", () => {
		const resolved = resolveTokenBars(coc, cocState, ["hp", "san", "luck"]);
		expect(resolved.map((bar) => bar.key)).toEqual(["hp", "san"]);
		expect(resolved[0]).toMatchObject({ current: 7, max: 14, ratio: 0.5, tone: "danger" });
	});

	test("no rule, no state or no hook means no bars", () => {
		expect(resolveTokenBars(null, cocState, ["hp"])).toEqual([]);
		expect(resolveTokenBars(coc, null, ["hp"])).toEqual([]);
		expect(resolveTokenBars({}, cocState, ["hp"])).toEqual([]);
	});

	test("statuses merge manual markers with state, deduplicated, ignoring unknown ids", () => {
		const resolved = resolveTokenStatuses(coc, cocState, ["dead", "dying", "bogus"]);
		expect(resolved.map((status) => [status.id, status.source])).toEqual([
			["dead", "manual"],
			["dying", "manual"],
			["major_wound", "state"],
		]);
	});

	test("manual markers still show when the state is hidden", () => {
		const resolved = resolveTokenStatuses(coc, null, ["unconscious"]);
		expect(resolved.map((status) => status.id)).toEqual(["unconscious"]);
		expect(resolveTokenStatuses(null, cocState, ["dead"])).toEqual([]);
	});
});

test("Daggerheart temporary tags are projected as icons without becoming manual status options", () => {
	const rule = getRuleComponent("daggerheart") ?? null;
	const projected = { conditions: ["vulnerable"], temporaryTags: ["被水浸湿", "被水浸湿"] };
	expect(resolveTokenStatuses(rule, projected, ["hidden", "tag:伪造"])).toMatchObject([
		{ id: "hidden", source: "manual" },
		{ id: "vulnerable", source: "state" },
		{ id: "tag:被水浸湿", label: "被水浸湿", source: "state" },
	]);
	expect(resolveTokenStatuses(rule, undefined, ["tag:被水浸湿"])).toEqual([]);
});
