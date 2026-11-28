import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { zipSync } from "fflate";
import { setupTestApp, type TestContext } from "../helpers/setup";

const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
const encode = (text: string) => new TextEncoder().encode(text);
const lines = (rows: unknown[]) => rows.map((row) => JSON.stringify(row)).join("\n");

function manifest(overrides: Record<string, unknown> = {}) {
	return {
		formatVersion: 1,
		id: "coc-handbook",
		ruleId: "coc7e",
		name: "守秘人手册摘录",
		version: "1.0.0",
		kind: "content",
		language: "en",
		license: {
			name: "CC-BY-4.0",
			attribution: "Based on the Handbook by Example Authors",
			url: "https://example.com/license",
		},
		source: { name: "Example repo", revision: "abc123" },
		entryTypes: ["reference"],
		...overrides,
	};
}

function basePack(version = "1.0.0") {
	return zipSync({
		"manifest.json": encode(JSON.stringify(manifest({ version }))),
		"entries/reference.jsonl": encode(
			lines([
				{
					id: "sanity",
					type: "reference",
					name: "Sanity",
					tags: ["rule"],
					img: "assets/sanity.png",
					data: { summary: "Sanity points measure mental stability.", fields: { max: 99, note: "Track points" } },
				},
				{
					id: "luck",
					type: "reference",
					name: "Luck",
					data: { summary: "Luck can be spent." },
				},
			]),
		),
		"assets/sanity.png": PNG,
	});
}

function overlayPack(overrides: Record<string, unknown> = {}, name = "理智检定") {
	return zipSync({
		"manifest.json": encode(
			JSON.stringify(
				manifest({
					id: "coc-handbook-zh",
					name: "守秘人手册 中文",
					kind: "language-overlay",
					targetPackId: "coc-handbook",
					targetVersionRange: "~1.0.0",
					language: "zh-CN",
					license: { name: "社区翻译", attribution: "译者：示例" },
					...overrides,
				}),
			),
		),
		"entries/reference.jsonl": encode(
			lines([
				{
					id: "sanity",
					type: "reference",
					name,
					nameAlt: "意志检定",
					data: {
						summary: "理智值衡量调查员的精神状态。",
						fields: { max: "一百", note: "记录点数" },
						unlisted: "忽略",
					},
				},
				{ id: "missing", type: "reference", name: "不存在" },
			]),
		),
	});
}

describe("content pack API", () => {
	let ctx: TestContext;
	const asAdmin = () => ({ Authorization: `Bearer ${ctx.adminToken}` });
	const asGm = () => ({ Authorization: `Bearer ${ctx.gmToken}` });
	const asPlayer = () => ({ Authorization: `Bearer ${ctx.plTokens.get("pl1")}` });

	const request = (path: string, init: RequestInit = {}) =>
		ctx.app.handle(new Request(`http://localhost${path}`, init));

	async function upload(archive: Uint8Array, name = "pack.cogmpack") {
		const form = new FormData();
		form.set("file", new File([archive], name));
		return request("/api/v1/admin/content-packs", {
			method: "POST",
			headers: asAdmin(),
			body: form,
		});
	}

	beforeAll(async () => {
		ctx = await setupTestApp({ plAccounts: ["pl1"] });
	});

	afterAll(async () => {
		await rm(ctx.contentPacksDir, { recursive: true, force: true });
	});

	test("administration is admin-only", async () => {
		expect((await request("/api/v1/admin/content-packs")).status).toBe(403);
		expect(
			(await request("/api/v1/admin/content-packs", { headers: asGm() })).status,
		).toBe(403);
		const form = new FormData();
		form.set("file", new File([basePack()], "pack.cogmpack"));
		expect(
			(
				await request("/api/v1/admin/content-packs", {
					method: "POST",
					headers: asGm(),
					body: form,
				})
			).status,
		).toBe(403);
		expect(
			(await request("/api/v1/admin/content-importers", { headers: asAdmin() })).status,
		).toBe(200);
	});

	test("rejects files no importer accepts and invalid packs with a per-entry report", async () => {
		const unknown = await upload(basePack(), "pack.zip");
		expect(unknown.status).toBe(400);
		expect((await unknown.json()).code).toBe("CONTENT_IMPORTER_NOT_FOUND");

		const broken = zipSync({
			"manifest.json": encode(JSON.stringify(manifest({ id: "broken-pack" }))),
			"entries/reference.jsonl": encode(
				lines([
					{ id: "ok", type: "reference", name: "合法", data: {} },
					{ id: "bad", type: "reference", name: "坏", data: { summary: 42 } },
				]),
			),
		});
		const response = await upload(broken);
		expect(response.status).toBe(400);
		const body = await response.json();
		expect(body.code).toBe("CONTENT_PACK_INVALID");
		expect(body.metadata.report.totalFailures).toBe(1);
		expect(body.metadata.report.failures[0]).toMatchObject({
			entryId: "bad",
			line: 2,
		});
		const list = await (
			await request("/api/v1/admin/content-packs", { headers: asAdmin() })
		).json();
		expect(list.items).toMatchObject(expect.arrayContaining([{ id: "dnd5e-srd", enabled: true }, { id: "dnd5r-srd", enabled: true }].map((pack) => expect.objectContaining(pack))));
	});

	test("install, list, search, read, serve assets and credit", async () => {
		const response = await upload(basePack());
		expect(response.status).toBe(200);
		const installed = await response.json();
		expect(installed.pack).toMatchObject({
			id: "coc-handbook",
			enabled: true,
			entryCount: 2,
			kind: "content",
		});
		expect(installed.report).toMatchObject({
			entryCount: 2,
			assetCount: 1,
			countsByType: { reference: 2 },
		});

		// 同版本再次上传冲突
		const again = await upload(basePack());
		expect(again.status).toBe(409);
		expect((await again.json()).code).toBe("CONTENT_PACK_VERSION_CONFLICT");

		// 用户接口需要登录；管理员接口不对玩家开放
		expect((await request("/api/v1/content/entries?ruleId=coc7e")).status).toBe(401);
		expect(
			(await request("/api/v1/admin/content-packs", { headers: asPlayer() })).status,
		).toBe(403);

		const search = await (
			await request("/api/v1/content/entries?ruleId=coc7e&q=sanity", {
				headers: asPlayer(),
			})
		).json();
		expect(search.items).toHaveLength(1);
		expect(search.items[0]).toMatchObject({
			packId: "coc-handbook",
			entryId: "sanity",
			name: "Sanity",
			language: "en",
			tags: ["rule"],
			data: { summary: "Sanity points measure mental stability." },
		});
		expect(search.items[0].imgUrl).toBe(
			"/api/v1/content/assets/coc-handbook/sanity.png",
		);
		const otherRule = await (
			await request("/api/v1/content/entries?ruleId=dnd5r", { headers: asPlayer() })
		).json();
		expect(otherRule.items.every((item: { packId: string }) => item.packId === "dnd5r-srd")).toBe(true);
		expect(
			(await request("/api/v1/content/entries?ruleId=Bad Rule", { headers: asPlayer() }))
				.status,
		).toBe(400);

		// 分页
		const first = await (
			await request("/api/v1/content/entries?ruleId=coc7e&limit=1", {
				headers: asPlayer(),
			})
		).json();
		expect(first.items).toHaveLength(1);
		expect(first.nextCursor).not.toBeNull();
		const second = await (
			await request(
				`/api/v1/content/entries?ruleId=coc7e&limit=1&cursor=${first.nextCursor}`,
				{ headers: asPlayer() },
			)
		).json();
		expect(second.items[0].entryId).not.toBe(first.items[0].entryId);
		expect(second.nextCursor).toBeNull();

		const detail = await request("/api/v1/content/entries/coc-handbook/luck", {
			headers: asPlayer(),
		});
		expect((await detail.json()).name).toBe("Luck");
		expect(
			(
				await request("/api/v1/content/entries/coc-handbook/none", {
					headers: asPlayer(),
				})
			).status,
		).toBe(404);

		const asset = await request("/api/v1/content/assets/coc-handbook/sanity.png", {
			headers: asPlayer(),
		});
		expect(asset.status).toBe(200);
		expect(asset.headers.get("content-type")).toBe("image/png");
		expect(new Uint8Array(await asset.arrayBuffer())).toEqual(PNG);
		for (const path of [
			"/api/v1/content/assets/coc-handbook/missing.png",
			"/api/v1/content/assets/coc-handbook/..%2Fmanifest.json",
			"/api/v1/content/assets/other/sanity.png",
		]) {
			expect((await request(path, { headers: asPlayer() })).status).toBe(404);
		}
		expect(
			(await request("/api/v1/content/assets/coc-handbook/sanity.png")).status,
		).toBe(401);

		// 署名公开可读
		const credits = await (await request("/api/v1/content/attributions")).json();
		expect(credits.items).toContainEqual(
			expect.objectContaining({
				packId: "coc-handbook",
				kind: "content",
				entryTypes: ["reference"],
				license: expect.objectContaining({ name: "CC-BY-4.0" }),
				source: expect.objectContaining({ revision: "abc123" }),
			}),
		);
	});

	test("a language overlay merges into base entries by the requested language", async () => {
		const missing = await upload(overlayPack({ targetPackId: "no-such-pack" }));
		expect(missing.status).toBe(400);
		expect((await upload(overlayPack({ targetVersionRange: "^2.0.0" }))).status).toBe(400);

		const response = await upload(overlayPack({ priority: 10 }));
		expect(response.status).toBe(200);
		const installed = await response.json();
		expect(installed.pack).toMatchObject({ kind: "language-overlay", targetPackId: "coc-handbook", priority: 10 });
		expect(installed.report.entryCount).toBe(1);
		expect(installed.report.warnings.join()).toContain("missing 在底包中找不到对应条目");
		expect(installed.report.warnings.join()).toContain("data.fields.max");
		expect(installed.report.warnings.join()).toContain("data.unlisted");

		const zh = await (
			await request("/api/v1/content/entries?ruleId=coc7e&q=sanity&lang=zh-CN", {
				headers: asPlayer(),
			})
		).json();
		expect(zh.items).toHaveLength(1);
		expect(zh.items[0]).toMatchObject({
			name: "理智检定",
			nameAlt: "Sanity",
			language: "zh-CN",
			tags: ["rule"],
			imgUrl: "/api/v1/content/assets/coc-handbook/sanity.png",
			data: {
				summary: "理智值衡量调查员的精神状态。",
				fields: { max: 99, note: "记录点数" },
			},
		});
		expect(zh.items[0].data).not.toHaveProperty("unlisted");
		for (const q of ["理智检定", "理智", "意志检定"]) {
			const translated = await (await request(
				`/api/v1/content/entries?ruleId=coc7e&q=${encodeURIComponent(q)}&lang=zh-cn`,
				{ headers: asPlayer() },
			)).json();
			expect(translated.items.map((item: { entryId: string }) => item.entryId)).toEqual(["sanity"]);
		}
		const detail = await (
			await request("/api/v1/content/entries/coc-handbook/sanity?lang=zh-CN", {
				headers: asPlayer(),
			})
		).json();
		expect(detail.name).toBe("理智检定");
		const original = await (await request(
			"/api/v1/content/entries/coc-handbook/sanity?lang=zh-CN&original=true",
			{ headers: asPlayer() },
		)).json();
		expect(original.name).toBe("Sanity");
		const originalSearch = await (await request(
			`/api/v1/content/entries?ruleId=coc7e&q=${encodeURIComponent("理智检定")}&lang=zh-CN&original=true`,
			{ headers: asPlayer() },
		)).json();
		expect(originalSearch.items[0].name).toBe("Sanity");

		// 没有请求语言或语言不匹配时展示底包原文；覆盖包本身不作为独立条目出现
		const en = await (
			await request("/api/v1/content/entries?ruleId=coc7e", { headers: asPlayer() })
		).json();
		expect(en.items.map((item: { name: string }) => item.name).sort()).toEqual([
			"Luck",
			"Sanity",
		]);
		const fr = await (
			await request("/api/v1/content/entries?ruleId=coc7e&q=sanity&lang=fr", {
				headers: asPlayer(),
			})
		).json();
		expect(fr.items[0].name).toBe("Sanity");
		expect(
			(
				await request("/api/v1/content/entries/coc-handbook-zh/sanity", {
					headers: asPlayer(),
				})
			).status,
		).toBe(404);

		const credits = await (await request("/api/v1/content/attributions")).json();
		expect(credits.items.map((item: { packId: string }) => item.packId)).toEqual(expect.arrayContaining([
			"coc-handbook",
			"coc-handbook-zh",
		]));
		expect(credits.items.find((item: { packId: string }) => item.packId === "coc-handbook-zh")).toMatchObject({
			kind: "language-overlay",
			license: { attribution: "译者：示例" },
			source: { revision: "abc123" },
		});

		const low = await upload(overlayPack({ id: "coc-handbook-zh-low" }, "备用译名"));
		expect(low.status).toBe(200);
		const preferred = async () => (await (await request(
			"/api/v1/content/entries/coc-handbook/sanity?lang=zh-CN",
			{ headers: asPlayer() },
		)).json()).name;
		expect(await preferred()).toBe("理智检定");
		const toggle = (id: string, enabled: boolean) => request(`/api/v1/admin/content-packs/${id}`, {
			method: "PATCH",
			headers: { ...asAdmin(), "Content-Type": "application/json" },
			body: JSON.stringify({ enabled }),
		});

		// 底包被覆盖包依赖时不能删除
		const blocked = await request("/api/v1/admin/content-packs/coc-handbook", {
			method: "DELETE",
			headers: asAdmin(),
		});
		expect(blocked.status).toBe(409);
		expect((await blocked.json()).code).toBe("CONTENT_PACK_IN_USE");

		// 停用覆盖包后读取回到原文
		const toggled = await toggle("coc-handbook-zh", false);
		expect((await toggled.json()).enabled).toBe(false);
		expect(await preferred()).toBe("备用译名");
		const deleted = await request("/api/v1/admin/content-packs/coc-handbook-zh-low", {
			method: "DELETE",
			headers: asAdmin(),
		});
		expect(deleted.status).toBe(200);
		const back = await (
			await request("/api/v1/content/entries?ruleId=coc7e&q=sanity&lang=zh-CN", {
				headers: asPlayer(),
			})
		).json();
		expect(back.items[0].name).toBe("Sanity");
		const disabledSearch = await (await request(
			`/api/v1/content/entries?ruleId=coc7e&q=${encodeURIComponent("理智检定")}`,
			{ headers: asPlayer() },
		)).json();
		expect(disabledSearch.items).toEqual([]);
		expect((await toggle("coc-handbook-zh", true)).status).toBe(200);
		expect(await preferred()).toBe("理智检定");
	});

	test("upgrading, disabling and deleting a pack", async () => {
		const upgraded = await upload(basePack("1.1.0"));
		expect(upgraded.status).toBe(200);
		expect((await upgraded.json()).report.replacedVersion).toBe("1.0.0");
		const incompatible = await (await request(
			"/api/v1/content/entries/coc-handbook/sanity?lang=zh-CN",
			{ headers: asPlayer() },
		)).json();
		expect(incompatible.name).toBe("Sanity");
		const incompatibleSearch = await (await request(
			`/api/v1/content/entries?ruleId=coc7e&q=${encodeURIComponent("理智检定")}`,
			{ headers: asPlayer() },
		)).json();
		expect(incompatibleSearch.items).toEqual([]);

		const disable = await request("/api/v1/admin/content-packs/coc-handbook", {
			method: "PATCH",
			headers: { ...asAdmin(), "Content-Type": "application/json" },
			body: JSON.stringify({ enabled: false }),
		});
		expect((await disable.json()).enabled).toBe(false);
		const hidden = await (
			await request("/api/v1/content/entries?ruleId=coc7e", { headers: asPlayer() })
		).json();
		expect(hidden.items).toEqual([]);
		expect(
			(await request("/api/v1/content/entries/coc-handbook/luck", { headers: asPlayer() }))
				.status,
		).toBe(404);
		expect(
			(
				await request("/api/v1/content/assets/coc-handbook/sanity.png", {
					headers: asPlayer(),
				})
			).status,
		).toBe(404);
		expect(
			(await (await request("/api/v1/content/attributions")).json()).items.map(
				(item: { packId: string }) => item.packId,
			),
		).not.toContain("coc-handbook");
		expect(
			(
				await request("/api/v1/admin/content-packs/coc-handbook", {
					method: "PATCH",
					headers: { ...asAdmin(), "Content-Type": "application/json" },
					body: JSON.stringify({ enabled: "yes" }),
				})
			).status,
		).toBe(400);

		for (const id of ["coc-handbook-zh", "coc-handbook"]) {
			const removed = await request(`/api/v1/admin/content-packs/${id}`, {
				method: "DELETE",
				headers: asAdmin(),
			});
			expect(removed.status).toBe(200);
		}
		expect(
			(
				await request("/api/v1/admin/content-packs/coc-handbook", {
					method: "DELETE",
					headers: asAdmin(),
				})
			).status,
		).toBe(404);
		expect(
			(await (await request("/api/v1/admin/content-packs", { headers: asAdmin() })).json())
				.items,
		).toMatchObject(expect.arrayContaining([{ id: "dnd5e-srd", enabled: true }, { id: "dnd5r-srd", enabled: true }].map((pack) => expect.objectContaining(pack))));
	});
	test("uploads two 5e-bits datasets together through the importer registry", async () => {
		const form = new FormData();
		form.append("files", new File([JSON.stringify([
			{ index: "example-class", name: "Example Class", hit_die: 8, saving_throws: [{ index: "wis" }] },
		])], "5e-SRD-Classes.json"));
		form.append("files", new File([JSON.stringify([
			{ class: { index: "example-class" }, level: 1, prof_bonus: 2 },
		])], "5e-SRD-Levels.json"));
		const response = await request("/api/v1/admin/content-packs", { method: "POST", headers: asAdmin(), body: form });
		expect(response.status).toBe(200);
		expect(await response.json()).toMatchObject({ pack: { ruleId: "dnd5r" }, report: { countsByType: { class: 1 } } });
	});

	test("fresh startup installs and attributes the bundled SRD and serves its catalog", async () => {
		const path = "/api/v1/content/packs/dnd5r-srd/entries";
		expect((await request(path)).status).toBe(401);
		const entries = await (await request(path, { headers: asPlayer() })).json();
		expect(entries.items.length).toBeGreaterThan(1600);
		expect(entries.items.some((item: { entryId: string }) => item.entryId === "srd-ice-knife")).toBe(true);
		const credits = await (await request("/api/v1/content/attributions")).json();
		expect(credits.items).toContainEqual(expect.objectContaining({
			packId: "dnd5r-srd", license: expect.objectContaining({ name: "CC-BY-4.0", attribution: expect.stringContaining("System Reference Document 5.2.1") }),
		}));
		const adminPath = "/api/v1/admin/content-packs/dnd5r-srd";
		expect((await request(adminPath, { method: "DELETE", headers: asAdmin() })).status).toBe(409);
	});

	test.each([
		["dnd5r", "phbEvilAndGoodPr"],
		["dnd5e", "xmDBqZhRVrtLP8h2"],
	])("the %s bundled catalog localizes declared fields and preserves original rules", async (ruleId, spellId) => {
		const targetPackId = ruleId + "-srd";
		const path = "/api/v1/content/packs/" + targetPackId + "/entries";
		const id = ruleId + "-qa-overlay";
		const pack = zipSync({
			"manifest.json": encode(JSON.stringify(manifest({
				id, ruleId, kind: "language-overlay", language: "zh-CN",
				targetPackId, targetVersionRange: "*", entryTypes: ["spell"],
			}))),
			"entries/spell.jsonl": encode(JSON.stringify({
				id: spellId, type: "spell", name: "验收示例",
				data: { body: "自写校验正文。", level: "九环" },
			})),
		});
		expect((await upload(pack)).status).toBe(200);
		const response = await request(`/api/v1/admin/content-packs/${id}`, {
			method: "PATCH",
			headers: { ...asAdmin(), "Content-Type": "application/json" },
			body: JSON.stringify({ enabled: true, priority: 20 }),
		});
		expect(await response.json()).toMatchObject({ priority: 20, enabled: true });
		const read = async (query: string) => (await (await request(path + query, {
			headers: asPlayer(),
		})).json()).items.find((item: { entryId: string }) => item.entryId === spellId);
		expect(await read("?lang=zh-CN")).toMatchObject({
			name: "验收示例", nameAlt: "Protection from Evil and Good",
			data: { body: "自写校验正文。", level: 1 },
		});
		expect(await read("?lang=zh-CN&original=true")).toMatchObject({ name: "Protection from Evil and Good" });
		expect((await request(`/api/v1/admin/content-packs/${id}`, { method: "DELETE", headers: asAdmin() })).status).toBe(200);
	});

	test("startup upgrades and re-enables a previously installed bundle", async () => {
		const repo = ctx.container.contentPackRepo;
		const current = await repo.findPack("dnd5r-srd");
		expect(current).not.toBeNull();
		if (!current) throw new Error("Missing starting bundle");
		await repo.savePack({ ...current, enabled: false, manifest: { ...current.manifest, version: "1.0.0" } }, []);
		ctx.container.startupService.stop();
		await ctx.container.startupService.startup();
		const upgraded = await repo.findPack(current.id);
		expect(upgraded).toMatchObject({ enabled: true, entryCount: current.entryCount, manifest: { version: current.manifest.version } });
	});

});
