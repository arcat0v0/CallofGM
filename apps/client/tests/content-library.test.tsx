import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { ContentEntryDto } from "@cogm/shared";
import { cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { ContentLibrary } from "../src/features/content-library/content-library";
import { coc7eComponent } from "../src/rules/coc7e/component";
import { registerRuleComponent } from "../src/rules/registry";

const entry = (overrides: Partial<ContentEntryDto> = {}): ContentEntryDto => ({
	packId: "handbook",
	entryId: "sanity",
	ruleId: "coc7e",
	type: "reference",
	name: "理智",
	nameAlt: "Sanity",
	imgUrl: null,
	tags: ["规则"],
	data: {
		summary: "理智值衡量精神状态。",
		fields: { max: 99, flag: true, list: ["a", "b"] },
	},
	language: "zh-CN",
	...overrides,
});

describe("ContentLibrary", () => {
	const originalFetch = globalThis.fetch;
	let calls: string[];

	beforeEach(() => {
		calls = [];
		if (!Element.prototype.hasPointerCapture)
			Element.prototype.hasPointerCapture = () => false;
		if (!Element.prototype.setPointerCapture)
			Element.prototype.setPointerCapture = () => undefined;
		Object.defineProperty(globalThis, "fetch", {
			configurable: true,
			writable: true,
			value: (async (input: string | URL) => {
				const url = String(input);
				calls.push(url);
				const body = url.includes("/content/attributions")
					? {
							items: [
								{
									packId: "handbook",
									name: "手册",
									version: "1.0.0",
									ruleId: "coc7e",
									language: "en",
									kind: "content",
									entryTypes: ["reference", "monster"],
									license: { name: "CC-BY-4.0", attribution: "x" },
									source: null,
								},
							],
						}
					: {
							items: url.includes("q=%E9%B1%BC")
								? []
								: [entry(), entry({ entryId: "luck", name: "幸运", nameAlt: null })],
							nextCursor: url.includes("cursor=") ? null : "next-page",
						};
				return new Response(JSON.stringify(body), {
					status: 200,
					headers: { "content-type": "application/json" },
				});
			}) as typeof fetch,
		});
	});

	afterEach(() => {
		cleanup();
		Object.defineProperty(globalThis, "fetch", {
			configurable: true,
			writable: true,
			value: originalFetch,
		});
	});

	test("lists entries for the rule, requests the UI language and loads more pages", async () => {
		const view = render(<ContentLibrary ruleId="coc7e" />);
		await waitFor(() => expect(view.getByText("理智")).toBeTruthy());
		expect(view.getByText("幸运")).toBeTruthy();
		const first = calls.find((url) => url.includes("/content/entries"));
		expect(first).toContain("ruleId=coc7e");
		expect(first).toContain("lang=zh-CN");
		fireEvent.click(view.getByRole("button", { name: "加载更多" }));
		await waitFor(() =>
			expect(calls.some((url) => url.includes("cursor=next-page"))).toBe(true),
		);
		await waitFor(() => expect(view.queryByRole("button", { name: "加载更多" })).toBeNull());
	});

	test("searching asks the server and shows the empty state", async () => {
		const view = render(<ContentLibrary ruleId="coc7e" />);
		await waitFor(() => expect(view.getByText("理智")).toBeTruthy());
		fireEvent.input(view.getByRole("searchbox", { name: "搜索资料" }), {
			target: { value: "鱼" },
		});
		await waitFor(() =>
			expect(view.getByText("没有找到匹配的条目。")).toBeTruthy(),
		);
		expect(calls.some((url) => url.includes("q=%E9%B1%BC"))).toBe(true);
	});

	test("offers a type filter built from the installed packs", async () => {
		const view = render(<ContentLibrary ruleId="coc7e" />);
		await waitFor(() =>
			expect(view.getByRole("combobox", { name: "条目类型" })).toBeTruthy(),
		);
	});

	test("opens the detail drawer with the default field table", async () => {
		const view = render(<ContentLibrary ruleId="coc7e" />);
		await waitFor(() => expect(view.getByText("理智")).toBeTruthy());
		fireEvent.click(view.getByRole("button", { name: /理智/ }));
		const drawer = await waitFor(() => within(document.body).getByRole("dialog"));
		expect(within(drawer).getByText("Sanity")).toBeTruthy();
		expect(within(drawer).getByText("理智值衡量精神状态。")).toBeTruthy();
		expect(within(drawer).getByText("max")).toBeTruthy();
		expect(within(drawer).getByText("99")).toBeTruthy();
		expect(within(drawer).getByText("是")).toBeTruthy();
		expect(within(drawer).getByText("b")).toBeTruthy();
	});

	test("a rule can replace the detail view through contentEntryView", async () => {
		registerRuleComponent({
			...coc7eComponent,
			contentEntryView: ({ entry: shown }) => (
				<div data-testid="custom-view">自定义：{shown.entryId}</div>
			),
		});
		try {
			const view = render(<ContentLibrary ruleId="coc7e" />);
			await waitFor(() => expect(view.getByText("理智")).toBeTruthy());
			fireEvent.click(view.getByRole("button", { name: /理智/ }));
			const drawer = await waitFor(() => within(document.body).getByRole("dialog"));
			expect(within(drawer).getByTestId("custom-view").textContent).toBe(
				"自定义：sanity",
			);
		} finally {
			registerRuleComponent(coc7eComponent);
		}
	});

	test("unknown rules show the unsupported placeholder without querying", () => {
		const view = render(<ContentLibrary ruleId="no-such-rule" />);
		expect(view.getByRole("alert").textContent).toContain("不支持的规则");
	});
});
