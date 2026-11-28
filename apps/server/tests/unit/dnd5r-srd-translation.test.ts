import { expect, test } from "bun:test";
import { ContentEntry } from "@cogm/shared";
import { translateMissing } from "../../scripts/translate-dnd5r-srd";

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
