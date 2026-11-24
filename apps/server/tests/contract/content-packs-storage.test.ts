import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ContentPackFailureReport } from "@cogm/shared";
import type { ConvertedContentPack } from "@/modules/content-packs/application/converted-pack";
import {
	DeleteContentPackUseCase,
	InstallContentPackUseCase,
	ListContentPacksUseCase,
	SetContentPackEnabledUseCase,
} from "@/modules/content-packs/application/use-cases";
import { FsContentAssetStore } from "@/modules/content-packs/infrastructure/fs-content-asset-store";
import { DrizzleContentPackRepository } from "@/modules/content-packs/infrastructure/drizzle-content-pack-repository";
import { createDb, type DbContext } from "@/platform/db/client";
import { runMigrations } from "@/platform/db/migration";
import { Coc7eRuleSystem } from "@/rules/coc7e";
import { Dnd5rRuleSystem } from "@/rules/dnd5r";
import { RuleRegistry } from "@/rules/registry";

const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

function manifest(overrides: Record<string, unknown> = {}) {
	return {
		formatVersion: 1,
		id: "coc-handbook",
		ruleId: "coc7e",
		name: "守秘人手册摘录",
		version: "1.0.0",
		kind: "content",
		language: "zh-CN",
		license: { name: "CC-BY-4.0", attribution: "示例署名" },
		entryTypes: ["reference"],
		...overrides,
	};
}

function reference(id: string, name: string, extra: Record<string, unknown> = {}) {
	return {
		id,
		type: "reference",
		name,
		tags: ["规则"],
		data: { summary: `${name}的说明` },
		...extra,
	};
}

function converted(
	entries: unknown[],
	manifestOverrides: Record<string, unknown> = {},
	assets: Record<string, Uint8Array> = {},
): ConvertedContentPack {
	return {
		manifest: manifest(manifestOverrides),
		entries: entries.map((value, index) => ({
			value,
			source: `entries/reference.jsonl:${index + 1}`,
		})),
		assets: new Map(Object.entries(assets)),
		failures: [],
		digest: "sha256:test",
	};
}

describe("content pack storage", () => {
	let context: DbContext;
	let rootDir: string;
	let repo: DrizzleContentPackRepository;
	let assets: FsContentAssetStore;
	let install: InstallContentPackUseCase;
	const clock = {
		now: () => new Date(1_700_000_000_000),
		nowEpochMs: () => 1_700_000_000_000,
	};

	beforeEach(async () => {
		context = createDb(":memory:");
		await runMigrations(context.db);
		rootDir = await mkdtemp(join(tmpdir(), "cogm-content-"));
		const rules = new RuleRegistry();
		rules.register(new Coc7eRuleSystem());
		rules.register(new Dnd5rRuleSystem());
		repo = new DrizzleContentPackRepository(context.db);
		assets = new FsContentAssetStore(rootDir);
		install = new InstallContentPackUseCase(rules, repo, assets, clock);
	});

	afterEach(async () => {
		context.sqlite.close();
		await rm(rootDir, { recursive: true, force: true });
	});

	async function installOk(
		entries: unknown[],
		manifestOverrides: Record<string, unknown> = {},
		files: Record<string, Uint8Array> = {},
	) {
		return install.execute({
			converted: converted(entries, manifestOverrides, files),
			installedBy: null,
		});
	}

	test("installs a validated pack with entries, assets and a report", async () => {
		const { pack, report } = await installOk(
			[
				reference("san", "理智", { img: "assets/san.png" }),
				reference("luck", "幸运"),
			],
			{},
			{ "assets/san.png": PNG, "assets/unused.png": PNG },
		);
		expect(pack).toMatchObject({
			id: "coc-handbook",
			ruleId: "coc7e",
			enabled: true,
			entryCount: 2,
			kind: "content",
		});
		expect(report).toMatchObject({
			entryCount: 2,
			countsByType: { reference: 2 },
			assetCount: 1,
			replacedVersion: null,
		});
		expect(report.warnings.join()).toContain("未被任何条目引用");
		const stored = await assets.resolveAsset("coc-handbook", "san.png");
		expect(stored).not.toBeNull();
		expect(new Uint8Array(await readFile(stored!))).toEqual(PNG);
		expect(await assets.resolveAsset("coc-handbook", "unused.png")).toBeNull();
		expect(await new ListContentPacksUseCase(repo).execute()).toHaveLength(1);
	});

	test("reports each failing entry and stores nothing", async () => {
		const error = (await installOk(
			[
				reference("ok", "合法条目"),
				{ id: "bad-data", type: "reference", name: "坏数据", data: { summary: 1 } },
				reference("ok", "重复 id"),
				reference("bad-img", "缺图", { img: "assets/missing.png" }),
			],
			{},
			{ "assets/other.png": PNG },
		).catch((caught) => caught)) as { metadata: { report: unknown } };
		const report = ContentPackFailureReport.parse(error.metadata.report);
		expect(report.totalFailures).toBe(3);
		expect(report.failures.map((failure) => failure.entryId)).toEqual([
			"bad-data",
			"ok",
			"bad-img",
		]);
		expect(report.failures[0]?.issues[0]).toContain("summary");
		expect(report.failures[0]?.line).toBe(2);
		expect(await repo.listPacks()).toEqual([]);
		expect(existsSync(join(rootDir, "coc-handbook"))).toBe(false);
	});

	test("parse-stage failures from the importer are part of the rejection", async () => {
		const pack = converted([reference("a", "条目甲")]);
		pack.failures.push({
			entryId: null,
			type: null,
			line: 7,
			issues: ["entries/reference.jsonl 第 7 行不是有效 JSON"],
		});
		const error = (await install
			.execute({ converted: pack, installedBy: null })
			.catch((caught) => caught)) as { metadata: { report: unknown } };
		expect(ContentPackFailureReport.parse(error.metadata.report).totalFailures).toBe(1);
		expect(await repo.listPacks()).toEqual([]);
	});

	test("rejects malformed manifests, unknown rules and unsupported types", async () => {
		await expect(
			installOk([reference("a", "条目")], { version: "v1" }),
		).rejects.toMatchObject({ code: "CONTENT_PACK_INVALID" });
		await expect(
			installOk([reference("a", "条目")], { ruleId: "unknown-rule" }),
		).rejects.toMatchObject({ code: "CONTENT_PACK_INVALID" });
		await expect(
			installOk([reference("a", "条目")], { entryTypes: ["spell"] }),
		).rejects.toMatchObject({ code: "CONTENT_PACK_INVALID" });
		await expect(
			installOk([], {}),
		).rejects.toMatchObject({ code: "CONTENT_PACK_INVALID" });
		await expect(
			installOk([reference("a", "条目")], { kind: "language-overlay" }),
		).rejects.toMatchObject({ code: "CONTENT_PACK_INVALID" });
	});

	test("rules without content schemas do not accept packs", async () => {
		const bare = new Coc7eRuleSystem() as { contentEntrySchemas?: unknown };
		bare.contentEntrySchemas = undefined;
		const rules = new RuleRegistry();
		rules.register(bare as Coc7eRuleSystem);
		const guarded = new InstallContentPackUseCase(rules, repo, assets, clock);
		await expect(
			guarded.execute({ converted: converted([reference("a", "条目")]), installedBy: null }),
		).rejects.toMatchObject({ code: "CONTENT_PACK_RULE_UNSUPPORTED" });
	});

	test("upgrades need a higher version and keep the enabled flag and fresh entries", async () => {
		await installOk([reference("a", "旧条目")], {}, {});
		await new SetContentPackEnabledUseCase(repo).execute("coc-handbook", false);
		await expect(
			installOk([reference("a", "同版本")], { version: "1.0.0" }),
		).rejects.toMatchObject({ code: "CONTENT_PACK_VERSION_CONFLICT" });
		const { pack, report } = await installOk(
			[reference("b", "新条目"), reference("c", "另一个")],
			{ version: "1.1.0" },
		);
		expect(report.replacedVersion).toBe("1.0.0");
		expect(pack).toMatchObject({ version: "1.1.0", entryCount: 2, enabled: false });
		expect(await repo.findEntry("coc-handbook", "a")).toBeNull();
		expect(await repo.findEntry("coc-handbook", "b")).not.toBeNull();
	});

	test("full-text search uses trigram for 3+ characters and LIKE for short queries", async () => {
		await installOk([
			reference("elder", "古老者之印", { nameAlt: "Elder Sign", tags: ["法术", "symbol"] }),
			reference("san", "理智"),
			reference("luck", "幸运"),
		]);
		const names = async (q: string) =>
			(await repo.searchEntries({ ruleId: "coc7e", q, limit: 10 })).map(
				(row) => row.entryId,
			);
		expect(await names("老者之")).toEqual(["elder"]);
		expect(await names("elder sign")).toEqual(["elder"]);
		expect(await names("SYMBOL")).toEqual(["elder"]);
		expect(await names("理")).toEqual(["san"]);
		expect(await names("不存在的词条")).toEqual([]);
		// 查询中的引号与 FTS 语法不会破坏检索
		expect(await names('"老者" OR')).toEqual([]);
		expect(
			(await repo.searchEntries({ ruleId: "dnd5r", limit: 10 })).length,
		).toBe(0);
		const paged = await repo.searchEntries({ ruleId: "coc7e", limit: 2 });
		expect(paged).toHaveLength(2);
		const last = paged[1]!;
		const rest = await repo.searchEntries({
			ruleId: "coc7e",
			limit: 2,
			after: [last.name, last.packId, last.entryId],
		});
		expect(rest).toHaveLength(1);
		expect(new Set([...paged, ...rest].map((row) => row.entryId)).size).toBe(3);
	});

	test("disabled packs are hidden from search and deleting removes rows, index and files", async () => {
		await installOk(
			[reference("san", "理智", { img: "assets/san.png" })],
			{},
			{ "assets/san.png": PNG },
		);
		const toggle = new SetContentPackEnabledUseCase(repo);
		await toggle.execute("coc-handbook", false);
		expect(
			await repo.searchEntries({ ruleId: "coc7e", q: "理智", limit: 5 }),
		).toEqual([]);
		await toggle.execute("coc-handbook", true);
		expect(
			await repo.searchEntries({ ruleId: "coc7e", q: "理智", limit: 5 }),
		).toHaveLength(1);

		await new DeleteContentPackUseCase(repo, assets).execute("coc-handbook");
		expect(await repo.listPacks()).toEqual([]);
		expect(existsSync(join(rootDir, "coc-handbook"))).toBe(false);
		const left = context.sqlite
			.query("SELECT count(*) AS count FROM content_entries_fts")
			.get() as { count: number };
		expect(left.count).toBe(0);
		await expect(
			new DeleteContentPackUseCase(repo, assets).execute("coc-handbook"),
		).rejects.toMatchObject({ code: "CONTENT_PACK_NOT_FOUND" });
		await expect(toggle.execute("coc-handbook", true)).rejects.toMatchObject({
			code: "CONTENT_PACK_NOT_FOUND",
		});
	});

	test("asset resolution refuses paths that escape the pack", async () => {
		await installOk(
			[reference("san", "理智", { img: "assets/img/san.png" })],
			{},
			{ "assets/img/san.png": PNG },
		);
		expect(await assets.resolveAsset("coc-handbook", "img/san.png")).not.toBeNull();
		for (const path of ["../coc-handbook/img/san.png", "img/../img/san.png", "/etc/passwd", "img//san.png", "img\\san.png"]) {
			expect(await assets.resolveAsset("coc-handbook", path)).toBeNull();
		}
		expect(await assets.resolveAsset("../other", "img/san.png")).toBeNull();
	});
});
