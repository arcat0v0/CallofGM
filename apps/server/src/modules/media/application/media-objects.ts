import { derivativeStorageKeys } from "../domain/media-keys";
import { StorageUnavailableError } from "../domain/media-errors";
import { parseMediaAssetMetadata } from "@cogm/shared";
import { logger } from "@/platform/logging/logger";
import type { S3CompatibleClient } from "@/platform/storage/s3-client";
import type {
	MediaAsset,
	MediaRuntimeStoragePort,
	MediaStorage,
} from "./ports";

const IMMUTABLE_CACHE_CONTROL = "public, max-age=31536000, immutable";

/**
 * 对“当前写入目标”（本地磁盘或 OSS）的最小读写抽象：
 * 上传流水线与清理逻辑只依赖它，不关心具体后端。
 */
export interface AssetObjectStore {
	readonly provider: "local" | "s3";
	/** OSS 桶名；本地为 null */
	readonly bucket: string | null;
	put(key: string, data: Uint8Array, contentType: string): Promise<void>;
	remove(key: string): Promise<void>;
}

export function localObjectStore(storage: MediaStorage): AssetObjectStore {
	return {
		provider: "local",
		bucket: null,
		put: (key, data) => storage.store(key, data),
		remove: (key) => storage.delete(key),
	};
}

export function s3ObjectStore(
	client: S3CompatibleClient,
	bucket: string,
): AssetObjectStore {
	return {
		provider: "s3",
		bucket,
		put: async (key, data, contentType) => {
			try {
				await client.putObject(key, data, {
					contentType,
					cacheControl: IMMUTABLE_CACHE_CONTROL,
				});
			} catch (error) {
				throw new StorageUnavailableError(
					error instanceof Error
						? error.message
						: "Failed to upload media to object storage",
				);
			}
		},
		remove: (key) => client.deleteObject(key),
	};
}

/**
 * 删除资产的全部文件：原图 + 元数据登记的缩略图/预览/瓦片。
 * 软删除保留文件，因此只有真正的“彻底清除”流程（回收站清空、孤儿回收）才应调用；
 * 逐个尝试，任何一项失败都在最后统一抛出，调用方据此保留数据库行以便重试。
 */
export class MediaFileCleaner {
	constructor(
		private readonly mediaStorage: MediaStorage,
		private readonly runtimeStorage: MediaRuntimeStoragePort,
	) {}

	async deleteAssetFiles(
		asset: Pick<
			MediaAsset,
			"id" | "storageProvider" | "storageBucket" | "storageKey" | "metadataJson"
		>,
	): Promise<void> {
		const store = this.storeFor(asset);
		const metadata = parseMediaAssetMetadata(asset.metadataJson);
		const keys = [
			...derivativeStorageKeys(asset.storageKey, metadata),
			asset.storageKey,
		];
		const results = await Promise.allSettled(
			keys.map((key) => store.remove(key)),
		);
		const failed = results.filter((result) => result.status === "rejected");
		if (failed.length > 0) {
			logger.error("media.asset_files.delete_failed", {
				assetId: asset.id,
				failed: failed.length,
				total: keys.length,
			});
			throw new StorageUnavailableError(
				`Failed to delete ${failed.length} of ${keys.length} stored files for media asset`,
			);
		}
	}

	private storeFor(
		asset: Pick<MediaAsset, "storageProvider" | "storageBucket">,
	): AssetObjectStore {
		if (asset.storageProvider !== "s3") {
			return localObjectStore(this.mediaStorage);
		}
		const client = this.runtimeStorage.getS3Client();
		const activeBucket = this.runtimeStorage.getStorageConfig().s3.bucket;
		if (!client || asset.storageBucket !== activeBucket) {
			throw new StorageUnavailableError(
				"Object storage bucket for this asset is not the active configured bucket",
			);
		}
		return s3ObjectStore(client, activeBucket);
	}
}
