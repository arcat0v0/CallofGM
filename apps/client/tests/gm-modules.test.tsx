import { describe, expect, mock, test } from "bun:test";
import { fireEvent, render, within } from "@testing-library/react";

mock.module("@/rules/registry", () => ({
	getRuleComponent: (id: string) => ({
		shortName: id.toUpperCase(),
		metadata: { name: `Rule ${id}` },
	}),
}));

const {
	enrichModules,
	filterAndSortModules,
	moduleFacets,
	parseModulesSearch,
} = await import("../src/features/gm-modules/module-model");
const { ModuleToolbar } = await import(
	"../src/features/gm-modules/module-sidebar"
);

const entries = enrichModules(
	["港湾", "旧宅", "港口", "夜航"].map((name, index) => ({
		id: String(index),
		name,
		description: index === 1 ? "港边的旧宅" : "",
		ruleId: index < 2 ? "a" : "b",
		themeId: index === 0 ? "test.theme" : null,
		createdAt: index,
	})),
	[2, 0, 4, 1].map((count, index) => ({
		moduleId: String(index),
		sceneCount: 0,
		trackCount: count,
		characterCount: 0,
		handoutCount: 0,
		coverAssetId: null,
		updatedAt: index,
	})),
	[{ id: "test.theme", name: "海岛", version: "1.0.0" }],
);

describe("GM module library", () => {
	test("each facet keeps the query and the other selected filter", () => {
		const search = parseModulesSearch({
			q: "港",
			rule: "a",
			status: "ready",
			view: "ledger",
		});
		const { rules, allRules, statuses } = moduleFacets(entries, search);
		expect([...rules]).toEqual([
			["a", 1],
			["b", 1],
		]);
		expect(allRules).toBe(2);
		expect(statuses).toEqual({ ready: 1, empty: 1 });
		expect(filterAndSortModules(entries, search)).toEqual(entries.slice(0, 1));
		expect(entries[0]?.themeName).toBe("海岛");
	});

	test("sorts by total assets, including modules with no scenes", () => {
		const sorted = filterAndSortModules(entries, { sort: "assets" });
		expect(sorted.map((entry) => entry.module.id)).toEqual([
			"2",
			"0",
			"3",
			"1",
		]);
		expect(filterAndSortModules(entries, { status: "empty" })).toEqual(
			entries.slice(1, 2),
		);
	});

	test("toolbar changes only the selected filter or view", () => {
		const onChange = mock(() => undefined);
		render(
			<ModuleToolbar
				items={entries}
				ruleIds={["a", "b"]}
				search={{ rule: "a", status: "ready" }}
				resultCount={1}
				onChange={onChange}
			/>,
		);
		const ui = within(document.body);
		fireEvent.click(ui.getByRole("button", { name: "A" }));
		fireEvent.click(ui.getByRole("button", { name: /全部规则/ }));
		expect(onChange).toHaveBeenLastCalledWith({ rule: undefined });
		fireEvent.click(ui.getByRole("button", { name: "已有素材" }));
		fireEvent.click(ui.getByRole("button", { name: /待添素材/ }));
		expect(onChange).toHaveBeenLastCalledWith({ status: "empty" });
		fireEvent.click(ui.getByRole("radio", { name: "台账" }));
		expect(onChange).toHaveBeenLastCalledWith({ view: "ledger" });
	});
});
