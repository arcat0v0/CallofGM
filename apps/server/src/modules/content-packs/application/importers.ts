import { createHash } from "node:crypto";
import {
	CONTENT_PACK_FORMAT_VERSION,
	type ContentEntryFailure,
} from "@cogm/shared";
import { type UnzipFileInfo, unzipSync } from "fflate";
import {
	ContentPackInvalidError,
	ContentPackTooLargeError,
} from "../domain/errors";
import type {
	ContentImportFile,
	ConvertedContentPack,
} from "./converted-pack";

export type { ContentImportFile, ConvertedContentPack };

/** 远程源安装（P3 起用于匕首之心）：由服务端拉取指定 revision 后交给 convert。P1 只定义接口。 */
export interface ContentRemoteSource {
	url: string;
	revision: string;
}

export interface ContentImporter {
	id: string;
	/** 该导入器适用的规则；"*" 表示不限规则（原生 .cogmpack） */
	ruleId: string;
	label: string;
	remoteSource?: ContentRemoteSource;
	accepts(files: readonly ContentImportFile[]): boolean;
	convert(files: readonly ContentImportFile[]): Promise<ConvertedContentPack>;
}

/** 导入器注册表，按 ruleId 分组；"*" 组对所有规则可用 */
export class ContentImporterRegistry {
	private readonly byRule = new Map<string, ContentImporter[]>();

	register(importer: ContentImporter): void {
		const group = this.byRule.get(importer.ruleId) ?? [];
		if (group.some((item) => item.id === importer.id)) {
			throw new Error(`Duplicate content importer: ${importer.id}`);
		}
		group.push(importer);
		this.byRule.set(importer.ruleId, group);
	}

	/** 规则专属导入器优先，其后是通用导入器 */
	candidates(ruleId?: string): ContentImporter[] {
		return [
			...(ruleId ? (this.byRule.get(ruleId) ?? []) : []),
			...(this.byRule.get("*") ?? []),
		];
	}

	list(): ContentImporter[] {
		return [...this.byRule.values()].flat();
	}

	find(
		files: readonly ContentImportFile[],
		ruleId?: string,
	): ContentImporter | null {
		const pool = ruleId ? this.candidates(ruleId) : this.list();
		return pool.find((importer) => importer.accepts(files)) ?? null;
	}
}

const MAX_ARCHIVE_BYTES = 100 * 1024 * 1024;
const MAX_TOTAL_BYTES = 400 * 1024 * 1024;
const MAX_FILE_BYTES = 30 * 1024 * 1024;
const MAX_ENTRY_FILES = 400;
const MAX_ASSETS = 5000;
const ASSET_EXTENSIONS = /\.(?:png|jpe?g|webp|gif|avif)$/i;
const ENTRY_FILE = /^entries\/([a-zA-Z][a-zA-Z0-9_-]{0,31})\.jsonl$/;

function isSafePath(name: string): boolean {
	if (!name || name.includes("\\") || name.startsWith("/")) return false;
	return name
		.split("/")
		.every((part, index, parts) =>
			index === parts.length - 1 && name.endsWith("/")
				? part === ""
				: part !== "" && part !== "." && part !== "..",
		);
}

function isAllowedPath(name: string): boolean {
	if (!isSafePath(name)) return false;
	if (name.endsWith("/")) return true;
	if (name === "manifest.json") return true;
	if (ENTRY_FILE.test(name)) return true;
	return name.startsWith("assets/") && ASSET_EXTENSIONS.test(name);
}

/** 原生 `.cogmpack`（zip）导入器：manifest.json + entries/<type>.jsonl + 可选 assets/ */
export class NativeCogmpackImporter implements ContentImporter {
	readonly id = "cogmpack";
	readonly ruleId = "*";
	readonly label = "CoGM 内容包 (.cogmpack)";

	accepts(files: readonly ContentImportFile[]): boolean {
		return files.length === 1 && /\.cogmpack$/i.test(files[0]?.name ?? "");
	}

	async convert(
		files: readonly ContentImportFile[],
	): Promise<ConvertedContentPack> {
		const archive = files[0]?.data;
		if (!archive) throw new ContentPackInvalidError("缺少内容包文件");
		if (archive.byteLength > MAX_ARCHIVE_BYTES)
			throw new ContentPackTooLargeError();

		let totalBytes = 0;
		let fileCount = 0;
		let rejected: string | null = null;
		let unzipped: Record<string, Uint8Array>;
		try {
			unzipped = unzipSync(archive, {
				filter: (file: UnzipFileInfo) => {
					fileCount += 1;
					if (fileCount > MAX_ENTRY_FILES + MAX_ASSETS + 2) {
						rejected ??= "内容包文件数量过多";
						return false;
					}
					if (!isAllowedPath(file.name)) {
						rejected ??= `内容包包含不允许的文件：${file.name}`;
						return false;
					}
					const size = file.originalSize ?? 0;
					if (size > MAX_FILE_BYTES) {
						rejected ??= `内容包文件 ${file.name} 超过大小限制`;
						return false;
					}
					totalBytes += size;
					if (totalBytes > MAX_TOTAL_BYTES) {
						rejected ??= "内容包解压后超过大小限制";
						return false;
					}
					return true;
				},
			});
		} catch (error) {
			throw new ContentPackInvalidError("无法解压内容包", {
				reason: error instanceof Error ? error.message : String(error),
			});
		}
		if (rejected) throw new ContentPackInvalidError(rejected);

		const manifestBytes = unzipped["manifest.json"];
		if (!manifestBytes) throw new ContentPackInvalidError("内容包缺少 manifest.json");
		let manifest: unknown;
		try {
			manifest = JSON.parse(new TextDecoder().decode(manifestBytes));
		} catch {
			throw new ContentPackInvalidError("manifest.json 不是有效 JSON");
		}
		if (
			typeof manifest === "object" &&
			manifest !== null &&
			(manifest as { formatVersion?: unknown }).formatVersion !==
				CONTENT_PACK_FORMAT_VERSION
		) {
			throw new ContentPackInvalidError("不支持的内容包格式版本");
		}

		const entries: ConvertedContentPack["entries"] = [];
		const failures: ContentEntryFailure[] = [];
		const assets = new Map<string, Uint8Array>();
		for (const [name, data] of Object.entries(unzipped)) {
			if (name.endsWith("/")) continue;
			if (name.startsWith("assets/")) {
				assets.set(name, data);
				continue;
			}
			if (!ENTRY_FILE.test(name)) continue;
			const text = new TextDecoder().decode(data);
			for (const [index, line] of text.split(/\r?\n/).entries()) {
				if (line.trim() === "") continue;
				try {
					entries.push({
						value: JSON.parse(line),
						source: `${name}:${index + 1}`,
					});
				} catch {
					failures.push({
						entryId: null,
						type: null,
						line: index + 1,
						issues: [`${name} 第 ${index + 1} 行不是有效 JSON`],
					});
				}
			}
		}
		return {
			manifest,
			entries,
			assets,
			failures,
			digest: `sha256:${createHash("sha256").update(archive).digest("hex")}`,
		};
	}
}
