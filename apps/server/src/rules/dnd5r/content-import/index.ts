import { CONTENT_PACK_FORMAT_VERSION, dnd5r } from "@cogm/shared";
import {
	ContentPackInvalidError,
	ContentPackTooLargeError,
	type ContentImporter,
	type ContentImportFile,
	type ConvertedContentPack,
} from "@/modules/content-packs";
import { bitsConverter } from "./bits";
import {
	convertDocuments,
	importDigest,
	readFiles,
	record,
	text,
	type Located,
} from "./common";
import { foundryDocument, foundryEntry } from "./fvtt";

const maxImportBytes = 100 * 1024 * 1024;
const foundryFile = /\.(?:json|jsonl|ndjson|yaml|yml)$/i;
const bitsFile = /\.json$/i;
const bitsName = /(?:^|\/)5e-SRD-[a-z-]+\.json$/i;

function preview(file: ContentImportFile) {
	return new TextDecoder().decode(file.data.subarray(0, 16384));
}

export function foundryConverter(
	documents: readonly Located[],
	requireSrdLicense = false,
) {
	const classIds = new Map(
		documents.flatMap(({ value }) => {
			let row;
			try {
				row = foundryDocument(value);
			} catch {
				return [];
			}
			const identifier = text(record(row.system).identifier);
			const id = text(row._id);
			return row.type === "class" && id && identifier
				? [[identifier, id] as const]
				: [];
		}),
	);
	return (value: unknown) => foundryEntry(value, requireSrdLicense, classIds);
}

abstract class DndContentImporter implements ContentImporter {
	readonly ruleId = "dnd5r";
	abstract readonly id: string;
	abstract readonly label: string;
	abstract accepts(files: readonly ContentImportFile[]): boolean;
	protected abstract parse(
		files: readonly ContentImportFile[],
	): ReturnType<typeof convertDocuments>;

	async convert(
		files: readonly ContentImportFile[],
	): Promise<ConvertedContentPack> {
		if (!files.length) throw new ContentPackInvalidError("缺少导入文件");
		if (
			files.reduce((total, file) => total + file.data.length, 0) >
			maxImportBytes
		)
			throw new ContentPackTooLargeError();
		const { entries, coverage, failures } = this.parse(files);
		const entryTypes = Object.keys(coverage.countsByType);
		if (!entryTypes.length && !failures.length)
			throw new ContentPackInvalidError("没有可导入的 2024 条目");
		const hash = importDigest(files);
		return {
			manifest: {
				formatVersion: CONTENT_PACK_FORMAT_VERSION,
				id: this.id + "-" + hash.slice(0, 16),
				name: this.label,
				version: "1.0.0",
				ruleId: this.ruleId,
				kind: "content",
				language: "en",
				license: {
					name: "User-supplied content; see original source",
					attribution:
						"Uploaded third-party material remains subject to its original terms. SRD terms where applicable: " +
						dnd5r.SRD_ATTRIBUTION,
				},
				entryTypes: entryTypes.length ? entryTypes : ["reference"],
			},
			entries,
			failures,
			coverage,
			warnings: entries.flatMap(({ value }) => {
				const body = record(value.data).body;
				return typeof body === "string" && body.includes("require manual resolution")
					? [value.name + ": unsupported automation was omitted"] : [];
			}).slice(0, 100),
			assets: new Map(),
			digest: "sha256:" + hash,
		};
	}
}

export class FoundryDnd5rImporter extends DndContentImporter {
	readonly id = "fvtt-dnd5r";
	readonly label = "Foundry VTT D&D 2024";

	accepts(files: readonly ContentImportFile[]) {
		return (
			files.length > 0 &&
			files.every((file) => foundryFile.test(file.name)) &&
			files.some(
				(file) =>
					/\.(?:ya?ml|ndjson|jsonl)$/i.test(file.name) ||
					/"!(?:items|actors|folders)!|"system"\s*:|"systemId"\s*:\s*"dnd5e"/.test(
						preview(file),
					),
			)
		);
	}

	protected parse(files: readonly ContentImportFile[]) {
		const { documents, failures } = readFiles(files, true);
		return convertDocuments(documents, foundryConverter(documents), failures);
	}
}

export class FiveEBitsDnd5rImporter extends DndContentImporter {
	readonly id = "5e-bits-dnd5r";
	readonly label = "5e-bits D&D 2024";

	accepts(files: readonly ContentImportFile[]) {
		return (
			files.length > 0 &&
			files.every((file) => bitsFile.test(file.name)) &&
			files.some(
				(file) =>
					bitsName.test(file.name) || /"\/api\/2024\//.test(preview(file)),
			)
		);
	}

	protected parse(files: readonly ContentImportFile[]) {
		const { documents, failures } = readFiles(files);
		return convertDocuments(documents, bitsConverter(documents), failures);
	}
}
