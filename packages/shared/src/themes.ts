import { z } from "zod";

export const THEME_API_VERSION = 1;
export const THEME_FORMAT_VERSION = 1;

const RELATIVE_PATH_PATTERN =
	/^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[A-Za-z0-9._\-/]+$/;

export const ThemeId = z
	.string()
	.min(3)
	.max(80)
	.regex(
		/^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/,
		"主题 id 必须为 author.theme 形式",
	)
	.refine((value) => value !== "default", "default 为保留 id");

export const ThemeVersion = z
	.string()
	.regex(/^\d+\.\d+\.\d+$/, "主题版本必须为 x.y.z");

export const ThemeRelativePath = z
	.string()
	.min(1)
	.max(240)
	.regex(RELATIVE_PATH_PATTERN, "非法主题文件路径");

/** 主题 token 值直接写入 <style>：拒绝能跳出声明块或注入规则的字符。 */
export function isSafeThemeTokenValue(value: string): boolean {
	return !/[;{}<>\\@]|\/\*/.test(value);
}

export const ThemeTokenKey = z.string().regex(/^[a-z0-9-]+$/);
export const ThemeTokenValue = z
	.string()
	.min(1)
	.max(120)
	.refine(isSafeThemeTokenValue, "非法主题 token 值");
export const ThemeTokenRecord = z.record(ThemeTokenKey, ThemeTokenValue);
export type ThemeTokenRecord = z.infer<typeof ThemeTokenRecord>;

export const ThemeColorScheme = z.enum(["light", "dark"]);
export type ThemeColorScheme = z.infer<typeof ThemeColorScheme>;

/** 双配色 token：按明暗分别声明，只声明一种即表示主题只支持该配色。 */
export const ThemeSchemeTokens = z
	.object({
		light: ThemeTokenRecord.optional(),
		dark: ThemeTokenRecord.optional(),
	})
	.strict();
export type ThemeSchemeTokens = z.infer<typeof ThemeSchemeTokens>;

export const ThemeManifest = z.object({
	formatVersion: z.literal(THEME_FORMAT_VERSION),
	id: ThemeId,
	name: z.string().min(1).max(80),
	version: ThemeVersion,
	apiVersion: z.number().int().positive(),
	description: z.string().max(500).optional(),
	author: z.string().max(100).optional(),
	license: z.string().max(50).optional(),
	repository: z.string().url().optional(),
	homepage: z.string().url().optional(),
	entry: z.literal("bundle.js"),
	styles: z.array(ThemeRelativePath).max(12).default([]),
	defaultLocale: z.string().min(2).max(20).default("zh-CN"),
	locales: z.array(z.string().min(2).max(20)).max(20).default([]),
	colorScheme: z.enum(["dark", "light"]).optional(),
	themeColor: z
		.string()
		.regex(/^#[0-9a-fA-F]{6}$/)
		.optional(),
	icon: ThemeRelativePath.optional(),
	slots: z.array(z.string().min(1).max(80)).max(100).optional(),
	/** 扁平 record（旧格式，仅适用于 colorScheme，缺省 dark）或 { light?, dark? }。 */
	tokens: z.union([ThemeTokenRecord, ThemeSchemeTokens]).optional(),
	bundleHash: z.string().regex(/^sha256:[0-9a-f]{64}$/),
	signature: z.string().nullable().optional(),
	/** 运行时由服务端按当前存储配置附加，不写入主题包内 theme.json */
	assetBaseUrl: z.string().min(1).max(2_048).optional(),
});
export type ThemeManifest = z.infer<typeof ThemeManifest>;

function isSchemeTokens(
	tokens: ThemeTokenRecord | ThemeSchemeTokens,
): tokens is ThemeSchemeTokens {
	return Object.values(tokens).some(
		(value) => typeof value === "object" && value !== null,
	);
}

/**
 * 主题声明支持的配色方案。
 * - tokens 为 { light?, dark? }：由出现的键决定（空 record 也算声明，CSS-only 主题可借此声明双配色）。
 * - 其余（含旧版扁平 tokens、无 tokens）：仅 colorScheme，缺省 dark。
 */
export function themeColorSchemes(
	manifest: Pick<ThemeManifest, "tokens" | "colorScheme">,
): ThemeColorScheme[] {
	const { tokens } = manifest;
	if (tokens && isSchemeTokens(tokens)) {
		return [
			...(tokens.light ? (["light"] as const) : []),
			...(tokens.dark ? (["dark"] as const) : []),
		];
	}
	return [manifest.colorScheme ?? "dark"];
}

/** 某配色方案下主题要写入 --color-<key> 的 token；该方案不受支持时为 undefined。 */
export function themeSchemeTokens(
	manifest: Pick<ThemeManifest, "tokens" | "colorScheme">,
	scheme: ThemeColorScheme,
): ThemeTokenRecord | undefined {
	const { tokens } = manifest;
	if (!tokens) {
		return undefined;
	}
	if (isSchemeTokens(tokens)) {
		return tokens[scheme];
	}
	return (manifest.colorScheme ?? "dark") === scheme ? tokens : undefined;
}

export const ThemeSummaryDto = z.object({
	id: ThemeId,
	name: z.string(),
	version: ThemeVersion,
	apiVersion: z.number().int(),
	description: z.string().nullable(),
	author: z.string().nullable(),
	repository: z.string().nullable(),
	colorScheme: z.enum(["dark", "light"]).nullable(),
	colorSchemes: z.array(ThemeColorScheme),
	slots: z.array(z.string()).nullable(),
	previewUrl: z.string().nullable(),
	digest: z.string(),
	installedAt: z.number().int(),
	usedByModules: z.number().int(),
	usedByGmUi: z.boolean(),
	storageProvider: z.enum(["local", "s3"]).optional(),
});
export type ThemeSummaryDto = z.infer<typeof ThemeSummaryDto>;

/** 主持人选择模组主题时只需要标识与显示名，不返回实例管理信息。 */
export const ModuleThemeOption = ThemeSummaryDto.pick({
	id: true,
	name: true,
	version: true,
});
export type ModuleThemeOption = z.infer<typeof ModuleThemeOption>;
export const ModuleThemeListResponse = z.object({
	items: z.array(ModuleThemeOption),
});
export type ModuleThemeListResponse = z.infer<typeof ModuleThemeListResponse>;

export const ThemeListResponse = z.object({
	items: z.array(ThemeSummaryDto),
});
export type ThemeListResponse = z.infer<typeof ThemeListResponse>;

export const UiSettingsDto = z.object({
	gmThemeId: z.string().nullable(),
});
export type UiSettingsDto = z.infer<typeof UiSettingsDto>;

export const UpdateUiSettingsRequest = z.object({
	gmThemeId: z.string().nullable(),
});
export type UpdateUiSettingsRequest = z.infer<typeof UpdateUiSettingsRequest>;
