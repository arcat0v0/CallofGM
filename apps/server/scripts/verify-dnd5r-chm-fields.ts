/** Regenerate the English-only comparison evidence from the two pinned official PDFs. */
import { dnd5r, ContentEntry } from "@cogm/shared";
import { readBundledContentPack } from "../src/modules/content-packs/infrastructure/bundled-content-pack";
import { normalizeSrdText, sha256 } from "../src/rules/dnd5r/content-import/chm-evidence";

const [oldPdf, newPdf] = Bun.argv.slice(2);
if (!oldPdf || !newPdf) throw new Error("Usage: bun verify-dnd5r-chm-fields.ts SRD5.2.pdf SRD5.2.1.pdf");
async function readPdf(path: string, digest: string) {
	if (sha256(await Bun.file(path).bytes()) !== digest) throw new Error("Unexpected official PDF: " + path);
	const result = Bun.spawnSync(["pdftotext", "-raw", path, "-"]);
	if (result.exitCode !== 0) throw new Error(result.stderr.toString());
	return result.stdout.toString();
}
const old = await readPdf(oldPdf, "cf18e1f88a360646940b6fada63fd1bd04c1c02581ca668a9115c2f4577bf8aa");
const current = await readPdf(newPdf, "8974902d109d6e63672d7c490bde9ccf052410503d9cfa768237154fbc5e3d87");
const raw = await readBundledContentPack(new URL("../content/dnd5r-srd/", import.meta.url).pathname);
const rows = raw.entries.map(({ value }) => ContentEntry.parse(value));
const names = new Set(rows.filter((entry) => entry.type === "spell").map(({ name }) => normalizeSrdText(name)));

function spellSections(document: string) {
	const sections = new Map<string, string>();
	let active: string | undefined;
	// Require the spell heading followed by its dedicated text, not a spell list mention.
	const lines = document.split("\n");
	for (let i = 0; i < lines.length; i++) {
		const line = normalizeSrdText(lines[i] ?? "");
		if (names.has(line) && /^(?:Level \d|\w+ Cantrip)/i.test(lines[i + 1] ?? "")) active = line;
		else if (active) sections.set(active, (sections.get(active) ?? "") + "\n" + line);
	}
	return sections;
}
const oldSpells = spellSections(old);
const newSpells = spellSections(current);
const oldWords = normalizeSrdText(old);
const newWords = normalizeSrdText(current);
const evidence: Record<string, { name?: string; body?: string }> = {};
for (const row of rows) {
	const name = normalizeSrdText(row.name);
	const expression = new RegExp("(?<![\\p{L}\\p{N}])" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?![\\p{L}\\p{N}])", "u");
	const fields: { name?: string; body?: string } = {};
	if (expression.test(oldWords) && expression.test(newWords)) fields.name = sha256(row.name);
	if (row.type === "spell") {
		const { body } = dnd5r.SpellEntryData.parse(row.data);
		const text = body ? normalizeSrdText(body) : "";
		if (body && text && [oldSpells, newSpells].every((sections) =>
			normalizeSrdText(sections.get(name) ?? "").includes(text),
		)) fields.body = sha256(body);
	}
	if (fields.name || fields.body) evidence[row.id] = fields;
}
await Bun.write(new URL("../src/rules/dnd5r/content-import/chm-evidence.json", import.meta.url), JSON.stringify(evidence) + "\n");
