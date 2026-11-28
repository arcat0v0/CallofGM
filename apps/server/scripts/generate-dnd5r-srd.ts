import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	CONTENT_PACK_FORMAT_VERSION,
	ContentPackManifest,
	dnd5r,
} from "@cogm/shared";
import { strToU8, zipSync } from "fflate";
import { NativeCogmpackImporter } from "../src/modules/content-packs";
import {
	FiveEBitsDnd5rImporter,
	foundryConverter,
} from "../src/rules/dnd5r/content-import";
import {
	convertDocuments,
	readFiles,
	record,
	slug,
	text,
} from "../src/rules/dnd5r/content-import/common";
import { hasFoundrySrdLicense } from "../src/rules/dnd5r/content-import/fvtt";

const foundry = {
	repository: "foundryvtt/dnd5e",
	revision: "7cc004e7c1d99ed37c83fec81e28c48f17e28b07",
}; // release-5.2.4
const bits = {
	repository: "5e-bits/5e-database",
	revision: "a6212beb4b278917c2cff41c2b04c4ef4f3e0d6f",
};
const officialSha256 =
	"8974902d109d6e63672d7c490bde9ccf052410503d9cfa768237154fbc5e3d87";
const output = join(import.meta.dir, "../content/dnd5r-srd");
const foundryPacks = [
	"actors24",
	"classes24",
	"equipment24",
	"feats24",
	"origins24",
	"spells24",
];

// Foundry splits SRD species choices into separate species and trait documents.
const speciesEvidence: Record<string, readonly string[]> = {
	"elf-drow.yml": ["Elven Lineages", "Drow"],
	"elf-high.yml": ["Elven Lineages", "High Elf"],
	"elf-wood.yml": ["Elven Lineages", "Wood Elf"],
	"gnome-forest.yml": ["Gnomish Lineage", "Forest Gnome"],
	"gnome-rock.yml": ["Gnomish Lineage", "Rock Gnome"],
	"tiefling-abyssal.yml": ["Fiendish Legacies", "Abyssal"],
	"tiefling-chthonic.yml": ["Fiendish Legacies", "Chthonic"],
	"tiefling-infernal.yml": ["Fiendish Legacies", "Infernal"],
	"elven-lineage-drow.yml": ["Elven Lineages", "Drow"],
	"elven-lineage-high-elf.yml": ["Elven Lineages", "High Elf"],
	"elven-lineage-wood-elf.yml": ["Elven Lineages", "Wood Elf"],
	"gnomish-lineage-forest.yml": ["Gnomish Lineage", "Forest Gnome"],
	"gnomish-lineage-rock.yml": ["Gnomish Lineage", "Rock Gnome"],
	"fiendish-legacy-abyssal.yml": ["Fiendish Legacies", "Abyssal"],
	"fiendish-legacy-chthonic.yml": ["Fiendish Legacies", "Chthonic"],
	"fiendish-legacy-infernal.yml": ["Fiendish Legacies", "Infernal"],
};

function appearsInSrd(source: string, name: string, official: string) {
	const has = (term: string) => official.includes("-" + slug(term) + "-");
	if (has(name)) return true;
	const file = source.split("/").at(-1) ?? "";
	return (
		source.startsWith("origins24/species/") &&
		Object.hasOwn(speciesEvidence, file) &&
		speciesEvidence[file]!.every(has)
	);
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
		manifest.id !== "dnd5r-srd"
	)
		throw new Error("生成的内容包校验失败");
	await Bun.write(destination, zip);
	console.log(destination + " (" + zip.length + " bytes)");
}

async function generate() {
	const temp = await mkdtemp(join(tmpdir(), "cogm-dnd5r-"));
	try {
		const fvttRoot = join(temp, "foundry");
		const bitsRoot = join(temp, "bits");
		const pdf = join(temp, "srd.pdf");
		await Promise.all([
			checkout(fvttRoot, foundry),
			checkout(bitsRoot, bits),
			download(dnd5r.SRD_URL, pdf),
		]);
		const sha256 = createHash("sha256")
			.update(await Bun.file(pdf).bytes())
			.digest("hex");
		if (sha256 !== officialSha256)
			throw new Error("SRD 5.2.1 PDF 校验和不匹配: " + sha256);
		// PDF-derived name evidence is an extra gate on top of the per-document 2024 CC grant.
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
		const classIds = new Map(
			selected.entries
				.filter(({ value }) => value.type === "class")
				.map(({ value }) => [value.name.toLowerCase(), value.id]),
		);
		for (const { value } of selected.entries) {
			if (value.type === "spell") {
				const header = new RegExp(
					"(?:^|\\n)" +
						RegExp.escape(value.name) +
						"\\n(?:Level \\d+ [A-Za-z]+|[A-Za-z]+ Cantrip) \\(([^)]{1,150})\\)",
					"m",
				);
				const match = officialText.match(header);
				const classes = (match?.[1] ?? "").split(",").flatMap((name) => {
					const entryId = classIds.get(name.trim().toLowerCase());
					return entryId ? [{ entryId }] : [];
				});
				value.data = dnd5r.SpellEntryData.parse({
					...record(value.data),
					classes,
				});
			}
			if (value.type === "species" && value.name === "Dwarf")
				value.data = dnd5r.SpeciesEntryData.parse({
					...record(value.data),
					hpPerLevel: 1,
					resistances: ["poison"],
				});
		}
		// These legacy choices are the SRD parent species, before selecting a lineage.
		for (const [name, sizes] of [
			["Elf", ["medium"]],
			["Gnome", ["small"]],
			["Tiefling", ["small", "medium"]],
		] as const) {
			if (!officialText.includes("\n" + name + "\n"))
				throw new Error("Missing official species: " + name);
			const data = dnd5r.SpeciesEntryData.parse({
				sizes: [...sizes],
				creatureType: "humanoid",
				movement: { walk: 30 },
				darkvision: 60,
				body: "See the lineages in the System Reference Document 5.2.1.",
			});
			selected.entries.push({
				source: "SRD 5.2.1",
				value: {
					id: "srd-" + slug(name),
					name,
					type: "species",
					tags: [],
					data,
				},
			});
			selected.coverage.countsByType.species =
				(selected.coverage.countsByType.species ?? 0) + 1;
		}
		// The Foundry Ice Knife document lacks a license flag. Use the official CC text.
		const iceKnife = officialText
			.match(/\nIce Knife\nLevel 1 Conjuration[^]*?(?=\nIce Storm\n)/)?.[0]
			.trim();
		if (!iceKnife) throw new Error("Missing official Ice Knife text");
		const iceKnifeData = dnd5r.SpellEntryData.parse({
			level: 1,
			school: "conjuration",
			body: iceKnife,
			classes: ["druid", "sorcerer", "wizard"].map((name) => ({
				entryId: classIds.get(name),
			})),
			activation: { type: "action" },
			range: { type: "distance", value: 60, unit: "foot" },
			duration: { unit: "instant" },
			components: {
				somatic: true,
				material: { description: "A drop of water or a piece of ice" },
			},
			activities: [
				{
					id: "shard",
					type: "attack",
					attack: { type: "ranged", source: "spell" },
					damage: [{ type: "piercing", formula: "1d10" }],
					consumption: [{ type: "spellSlot", amount: 1 }],
				},
				{
					id: "burst",
					type: "save",
					save: { abilities: ["dex"], onSuccess: "none" },
					damage: [
						{
							type: "cold",
							formula: "2d6",
							scaling: { type: "spellLevel", formula: "1d6" },
						},
					],
				},
			],
		});
		selected.entries.push({
			source: "SRD 5.2.1",
			value: {
				id: "srd-ice-knife",
				name: "Ice Knife",
				type: "spell",
				tags: [],
				data: iceKnifeData,
			},
		});
		selected.coverage.countsByType.spell =
			(selected.coverage.countsByType.spell ?? 0) + 1;
		const bitFiles = await read(join(bitsRoot, "src/2024/en"), "5e-SRD-*.json");
		const bitCoverage = (await new FiveEBitsDnd5rImporter().convert(bitFiles))
			.coverage;
		if (!bitCoverage || !selected.entries.length)
			throw new Error("No SRD entries converted");
		const entryTypes = Object.keys(selected.coverage.countsByType).sort();
		const manifest = ContentPackManifest.parse({
			formatVersion: CONTENT_PACK_FORMAT_VERSION,
			id: "dnd5r-srd",
			ruleId: "dnd5r",
			kind: "content",
			language: "en",
			version: "1.3.0",
			name: "D&D 2024 SRD 5.2.1",
			description:
				"Structured SRD 5.2.1 entries adapted from the Foundry VTT D&D 5e system.",
			license: {
				name: "CC-BY-4.0",
				attribution: dnd5r.SRD_ATTRIBUTION,
				url: "https://creativecommons.org/licenses/by/4.0/legalcode",
			},
			source: {
				name:
					foundry.repository +
					" (data); " +
					bits.repository +
					" (coverage audit)",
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
				"# D&D 2024 SRD 5.2.1 import coverage",
				"",
				"- Foundry VTT data: https://github.com/" +
					foundry.repository +
					"/tree/" +
					foundry.revision,
				"- 5e-bits conversion audit: https://github.com/" +
					bits.repository +
					"/tree/" +
					bits.revision +
					"/src/2024/en",
				"- Official SRD: " + dnd5r.SRD_URL,
				"",
				"Foundry candidates require the modern pack location, the per-document 2024 and CC-BY-4.0 flags, and a name present in the official PDF or a documented match to an official species variant. Modern documents without a matching name are excluded conservatively, including Foundry helper entries. Embedded monster items also require the 2024 and CC-BY-4.0 flags. Artwork is excluded.",
				"The official PDF supplies missing Ice Knife and the Elf, Gnome and Tiefling parent species for legacy sheets.",
				"The 5e-bits repository declares OGL 1.0a for the underlying material and does not supply per-entry CC-BY/SRD 5.2.1 flags. Its conversions are counted for audit. The CC-BY artifact contains Foundry and official-SRD material only.",
				"",
				"| Type | Pack (Foundry + official supplements) | 5e-bits converted |",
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
				"Modern Foundry documents: " +
					modern.length +
					"; without 2024 CC-BY flags: " +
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
		"Usage: bun apps/server/scripts/generate-dnd5r-srd.ts [--archive output.cogmpack]",
	);
