import type {
	StorageMigrationErrorItemDto,
	StorageMigrationStatusDto,
} from "@cogm/shared";
import { parseMediaAssetMetadata } from "@cogm/shared";
import {
	DERIVATIVE_CONTENT_TYPE,
	derivativeKeySuffixes,
	type MediaStorage,
} from "@/modules/media";
import { logger } from "@/platform/logging/logger";
import type { Clock } from "@/platform/ports";
import {
	extensionForMimeType,
	joinObjectKey,
	normalizeKeyPrefix,
} from "@/platform/storage/s3-client";
import { MigrationAlreadyRunningError } from "../domain/errors";
import {
	diceAssetContentType,
	readLocalDiceAssets,
	resolveLocalDiceAssetsDir,
} from "./dice-assets";
import type { MediaMigrationRepository, ThemeMigrationPort } from "./ports";
import type { SiteSettingsService } from "./site-settings-service";

const MAX_RECORDED_ERRORS = 50;

export class StorageMigrationService {
	private state: StorageMigrationStatusDto = {
		status: "idle",
		jobId: null,
		startedAt: null,
		finishedAt: null,
		media: { total: 0, migrated: 0, skipped: 0, failed: 0 },
		themes: { total: 0, migrated: 0, skipped: 0, failed: 0 },
		dice: { total: 0, migrated: 0, skipped: 0, failed: 0 },
		errors: [],
	};
	private runningPromise: Promise<void> | null = null;
	private readonly diceAssetsDir: string | null;

	constructor(
		private readonly siteSettings: SiteSettingsService,
		private readonly localMediaStorage: MediaStorage,
		private readonly mediaMigrationRepo: MediaMigrationRepository,
		private readonly themeMigrationPort: ThemeMigrationPort,
		private readonly clock: Clock,
		diceAssetsDir?: string | null,
	) {
		this.diceAssetsDir =
			diceAssetsDir === undefined ? resolveLocalDiceAssetsDir() : diceAssetsDir;
	}

	getStatus(): StorageMigrationStatusDto {
		return {
			...this.state,
			media: { ...this.state.media },
			themes: { ...this.state.themes },
			dice: { ...this.state.dice },
			errors: [...this.state.errors],
		};
	}

	async startMigration(): Promise<StorageMigrationStatusDto> {
		if (this.runningPromise) {
			throw new MigrationAlreadyRunningError();
		}
		const client = this.siteSettings.requireS3Client();
		const s3Config = this.siteSettings.getStorageConfig().s3;
		const jobId = crypto.randomUUID();
		this.state = {
			status: "running",
			jobId,
			startedAt: this.clock.nowEpochMs(),
			finishedAt: null,
			media: { total: 0, migrated: 0, skipped: 0, failed: 0 },
			themes: { total: 0, migrated: 0, skipped: 0, failed: 0 },
			dice: { total: 0, migrated: 0, skipped: 0, failed: 0 },
			errors: [],
		};

		const run = async () => {
			try {
				const localAssets = await this.mediaMigrationRepo.listLocalAssets();
				this.state.media.total = localAssets.length;

				for (const asset of localAssets) {
					try {
						const data = await this.localMediaStorage.read(asset.storageKey);
						const ext = extensionForMimeType(asset.mimeType, asset.filename);
						const objectKey = joinObjectKey(
							s3Config.keyPrefix,
							"media",
							`${asset.id}${ext}`,
						);
						await client.putObject(objectKey, data, {
							contentType: asset.mimeType,
							cacheControl: "public, max-age=31536000, immutable",
						});
						// 缩略图、预览与瓦片沿用“原图键 + 后缀”的规则，随原图一起迁移
						const suffixes = derivativeKeySuffixes(
							parseMediaAssetMetadata(asset.metadataJson),
						);
						for (const suffix of suffixes) {
							await client.putObject(
								`${objectKey}${suffix}`,
								await this.localMediaStorage.read(
									`${asset.storageKey}${suffix}`,
								),
								{
									contentType: DERIVATIVE_CONTENT_TYPE,
									cacheControl: "public, max-age=31536000, immutable",
								},
							);
						}
						await this.mediaMigrationRepo.markAssetMigratedToS3(
							asset.id,
							objectKey,
							s3Config.bucket,
						);
						this.state.media.migrated += 1;
					} catch (error) {
						this.state.media.failed += 1;
						this.pushError({
							kind: "media",
							id: asset.id,
							name: asset.filename,
							message: error instanceof Error ? error.message : String(error),
						});
					}
				}

				const themeResult =
					await this.themeMigrationPort.migrateLocalThemesToS3(
						client,
						(progress) => {
							this.state.themes = { ...progress };
						},
					);
				this.state.themes = {
					total: themeResult.total,
					migrated: themeResult.migrated,
					skipped: themeResult.skipped,
					failed: themeResult.failed,
				};
				for (const err of themeResult.errors) {
					this.pushError({
						kind: "theme",
						id: err.id,
						name: err.name,
						message: err.message,
					});
				}

				if (this.diceAssetsDir) {
					const { entries, digest } = await readLocalDiceAssets(
						this.diceAssetsDir,
					);
					this.state.dice.total = entries.length;
					const normalizedPrefix = normalizeKeyPrefix(s3Config.keyPrefix);
					const existingDice = this.siteSettings.getDiceAssetsState();
					if (
						entries.length > 0 &&
						existingDice &&
						existingDice.bucket === s3Config.bucket &&
						existingDice.keyPrefix === normalizedPrefix &&
						existingDice.digest === digest
					) {
						this.state.dice.skipped = entries.length;
					} else if (entries.length > 0) {
						const dicePrefix = joinObjectKey(s3Config.keyPrefix, "dice");
						for (const entry of entries) {
							try {
								const objectKey = joinObjectKey(dicePrefix, entry.relPath);
								await client.putObject(objectKey, entry.data, {
									contentType: diceAssetContentType(entry.relPath),
									cacheControl: "public, max-age=31536000, immutable",
								});
								this.state.dice.migrated += 1;
							} catch (error) {
								this.state.dice.failed += 1;
								this.pushError({
									kind: "dice",
									id: entry.relPath,
									name: entry.relPath,
									message:
										error instanceof Error ? error.message : String(error),
								});
							}
						}
						if (this.state.dice.failed === 0) {
							await this.siteSettings.markDiceAssetsMigratedToS3({
								bucket: s3Config.bucket,
								keyPrefix: normalizedPrefix,
								storagePrefix: dicePrefix,
								digest,
								files: entries.map((entry) => entry.relPath),
								migratedAt: this.clock.nowEpochMs(),
							});
						}
					}
				}

				const totalFailed =
					this.state.media.failed +
					this.state.themes.failed +
					this.state.dice.failed;
				this.state.status = totalFailed > 0 ? "failed" : "completed";
				this.state.finishedAt = this.clock.nowEpochMs();
				logger.audit("admin.storage.migration.finished", {
					jobId,
					status: this.state.status,
					media: this.state.media,
					themes: this.state.themes,
					dice: this.state.dice,
				});
			} catch (error) {
				this.state.status = "failed";
				this.state.finishedAt = this.clock.nowEpochMs();
				this.pushError({
					kind: "media",
					id: "job",
					name: "migration",
					message: error instanceof Error ? error.message : String(error),
				});
				logger.error("admin.storage.migration.crashed", { jobId, err: error });
			} finally {
				this.runningPromise = null;
			}
		};

		this.runningPromise = run();
		return this.getStatus();
	}

	async waitForCompletion(): Promise<StorageMigrationStatusDto> {
		if (this.runningPromise) {
			await this.runningPromise;
		}
		return this.getStatus();
	}

	private pushError(item: StorageMigrationErrorItemDto): void {
		if (this.state.errors.length < MAX_RECORDED_ERRORS) {
			this.state.errors.push(item);
		}
	}
}
