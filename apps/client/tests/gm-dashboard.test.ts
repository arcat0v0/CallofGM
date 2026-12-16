import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";
import {
	loadCharacterPreview,
	loadDashboard,
	searchSessions,
} from "../src/features/gm-admin/dashboard-data";

function mockApi(respond: (url: URL) => unknown) {
	spyOn(globalThis, "fetch").mockImplementation((async (input) =>
		Response.json(
			respond(new URL(String(input), "http://localhost")),
		)) as typeof fetch);
}

afterEach(() => mock.restore());

describe("GM dashboard", () => {
	test("all session pages are searchable by name, module and code, even with a missing module", async () => {
		mockApi(({ pathname, searchParams }) => {
			if (pathname.endsWith("/modules/summaries")) return [];
			if (pathname.endsWith("/modules")) {
				return [{ id: "module", name: "灯塔" }];
			}
			return searchParams.has("cursor")
				? {
						items: [
							{
								id: "ab1234-c",
								moduleId: "module",
								status: "active",
								createdAt: 5,
							},
							{
								id: "ab1234-d",
								moduleId: "module",
								status: "active",
								createdAt: 20,
							},
						],
						nextCursor: null,
					}
				: {
						items: [
							{
								id: "bc2345-a",
								moduleId: "removed",
								name: "序章",
								status: "ended",
								createdAt: 50,
							},
							{
								id: "cd3456-b",
								moduleId: "module",
								name: "旧港",
								status: "waiting",
								createdAt: 40,
							},
						],
						nextCursor: "next",
					};
		});
		const { sessions } = await loadDashboard(new AbortController().signal);
		const results = (query: string) =>
			searchSessions(sessions, query).map(({ session }) => session.id);
		expect(results(" ")).toEqual([
			"ab1234-d",
			"ab1234-c",
			"cd3456-b",
			"bc2345-a",
		]);
		expect(results("  #AB1234 ")).toEqual(["ab1234-d", "ab1234-c"]);
		expect(results("AB1234-C")).toEqual(["ab1234-c"]);
		expect(results("灯塔")).toEqual(["ab1234-d", "ab1234-c", "cd3456-b"]);
		expect(results("序章")).toEqual(["bc2345-a"]);
		expect(results("不存在")).toEqual([]);
	});

	test("merges the eight latest character summaries, counts the entire library and skips empty rules", async () => {
		const loaded: string[] = [];
		mockApi(({ pathname, searchParams }) => {
			if (pathname.endsWith("/rules")) {
				return [{ id: "a" }, { id: "b" }, { id: "empty" }];
			}
			expect(pathname).toBe("/api/v1/gm/characters/library");
			expect(searchParams.get("limit")).toBe("8");
			expect(searchParams.get("sort")).toBe("updated");
			const ruleId = searchParams.get("ruleId") ?? "";
			loaded.push(ruleId);
			return {
				total: ruleId === "a" ? 20 : 150,
				items: Array.from({ length: 8 }, (_, i) => ({
					id: ruleId + i,
					updatedAt: 20 - i * 2 + (ruleId === "a" ? 1 : 0),
				})),
				facets: {
					rules: [
						{ ruleId: "a", count: 20 },
						{ ruleId: "b", count: 150 },
						{ ruleId: "empty", count: 0 },
					],
				},
			};
		});
		const preview = await loadCharacterPreview(new AbortController().signal);
		expect(loaded).toEqual(["a", "b"]);
		expect(preview.total).toBe(170);
		expect(preview.items.map(({ id }) => id)).toEqual([
			"a0",
			"b0",
			"a1",
			"b1",
			"a2",
			"b2",
			"a3",
			"b3",
		]);
	});
});
