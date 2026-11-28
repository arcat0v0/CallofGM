import {
	ContentEntry,
	contentOverlaySupportsVersion,
	contentOverlayTarget,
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
import { applyOverlayData } from "./overlay-data";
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
		overlayOf: contentOverlayTarget(manifest) ?? null,
		targetPackId: contentOverlayTarget(manifest) ?? null,
		targetVersionRange: manifest.targetVersionRange ?? null,
		priority: manifest.kind === "language-overlay" ? manifest.priority ?? 0 : null,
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
 * 安装内容包：格式校验失败时整包拒绝，无法应用的语言补丁列入警告。
 * 同 id 只能以更高 semver 升级，升级保留启用状态。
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
		const rule = this.rules.get(manifest.ruleId);
		const schemas = rule.contentEntrySchemas;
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
			if (existing.manifest.kind !== manifest.kind) {
				throw new ContentPackVersionConflictError("同 id 内容包的类型不一致");
			}
			if (
				Bun.semver.order(manifest.version, existing.manifest.version) <= 0
			) {
				throw new ContentPackVersionConflictError();
			}
		}

		const warnings: string[] = [...(converted.warnings ?? [])];
		const targetPackId = contentOverlayTarget(manifest);
		const base = targetPackId ? await this.repo.findPack(targetPackId) : null;
