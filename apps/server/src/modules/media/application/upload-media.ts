import { createHash } from "crypto";
import {
	type MediaAssetMetadata,
	type PresignMediaUploadResponse,
} from "@cogm/shared";
import {
	type ActorContext,
	ForbiddenError,
	requireActor,
} from "@/modules/identity";
import {
	detectFileMimeType,
	detectFileMimeTypeFromRanges,
	hasAudioMp4FtypPrefix,
} from "@/platform/file-type";
import { logger } from "@/platform/logging/logger";
import type { Clock, IdGenerator } from "@/platform/ports";
import {
	extensionForMimeType,
	joinObjectKey,
	type S3CompatibleClient,
} from "@/platform/storage/s3-client";
import {
	type ByteRangeReader,
	bufferRangeReader,
	detectVideoMimeType,
} from "@/platform/video-probe";
import {
	FileSizeExceededError,
	ImageDimensionsExceededError,
	InvalidFileContentError,
	PendingUploadExpiredError,
	PendingUploadNotFoundError,
	StorageUnavailableError,
	UnsupportedMimeTypeError,
	UploadedObjectMissingError,
	UploadSizeMismatchError,
} from "../domain/media-errors";
import { derivativeStorageKeys } from "../domain/media-keys";
import {
	assertDeclaredTypeAllowedForPurpose,
	assertMimeAllowedForPurpose,
	assertWithinPurposeSize,
	megabytesLabel,
	type PurposeUploadRule,
	resolvePurposeRule,
} from "../domain/media-purpose-rules";
import { MediaIngest } from "./media-ingest";
import {
	type AssetObjectStore,
	localObjectStore,
	s3ObjectStore,
} from "./media-objects";
import type {
	MediaAsset,
	MediaImageProcessor,
	MediaRepository,
	MediaRuntimeStoragePort,
	MediaStorage,
} from "./ports";

const HEAD_PROBE_BYTES = 64 * 1024;
const TAIL_PROBE_BYTES = 128 * 1024;
const PRESIGN_EXPIRES_SECONDS = 15 * 60;

export interface UploadMediaInput {
	ownerId: string;
	blob: Blob;
	filename: string;
	purpose: string;
}

export interface PresignMediaUploadInput {
	ownerId: string;
	filename: string;
	size: number;
	contentType: string;
	purpose: string;
}

export interface CompleteMediaUploadInput {
	ownerId: string;
	uploadToken: string;
	sha256?: string;
}

export function requireMediaUploader(actor: ActorContext | null): string {
	const authenticated = requireActor(actor);
	if (
		authenticated.type !== "user" ||
		(authenticated.role !== "gm" && authenticated.role !== "pl")
	) {
		throw new ForbiddenError(
			"Only a game master or player account can upload media",
		);
	}
	return authenticated.userId;
}

/** 完整字节上的魔数嗅探；该用途允许视频时再补一轮视频容器检测 */
function detectUploadMimeType(
	data: Uint8Array,
	rule: PurposeUploadRule,
): string | null {
	return (
		detectFileMimeType(data) ??
		(rule.allowVideo ? detectVideoMimeType(data) : null)
	);
}

async function removeAll(
	store: AssetObjectStore,
	keys: readonly string[],
): Promise<void> {
	await Promise.allSettled(keys.map((key) => store.remove(key)));
}

export class UploadMediaUseCase {
	private readonly ingest: MediaIngest;

	constructor(
		private readonly repo: MediaRepository,
		private readonly mediaStorage: MediaStorage,
		private readonly idGenerator: IdGenerator,
		private readonly clock: Clock,
		private readonly runtimeStorage: MediaRuntimeStoragePort,
		imageProcessor: MediaImageProcessor,
	) {
		this.ingest = new MediaIngest(imageProcessor);
	}

	async execute(input: UploadMediaInput): Promise<MediaAsset> {
		const storageConfig = this.runtimeStorage.getStorageConfig();
		const purpose = input.purpose || "general";
		const rule = resolvePurposeRule(purpose, storageConfig.maxMediaUploadBytes);

		assertWithinPurposeSize(rule, input.blob.size);
		const arrayBuffer = await input.blob.arrayBuffer();
		const data = new Uint8Array(arrayBuffer);

		const size = data.length;
		assertWithinPurposeSize(rule, size);

		const mimeType = detectUploadMimeType(data, rule);
		if (!mimeType) {
			throw new UnsupportedMimeTypeError();
		}
		assertMimeAllowedForPurpose(purpose, rule, mimeType);

		const sha256 = createHash("sha256").update(data).digest("hex");
		const id = this.idGenerator.nextId();
		const now = this.clock.nowEpochMs();

		const target = this.resolveTarget(storageConfig, id, mimeType, input.filename);

		// 先生成并写入派生文件，再写原图；任何一步失败都回滚已写入的内容，
		// 不留下没有数据库行的孤儿文件
		const metadata = await this.ingest.buildMetadata({
			purpose,
			rule,
			mimeType,
			storageKey: target.storageKey,
			store: target.store,
			readImage: async () => data,
			videoReader: bufferRangeReader(data),
		});
		const createdKeys = [
			...derivativeStorageKeys(target.storageKey, metadata),
			target.storageKey,
		];

		try {
			await target.store.put(target.storageKey, data, mimeType);
		} catch (error) {
			await removeAll(target.store, createdKeys);
			throw error;
		}

		const asset: MediaAsset = {
			id,
			ownerId: input.ownerId,
			purpose,
			storageProvider: target.store.provider,
			storageBucket: target.store.bucket,
			storageKey: target.storageKey,
			filename: input.filename,
			mimeType,
			size,
			sha256,
			metadataJson: JSON.stringify(metadata),
			deletedAt: null,
			createdAt: now,
		};

		try {
			await this.repo.insert(asset);
		} catch (error) {
			await removeAll(target.store, createdKeys);
			throw error;
		}
		return asset;
	}

	private resolveTarget(
		storageConfig: ReturnType<MediaRuntimeStoragePort["getStorageConfig"]>,
		id: string,
		mimeType: string,
		filename: string,
	): { store: AssetObjectStore; storageKey: string } {
		if (storageConfig.mode === "s3") {
			const s3Client = this.runtimeStorage.getS3Client();
			if (!s3Client) {
				throw new StorageUnavailableError(
					"Object storage is enabled but not configured",
				);
			}
			const ext = extensionForMimeType(mimeType, filename);
			return {
				store: s3ObjectStore(s3Client, storageConfig.s3.bucket),
				storageKey: joinObjectKey(
					storageConfig.s3.keyPrefix,
					"media",
					`${id}${ext}`,
				),
			};
		}
		return {
			store: localObjectStore(this.mediaStorage),
			storageKey: crypto.randomUUID(),
		};
	}
}

export class PresignMediaUploadUseCase {
	constructor(
		private readonly repo: MediaRepository,
		private readonly runtimeStorage: MediaRuntimeStoragePort,
		private readonly idGenerator: IdGenerator,
		private readonly clock: Clock,
	) {}

	async execute(
		input: PresignMediaUploadInput,
	): Promise<PresignMediaUploadResponse> {
		const storageConfig = this.runtimeStorage.getStorageConfig();
		const purpose = input.purpose || "general";
		const rule = resolvePurposeRule(purpose, storageConfig.maxMediaUploadBytes);
		assertWithinPurposeSize(rule, input.size);
		assertDeclaredTypeAllowedForPurpose(purpose, rule, input.contentType);

		if (storageConfig.mode !== "s3") {
			return {
				mode: "local",
				maxUploadBytes: rule.maxBytes,
			};
		}

		const s3Client = this.runtimeStorage.getS3Client();
		if (!s3Client) {
			throw new StorageUnavailableError(
				"Object storage is enabled but not configured",
			);
		}

		const uploadToken = this.idGenerator.nextId();
		const objectId = this.idGenerator.nextId();
		const ext = extensionForMimeType(input.contentType, input.filename);
		const storageKey = joinObjectKey(
			storageConfig.s3.keyPrefix,
			"media",
			`${objectId}${ext}`,
		);
		const now = this.clock.nowEpochMs();
		const presigned = s3Client.presignPutUrl(storageKey, {
			contentType: input.contentType,
			expiresInSeconds: PRESIGN_EXPIRES_SECONDS,
			usePublicUploadEndpoint: true,
			now: new Date(now),
		});

		await this.repo.insertPendingUpload({
			id: uploadToken,
			ownerId: input.ownerId,
			purpose,
			storageKey,
			storageBucket: storageConfig.s3.bucket,
			filename: input.filename,
			declaredContentType: input.contentType,
			expectedSize: input.size,
			expiresAt: presigned.expiresAt,
			createdAt: now,
		});

		return {
			mode: "direct",
			maxUploadBytes: rule.maxBytes,
			uploadToken,
			uploadUrl: presigned.url,
			method: "PUT",
			headers: presigned.headers,
			expiresAt: presigned.expiresAt,
		};
	}
}

function s3RangeReader(
	client: S3CompatibleClient,
	key: string,
	size: number,
): ByteRangeReader {
	return {
		size,
		read: (start, endInclusive) =>
			client.getObjectRange(key, start, Math.min(endInclusive, size - 1)),
	};
}

export class CompleteMediaUploadUseCase {
	private readonly ingest: MediaIngest;

	constructor(
		private readonly repo: MediaRepository,
		private readonly runtimeStorage: MediaRuntimeStoragePort,
		private readonly idGenerator: IdGenerator,
		private readonly clock: Clock,
		imageProcessor: MediaImageProcessor,
	) {
		this.ingest = new MediaIngest(imageProcessor);
	}

	async execute(input: CompleteMediaUploadInput): Promise<MediaAsset> {
		const pending = await this.repo.findPendingUploadById(input.uploadToken);
		if (!pending) {
			throw new PendingUploadNotFoundError();
		}
		if (pending.ownerId !== input.ownerId) {
			throw new ForbiddenError("Cannot finalize another user's upload");
		}

		const s3Client = this.runtimeStorage.getS3Client();
		if (!s3Client) {
			throw new StorageUnavailableError(
				"Object storage is not configured to verify this upload",
			);
		}

		const now = this.clock.nowEpochMs();
		if (pending.expiresAt <= now) {
			await this.repo.deletePendingUpload(pending.id).catch(() => undefined);
			await s3Client.deleteObject(pending.storageKey).catch(() => undefined);
			throw new PendingUploadExpiredError();
		}

		const storageConfig = this.runtimeStorage.getStorageConfig();
		const purpose = pending.purpose || "general";
		const rule = resolvePurposeRule(purpose, storageConfig.maxMediaUploadBytes);

		let head;
		try {
			head = await s3Client.headObject(pending.storageKey);
		} catch (error) {
			throw new StorageUnavailableError(
				error instanceof Error
					? error.message
					: "Failed to verify uploaded object",
			);
		}
		if (!head) {
			throw new UploadedObjectMissingError();
		}

		const cleanupBadObject = async () => {
			await s3Client.deleteObject(pending.storageKey).catch(() => undefined);
			await this.repo.deletePendingUpload(pending.id).catch(() => undefined);
		};

		if (head.contentLength <= 0 || head.contentLength > rule.maxBytes) {
			await cleanupBadObject();
			throw new FileSizeExceededError(
				`File size exceeds the maximum limit of ${megabytesLabel(rule.maxBytes)}`,
			);
		}

		if (head.contentLength !== pending.expectedSize) {
			await cleanupBadObject();
			throw new UploadSizeMismatchError();
		}

		let headBytes: Uint8Array;
		try {
			const headEnd = Math.min(head.contentLength - 1, HEAD_PROBE_BYTES - 1);
			headBytes = await s3Client.getObjectRange(pending.storageKey, 0, headEnd);
		} catch (error) {
			throw new StorageUnavailableError(
				error instanceof Error
					? error.message
					: "Failed to inspect uploaded object header",
			);
		}

		let detectedMime = detectFileMimeTypeFromRanges(headBytes);
		if (
			!detectedMime &&
			hasAudioMp4FtypPrefix(headBytes) &&
			head.contentLength > HEAD_PROBE_BYTES
		) {
			try {
				const tailStart = Math.max(0, head.contentLength - TAIL_PROBE_BYTES);
				const tailBytes = await s3Client.getObjectRange(
					pending.storageKey,
					tailStart,
					head.contentLength - 1,
				);
				detectedMime = detectFileMimeTypeFromRanges(headBytes, tailBytes);
			} catch (error) {
				logger.warn("media.direct_upload.tail_probe_failed", {
					storageKey: pending.storageKey,
					reason: error instanceof Error ? error.message : String(error),
				});
			}
		}
		if (!detectedMime && rule.allowVideo) {
			detectedMime = detectVideoMimeType(headBytes);
		}

		if (!detectedMime) {
			await cleanupBadObject();
			throw new UnsupportedMimeTypeError();
		}
		try {
			assertMimeAllowedForPurpose(purpose, rule, detectedMime);
		} catch (error) {
			await cleanupBadObject();
			throw error;
		}

		const store = s3ObjectStore(s3Client, storageConfig.s3.bucket);
		const contentLength = head.contentLength;
		let metadata: MediaAssetMetadata;
		try {
			metadata = await this.ingest.buildMetadata({
				purpose,
				rule,
				mimeType: detectedMime,
				storageKey: pending.storageKey,
				store,
				readImage: async () => {
					try {
						return await s3Client.getObject(pending.storageKey);
					} catch (error) {
						throw new StorageUnavailableError(
							error instanceof Error
								? error.message
								: "Failed to read uploaded object for processing",
						);
					}
				},
				videoReader: s3RangeReader(s3Client, pending.storageKey, contentLength),
			});
		} catch (error) {
			// 内容问题（不可解码、像素超限）：丢弃对象与票据；存储故障保留以便重试
			if (
				error instanceof InvalidFileContentError ||
				error instanceof ImageDimensionsExceededError
			) {
				await cleanupBadObject();
			}
			throw error;
		}

		const asset: MediaAsset = {
			id: this.idGenerator.nextId(),
			ownerId: pending.ownerId,
			purpose,
			storageProvider: "s3",
			storageBucket: pending.storageBucket,
			storageKey: pending.storageKey,
			filename: pending.filename,
			mimeType: detectedMime,
			size: contentLength,
			sha256: input.sha256?.toLowerCase() ?? "",
			metadataJson: JSON.stringify(metadata),
			deletedAt: null,
			createdAt: now,
		};

		try {
			await this.repo.insert(asset);
			await this.repo.deletePendingUpload(pending.id);
		} catch (error) {
			await removeAll(store, [
				...derivativeStorageKeys(pending.storageKey, metadata),
				pending.storageKey,
			]);
			throw error;
		}

		return asset;
	}
}

export class CleanupExpiredPendingUploadsUseCase {
	constructor(
		private readonly repo: MediaRepository,
		private readonly runtimeStorage: MediaRuntimeStoragePort,
		private readonly clock: Clock,
	) {}

	async execute(): Promise<number> {
		const expired = await this.repo.listExpiredPendingUploads(
			this.clock.nowEpochMs(),
			100,
		);
		if (expired.length === 0) {
			return 0;
		}
		const s3Client = this.runtimeStorage.getS3Client();
		const activeBucket = this.runtimeStorage.getStorageConfig().s3.bucket;
		let cleaned = 0;
		for (const item of expired) {
			if (s3Client && item.storageBucket === activeBucket) {
				await s3Client.deleteObject(item.storageKey).catch(() => undefined);
			}
			await this.repo.deletePendingUpload(item.id).catch(() => undefined);
			cleaned += 1;
		}
		logger.info("media.pending_uploads.cleaned", { count: cleaned });
		return cleaned;
	}
}
