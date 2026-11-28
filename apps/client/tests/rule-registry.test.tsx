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
		expect(rule.shortName).toBe("匕首之心");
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
});
