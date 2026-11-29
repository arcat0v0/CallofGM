import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ContentEntry, dnd5e } from "@cogm/shared";
import { translateMissing, writeSupplement } from "../../scripts/translate-dnd5r-srd";
import { readBundledContentPack } from "../../src/modules/content-packs";

const entry = ContentEntry.parse({
	id: "sample",
	type: "spell",
	name: "Example",
	data: {
		level: 1, school: "abjuration", body: "Example text",
		activities: [{ id: "sample", type: "utility", name: "Activate", roll: "1d6" }],
	},
});

test("translation sends only missing display fields and preserves rule data", async () => {
	const mock = async (batch: readonly { key: string; text: string }[]) => {
		expect(batch).toEqual([
			{ key: "0.data.body", text: "Example text" },
			{ key: "0.data.activities.0.name", text: "Activate" },
		]);
		return batch.map(({ key }) => ({ key, text: "自写测试文字" }));
	};
	expect(await translateMissing([entry], [{ id: "sample", type: "spell", name: "示例" }], mock)).toEqual([
		{ id: "sample", type: "spell", data: { body: "自写测试文字", activities: { 0: { name: "自写测试文字" } } } },
	]);
});

test("translation rejects incomplete model responses", async () => {
	await expect(translateMissing([entry], [], async () => [])).rejects.toThrow("incorrect number");
});

test("the mock client writes an installable SRD 5.1 supplement with the 2014 source and fields", async () => {
	const output = await mkdtemp(join(tmpdir(), "cogm-srd51-mock-"));
	try {
		const directory = new URL("../../content/dnd5e-srd/", import.meta.url).pathname;
		const manifest = await Bun.file(join(directory, "manifest.json")).json();
		const base = { manifest, entries: [{ value: entry, source: "fixture" }], assets: new Map(), failures: [], digest: "fixture" };
		await writeSupplement("dnd5e-srd", base, [], async (fields) => {
			expect(fields.map(({ key }) => key)).toEqual(["0.name", "0.data.body", "0.data.activities.0.name"]);
			return fields.map(({ key }) => ({ key, text: "自写验收文字" }));
		}, output);
		const result = await readBundledContentPack(output);
		expect(result.manifest).toMatchObject({
			id: "dnd5e-srd-zh-llm", ruleId: "dnd5e", targetPackId: "dnd5e-srd",
			targetVersionRange: manifest.version,
			source: { name: "Wizards of the Coast SRD 5.1", url: dnd5e.SRD_URL },
			license: { name: "CC-BY-4.0", attribution: expect.stringContaining(dnd5e.SRD_ATTRIBUTION) },
		});
		expect(result.entries[0]?.value).toEqual({
			id: "sample", type: "spell", name: "自写验收文字",
			data: { body: "自写验收文字", activities: { 0: { name: "自写验收文字" } } },
		});
	} finally {
		await rm(output, { recursive: true, force: true });
	}
});
