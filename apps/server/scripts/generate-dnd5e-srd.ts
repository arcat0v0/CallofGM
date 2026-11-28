import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	CONTENT_PACK_FORMAT_VERSION,
	ContentPackManifest,
	dnd5e,
} from "@cogm/shared";
import { strToU8, zipSync } from "fflate";
import { NativeCogmpackImporter } from "../src/modules/content-packs";
import {
	FiveEBitsDnd5eImporter,
	foundryConverter,
} from "../src/rules/dnd5e/content-import";
import {
	convertDocuments,
	readFiles,
	record,
	slug,
	text,
} from "../src/rules/dnd5e/content-import/common";
import { hasFoundrySrdLicense } from "../src/rules/dnd5e/content-import/fvtt";

const foundry = {
	repository: "foundryvtt/dnd5e",
	revision: "7cc004e7c1d99ed37c83fec81e28c48f17e28b07",
}; // release-5.2.4
const bits = {
	repository: "5e-bits/5e-database",
	revision: "a6212beb4b278917c2cff41c2b04c4ef4f3e0d6f",
};
const officialSha256 =
	"2504d2a0abb0a4d491a939be4f17910a2dde0312570ab8d208080225ccf0a1f0";
const output = join(import.meta.dir, "../content/dnd5e-srd");
const foundryPacks = [
	"monsters",
	"classes",
	"subclasses",
	"classfeatures",
	"items",
	"backgrounds",
	"races",
	"spells",
	"tradegoods",
];
function appearsInSrd(source: string, name: string, official: string) {
	const nameKey = slug(name);
	const has = (key: string) => official.includes("-" + key + "-");
	if (has(nameKey)) return true;
	// The SRD Armor table drops the "-armor" naming suffix on these base items.
	return ["items/armor/half-plate-armor.yml", "items/armor/splint-armor.yml"].includes(source) &&
		has(nameKey.replace(/-armor$/, ""));
}

async function download(url: string, file: string) {
	const response = await fetch(url, { signal: AbortSignal.timeout(60000) });
	if (!response.ok) throw new Error(response.status + " " + url);
	await Bun.write(file, response);
}

function run(command: string[]) {
	const result = Bun.spawnSync(command, { stderr: "inherit" });
	if (result.exitCode !== 0)
		throw new Error("Command failed: " + command.join(" "));
	return result.stdout.toString();
}

async function checkout(
	root: string,
	{ repository, revision }: typeof foundry,
) {
	await mkdir(root);
	const archive = join(root, "source.tar.gz");
	await download(
		"https://codeload.github.com/" + repository + "/tar.gz/" + revision,
		archive,
	);
	run(["tar", "-xzf", archive, "--strip-components=1", "-C", root]);
}

async function read(root: string, pattern: string) {
	const paths = [
		...new Bun.Glob(pattern).scanSync({ cwd: root, onlyFiles: true }),
	].sort();
	return await Promise.all(
		paths.map(async (name) => ({
			name,
			data: await Bun.file(join(root, name)).bytes(),
		})),
	);
}

async function archive(destination: string) {
	const files = [
		{
			name: "manifest.json",
			data: await Bun.file(join(output, "manifest.json")).bytes(),
		},
		...(await read(output, "entries/*.jsonl")),
	];
	const mtime = new Date("2000-01-01T00:00:00Z");
	const zip = zipSync(
		Object.fromEntries(files.map(({ name, data }) => [name, data])),
		{ mtime },
	);
	const native = await new NativeCogmpackImporter().convert([
		{ name: destination + ".cogmpack", data: zip },
	]);
	const manifest = ContentPackManifest.parse(native.manifest);
	if (
		native.failures.length ||
		!native.entries.length ||
		manifest.id !== "dnd5e-srd"
	)
		throw new Error("生成的内容包校验失败");
	await Bun.write(destination, zip);
	console.log(destination + " (" + zip.length + " bytes)");
}

async function generate() {
	const temp = await mkdtemp(join(tmpdir(), "cogm-dnd5e-"));
	try {
		const fvttRoot = join(temp, "foundry");
		const bitsRoot = join(temp, "bits");
		const pdf = join(temp, "srd.pdf");
		await Promise.all([
			checkout(fvttRoot, foundry),
			checkout(bitsRoot, bits),
			download(dnd5e.SRD_URL, pdf),
		]);
		const sha256 = createHash("sha256")
			.update(await Bun.file(pdf).bytes())
			.digest("hex");
		if (sha256 !== officialSha256)
			throw new Error("SRD 5.1 PDF 校验和不匹配: " + sha256);
		// PDF-derived name evidence is an extra gate on top of the per-document 2014 CC grant.
		const officialText = run(["pdftotext", "-raw", pdf, "-"]);
		const official = "-" + slug(officialText) + "-";
		const { documents, failures } = readFiles(
			await read(join(fvttRoot, "packs/_source"), "**/*.yml"),
			true,
		);
		if (failures.length) throw new Error(JSON.stringify(failures));
		const modern = documents.filter(({ source }) =>
			foundryPacks.includes(source.split("/")[0] ?? ""),
		);
		const licensed = modern.filter(({ value }) => hasFoundrySrdLicense(value));
		const excluded = licensed.filter(({ value, source }) => {
			const name = text(record(value).name);
			return !name || !appearsInSrd(source, name, official);
		});
		const excludedDocs = new Set(excluded);
		const included = licensed.filter((document) => !excludedDocs.has(document));
		const selected = convertDocuments(
			included,
			foundryConverter(included, true),
		);
		const bitFiles = await read(join(bitsRoot, "src/2014/en"), "5e-SRD-*.json");
		const bitAudit = await new FiveEBitsDnd5eImporter().convert(bitFiles);
		const bitCoverage = bitAudit.coverage;
		const byName = new Map(
			bitAudit.entries
				.filter(({ value }) => record(value).type === "spell")
				.map(({ value }) => [
					String(record(value).name).toLowerCase(),
					record(record(value).data),
				]),
		);
		const classIds = new Map(
			selected.entries
				.filter(({ value }) => value.type === "class")
				.map(({ value }) => [slug(value.name), value.id]),
		);
		for (const { value } of selected.entries) {
			if (value.type === "species") {
				const race = dnd5e.RACES[slug(value.name)];
				if (race)
					value.data = dnd5e.SpeciesEntryData.parse({
						...record(value.data),
						abilityIncreases: race.abilityIncreases,
					});
			}
			if (value.type !== "spell") continue;
			const bitsSpell = byName.get(value.name.toLowerCase());
			const classes = Array.isArray(bitsSpell?.classes)
				? bitsSpell.classes.flatMap((entry) => {
						const id = text(record(entry).entryId);
						const entryId = id && classIds.get(id);
						return entryId ? [{ entryId }] : [];
					})
				: [];
			value.data = dnd5e.SpellEntryData.parse({
				...record(value.data),
				classes,
			});
		}
		if (!bitCoverage || !selected.entries.length)
			throw new Error("No SRD entries converted");
		const entryTypes = Object.keys(selected.coverage.countsByType).sort();
		const manifest = ContentPackManifest.parse({
			formatVersion: CONTENT_PACK_FORMAT_VERSION,
			id: "dnd5e-srd",
			ruleId: "dnd5e",
			kind: "content",
			language: "en",
			version: "1.0.0",
			name: "D&D 2014 SRD 5.1",
			description:
				"Structured SRD 5.1 entries adapted from the Foundry VTT D&D 5e system.",
			license: {
				name: "CC-BY-4.0",
				attribution: dnd5e.SRD_ATTRIBUTION,
				url: "https://creativecommons.org/licenses/by/4.0/legalcode",
			},
			source: {
				name:
					foundry.repository +
					" (data); " +
					bits.repository +
					" (spell class indexes and coverage audit)",
				revision: foundry.revision + "+" + bits.revision,
				url:
					"https://github.com/" +
					foundry.repository +
					"/tree/" +
					foundry.revision,
			},
			entryTypes,
		});
		const entries = join(output, "entries");
		await mkdir(entries, { recursive: true });
		for (const old of await readdir(entries)) {
			if (
				old.endsWith(".jsonl") &&
				!entryTypes.some((type) => old === type + ".jsonl")
			)
				await rm(join(entries, old));
		}
		const sorted = selected.entries
			.map(({ value }) => value)
			.sort(({ id: left }, { id: right }) =>
				left < right ? -1 : left === right ? 0 : 1,
			);
		const canonical = (name: string) => slug(name);
		const byType = (type: string) =>
			Object.fromEntries(
				sorted
					.filter((row) => row.type === type)
					.map((row) => [canonical(row.name), row.id]),
			);
		const classNames = new Map(
			sorted
				.filter((row) => row.type === "class")
				.map((row) => [row.id, canonical(row.name)]),
		);
		const equipment = byType("equipment");
		const armor = Object.fromEntries(Object.keys(dnd5e.ARMORS).flatMap((id) => {
			const entryId = equipment[id] ?? equipment[id + "-armor"];
			return entryId ? [[id, entryId]] : [];
		}));
		const species = byType("species");
		const spellRows = Object.fromEntries(
			sorted
				.filter((row) => row.type === "spell")
				.map((row) => {
					const data = dnd5e.SpellEntryData.parse(row.data);
					return [
						canonical(row.name),
						{
							name: row.name,
							level: data.level,
							school: data.school,
							classes: (data.classes ?? []).flatMap(
								(entry) => classNames.get(entry.entryId) ?? [],
							),
						},
					];
				}),
		);
		const aliases = {
			classId: byType("class"),
			speciesId: species,
			backgroundId: byType("background"),
			armorId: armor,
			weaponIds: byType("weapon"),
			spellIds: byType("spell"),
			creatureId: byType("monster"),
		};
		const generated = join(
			import.meta.dir,
			"../../../packages/shared/src/rules/dnd5e",
		);
		await Bun.write(
			join(generated, "legacy-catalog-ids.ts"),
			"// Generated by generate-dnd5e-srd.ts.\nexport const legacyCatalogIds = " +
				JSON.stringify(aliases, null, "\t") +
				" as const;\n",
		);
		await Bun.write(
			join(generated, "srd-spells.ts"),
			"// Generated by generate-dnd5e-srd.ts.\nexport const SRD_SPELLS = " +
				JSON.stringify(spellRows, null, "\t") +
				" as const;\n",
		);
		const payload = entryTypes.map(
			(type) =>
				[
					type,
					sorted
						.filter((entry) => entry.type === type)
						.map((entry) => JSON.stringify(entry))
						.join("\n") + "\n",
				] as const,
		);
		const manifestText = JSON.stringify(manifest, null, "\t") + "\n";
		await Bun.write(join(output, "manifest.json"), manifestText);
		for (const [type, jsonl] of payload)
			await Bun.write(join(entries, type + ".jsonl"), jsonl);
		const size =
			Buffer.byteLength(manifestText) +
			payload.reduce((sum, [, data]) => sum + Buffer.byteLength(data), 0);
		const failureLines = (entries: typeof selected.failures) =>
			entries.length
				? entries
						.map(
							({ entryId, line, issues }) =>
								"- " +
								(entryId ?? "Unknown entry") +
								" (line " +
								(line ?? "?") +
								"): " +
								issues.join("; ").replace(/\s+/g, " ").replaceAll("<", "&lt;"),
						)
						.join("\n")
				: "None.";
		const allTypes = [
			...new Set([...entryTypes, ...Object.keys(bitCoverage.countsByType)]),
		].sort();
		await Bun.write(
			join(output, "coverage.md"),
			[
				"# D&D 2014 SRD 5.1 import coverage",
				"",
				"- Foundry VTT data: https://github.com/" +
					foundry.repository +
					"/tree/" +
					foundry.revision,
				"- 5e-bits conversion audit: https://github.com/" +
					bits.repository +
					"/tree/" +
					bits.revision +
					"/src/2014/en",
				"- Official SRD: " + dnd5e.SRD_URL,
				"",
				"Foundry candidates require the legacy pack location, the per-document 2014 and CC-BY-4.0 flags, and a name present in the official PDF (the Armor table confirms the abbreviated Half Plate and Splint labels). Legacy documents without a matching name are excluded conservatively, including Foundry helper entries. Embedded monster items also require the 2014 and CC-BY-4.0 flags. Artwork is excluded.",
				"The official PDF is used to gate inclusion. Spell class relationships use structured 2014 5e-bits membership matched against the licensed Foundry class and spell entries.",
				"The 5e-bits repository declares OGL 1.0a for the underlying material and does not supply per-entry CC-BY/SRD 5.1 flags. Its conversions are counted for audit. The CC-BY artifact contains Foundry and official-SRD material only.",
				"",
				"| Type | Pack (Foundry) | 5e-bits converted |",
				"| --- | ---: | ---: |",
				...allTypes.map(
					(type) =>
						"| " +
						type +
						" | " +
						(selected.coverage.countsByType[type] ?? 0) +
						" | " +
						(bitCoverage.countsByType[type] ?? 0) +
						" |",
				),
				"",
				"Pack size: " +
					size +
					" bytes of manifest and JSONL. Entries: " +
					sorted.length +
					".",
				"",
				"Legacy Foundry documents: " +
					modern.length +
					"; without 2014 CC-BY flags: " +
					(modern.length - licensed.length) +
					"; names absent from the PDF text: " +
					excluded.length +
					".",
				"Skipped auxiliary 5e-bits records: " + bitCoverage.skipped + ".",
				"",
				"## Foundry conversion failures (" + selected.failures.length + ")",
				"",
				failureLines(selected.failures),
				"",
				"## 5e-bits conversion failures (" + bitCoverage.failures.length + ")",
				"",
				failureLines(bitCoverage.failures),
				"",
				"## Foundry documents excluded by the name check",
				"",
				...excluded.map(({ source }) => "- " + source),
				"",
			].join("\n"),
		);
		console.log(
			"Generated " +
				sorted.length +
				" entries (" +
				size +
				" bytes) at " +
				output,
		);
	} finally {
		await rm(temp, { recursive: true, force: true });
	}
}

const [mode, destination, extra] = Bun.argv.slice(2);
if (mode === "--archive" && destination && !extra) await archive(destination);
else if (!mode) await generate();
else
	throw new Error(
		"Usage: bun apps/server/scripts/generate-dnd5e-srd.ts [--archive output.cogmpack]",
	);
