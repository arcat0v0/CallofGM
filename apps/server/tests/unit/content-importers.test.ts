import { describe, expect, test } from "bun:test";
import { zipSync } from "fflate";
import {
	ContentImporterRegistry,
	NativeCogmpackImporter,
} from "@/modules/content-packs";

const encode = (text: string) => new TextEncoder().encode(text);
const importer = new NativeCogmpackImporter();

function pack(files: Record<string, Uint8Array | string>) {
	return {
		name: "demo.cogmpack",
		data: zipSync(
			Object.fromEntries(
				Object.entries(files).map(([name, value]) => [
					name,
					typeof value === "string" ? encode(value) : value,
				]),
			),
		),
	};
}

const MANIFEST = JSON.stringify({ formatVersion: 1, id: "demo" });

describe("native .cogmpack importer", () => {
	test("accepts exactly one .cogmpack file", () => {
		expect(importer.accepts([pack({})])).toBe(true);
		expect(importer.accepts([{ name: "x.zip", data: new Uint8Array() }])).toBe(
			false,
		);
		expect(importer.accepts([])).toBe(false);
		expect(importer.accepts([pack({}), pack({})])).toBe(false);
	});

	test("reads the manifest, jsonl entries and assets and reports bad lines", async () => {
		const converted = await importer.convert([
			pack({
				"manifest.json": MANIFEST,
				"entries/reference.jsonl": '{"id":"a"}\n\n{broken\n{"id":"b"}\n',
				"assets/img/a.png": new Uint8Array([1, 2, 3]),
			}),
		]);
		expect((converted.manifest as { id: string }).id).toBe("demo");
		expect(converted.entries.map((entry) => entry.source)).toEqual([
			"entries/reference.jsonl:1",
			"entries/reference.jsonl:4",
		]);
		expect(converted.failures).toEqual([
			{
				entryId: null,
				type: null,
				line: 3,
				issues: ["entries/reference.jsonl 第 3 行不是有效 JSON"],
			},
		]);
		expect([...converted.assets.keys()]).toEqual(["assets/img/a.png"]);
		expect(converted.digest).toMatch(/^sha256:[0-9a-f]{64}$/);
	});

	test("rejects archives with unexpected files, traversal or a missing manifest", async () => {
		const bad: Array<Record<string, string>> = [
			{ "manifest.json": MANIFEST, "evil.js": "alert(1)" },
			{ "manifest.json": MANIFEST, "assets/logo.svg": "<svg/>" },
			{ "manifest.json": MANIFEST, "entries/Bad Name.jsonl": "{}" },
			{ "manifest.json": MANIFEST, "entries/../x.jsonl": "{}" },
			{ "entries/reference.jsonl": "{}" },
		];
		for (const files of bad) {
			await expect(importer.convert([pack(files)])).rejects.toMatchObject({
				code: "CONTENT_PACK_INVALID",
			});
		}
		await expect(
			importer.convert([{ name: "a.cogmpack", data: encode("not a zip") }]),
		).rejects.toMatchObject({ code: "CONTENT_PACK_INVALID" });
		await expect(
			importer.convert([pack({ "manifest.json": "{oops" })]),
		).rejects.toMatchObject({ code: "CONTENT_PACK_INVALID" });
		await expect(
			importer.convert([
				pack({ "manifest.json": JSON.stringify({ formatVersion: 2 }) }),
			]),
		).rejects.toMatchObject({ code: "CONTENT_PACK_INVALID" });
	});

	test("the registry groups importers by rule and prefers rule-specific ones", () => {
		const registry = new ContentImporterRegistry();
		const specific = {
			id: "fvtt-daggerheart",
			ruleId: "daggerheart",
			label: "FVTT",
			accepts: (files: readonly { name: string }[]) =>
				files.some((file) => file.name.endsWith(".db")),
			convert: async () => {
				throw new Error("not used");
			},
		};
		registry.register(importer);
		registry.register(specific);
		expect(() => registry.register(importer)).toThrow();
		expect(registry.candidates("daggerheart").map((item) => item.id)).toEqual([
			"fvtt-daggerheart",
			"cogmpack",
		]);
		expect(registry.candidates("coc7e").map((item) => item.id)).toEqual([
			"cogmpack",
		]);
		expect(
			registry.find([{ name: "x.db", data: new Uint8Array() }])?.id,
		).toBe("fvtt-daggerheart");
		expect(registry.find([{ name: "x.txt", data: new Uint8Array() }])).toBeNull();
	});
});
