import { z } from "zod";

export const MAX_MEDIA_UPLOAD_MB = 100;
export const MAX_MEDIA_UPLOAD_BYTES = MAX_MEDIA_UPLOAD_MB * 1024 * 1024;

export const MediaPurpose = z.enum([
	"general",
	"portrait",
	"scene",
	"audio",
	"handout",
	/** 地图底图 / 前景（图片或视频，上限见 MAX_MAP_UPLOAD_BYTES） */
	"map",
	"token",
	"tile",
]);
export type MediaPurpose = z.infer<typeof MediaPurpose>;

/** 地图底图单独放宽到 200MB（大图与视频地图）；其余用途沿用 MAX_MEDIA_UPLOAD_BYTES */
export const MAX_MAP_UPLOAD_MB = 200;
export const MAX_MAP_UPLOAD_BYTES = MAX_MAP_UPLOAD_MB * 1024 * 1024;

/** 地图类用途（map/token/tile）允许的 MIME；视频只对 map 开放 */
export const MAP_IMAGE_MIME_TYPES = [
	"image/png",
	"image/jpeg",
	"image/webp",
	"image/gif",
] as const;
export const MAP_VIDEO_MIME_TYPES = ["video/webm", "video/mp4"] as const;

/** 派生图规格：缩略图与预览图的最长边、超过该尺寸即切片的瓦片边长 */
export const MEDIA_THUMB_MAX_PX = 512;
export const MEDIA_PREVIEW_MAX_PX = 2048;
export const MEDIA_TILE_SIZE_PX = 4096;

export const MediaVariant = z.enum(["thumb", "preview"]);
export type MediaVariant = z.infer<typeof MediaVariant>;

const PixelSize = z.object({
	width: z.number().int().positive(),
	height: z.number().int().positive(),
});

/**
 * `media_assets.metadata_json` 的结构（服务端上传后写入；旧资产为 `{}`）。
 * 派生图经 `GET /api/v1/media/:id?variant=thumb|preview` 读取（无派生时回退原图），
 * 瓦片经 `GET /api/v1/media/:id/tiles/:col/:row`；元数据经 `GET /api/v1/media/:id/meta`。
 * 三者与原图走同一套可见性校验。
 */
export const MediaAssetMetadata = z.object({
	kind: z.enum(["image", "video", "audio", "other"]).optional(),
	width: z.number().int().positive().optional(),
	height: z.number().int().positive().optional(),
	variants: z
		.object({
			thumb: PixelSize.optional(),
			preview: PixelSize.optional(),
		})
		.optional(),
	/** 宽或高超过 MEDIA_TILE_SIZE_PX 时按行列切片；最后一行/列可能不足 tileSize */
	tiles: z
		.object({
			tileSize: z.number().int().positive(),
			cols: z.number().int().positive(),
			rows: z.number().int().positive(),
			width: z.number().int().positive(),
			height: z.number().int().positive(),
		})
		.optional(),
	/** 如视频超过 4096px 的提示；不阻断上传 */
	warnings: z.array(z.string()).optional(),
});
export type MediaAssetMetadata = z.infer<typeof MediaAssetMetadata>;

/** 解析 metadataJson；旧数据或损坏时返回空对象 */
export function parseMediaAssetMetadata(json: string | null | undefined): MediaAssetMetadata {
	if (!json) return {};
	try {
		const parsed = MediaAssetMetadata.safeParse(JSON.parse(json));
		return parsed.success ? parsed.data : {};
	} catch {
		return {};
	}
}

export const UploadMediaQuery = z.object({
	purpose: MediaPurpose.default("general"),
});
export type UploadMediaQuery = z.infer<typeof UploadMediaQuery>;

export const MediaStorageProvider = z.enum(["local", "s3"]);
export type MediaStorageProvider = z.infer<typeof MediaStorageProvider>;

export const MediaAssetDto = z.object({
	id: z.string(),
	purpose: MediaPurpose,
	storageProvider: MediaStorageProvider.default("local"),
	storageKey: z.string(),
	filename: z.string(),
	mimeType: z.string(),
	size: z.number().int(),
	sha256: z.string(),
	metadataJson: z.string(),
	createdAt: z.number().int(),
});
export type MediaAssetDto = z.infer<typeof MediaAssetDto>;

export const PresignMediaUploadRequest = z.object({
	filename: z.string().trim().min(1).max(255),
	size: z.number().int().positive(),
	contentType: z.string().trim().min(1).max(200).default("application/octet-stream"),
	purpose: MediaPurpose.default("general"),
});
export type PresignMediaUploadRequest = z.infer<
	typeof PresignMediaUploadRequest
>;

export const PresignMediaUploadResponse = z.discriminatedUnion("mode", [
	z.object({
		mode: z.literal("local"),
		maxUploadBytes: z.number().int().positive(),
	}),
	z.object({
		mode: z.literal("direct"),
		maxUploadBytes: z.number().int().positive(),
		uploadToken: z.string().min(1),
		uploadUrl: z.string().url(),
		method: z.literal("PUT"),
		headers: z.record(z.string(), z.string()),
		expiresAt: z.number().int(),
	}),
]);
export type PresignMediaUploadResponse = z.infer<
	typeof PresignMediaUploadResponse
>;

export const CompleteMediaUploadRequest = z.object({
	uploadToken: z.string().min(1).max(128),
	sha256: z
		.string()
		.regex(/^[0-9a-f]{64}$/i)
		.optional(),
});
export type CompleteMediaUploadRequest = z.infer<
	typeof CompleteMediaUploadRequest
>;
