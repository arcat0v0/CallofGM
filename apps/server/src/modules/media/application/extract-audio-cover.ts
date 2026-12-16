import { logger } from "@/platform/logging/logger";
import type { Clock, IdGenerator } from "@/platform/ports";
import { extractEmbeddedCover } from "../domain/audio-cover-parser";
import type {
	MediaImageProcessor,
	MediaRepository,
	MediaRuntimeStoragePort,
	MediaStorage,
} from "./ports";
import { UploadMediaUseCase } from "./upload-media";

export interface CoverSanitizerPort {
	sanitize(rawImage: Uint8Array): Promise<Uint8Array | null>;
}

export interface AudioCoverExtractor {
	extractCoverAssetId(
		audioAssetId: string,
		ownerId: string,
	): Promise<string | null>;
}

/**
 * Best-effort embedded cover extractor for uploaded audio assets.
 * Reads the stored audio bytes, extracts embedded artwork (MP3/M4A/FLAC/Ogg),
 * sanitizes/resizes it to <= 512x512 WebP, and stores it as a media_assets image record.
 * Never throws; returns null when no valid cover is found or any step fails.
 */
export class ExtractAudioCoverUseCase implements AudioCoverExtractor {
	private readonly uploadMedia: UploadMediaUseCase;

	constructor(
		private readonly mediaRepo: MediaRepository,
		private readonly mediaStorage: MediaStorage,
		private readonly runtimeStorage: MediaRuntimeStoragePort,
		private readonly sanitizer: CoverSanitizerPort,
		idGenerator: IdGenerator,
		clock: Clock,
		imageProcessor: MediaImageProcessor,
	) {
		this.uploadMedia = new UploadMediaUseCase(
			mediaRepo,
			mediaStorage,
			idGenerator,
			clock,
			runtimeStorage,
			imageProcessor,
		);
	}

	async extractCoverAssetId(
		audioAssetId: string,
		ownerId: string,
	): Promise<string | null> {
		try {
			const audioAsset = await this.mediaRepo.findById(audioAssetId);
			if (!audioAsset || !audioAsset.mimeType.startsWith("audio/")) {
				return null;
			}
			const audioBytes = await this.readAudioBytes(
				audioAsset.storageProvider,
				audioAsset.storageKey,
			);
			if (!audioBytes) {
				return null;
			}
			const rawCover = extractEmbeddedCover(audioBytes);
			if (!rawCover) {
				return null;
			}
			const sanitized = await this.sanitizer.sanitize(rawCover);
			if (!sanitized) {
				return null;
			}
			const saved = await this.uploadMedia.execute({
				ownerId,
				blob: new Blob([sanitized], { type: "image/webp" }),
				filename: "cover.webp",
				purpose: "general",
			});
			return saved.id;
		} catch (error) {
			logger.warn("media.audio_cover.extract_failed", {
				audioAssetId,
				reason: error instanceof Error ? error.message : String(error),
			});
			return null;
		}
	}

	private async readAudioBytes(
		storageProvider: "local" | "s3",
		storageKey: string,
	): Promise<Uint8Array | null> {
		if (storageProvider === "s3") {
			const s3Client = this.runtimeStorage.getS3Client();
			if (!s3Client) {
				return null;
			}
			return s3Client.getObject(storageKey);
		}
		return this.mediaStorage.read(storageKey);
	}
}
