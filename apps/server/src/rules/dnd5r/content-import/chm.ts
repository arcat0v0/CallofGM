import { ContentEntry, ContentPackManifest, type ContentOverlayEntry, dnd5r } from "@cogm/shared";
import { unzipSync } from "fflate";
import type { ContentImportFile, ContentImporter, ConvertedContentPack } from "@/modules/content-packs";
import { ContentPackInvalidError } from "@/modules/content-packs";
import evidenceJson from "./chm-evidence.json";
import { normalizeSrdText, sha256 } from "./chm-evidence";

export const CHM_REVISION = "dec9e054585905b40ab66a12cb12ab13416e822d";
const archiveSha256 = "be712ca2e9db949f5e2cefa21e3175308d32170d3a49ac713931d63888f8778d";
const sourceUrl = "https://github.com/DND5eChm/SRD5.2Chm";
const evidence: Record<string, { name?: string; body?: string }> = evidenceJson;
const decoder = new TextDecoder("gb18030", { fatal: true });

function plain(html: string): string {
	return html.replace(/<!--[\s\S]*?-->/g, "").replace(/<br\b[^>]*>|<\/(?:p|li)>/gi, "\n")
		.replace(/<[^>]+>/g, "").replace(/&(nbsp|amp|quot|lt|gt|apos);/gi, (_all, entity: string) =>
			({ nbsp: " ", amp: "&", quot: '"', lt: "<", gt: ">", apos: "'" })[entity.toLowerCase()] ?? "")
		.split("\n").map((line) => line.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n");
}

function candidateTypes(path: string): string[] {
	if (path.includes("/法术详述/")) return ["spell"];
	if (path.includes("/怪物图鉴2025/")) return ["monster"];
	if (path.includes("/角色职业/")) return ["class", "subclass", "feat"];
	if (path.includes("/角色起源/")) return ["background", "species", "feat"];
	if (path.includes("/专长/")) return ["feat"];
	if (path.includes("/装备/") || path.includes("/7.宝藏/")) return ["weapon", "equipment", "consumable", "tool", "loot", "container"];
	return [];
}

function headings(bytes: Uint8Array) {
	const html = decoder.decode(bytes);
	const tags = [...html.matchAll(/<(h[1-6])\b[^>]*>([\s\S]*?)<\/\1>/gi)];
	return tags.flatMap((tag, index) => {
		const match = /^(\p{Script=Han}[^A-Za-z]*?)\s*[｜|：:]?\s*([A-Za-z][\s\S]*)$/u.exec(plain(tag[2] ?? ""));
		if (!match) return [];
		const name = match[1]!.replace(/[｜|：:]+$/, "").trim();
		const english = normalizeSrdText(match[2]!).toLowerCase();
		const section = html.slice(tag.index + tag[0].length, tags[index + 1]?.index);
		const details = plain(section).split("\n");
		const duration = details.findIndex((line) => line.startsWith("持续时间："));
		const body = duration >= 0 ? details.slice(duration + 1).join("\n") : "";
		return [{ name, english, body }];
	});
}

export class Dnd5rChmImporter implements ContentImporter {
	readonly id = "dnd5r-srd-chm";
	readonly ruleId = "dnd5r";
	readonly label = "D&D 2024 塞壬舵中文覆盖";
	readonly remoteSource = {
		url: "https://codeload.github.com/DND5eChm/SRD5.2Chm/zip/" + CHM_REVISION,
		revision: CHM_REVISION,
	};

	constructor(private readonly readBase: () => Promise<ConvertedContentPack>) {}

	accepts(files: readonly ContentImportFile[]): boolean {
		const file = files[0];
		return files.length === 1 && !!file && /\.zip$/i.test(file.name) && sha256(file.data) === archiveSha256;
	}

	async convert(files: readonly ContentImportFile[]): Promise<ConvertedContentPack> {
		if (!this.accepts(files)) throw new ContentPackInvalidError("请使用锁定提交的塞壬舵 GitHub 源码 ZIP");
		const base = await this.readBase();
		const manifest = ContentPackManifest.parse(base.manifest);
		const pages = unzipSync(files[0]!.data, {
			filter: ({ name }) => /\.html?$/i.test(name) && candidateTypes(name).length > 0,
		});
		const byHeading = new Map<string, Array<ReturnType<typeof headings>[number]>>();
		for (const [path, bytes] of Object.entries(pages)) {
			for (const candidate of headings(bytes)) {
				for (const type of candidateTypes(path)) {
					const key = type + ":" + candidate.english;
					const matches = byHeading.get(key) ?? [];
					matches.push(candidate);
					byHeading.set(key, matches);
				}
			}
		}
		const coverage: Record<string, { matched: number; unmatched: number; skippedForVersionDiff: number; verifiedBodies: number }> = {};
		const entries: ConvertedContentPack["entries"] = [];
		for (const { value } of base.entries) {
			const row = ContentEntry.parse(value);
			const stats = coverage[row.type] ??= { matched: 0, unmatched: 0, skippedForVersionDiff: 0, verifiedBodies: 0 };
			const candidates = byHeading.get(row.type + ":" + normalizeSrdText(row.name).toLowerCase()) ?? [];
			const chosen = candidates[0];
			if (!chosen || candidates.some(({ name, body }) => name !== chosen.name || (row.type === "spell" && body !== chosen.body))) {
				stats.unmatched++;
				continue;
			}
			const verified = evidence[row.id];
			if (verified?.name !== sha256(row.name)) {
				stats.skippedForVersionDiff++;
				continue;
			}
			const entry: ContentOverlayEntry = { id: row.id, type: row.type, name: chosen.name };
			if (row.type === "spell") {
				const { body } = dnd5r.SpellEntryData.parse(row.data);
				if (body && chosen.body && verified.body === sha256(body)) {
					entry.data = { body: chosen.body };
					stats.verifiedBodies++;
				} else if (body && verified.body !== sha256(body)) stats.skippedForVersionDiff++;
			}
			stats.matched++;
			entries.push({ value: entry, source: "entries/" + row.type + ".jsonl:" + (entries.length + 1) });
		}
		if (!entries.length) throw new ContentPackInvalidError("未找到能够核对的塞壬舵条目");
		return {
			manifest: {
				formatVersion: 1, id: this.id, ruleId: manifest.ruleId, kind: "language-overlay",
				name: this.label, version: "1.0.0", language: "zh-CN", priority: 10,
				targetPackId: manifest.id, targetVersionRange: manifest.version,
				entryTypes: [...new Set(entries.map(({ value }) => (value as ContentOverlayEntry).type))],
				source: { name: "塞壬舵 SRD5.2Chm", url: sourceUrl + "/tree/" + CHM_REVISION, revision: CHM_REVISION },
				license: {
					...manifest.license,
					attribution: manifest.license.attribution + "\n中文译文来自威世智慧翻译组及 5E 不全书的塞壬舵 5.2（" + sourceUrl + "），采用 CC BY 4.0。CoGM 对齐 SRD 5.2.1 条目并节选、整理为语言覆盖包。",
				},
			},
			entries, assets: new Map(), failures: [],
			digest: "sha256:" + archiveSha256,
			warnings: Object.entries(coverage).map(([type, stats]) =>
				type + "：匹配 " + stats.matched + "，未匹配 " + stats.unmatched +
				"，版本差异或无法证实一致的字段 " + stats.skippedForVersionDiff + "，核验正文 " + stats.verifiedBodies),
		};
	}
}
