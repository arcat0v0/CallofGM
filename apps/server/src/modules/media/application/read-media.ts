import {
	type MediaAssetMetadata,
	type MediaVariant,
	parseMediaAssetMetadata,
} from "@cogm/shared";
import { type ActorContext, requireActor } from "@/modules/identity";
import { logger } from "@/platform/logging/logger";
import {
	MediaAssetNotFoundError,
	StorageUnavailableError,
	UnauthorizedMediaAccessError,
} from "../domain/media-errors";
import {
	DERIVATIVE_CONTENT_TYPE,
	tileStorageKey,
	variantStorageKey,
} from "../domain/media-keys";
import type {
	MediaAsset,
	MediaRepository,
	MediaRuntimeStoragePort,
	MediaStorage,
} from "./ports";

export type ReadMediaResult =
	| {
			kind: "local";
			data: Uint8Array;
			mimeType: string;
			size: number;
	  }
	| {
			kind: "redirect";
			url: string;
	  };

/** 读取目标：原图、派生图（无派生时回退原图），或瓦片网格里的某一块 */
export type MediaReadTarget =
	| { kind: "original" }
	| { kind: "variant"; variant: MediaVariant }
	| { kind: "tile"; col: number; row: number };

interface ResolvedObject {
	key: string;
	mimeType: string;
	/** 是派生文件（读取失败可回退到原图 / 视为不存在） */
	derived: boolean;
}

export class ReadMediaUseCase {
	constructor(
		private readonly repo: MediaRepository,
		private readonly storage: MediaStorage,
		private readonly runtimeStorage?: MediaRuntimeStoragePort,
	) {}

	/**
	 * 三条读取路径（原图 / 派生图 / 瓦片）与元数据共用同一道可见性校验：
	 * 团成员、当前场景、秘密情报等规则都在 `checkMediaAccess` 里，这里不重复实现。
	 */
	private async loadAuthorized(
		actor: ActorContext | null,
		id: string,
	): Promise<MediaAsset> {
		const authenticated = requireActor(actor);
		const asset = await this.repo.findById(id);
		if (!asset) {
			throw new MediaAssetNotFoundError();
		}
		if (!(await this.repo.checkMediaAccess(authenticated, asset.id))) {
			throw new UnauthorizedMediaAccessError();
		}
		return asset;
	}

	async metadata(
		actor: ActorContext | null,
		id: string,
	): Promise<MediaAssetMetadata> {
		const asset = await this.loadAuthorized(actor, id);
		return parseMediaAssetMetadata(asset.metadataJson);
	}

	async execute(
		actor: ActorContext | null,
		id: string,
		target: MediaReadTarget = { kind: "original" },
	): Promise<ReadMediaResult> {
		const asset = await this.loadAuthorized(actor, id);
		const resolved = this.resolveTarget(asset, target);

		if (asset.storageProvider === "s3") {
			return this.redirectTo(resolved.key);
		}

		try {
			const data = await this.storage.read(resolved.key);
			return {
				kind: "local",
				data,
				mimeType: resolved.mimeType,
				size: data.byteLength,
			};
		} catch (error) {
			if (!resolved.derived) {
				throw error;
			}
			if (target.kind === "tile") {
				throw new MediaAssetNotFoundError("Media tile not found");
			}
			logger.warn("media.variant.missing_fallback_original", {
				assetId: asset.id,
				reason: error instanceof Error ? error.message : String(error),
			});
			const data = await this.storage.read(asset.storageKey);
			return {
				kind: "local",
				data,
				mimeType: asset.mimeType,
				size: data.byteLength,
			};
		}
	}

	private resolveTarget(
		asset: MediaAsset,
		target: MediaReadTarget,
	): ResolvedObject {
		const original: ResolvedObject = {
			key: asset.storageKey,
			mimeType: asset.mimeType,
			derived: false,
		};
		if (target.kind === "original") {
			return original;
		}
		const metadata = parseMediaAssetMetadata(asset.metadataJson);
		if (target.kind === "variant") {
			return metadata.variants?.[target.variant]
				? {
						key: variantStorageKey(asset.storageKey, target.variant),
						mimeType: DERIVATIVE_CONTENT_TYPE,
						derived: true,
					}
				: original;
		}
		const tiles = metadata.tiles;
		if (
			!tiles ||
			!Number.isInteger(target.col) ||
			!Number.isInteger(target.row) ||
			target.col < 0 ||
			target.row < 0 ||
			target.col >= tiles.cols ||
			target.row >= tiles.rows
		) {
			throw new MediaAssetNotFoundError("Media tile not found");
		}
		return {
			key: tileStorageKey(asset.storageKey, target.col, target.row),
			mimeType: DERIVATIVE_CONTENT_TYPE,
			derived: true,
		};
	}

	private redirectTo(key: string): ReadMediaResult {
		const s3Client = this.runtimeStorage?.getS3Client() ?? null;
		if (!s3Client) {
			throw new StorageUnavailableError(
				"Object storage is not configured to serve this media asset",
			);
		}
		const s3Config = this.runtimeStorage!.getStorageConfig().s3;
		const url =
			s3Config.accessMode === "private"
				? s3Client.presignGetUrl(key, {
						expiresInSeconds: s3Config.signedUrlTtlSeconds,
						useCustomDownloadDomain: true,
					})
				: s3Client.buildPublicUrl(key);
		return { kind: "redirect", url };
	}
}
