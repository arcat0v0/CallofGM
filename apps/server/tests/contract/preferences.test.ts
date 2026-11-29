import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { userPreferences } from "@/platform/db/schema";
import { setupTestApp, type TestContext } from "../helpers/setup";

describe("user preferences API", () => {
	let ctx: TestContext;
	const url = "http://localhost/api/v1/me/preferences";

	beforeAll(async () => {
		ctx = await setupTestApp({ plAccounts: ["pref-pl"] });
	});

	afterAll(() => {
		ctx.container.dbContext.sqlite.close();
	});

	function get(token?: string) {
		return ctx.app.handle(
			new Request(url, {
				headers: token ? { Authorization: `Bearer ${token}` } : {},
			}),
		);
	}

	function put(body: unknown, token?: string, origin?: string) {
		return ctx.app.handle(
			new Request(url, {
				method: "PUT",
				headers: {
					"Content-Type": "application/json",
					...(token ? { Authorization: `Bearer ${token}` } : {}),
					...(origin ? { origin } : {}),
				},
				body: JSON.stringify(body),
			}),
		);
	}

	test("rejects unauthenticated reads and writes", async () => {
		expect((await get()).status).toBe(401);
		expect((await put({ colorScheme: "dark" })).status).toBe(401);
	});

	test("returns the system default before anything is saved", async () => {
		const response = await get(ctx.gmToken);
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ colorScheme: "system" });
	});

	test("stores the preference per account and overwrites it", async () => {
		const first = await put({ colorScheme: "light" }, ctx.gmToken);
		expect(first.status).toBe(200);
		expect(await first.json()).toEqual({ colorScheme: "light" });
		expect(await (await get(ctx.gmToken)).json()).toEqual({
			colorScheme: "light",
		});

		const second = await put({ colorScheme: "dark" }, ctx.gmToken);
		expect(await second.json()).toEqual({ colorScheme: "dark" });
		expect(await (await get(ctx.gmToken)).json()).toEqual({
			colorScheme: "dark",
		});

		const rows = await ctx.container.db
			.select()
			.from(userPreferences)
			.where(eq(userPreferences.userId, ctx.gmUserId));
		expect(rows).toHaveLength(1);
		expect(rows[0]?.colorScheme).toBe("dark");
	});

	test("keeps preferences isolated between accounts", async () => {
		const plToken = ctx.plTokens.get("pref-pl") ?? "";
		expect(plToken).not.toBe("");
		expect(await (await get(plToken)).json()).toEqual({ colorScheme: "system" });
		expect((await put({ colorScheme: "light" }, plToken)).status).toBe(200);
		expect(await (await get(ctx.gmToken)).json()).toEqual({
			colorScheme: "dark",
		});
		expect(await (await get(ctx.adminToken)).json()).toEqual({
			colorScheme: "system",
		});
	});

	test("rejects unknown values and untrusted origins", async () => {
		expect((await put({ colorScheme: "sepia" }, ctx.gmToken)).status).toBe(400);
		expect((await put({}, ctx.gmToken)).status).toBe(400);
		const forbidden = await put(
			{ colorScheme: "light" },
			ctx.gmToken,
			"http://evil.example",
		);
		expect(forbidden.status).toBe(403);
		expect(await (await get(ctx.gmToken)).json()).toEqual({
			colorScheme: "dark",
		});
	});
});
