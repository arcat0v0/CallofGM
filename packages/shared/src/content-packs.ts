import { z } from "zod";
import { RuleId } from "./rules/rule-id";

/**
 * 内容包（`.cogmpack`）协议：规则代码只负责机制，职业/法术/怪物等数据以内容包安装。
 * 条目的 `data` 由各规则在 `packages/shared/src/rules/{ruleId}/content.ts` 导出的
 * `contentEntrySchemas` 校验；通用层只负责安装、索引、搜索与展示。
 */

export const CONTENT_PACK_FORMAT_VERSION = 1;

export const ContentPackId = z
	.string()
	.regex(
		/^[a-z0-9][a-z0-9-]{0,63}$/,
		"content pack id must be lowercase alphanumeric with hyphens",
	);
export type ContentPackId = z.infer<typeof ContentPackId>;

export const ContentEntryType = z
	.string()
	.regex(
		/^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/,
		"entry type must start with a letter and be at most 32 characters",
	);

export const ContentLicense = z.object({
	name: z.string().min(1).max(200),
	attribution: z.string().min(1).max(4000),
	url: z.url().max(500).optional(),
	srdUrl: z.url().max(500).optional(),
});
export type ContentLicense = z.infer<typeof ContentLicense>;

export const ContentSource = z.object({
	name: z.string().min(1).max(200),
	url: z.url().max(500).optional(),
	revision: z.string().min(1).max(100).optional(),
});
export type ContentSource = z.infer<typeof ContentSource>;

export const ContentPackKind = z.enum(["content", "language-overlay"]);
export const ContentConversionCoverage = z.object({
	countsByType: z.record(ContentEntryType, z.number().int().nonnegative()),
	failures: z.array(z.object({ type: ContentEntryType, name: z.string(), reason: z.string() })).max(5000),
});
export type ContentPackKind = z.infer<typeof ContentPackKind>;

export const ContentPackManifest = z
	.object({
		formatVersion: z.literal(CONTENT_PACK_FORMAT_VERSION),
		id: ContentPackId,
		ruleId: RuleId,
		name: z.string().min(1).max(120),
		version: z
			.string()
			.regex(/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/, "version must be semver")
			.max(40),
		description: z.string().max(2000).optional(),
		kind: ContentPackKind,
		/** 语言覆盖包覆盖的内容包 id */
		overlayOf: ContentPackId.optional(),
		language: z.string().regex(/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/),
		license: ContentLicense,
		source: ContentSource.optional(),
		conversion: ContentConversionCoverage.optional(),
		entryTypes: z.array(ContentEntryType).min(1).max(64),
	})
	.superRefine((manifest, ctx) => {
		if (manifest.kind === "language-overlay" && !manifest.overlayOf) {
			ctx.addIssue({
				code: "custom",
				path: ["overlayOf"],
				message: "language overlay packs must name the pack they overlay",
			});
		}
		if (manifest.kind === "content" && manifest.overlayOf) {
			ctx.addIssue({
				code: "custom",
				path: ["overlayOf"],
				message: "only language overlay packs may set overlayOf",
			});
		}
	});
export type ContentPackManifest = z.infer<typeof ContentPackManifest>;

const EntryId = z.string().min(1).max(128);
const AssetPath = z
	.string()
	.regex(/^assets\/[^\\]+$/)
	.max(300)
	.refine(
		(path) => path.split("/").every((part) => part !== "." && part !== ".."),
		"asset path must stay inside assets/",
	);

/** `entries/<type>.jsonl` 中的一行 */
export const ContentEntry = z.object({
	id: EntryId,
	type: ContentEntryType,
	name: z.string().min(1).max(300),
	/** 原文名 */
	nameAlt: z.string().min(1).max(300).optional(),
	/** assets/ 相对路径 */
	img: AssetPath.optional(),
	tags: z.array(z.string().min(1).max(64)).max(64).default([]),
	data: z.unknown().refine((value) => value !== undefined, "data is required"),
});
export type ContentEntry = z.infer<typeof ContentEntry>;

/** 语言覆盖包的条目：只含可翻译字段，读取时合并进底包同 id/type 条目 */
export const ContentOverlayEntry = z.object({
	id: EntryId,
	type: ContentEntryType,
	name: z.string().min(1).max(300),
	data: z.record(z.string(), z.unknown()).optional(),
});
export type ContentOverlayEntry = z.infer<typeof ContentOverlayEntry>;

// ---------- DTO ----------

export const ContentPackDto = z.object({
	id: ContentPackId,
	ruleId: RuleId,
	name: z.string(),
	version: z.string(),
	description: z.string().nullable(),
	kind: ContentPackKind,
	overlayOf: ContentPackId.nullable(),
	language: z.string(),
	license: ContentLicense,
	source: ContentSource.nullable(),
	conversion: ContentConversionCoverage.optional(),
	entryTypes: z.array(z.string()),
	entryCount: z.number().int().nonnegative(),
	enabled: z.boolean(),
	required: z.boolean().optional(),
	digest: z.string(),
	installedBy: z.string().nullable(),
	installedAt: z.number().int(),
});
export type ContentPackDto = z.infer<typeof ContentPackDto>;

export const BundledContentPack = z.object({
	id: ContentPackManifest.shape.id,
	name: ContentPackManifest.shape.name,
	version: ContentPackManifest.shape.version,
});
export type BundledContentPack = z.infer<typeof BundledContentPack>;

export const ContentPackListResponse = z.object({
	items: z.array(ContentPackDto),
	bundled: z.array(BundledContentPack).default([]),
});
export type ContentPackListResponse = z.infer<typeof ContentPackListResponse>;

export const ContentEntryFailure = z.object({
	entryId: z.string().nullable(),
	type: z.string().nullable(),
	line: z.number().int().nullable(),
	issues: z.array(z.string()),
});
export type ContentEntryFailure = z.infer<typeof ContentEntryFailure>;

/** 安装报告：成功时给出统计与警告；失败（整包拒绝）时 failures 列出未通过校验的条目 */
export const ContentPackInstallReport = z.object({
	packId: ContentPackId,
	name: z.string(),
	version: z.string(),
	replacedVersion: z.string().nullable(),
	entryCount: z.number().int().nonnegative(),
	countsByType: z.record(z.string(), z.number().int().nonnegative()),
	assetCount: z.number().int().nonnegative(),
	warnings: z.array(z.string()),
	conversion: ContentConversionCoverage.optional(),
});
export type ContentPackInstallReport = z.infer<typeof ContentPackInstallReport>;

export const ContentPackInstallResponse = z.object({
	pack: ContentPackDto,
	report: ContentPackInstallReport,
});
export type ContentPackInstallResponse = z.infer<
	typeof ContentPackInstallResponse
>;

export const ContentPackFailureReport = z.object({
	failures: z.array(ContentEntryFailure),
	totalFailures: z.number().int().nonnegative(),
});
export type ContentPackFailureReport = z.infer<typeof ContentPackFailureReport>;

export const UpdateContentPackRequest = z.object({ enabled: z.boolean() });
export type UpdateContentPackRequest = z.infer<typeof UpdateContentPackRequest>;

export const ContentEntryDto = z.object({
	packId: ContentPackId,
	entryId: z.string(),
	ruleId: RuleId,
	type: z.string(),
	name: z.string(),
	nameAlt: z.string().nullable(),
	/** 经 `/api/v1/content/assets/:packId/*` 提供的图片地址 */
	imgUrl: z.string().nullable(),
	tags: z.array(z.string()),
	data: z.unknown(),
	/** 展示用语言（有语言覆盖包合并时为覆盖包语言） */
	language: z.string(),
});
export type ContentEntryDto = z.infer<typeof ContentEntryDto>;

export const ContentEntryListQuery = z.object({
	ruleId: RuleId,
	type: ContentEntryType.optional(),
	q: z.string().trim().max(100).optional(),
	lang: z.string().max(20).optional(),
	limit: z.coerce.number().int().min(1).max(100).default(50),
	cursor: z.string().min(1).max(500).optional(),
});
export type ContentEntryListQuery = z.infer<typeof ContentEntryListQuery>;

export const ContentEntryListResponse = z.object({
	items: z.array(ContentEntryDto),
	nextCursor: z.string().nullable(),
});
export type ContentEntryListResponse = z.infer<typeof ContentEntryListResponse>;

export const ContentAttributionDto = z.object({
	packId: ContentPackId,
	name: z.string(),
	version: z.string(),
	ruleId: RuleId,
	language: z.string(),
	kind: ContentPackKind,
	/** 该包提供的条目类型；资料库据此构造类型筛选 */
	entryTypes: z.array(z.string()),
	license: ContentLicense,
	source: ContentSource.nullable(),
});
export type ContentAttributionDto = z.infer<typeof ContentAttributionDto>;

export const ContentAttributionsResponse = z.object({
	items: z.array(ContentAttributionDto),
});
export type ContentAttributionsResponse = z.infer<
	typeof ContentAttributionsResponse
>;
