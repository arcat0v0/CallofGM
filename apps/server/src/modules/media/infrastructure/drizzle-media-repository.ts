import { and, eq, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { type ActorContext, holderOfActor } from "@/modules/identity";
import type { DbClient } from "@/platform/db/client";
import {
	characterPortraits,
	characters,
	handoutGrantRecipients,
	handoutGrants,
	handouts,
	mediaAssets,
	pendingMediaUploads,
	sceneAmbientSounds,
	sceneTiles,
	sceneTokens,
	scenes,
	sessionCharacters,
	sessionClaims,
	sessionScenes,
	sessions,
	tracks,
} from "@/platform/db/schema";
import type {
	MediaAsset,
	MediaRepository,
	PendingMediaUpload,
} from "../application/ports";

type SeatHolder = ReturnType<typeof holderOfActor>;

export class DrizzleMediaRepository implements MediaRepository {
	constructor(private readonly db: DbClient) {}

	async insert(asset: MediaAsset): Promise<void> {
		await this.db.insert(mediaAssets).values(asset);
	}

	async findById(id: string): Promise<MediaAsset | undefined> {
		const [asset] = await this.db
			.select()
			.from(mediaAssets)
			.where(eq(mediaAssets.id, id))
			.limit(1);
		if (!asset) {
			return undefined;
		}
		return {
			...asset,
			storageProvider: asset.storageProvider === "s3" ? "s3" : "local",
			storageBucket: asset.storageBucket ?? null,
		};
	}

	async insertPendingUpload(record: PendingMediaUpload): Promise<void> {
		await this.db.insert(pendingMediaUploads).values(record);
	}

	async findPendingUploadById(
		id: string,
	): Promise<PendingMediaUpload | undefined> {
		const [row] = await this.db
			.select()
			.from(pendingMediaUploads)
			.where(eq(pendingMediaUploads.id, id))
			.limit(1);
		return row;
	}

	async deletePendingUpload(id: string): Promise<void> {
		await this.db
			.delete(pendingMediaUploads)
			.where(eq(pendingMediaUploads.id, id));
	}

	async listExpiredPendingUploads(
		nowEpochMs: number,
		limit = 100,
	): Promise<PendingMediaUpload[]> {
		return this.db
			.select()
			.from(pendingMediaUploads)
			.where(lte(pendingMediaUploads.expiresAt, nowEpochMs))
			.limit(limit);
	}

	async checkMediaAccess(
		actor: ActorContext,
		assetId: string,
	): Promise<boolean> {
		const db = this.db;
		if (actor.type === "user") {
			const owned = await db
				.select({ id: mediaAssets.id })
				.from(mediaAssets)
				.where(
					and(
						eq(mediaAssets.id, assetId),
						eq(mediaAssets.ownerId, actor.userId),
					),
				)
				.limit(1);
			if (owned.length > 0) {
				return true;
			}

			const sessionOwned = await db
				.select({ id: sessions.id })
				.from(sessions)
				.innerJoin(
					sessionCharacters,
					eq(sessions.id, sessionCharacters.sessionId),
				)
				.innerJoin(
					characterPortraits,
					eq(sessionCharacters.characterId, characterPortraits.characterId),
				)
				.where(
					and(
						eq(sessions.ownerId, actor.userId),
						eq(characterPortraits.portraitAssetId, assetId),
					),
				)
				.limit(1);
			if (sessionOwned.length > 0) {
				return true;
			}
		}

		const holder = holderOfActor(actor);

		const bgAccess = await db
			.select({ id: sessions.id })
			.from(sessions)
			.innerJoin(sessionClaims, eq(sessions.id, sessionClaims.sessionId))
			.innerJoin(scenes, eq(sessions.currentSceneId, scenes.id))
			.where(
				and(
					holder.holderKind === "user"
						? eq(sessionClaims.userId, holder.userId!)
						: eq(sessionClaims.playerId, holder.playerId!),
					isNull(sessionClaims.releasedAt),
					eq(scenes.bgAssetId, assetId),
				),
			)
			.limit(1);

		if (bgAccess.length > 0) {
			return true;
		}

		const trackAccess = await db
			.select({ id: tracks.id })
			.from(tracks)
			.innerJoin(sessions, eq(sessions.moduleId, tracks.moduleId))
			.innerJoin(sessionClaims, eq(sessions.id, sessionClaims.sessionId))
			.where(
				and(
					holder.holderKind === "user"
						? eq(sessionClaims.userId, holder.userId!)
						: eq(sessionClaims.playerId, holder.playerId!),
					isNull(sessionClaims.releasedAt),
					or(
						eq(tracks.audioAssetId, assetId),
						eq(tracks.coverAssetId, assetId),
					),
				),
			)
			.limit(1);

		if (trackAccess.length > 0) {
			return true;
		}

		const portraitAccess = await db
			.select({ id: sessions.id })
			.from(sessions)
			.innerJoin(sessionClaims, eq(sessions.id, sessionClaims.sessionId))
			.innerJoin(
				sessionCharacters,
				eq(sessions.id, sessionCharacters.sessionId),
			)
			.innerJoin(
				characterPortraits,
				eq(sessionCharacters.characterId, characterPortraits.characterId),
			)
			.where(
				and(
					holder.holderKind === "user"
						? eq(sessionClaims.userId, holder.userId!)
						: eq(sessionClaims.playerId, holder.playerId!),
					isNull(sessionClaims.releasedAt),
					eq(characterPortraits.portraitAssetId, assetId),
				),
			)
			.limit(1);

		if (portraitAccess.length > 0) {
			return true;
		}

		// 战斗地图素材：当前实例引用的底图/前景和可见文档的素材。
		if (await this.checkCurrentMapAccess(holder, assetId)) {
			return true;
		}

		// 情报图片：只对「可见该情报发放记录」的玩家可读。
		// 公开情报：玩家在同团有有效 claim；秘密情报：玩家认领的 PC 在可见名单中。
		// 未发放或对其不可见的情报图片一律拒绝（防止秘密情报经可猜 URL 泄漏）。
		const publicHandoutAccess = await db
			.select({ id: handoutGrants.id })
			.from(handoutGrants)
			.innerJoin(handouts, eq(handoutGrants.handoutId, handouts.id))
			.innerJoin(
				sessionClaims,
				and(
					eq(sessionClaims.sessionId, handoutGrants.sessionId),
					holder.holderKind === "user"
						? eq(sessionClaims.userId, holder.userId!)
						: eq(sessionClaims.playerId, holder.playerId!),
					isNull(sessionClaims.releasedAt),
				),
			)
			.where(
				and(eq(handouts.imageAssetId, assetId), eq(handoutGrants.isPublic, 1)),
			)
			.limit(1);

		if (publicHandoutAccess.length > 0) {
			return true;
		}

		const secretHandoutAccess = await db
			.select({ id: handoutGrants.id })
			.from(handoutGrants)
			.innerJoin(handouts, eq(handoutGrants.handoutId, handouts.id))
			.innerJoin(
				handoutGrantRecipients,
				eq(handoutGrantRecipients.grantId, handoutGrants.id),
			)
			.innerJoin(
				sessionClaims,
				and(
					eq(sessionClaims.sessionId, handoutGrants.sessionId),
					holder.holderKind === "user"
						? eq(sessionClaims.userId, holder.userId!)
						: eq(sessionClaims.playerId, holder.playerId!),
					eq(sessionClaims.characterId, handoutGrantRecipients.characterId),
					isNull(sessionClaims.releasedAt),
				),
			)
			.where(
				and(eq(handouts.imageAssetId, assetId), eq(handoutGrants.isPublic, 0)),
			)
			.limit(1);

		if (secretHandoutAccess.length > 0) {
			return true;
		}

		return false;
	}

	/**
	 * 持座者（有效 claim，含 OB）可读其所在团「当前地图实例」引用的素材：
	 * - 实例 `map_json` 的底图 / 前景与楼层底图；
	 * - 实例内**非隐藏**、未删除的 token / tile（`img`）与环境音（`assetId`）；
	 * - 实例内非隐藏的关联 token（`linked`）在自身没有 `img` 时回退展示的人物原型 token 图。
	 *
	 * 不经模组模板（`module_scene_id` 文档）授权，也不看非当前实例；隐藏文档不授权，
	 * 否则 GM 才可见的内容会经可猜 URL 泄漏。note 的 `icon` 是内置图标枚举，不引用素材；
	 * note 关联的情报图片仍走情报发放规则。
	 * 文档表的 `*_session_scene_idx` 先按当前实例收窄，再对 `data_json` 做 `json_extract`。
	 */
	private async checkCurrentMapAccess(
		holder: SeatHolder,
		assetId: string,
	): Promise<boolean> {
		const db = this.db;
		const instances = await db
			.select({
				id: sessionScenes.id,
				inMapConfig: sql<number | null>`(json_extract(${sessionScenes.mapJson}, '$.background.assetId') = ${assetId} or json_extract(${sessionScenes.mapJson}, '$.foreground.assetId') = ${assetId}
					or exists (select 1 from json_each(${sessionScenes.mapJson}, '$.levels') as level
						where json_extract(level.value, '$.background.assetId') = ${assetId}))`,
			})
			.from(sessionClaims)
			.innerJoin(sessions, eq(sessions.id, sessionClaims.sessionId))
			.innerJoin(
				sessionScenes,
				and(
					eq(sessionScenes.id, sessions.currentSessionSceneId),
					eq(sessionScenes.sessionId, sessions.id),
					isNull(sessionScenes.deletedAt),
				),
			)
			.where(
				and(
					holder.holderKind === "user"
						? eq(sessionClaims.userId, holder.userId!)
						: eq(sessionClaims.playerId, holder.playerId!),
					isNull(sessionClaims.releasedAt),
					isNull(sessions.deletedAt),
				),
			);
		if (instances.length === 0) {
			return false;
		}
		if (instances.some((instance) => instance.inMapConfig === 1)) {
			return true;
		}

		const sceneIds = instances.map((instance) => instance.id);
		for (const table of [sceneTokens, sceneTiles]) {
			const [doc] = await db
				.select({ id: table.id })
				.from(table)
				.where(
					and(
						inArray(table.sessionSceneId, sceneIds),
						isNull(table.deletedAt),
						eq(table.hidden, 0),
						sql`json_extract(${table.dataJson}, '$.img') = ${assetId}`,
					),
				)
				.limit(1);
			if (doc) {
				return true;
			}
		}

		const [sound] = await db
			.select({ id: sceneAmbientSounds.id })
			.from(sceneAmbientSounds)
			.innerJoin(mediaAssets, eq(mediaAssets.id, assetId))
			.where(and(
				inArray(sceneAmbientSounds.sessionSceneId, sceneIds),
				isNull(sceneAmbientSounds.deletedAt),
				eq(sceneAmbientSounds.hidden, 0),
				eq(mediaAssets.purpose, "audio"),
				sql`json_extract(${sceneAmbientSounds.dataJson}, '$.assetId') = ${assetId}`,
			))
			.limit(1);
		if (sound) return true;

		const [prototype] = await db
			.select({ id: sceneTokens.id })
			.from(sceneTokens)
			.innerJoin(
				sessionScenes,
				eq(sessionScenes.id, sceneTokens.sessionSceneId),
			)
			.innerJoin(
				sessionCharacters,
				and(
					eq(sessionCharacters.sessionId, sessionScenes.sessionId),
					eq(
						sessionCharacters.characterId,
						sql`json_extract(${sceneTokens.dataJson}, '$.characterId')`,
					),
					isNull(sessionCharacters.deletedAt),
				),
			)
			.innerJoin(
				characters,
				and(
					eq(characters.id, sessionCharacters.characterId),
					isNull(characters.deletedAt),
				),
			)
			.where(
				and(
					inArray(sceneTokens.sessionSceneId, sceneIds),
					isNull(sceneTokens.deletedAt),
					eq(sceneTokens.hidden, 0),
					sql`json_extract(${sceneTokens.dataJson}, '$.linked') = 1`,
					sql`json_extract(${sceneTokens.dataJson}, '$.img') is null`,
					sql`json_extract(${characters.prototypeTokenJson}, '$.img') = ${assetId}`,
				),
			)
			.limit(1);
		return prototype !== undefined;
	}
}
