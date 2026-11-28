import {
	ContentEntry,
	type ContentEntryFailure,
	ContentOverlayEntry,
	ContentPackDto,
	ContentPackFailureReport,
	ContentPackInstallReport,
	ContentPackManifest,
} from "@cogm/shared";
import { logger } from "@/platform/logging/logger";
import type { Clock } from "@/platform/ports";
import type { RuleRegistry } from "@/rules/registry";
import {
	ContentPackInUseError,
	ContentPackInvalidError,
	ContentPackNotFoundError,
	ContentPackRuleUnsupportedError,
	ContentPackVersionConflictError,
} from "../domain/errors";
import type { ConvertedContentPack } from "./converted-pack";
import type {
	ContentAssetStore,
	ContentEntryRow,
	ContentPackRepository,
	ContentPackRow,
} from "./ports";

/** 失败明细最多返回的条数；总数仍如实上报 */
const MAX_REPORTED_FAILURES = 50;

export function toContentPackDto(row: ContentPackRow): ContentPackDto {
	const { manifest } = row;
	return {
		id: manifest.id,
		ruleId: row.ruleId,
		name: manifest.name,
		version: manifest.version,
		description: manifest.description ?? null,
		kind: manifest.kind,
		overlayOf: manifest.overlayOf ?? null,
		language: manifest.language,
		license: manifest.license,
		source: manifest.source ?? null,
		conversion: manifest.conversion,
		entryTypes: manifest.entryTypes,
		entryCount: row.entryCount,
		enabled: row.enabled,
		digest: row.digest,
		installedBy: row.installedBy,
		installedAt: row.installedAt,
	};
}

function issueLines(
	issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>,
): string[] {
	return issues
		.slice(0, 8)
		.map((issue) =>
			issue.path.length > 0
				? `${issue.path.map(String).join(".")}: ${issue.message}`
				: issue.message,
		);
}

function invalid(
	message: string,
	failures: ContentEntryFailure[] = [],
): ContentPackInvalidError {
	return new ContentPackInvalidError(message, {
		report: ContentPackFailureReport.parse({
			failures: failures.slice(0, MAX_REPORTED_FAILURES),
			totalFailures: failures.length,
		}),
	});
}

/**
 * 安装内容包：导入器给出的清单、条目与资源统一在此校验（整包校验，任何一条失败都拒绝，
 * 不做部分安装），通过后写库、落盘资源。同 id 只能以更高 semver 升级，升级保留启用状态。
 */
export class InstallContentPackUseCase {
	constructor(
		private readonly rules: RuleRegistry,
		private readonly repo: ContentPackRepository,
		private readonly assets: ContentAssetStore,
		private readonly clock: Clock,
	) {}

	async execute(input: {
		converted: ConvertedContentPack;
		installedBy: string | null;
	}): Promise<{ pack: ContentPackDto; report: ContentPackInstallReport }> {
		const { converted } = input;
		const parsedManifest = ContentPackManifest.safeParse(converted.manifest);
		if (!parsedManifest.success) {
			throw invalid("manifest 不符合内容包格式", [
				{
					entryId: null,
					type: null,
					line: null,
					issues: issueLines(parsedManifest.error.issues),
				},
			]);
		}
		const manifest = parsedManifest.data;

		if (!this.rules.has(manifest.ruleId)) {
			throw invalid(`未知的规则：${manifest.ruleId}`);
		}
		const schemas = this.rules.get(manifest.ruleId).contentEntrySchemas;
		if (!schemas) throw new ContentPackRuleUnsupportedError();
		if (manifest.kind === "content") {
			const unknownTypes = manifest.entryTypes.filter(
				(type) => !Object.hasOwn(schemas, type),
			);
			if (unknownTypes.length > 0) {
				throw invalid(`规则不支持的条目类型：${unknownTypes.join("、")}`);
			}
		}

		const existing = await this.repo.findPack(manifest.id);
		if (existing) {
			if (existing.ruleId !== manifest.ruleId) {
				throw new ContentPackVersionConflictError("同 id 内容包的规则不一致");
			}
			if (
				Bun.semver.order(manifest.version, existing.manifest.version) <= 0
			) {
				throw new ContentPackVersionConflictError();
			}
		}

		const warnings: string[] = [...(converted.warnings ?? [])];
		const base =
			manifest.kind === "language-overlay" && manifest.overlayOf
				? await this.repo.findPack(manifest.overlayOf)
				: null;
		if (manifest.kind === "language-overlay") {
			if (!base || base.manifest.kind !== "content") {
				throw invalid(`语言覆盖包的底包未安装：${manifest.overlayOf}`);
			}
			if (base.ruleId !== manifest.ruleId) {
				throw invalid("语言覆盖包与底包的规则不一致");
			}
		}

		const failures: ContentEntryFailure[] = [...converted.failures];
		const rows: ContentEntryRow[] = [];
		const seenIds = new Set<string>();
		const usedAssets = new Set<string>();
		const allowedTypes = new Set(manifest.entryTypes);
		const countsByType: Record<string, number> = {};

		for (const { value, source } of converted.entries) {
			const line = Number(source.split(":").pop()) || null;
			const fileType = /entries\/([^/:]+)\.jsonl/.exec(source)?.[1] ?? null;
			const fail = (
				entryId: string | null,
				type: string | null,
				issues: string[],
			) => failures.push({ entryId, type, line, issues });

			const probe = value as { id?: unknown; type?: unknown } | null;
			const probeId = typeof probe?.id === "string" ? probe.id : null;
			const probeType = typeof probe?.type === "string" ? probe.type : null;

			const parsed =
				manifest.kind === "content"
					? ContentEntry.safeParse(value)
					: ContentOverlayEntry.safeParse(value);
			if (!parsed.success) {
				fail(probeId, probeType, issueLines(parsed.error.issues));
				continue;
			}
			const entry = parsed.data;
			if (!allowedTypes.has(entry.type)) {
				fail(entry.id, entry.type, [`条目类型 ${entry.type} 未在 entryTypes 中声明`]);
				continue;
			}
			if (fileType !== null && fileType !== entry.type) {
				fail(entry.id, entry.type, [
					`条目类型 ${entry.type} 与所在文件 ${fileType}.jsonl 不一致`,
				]);
				continue;
			}
			if (seenIds.has(entry.id)) {
				fail(entry.id, entry.type, ["包内条目 id 重复"]);
				continue;
			}
			seenIds.add(entry.id);

			if (manifest.kind === "content") {
				const full = entry as ContentEntry;
				const schema = schemas[full.type];
				const data = schema?.safeParse(full.data);
				if (!data?.success) {
					fail(
						full.id,
						full.type,
						data ? issueLines(data.error.issues) : ["规则没有该类型的校验"],
					);
					continue;
				}
				if (full.img) {
					if (!converted.assets.has(full.img)) {
						fail(full.id, full.type, [`引用的图片不存在：${full.img}`]);
						continue;
					}
					usedAssets.add(full.img);
				}
				rows.push({
					packId: manifest.id,
					entryId: full.id,
					type: full.type,
					name: full.name,
					nameAlt: full.nameAlt ?? null,
					tags: full.tags,
					data: data.data,
					imgAssetKey: full.img ?? null,
				});
			} else {
				const overlay = entry as ContentOverlayEntry;
				rows.push({
					packId: manifest.id,
					entryId: overlay.id,
					type: overlay.type,
					name: overlay.name,
					nameAlt: null,
					tags: [],
					data: overlay.data ?? {},
					imgAssetKey: null,
				});
			}
			countsByType[entry.type] = (countsByType[entry.type] ?? 0) + 1;
		}

		if (failures.length > 0) {
			logger.warn("content pack rejected", {
				packId: manifest.id,
				failures: failures.length,
			});
			throw invalid(`内容包有 ${failures.length} 处未通过校验，已整包拒绝`, failures);
		}
		if (rows.length === 0) throw invalid("内容包不含任何条目");

		if (manifest.kind === "language-overlay" && base) {
			let missing = 0;
			for (const row of rows) {
				const target = await this.repo.findEntry(base.id, row.entryId);
				if (!target || target.type !== row.type) missing += 1;
			}
			if (missing > 0) {
				warnings.push(`有 ${missing} 条覆盖条目在底包中找不到对应条目，读取时不会生效`);
			}
		}
		const unusedAssets = [...converted.assets.keys()].filter(
			(key) => !usedAssets.has(key),
		);
		if (unusedAssets.length > 0) {
			warnings.push(`有 ${unusedAssets.length} 个资源文件未被任何条目引用，已忽略`);
		}

		const installedAt = this.clock.nowEpochMs();
		const assetFiles = new Map(
			[...converted.assets].filter(([key]) => usedAssets.has(key)),
		);
		await this.assets.replacePackAssets(manifest.id, assetFiles);
		try {
			await this.repo.savePack(
				{
					id: manifest.id,
					ruleId: manifest.ruleId,
					manifest,
					digest: converted.digest,
					enabled: existing?.enabled ?? true,
					installedBy: input.installedBy,
					installedAt,
				},
				rows,
			);
		} catch (error) {
			if (!existing) await this.assets.removePackAssets(manifest.id);
			throw error;
		}
		logger.audit("content-pack.install", {
			packId: manifest.id,
			version: manifest.version,
			ruleId: manifest.ruleId,
			entries: rows.length,
			digest: converted.digest,
		});
		const saved = await this.repo.findPack(manifest.id);
		if (!saved) throw new ContentPackNotFoundError();
		return {
			pack: toContentPackDto(saved),
			report: ContentPackInstallReport.parse({
				packId: manifest.id,
				name: manifest.name,
				version: manifest.version,
				replacedVersion: existing?.manifest.version ?? null,
				entryCount: rows.length,
				countsByType,
				assetCount: assetFiles.size,
				warnings,
				conversion: manifest.conversion,
			}),
		};
	}
}

export class ListContentPacksUseCase {
	constructor(private readonly repo: ContentPackRepository) {}

	async execute(): Promise<ContentPackDto[]> {
		return (await this.repo.listPacks()).map(toContentPackDto);
	}
}

export class SetContentPackEnabledUseCase {
	constructor(private readonly repo: ContentPackRepository) {}

	async execute(id: string, enabled: boolean): Promise<ContentPackDto> {
		if (!(await this.repo.setEnabled(id, enabled)))
			throw new ContentPackNotFoundError();
		const pack = await this.repo.findPack(id);
		if (!pack) throw new ContentPackNotFoundError();
		logger.audit("content-pack.toggle", { packId: id, enabled });
		return toContentPackDto(pack);
	}
}

export class DeleteContentPackUseCase {
	constructor(
		private readonly repo: ContentPackRepository,
		private readonly assets: ContentAssetStore,
	) {}

	async execute(id: string): Promise<void> {
		const pack = await this.repo.findPack(id);
		if (!pack) throw new ContentPackNotFoundError();
		const overlays = (await this.repo.listPacks()).filter(
			(other) => other.manifest.overlayOf === id,
		);
		if (overlays.length > 0) {
			throw new ContentPackInUseError("仍有语言覆盖包依赖此内容包，请先删除它们", {
				overlays: overlays.map((other) => other.id),
			});
		}
		await this.repo.deletePack(id);
		await this.assets.removePackAssets(id);
		logger.audit("content-pack.delete", {
			packId: id,
			version: pack.manifest.version,
		});
	}
}
