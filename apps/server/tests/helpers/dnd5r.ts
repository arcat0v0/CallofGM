import { ContentEntry, dnd5r } from "@cogm/shared";
import { readBundledContentPack } from "@/modules/content-packs";

export async function testDndCatalog() {
	const directory = new URL("../../content/dnd5r-srd/", import.meta.url)
		.pathname;
	return dnd5r.createCatalog(
		(await readBundledContentPack(directory)).entries.map(({ value }) => {
			const row = ContentEntry.parse(value);
			return { ...row, packId: dnd5r.SRD_PACK_ID, entryId: row.id };
		}),
	);
}
