import { createHash } from "node:crypto";
import { CONTENT_PACK_FORMAT_VERSION } from "@cogm/shared";
import { unzipSync } from "fflate";
import { convertMarkdown } from "./markdown";

export const DAGGERHEART_SRD_REVISION =
	"45906641256d9792ef377aaa0485f5e1672436dc";
const PACK_VERSION = "2.0.1";
const repository = "https://github.com/ZZZZzzzzac/Daggerheart_SRD";
const sourceDigests: Record<string, string> = {
	CN: "ae7cbdae0576192f52b00f7d3dfb698442a98c8db618635584b4c25e512b02a1",
	EN: "9ee28ae3ed21ff2e55ad27dcbdb1bbbd9063c794e62632543ccdbd045c6063ea",
};
const sourcePath = /^(?:Daggerheart_SRD[^/]*\/)?src\/DH-SRD-(CN|EN)\.md$/;
const sha256 = (bytes: Uint8Array | string) =>
	createHash("sha256").update(bytes).digest("hex");
const attribution =
	"This product includes materials from the Daggerheart System Reference Document 2.0, © Critical Role, LLC. under the terms of the Darrington Press Community Gaming (DPCGL) License. More information can be found at https://www.daggerheart.com. Previous modifications: ZZZZzzzzac and community contributors translated and formatted the document in Chinese.";

export class DaggerheartSrdImporter {
	readonly id = "daggerheart-srd";
	readonly ruleId = "daggerheart";
	readonly label = "匕首之心 SRD 内容包";
	readonly remoteSource = {
		url: `https://codeload.github.com/ZZZZzzzzac/Daggerheart_SRD/zip/${DAGGERHEART_SRD_REVISION}`,
		revision: DAGGERHEART_SRD_REVISION,
	};

	accepts(files: readonly { name: string; data: Uint8Array }[]) {
		const source = files[0];
		if (files.length !== 1 || !source || !/\.zip$/i.test(source.name))
			return false;
		const languages = new Set<string>();
		try {
			unzipSync(source.data, {
				filter: (file) => {
					const lang = sourcePath.exec(file.name)?.[1];
					if (lang) languages.add(lang);
					return false;
				},
			});
		} catch {
			return false;
		}
		return languages.has("CN") && languages.has("EN");
	}

	async convert(files: readonly { data: Uint8Array }[]) {
		const data = files[0]?.data;
		if (!data || data.byteLength > 100 * 1024 * 1024)
			throw new Error("Invalid source archive size");
		const archive = unzipSync(data, {
			filter: (file) =>
				sourcePath.test(file.name) && file.originalSize <= 12 * 1024 * 1024,
		});
		const documents = new Map<string, Uint8Array>();
		for (const [path, bytes] of Object.entries(archive)) {
			const lang = sourcePath.exec(path)?.[1];
			if (
				!lang ||
				!sourceDigests[lang] ||
				documents.has(lang) ||
				sha256(bytes) !== sourceDigests[lang]
			) {
				throw new Error(
					"Archive does not match the pinned Daggerheart SRD source",
				);
			}
			documents.set(lang, bytes);
		}
		const chinese = documents.get("CN");
		if (!chinese || !documents.has("EN"))
			throw new Error(
				"Pinned Chinese and English Markdown documents are required",
			);
		const text = new TextDecoder("utf-8", { fatal: true }).decode(chinese);
		const { entries, failures } = convertMarkdown(text);
		if (!entries.length)
			throw new Error("No entries found in the source document");
		const countsByType: Record<string, number> = {};
		for (const { type } of entries)
			countsByType[type] = (countsByType[type] ?? 0) + 1;
		return {
			manifest: {
				formatVersion: CONTENT_PACK_FORMAT_VERSION,
				id: this.id,
				ruleId: this.ruleId,
				name: "匕首之心 SRD 2.0",
				version: PACK_VERSION,
				kind: "content",
				language: "zh-CN",
				entryTypes: Object.keys(countsByType),
				license: {
					name: "Darrington Press Community Gaming License 2.0",
					attribution,
					url: "https://darringtonpress.com/wp-content/uploads/2026/08/DPCGL_2.0_AUG_26_2026.pdf",
					srdUrl: "https://www.daggerheart.com/srd/",
				},
				source: {
					name: "ZZZZzzzzac/Daggerheart_SRD",
					url: repository,
					revision: DAGGERHEART_SRD_REVISION,
				},
				conversion: { countsByType, failures },
			},
			entries: entries.map((value) => ({
				value,
				source: `src/DH-SRD-CN.md#${value.id}`,
			})),
			assets: new Map<string, Uint8Array>(),
			failures: [],
			digest: `sha256:${sha256(`${PACK_VERSION}:${sha256(chinese)}`)}`,
		};
	}
}
