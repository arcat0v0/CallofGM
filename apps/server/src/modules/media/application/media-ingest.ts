import { MEDIA_TILE_SIZE_PX, type MediaAssetMetadata } from "@cogm/shared";
import { logger } from "@/platform/logging/logger";
import {
	type ByteRangeReader,
	probeVideoDimensions,
} from "@/platform/video-probe";
import { ImageDimensionsExceededError } from "../domain/media-errors";
import type { PurposeUploadRule } from "../domain/media-purpose-rules";
import type { AssetObjectStore } from "./media-objects";
import type { MediaImageProcessor, ProcessedImage } from "./ports";

/** sharp 能解码并出缩略图的位图类型；svg 等矢量图不在其中（不做光栅化，避免外部引用风险） */
const RASTER_IMAGE_TYPES = new Set([
	"image/png",
	"image/jpeg",
	"image/gif",
	"image/webp",
]);
const DERIVATIVE_WRITE_CONCURRENCY = 8;

export function metadataKindForMime(
	mimeType: string,
): NonNullable<MediaAssetMetadata["kind"]> {
	if (mimeType.startsWith("image/")) return "image";
	if (mimeType.startsWith("video/")) return "video";
	if (mimeType.startsWith("audio/")) return "audio";
	return "other";
}

export interface BuildMetadataInput {
	purpose: string;
	rule: PurposeUploadRule;
	mimeType: string;
	/** 原图的存储键；派生文件的键由它推导 */
	storageKey: string;
	/** 派生文件写入的目标（与原图同一后端） */
	store: AssetObjectStore;
	/** 位图：读取完整原图字节（OSS 直传时才真正下载） */
	readImage?: () => Promise<Uint8Array>;
	/** 视频：按范围读取容器头，不整文件下载 */
	videoReader?: ByteRangeReader;
}

/**
 * 上传落库前的素材分析流水线（本地上传、OSS 服务端上传、OSS 直传 complete 共用）：
 *
 * - 位图：sharp 读尺寸、生成 thumb / preview / 4096 瓦片并写入 `store`，返回登记它们的元数据；
 * - 视频：只解析容器头里的宽高，超过 4096 记警告，解析失败仅记 kind，永不阻断；
 * - 其他：只记 kind。
 *
 * 失败策略（避免半成品资产）：
 * - 像素数超限（解压炸弹）：任何用途都拒绝上传；
 * - 地图类用途（map/token/tile）的位图：无法解码或派生文件写入失败即整体失败；
 * - 其余用途：保留原图、不带派生图，记 warn 日志；已写入的派生文件会先回滚清理。
 */
export class MediaIngest {
	constructor(private readonly imageProcessor: MediaImageProcessor) {}

	async buildMetadata(input: BuildMetadataInput): Promise<MediaAssetMetadata> {
		const kind = metadataKindForMime(input.mimeType);
		if (
			RASTER_IMAGE_TYPES.has(input.mimeType) &&
			input.purpose !== "audio" &&
			input.readImage
		) {
			return this.processImage(input, input.readImage);
		}
		if (kind === "video" && input.videoReader) {
			return this.probeVideo(input.mimeType, input.videoReader);
		}
		return { kind };
	}

	private async processImage(
		input: BuildMetadataInput,
		readImage: () => Promise<Uint8Array>,
	): Promise<MediaAssetMetadata> {
		const data = await readImage();

		let processed: ProcessedImage;
		try {
			processed = await this.imageProcessor.process(input.storageKey, data);
		} catch (error) {
			if (
				error instanceof ImageDimensionsExceededError ||
				input.rule.strictImageProcessing
			) {
				throw error;
			}
			logger.warn("media.image_processing.skipped", {
				storageKey: input.storageKey,
				purpose: input.purpose,
				reason: error instanceof Error ? error.message : String(error),
			});
			return { kind: "image" };
		}

		try {
			await this.writeDerivatives(input.store, processed);
		} catch (error) {
			await Promise.allSettled(
				processed.derivatives.map((file) => input.store.remove(file.key)),
			);
			if (input.rule.strictImageProcessing) {
				throw error;
			}
			logger.warn("media.image_derivatives.write_failed", {
				storageKey: input.storageKey,
				purpose: input.purpose,
				reason: error instanceof Error ? error.message : String(error),
			});
			return {
				kind: "image",
				width: processed.metadata.width,
				height: processed.metadata.height,
			};
		}
		return processed.metadata;
	}

	private async writeDerivatives(
		store: AssetObjectStore,
		processed: ProcessedImage,
	): Promise<void> {
		const files = processed.derivatives;
		for (let i = 0; i < files.length; i += DERIVATIVE_WRITE_CONCURRENCY) {
			const results = await Promise.allSettled(
				files
					.slice(i, i + DERIVATIVE_WRITE_CONCURRENCY)
					.map((file) => store.put(file.key, file.data, file.contentType)),
			);
			const failed = results.find((result) => result.status === "rejected");
			if (failed) {
				throw failed.reason;
			}
		}
	}

	private async probeVideo(
		mimeType: string,
		reader: ByteRangeReader,
	): Promise<MediaAssetMetadata> {
		const dimensions = await probeVideoDimensions(mimeType, reader);
		if (!dimensions) {
			logger.warn("media.video_probe.no_dimensions", { mimeType });
			return { kind: "video" };
		}
		const metadata: MediaAssetMetadata = {
			kind: "video",
			width: dimensions.width,
			height: dimensions.height,
		};
		if (
			dimensions.width > MEDIA_TILE_SIZE_PX ||
			dimensions.height > MEDIA_TILE_SIZE_PX
		) {
			metadata.warnings = [
				`Video dimensions ${dimensions.width}x${dimensions.height} exceed ${MEDIA_TILE_SIZE_PX}px; playback may be heavy on some devices`,
			];
		}
		return metadata;
	}
}
