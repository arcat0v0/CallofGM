import type { MediaAssetMetadata } from "@cogm/shared";
import type { ActorContext } from "@/modules/identity";
import type { S3CompatibleClient } from "@/platform/storage/s3-client";

export interface MediaStorage {
	store(key: string, data: Uint8Array): Promise<void>;
	read(key: string): Promise<Uint8Array>;
	delete(key: string): Promise<void>;
}

/** 一个待写入的派生文件（缩略图、预览或瓦片），key 由原图 storageKey 推导 */
export interface DerivativeFile {
	key: string;
	data: Uint8Array;
	contentType: string;
}

export interface ProcessedImage {
	/** 含 kind/width/height 与 variants/tiles 登记（与 derivatives 一一对应） */
	metadata: MediaAssetMetadata;
	derivatives: DerivativeFile[];
}

/**
 * 图片处理端口：解码尺寸并生成缩略图、预览图与瓦片。
 * 解码失败抛 InvalidFileContentError；像素数超限抛 ImageDimensionsExceededError。
 */
export interface MediaImageProcessor {
	process(storageKey: string, data: Uint8Array): Promise<ProcessedImage>;
}

export interface MediaAsset {
	id: string;
	ownerId: string;
	purpose: string;
	storageProvider: "local" | "s3";
	storageBucket: string | null;
	storageKey: string;
	filename: string;
	mimeType: string;
	size: number;
	sha256: string;
	metadataJson: string;
	deletedAt: number | null;
	createdAt: number;
}

export interface PendingMediaUpload {
	id: string;
	ownerId: string;
	purpose: string;
	storageKey: string;
	storageBucket: string;
	filename: string;
	declaredContentType: string;
	expectedSize: number;
	expiresAt: number;
	createdAt: number;
}

export interface MediaRuntimeStoragePort {
	getStorageConfig(): {
		mode: "local" | "s3";
		maxMediaUploadMb: number;
		maxMediaUploadBytes: number;
		s3: {
			bucket: string;
			keyPrefix: string;
			accessMode: "public" | "private";
			signedUrlTtlSeconds: number;
		};
	};
	getS3Client(): S3CompatibleClient | null;
}

export interface MediaRepository {
	insert(asset: MediaAsset): Promise<void>;
	findById(id: string): Promise<MediaAsset | undefined>;
	checkMediaAccess(actor: ActorContext, assetId: string): Promise<boolean>;
	insertPendingUpload(record: PendingMediaUpload): Promise<void>;
	findPendingUploadById(id: string): Promise<PendingMediaUpload | undefined>;
	deletePendingUpload(id: string): Promise<void>;
	listExpiredPendingUploads(
		nowEpochMs: number,
		limit?: number,
	): Promise<PendingMediaUpload[]>;
}
