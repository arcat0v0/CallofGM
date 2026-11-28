import {
	MAP_IMAGE_MIME_TYPES,
	MAP_VIDEO_MIME_TYPES,
	MAX_MAP_UPLOAD_BYTES,
} from "@cogm/shared";
import {
	FileSizeExceededError,
	UnsupportedMimeTypeError,
} from "./media-errors";

export interface PurposeUploadRule {
	/** 该用途允许的最大字节数 */
	maxBytes: number;
	/** null 表示不额外限制（沿用魔数嗅探允许的全部类型） */
	allowedMimeTypes: ReadonlySet<string> | null;
	/** 允许上传视频（目前仅 map）；决定是否对头部做视频魔数嗅探 */
	allowVideo: boolean;
	/**
	 * 地图类用途的图片必须能被解码并得到尺寸：解码失败即拒绝上传。
	 * 其余用途解码失败时保留原图、不生成派生图。
	 */
	strictImageProcessing: boolean;
}

const MAP_IMAGE_TYPES = new Set<string>(MAP_IMAGE_MIME_TYPES);
const MAP_FAMILY_TYPES = new Set<string>([
	...MAP_IMAGE_MIME_TYPES,
	...MAP_VIDEO_MIME_TYPES,
]);

/**
 * 按用途解析上传规则。`siteMaxBytes` 是管理员配置的全站上限：
 * - map：至少 MAX_MAP_UPLOAD_BYTES（200MB），管理员把全站上限调得更高时随之放宽；
 * - token / tile：沿用全站上限，仅允许 png/jpeg/webp/gif；
 * - 其他用途：沿用全站上限，不额外限制类型。
 */
export function resolvePurposeRule(
	purpose: string,
	siteMaxBytes: number,
): PurposeUploadRule {
	switch (purpose) {
		case "map":
			return {
				maxBytes: Math.max(siteMaxBytes, MAX_MAP_UPLOAD_BYTES),
				allowedMimeTypes: MAP_FAMILY_TYPES,
				allowVideo: true,
				strictImageProcessing: true,
			};
		case "token":
		case "tile":
			return {
				maxBytes: siteMaxBytes,
				allowedMimeTypes: MAP_IMAGE_TYPES,
				allowVideo: false,
				strictImageProcessing: true,
			};
		default:
			return {
				maxBytes: siteMaxBytes,
				allowedMimeTypes: null,
				allowVideo: false,
				strictImageProcessing: false,
			};
	}
}

export function megabytesLabel(bytes: number): string {
	return `${Math.floor(bytes / (1024 * 1024))}MB`;
}

export function assertWithinPurposeSize(
	rule: PurposeUploadRule,
	bytes: number,
): void {
	if (bytes > rule.maxBytes) {
		throw new FileSizeExceededError(
			`File size exceeds the maximum limit of ${megabytesLabel(rule.maxBytes)}`,
		);
	}
}

/** 嗅探出的真实 MIME 必须在该用途白名单内 */
export function assertMimeAllowedForPurpose(
	purpose: string,
	rule: PurposeUploadRule,
	mimeType: string,
): void {
	if (rule.allowedMimeTypes && !rule.allowedMimeTypes.has(mimeType)) {
		throw new UnsupportedMimeTypeError(
			`Unsupported mime type ${mimeType} for purpose ${purpose}`,
		);
	}
}

/**
 * 预签名阶段的早期拒绝：客户端声明了明确类型且不在白名单时直接失败，
 * 避免白传 200MB。空值与 application/octet-stream 视为“未声明”，交给直传完成后的魔数嗅探。
 */
export function assertDeclaredTypeAllowedForPurpose(
	purpose: string,
	rule: PurposeUploadRule,
	declaredContentType: string,
): void {
	if (!rule.allowedMimeTypes) return;
	const declared =
		declaredContentType.split(";")[0]?.trim().toLowerCase() ?? "";
	if (declared === "" || declared === "application/octet-stream") return;
	assertMimeAllowedForPurpose(purpose, rule, declared);
}
