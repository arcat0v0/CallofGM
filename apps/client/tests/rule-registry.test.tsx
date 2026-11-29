import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { SheetFullEditor } from "../src/features/characters/sheet-full-editor";
import { getRuleComponent } from "../src/rules/registry";

afterEach(cleanup);

describe("rule component registry", () => {
	test("unknown or missing rules resolve to null instead of falling back", () => {
		expect(getRuleComponent("no-such-rule")).toBeNull();
		expect(getRuleComponent(undefined)).toBeNull();
		expect(getRuleComponent(null)).toBeNull();
		expect(getRuleComponent("")).toBeNull();
	});

	test("optional capabilities are declared only by the rules that own them", () => {
		const coc = getRuleComponent("coc7e");
		const dnd = getRuleComponent("dnd5r");
		expect(coc?.capabilities?.luck?.label()).toBe("幸运");
		expect(coc?.capabilities?.sanity).toBeDefined();
		expect(coc?.capabilities?.growth).toBeDefined();
		expect(dnd?.capabilities?.luck).toBeUndefined();
		expect(dnd?.capabilities?.sanity).toBeUndefined();
		expect(dnd?.capabilities?.growth).toBeUndefined();
	});

	test("registers Daggerheart with localized summary, state and token hooks", () => {
		const rule = getRuleComponent("daggerheart");
		if (!rule) throw new Error("Missing Daggerheart rule");
		expect(rule.shortName).toBe("匕首之心 · Daggerheart Compatible");
		const sheet = { ...Object(rule.createEmptySheet()), level: 5 };
		expect(rule.summaryMetrics(sheet)).toContainEqual({
			key: "tier",
			label: "阶段",
			value: "3",
		});
		const state = {
			hpMarked: 2,
			hpSlots: 5,
			stressMarked: 1,
			stressSlots: 6,
			hope: 3,
			maxHope: 6,
			conditions: ["restrained"],
		};
		expect(rule.tokenBars?.defaultKeys()).toEqual([
			"hpMarked",
			"stressMarked",
			"hope",
		]);
		expect(rule.tokenBars?.read(state, "hpMarked")).toEqual({
			current: 2,
			max: 5,
		});
		expect(rule.tokenBars?.read({ hope: 3 }, "hope")).toBeNull();
		expect(rule.statusEffects?.list().map(({ label }) => label)).toEqual([
			"隐藏",
			"束缚",
			"易伤",
		]);
		expect(rule.statusEffects?.activeIds(state)).toEqual(["restrained"]);
		expect(rule.stateSummary(state)).toContain("希望 3/6");
		expect(rule.measurementPolicy?.rangeProfiles?.map(({ id }) => id)).toEqual([
			"defined-ranges",
			"foundry-feet",
		]);
		const View = rule.turnTrackerControls;
		if (!View) throw new Error("Missing Daggerheart spotlight view");
		const result = render(
			<View
				view={null}
				isGm={false}
				characters={[]}
				ownCharacterIds={[]}
				ruleState={{ countdowns: [] }}
			/>,
		);
		expect(result.queryByText(/恐惧/)).toBeNull();
	});

	test("D&D 2014 exposes its own sheet, localized labels and token state", () => {
		const rule = getRuleComponent("dnd5e")!;
		expect(rule.shortName).toBe("D&D 5e（2014）");
		expect(getRuleComponent("dnd5r")?.shortName).toBe("D&D 5e（2024）");
		expect(rule.tokenBars?.read({ hp: 4, maxHp: 6 }, "hp")).toEqual({
			current: 4,
			max: 6,
		});
		expect(
			rule.statusEffects?.activeIds({ conditions: ["prone"], exhaustion: 2 }),
		).toEqual(["prone", "exhaustion"]);
		const view = render(
			<SheetFullEditor
				ruleId="dnd5e"
				sheet={rule.createEmptySheet()}
				onChange={() => undefined}
				showValidation={false}
				onValidityChange={() => undefined}
			/>,
		);
		expect(view.getByLabelText("种族")).toBeDefined();
		expect(view.getByLabelText("力量")).toBeDefined();
		expect(view.getByText("最终值 16")).toBeDefined();
	});

	test("rule events not owned by a rule render as nothing", () => {
		expect(
			getRuleComponent("dnd5r")?.formatRuleEvent({
				kind: "luck-recovered",
				payload: {},
			}),
		).toBeNull();
		expect(
			getRuleComponent("coc7e")?.formatRuleEvent({
				kind: "other",
				payload: {},
			}),
		).toBeNull();
	});

	test("Daggerheart exposes a player tools entry only for public Fear or countdowns", () => {
		const rule = getRuleComponent("daggerheart");
		const label = rule?.playerTurnTrackerLabel;
		expect(label?.(null)).toBe("恐惧 0/12");
		expect(
			label?.({ fear: { current: 8, visibility: "gm" }, countdowns: [] }),
		).toBeNull();
		expect(
			label?.({ fear: { current: 5, visibility: "public" }, countdowns: [] }),
		).toBe("恐惧 5/12");
		const clock = {
			id: "a",
			name: "Alarm",
			current: 2,
			max: 3,
			type: "standard",
			visibility: "public",
		};
		expect(label?.({ countdowns: [clock] })).toBe("倒计时");
		expect(
			label?.({ countdowns: [{ ...clock, visibility: "gm" }] }),
		).toBeNull();
	});

	test("screens show the unsupported-rule placeholder for unknown rules", () => {
		const view = render(
			<SheetFullEditor
				ruleId="no-such-rule"
				sheet={null}
				onChange={() => undefined}
				showValidation={false}
				onValidityChange={() => undefined}
			/>,
		);
		expect(view.getByRole("alert").textContent).toContain("不支持的规则");
		expect(view.getByRole("alert").textContent).toContain("no-such-rule");
	});

	test("Daggerheart announces the automatic handoff and shows only the player's PC tokens", () => {
		const rule = getRuleComponent("daggerheart");
		const Tracker = rule?.turnTrackerControls;
		if (!Tracker) throw new Error("Missing Daggerheart tracker");
		const characters = ["own", "other"].map((id) => ({
			characterId: id,
			name: id,
			kind: "pc" as const,
			ruleId: "daggerheart",
			state: null,
			currentExpressionKey: null,
			claim: null,
			portraits: [],
		}));
		const ruleState = {
			spotlight: { side: "gm", cause: "fear" },
			actionTokens: {
				enabled: true,
				perRound: 3,
				remaining: { own: 1, other: 2 },
			},
		};
		const result = render(
			<Tracker
				view={null}
				ruleState={ruleState}
				isGm={false}
				characters={characters}
				ownCharacterIds={["own"]}
			/>,
		);
		expect(result.getByRole("status").textContent).toContain("聚光灯交给了 GM");
		expect(result.getByText("own · 行动 token 1/3")).toBeTruthy();
		expect(result.queryByText(/other/)).toBeNull();
		expect(rule?.playerTurnTrackerLabel?.(ruleState)).toBe("聚光灯");
	});
});

test("Daggerheart shows marked slots distinctly and keeps read-only tracks disabled", () => {
	const rule = getRuleComponent("daggerheart");
	if (!rule) throw new Error("Missing Daggerheart rule");
	const Sheet = rule.sessionSheet;
	const target = {
		characterId: "scout",
		name: "巡查员",
		kind: "pc" as const,
		ruleId: "daggerheart" as const,
		sheet: rule.createEmptySheet(),
		state: { hope: 2, maxHope: 6 },
		currentExpressionKey: null,
		portraits: [],
		claim: null,
	};
	const props = {
		target,
		characters: [],
		canPerform: false,
		isGm: false,
		ruleState: null,
		search: "",
		onSearchChange: () => {},
		onPerform: () => {},
	};
	const view = render(<Sheet {...props} />);
	const marked = view.getByRole("button", { name: "希望 2" }) as HTMLButtonElement;
	const open = view.getByRole("button", { name: "希望 3" }) as HTMLButtonElement;
	expect(marked.getAttribute("aria-pressed")).toBe("true");
	expect(marked.textContent).toBe("✓");
	expect(open.getAttribute("aria-pressed")).toBe("false");
	expect(open.textContent).toBe("3");
	expect(marked.disabled).toBe(true);
	view.rerender(<Sheet {...props} canPerform />);
	expect(marked.disabled).toBe(false);
});
