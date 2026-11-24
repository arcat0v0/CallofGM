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

	test("rule events not owned by a rule render as nothing", () => {
		expect(
			getRuleComponent("dnd5r")?.formatRuleEvent({
				kind: "luck-recovered",
				payload: {},
			}),
		).toBeNull();
		expect(
			getRuleComponent("coc7e")?.formatRuleEvent({ kind: "other", payload: {} }),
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
