import { ContentEntry, dnd5r } from "@cogm/shared";

export const dndCatalogUrl = "/api/v1/content/packs/dnd5r-srd/entries";
const directory = new URL(
	"../../server/content/dnd5r-srd/entries/",
	import.meta.url,
).pathname;
const rows = (
	await Promise.all(
		[...new Bun.Glob("*.jsonl").scanSync(directory)].map(async (file) =>
			(await Bun.file(directory + file).text())
				.trim()
				.split("\n")
				.map((line) => ContentEntry.parse(JSON.parse(line))),
		),
	)
).flat();
export const dndCatalogResponse = {
	nextCursor: null,
	items: rows.map((row) => ({
		...row,
		ruleId: "dnd5r",
		nameAlt: null,
		imgUrl: null,
		language: "en",
		packId: dnd5r.SRD_PACK_ID,
		entryId: row.id,
	})),
};
