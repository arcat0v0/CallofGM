import {
	FOG_EXPLORATION_UPLOAD_INTERVAL_MS,
	fogExplorationResolution,
	mapConfigForLevel,
	sceneLevelExists,
	type FogExplorationSnapshot,
	type FogExplorationUpload,
} from "@cogm/shared";
import { and, eq, isNull, notExists, sql } from "drizzle-orm";
import { ForbiddenError } from "@/modules/identity";
import type { DbClient } from "@/platform/db/client";
import {
	sceneFogExplorations,
	sessionClaims,
	sessionKicks,
	sessionScenes,
	sessions,
} from "@/platform/db/schema";
import { AppError } from "@/platform/errors/app-error";
import { parseMapConfig } from "../application/scene-doc-service";
import { MapSceneNotFoundError } from "../domain/errors";

interface ExplorationActor {
	userId: string;
	role: "gm" | "pl";
}

interface SceneRef {
	sessionId: string;
	sceneId: string;
	levelId?: string;
}

function hasActiveSeat(db: DbClient, sessionId: string, userId: string): boolean {
	const kick = db.select({ id: sessionKicks.id })
		.from(sessionKicks)
		.where(and(
			eq(sessionKicks.sessionId, sessionId),
			eq(sessionKicks.userId, userId),
			isNull(sessionKicks.liftedAt),
		));
	const seat = db.select({ id: sessionClaims.id })
		.from(sessionClaims)
		.where(and(
			eq(sessionClaims.sessionId, sessionId),
			eq(sessionClaims.userId, userId),
			isNull(sessionClaims.releasedAt),
			notExists(kick),
		))
		.get();
	return seat !== undefined;
}

function authorizedScene(db: DbClient, { sessionId, sceneId, levelId }: SceneRef, actor: ExplorationActor) {
	const scene = db.select({
		mapJson: sessionScenes.mapJson,
		revision: sessionScenes.explorationRevision,
		ownerId: sessions.ownerId,
	})
		.from(sessionScenes)
		.innerJoin(sessions, eq(sessions.id, sessionScenes.sessionId))
		.where(and(
			eq(sessions.id, sessionId),
			eq(sessionScenes.id, sceneId),
			isNull(sessionScenes.deletedAt),
			isNull(sessions.deletedAt),
		))
		.get();
	if (!scene || (actor.role === "gm" && actor.userId !== scene.ownerId)) {
		throw new MapSceneNotFoundError();
	}
	if (actor.role === "pl" && !hasActiveSeat(db, sessionId, actor.userId)) {
		throw new ForbiddenError("No active claim in this session");
	}
	const map = parseMapConfig(scene.mapJson);
	if (!map.fogExploration) {
		throw new AppError("FOG_EXPLORATION_DISABLED", "Exploration fog is disabled", 403);
	}
	if (!sceneLevelExists(map, levelId ?? null)) throw new MapSceneNotFoundError();
	return {
		...fogExplorationResolution(mapConfigForLevel(map, levelId ?? null)),
		revision: scene.revision,
		ownerId: scene.ownerId,
		levelIds: ["", ...map.levels.map(({ id }) => id)],
	};
}

function forUser(sceneId: string, userId: string) {
	return and(
		eq(sceneFogExplorations.sceneId, sceneId),
		eq(sceneFogExplorations.userId, userId),
	);
}

function forFloor(ref: SceneRef, userId: string) {
	return and(forUser(ref.sceneId, userId), eq(sceneFogExplorations.levelId, ref.levelId ?? ""));
}

const fogKey = [sceneFogExplorations.sceneId, sceneFogExplorations.userId, sceneFogExplorations.levelId];
const emptyBitmap = { width: null, height: null, runsJson: null };

/** Bun SQLite 的事务回调保持同步，保证限频检查、写入以及重置全部原子完成。 */
export class DrizzleFogExploration {
	constructor(private readonly db: DbClient) {}

	read(ref: SceneRef, actor: ExplorationActor): FogExplorationSnapshot {
		return this.db.transaction((tx) => {
			const scene = authorizedScene(tx, ref, actor);
			const row = tx.select()
				.from(sceneFogExplorations)
				.where(forFloor(ref, actor.userId))
				.get();
			const runsJson =
				row?.width === scene.width && row.height === scene.height ? row.runsJson : null;
			return {
				width: scene.width,
				height: scene.height,
				revision: { scene: scene.revision, user: row?.revision ?? 0 },
				bitmap: runsJson === null ? null : { format: "rle-v1", runs: JSON.parse(runsJson) },
			};
		});
	}

	write(ref: SceneRef, actor: ExplorationActor, upload: FogExplorationUpload, now: number): void {
		this.db.transaction((tx) => {
			const scene = authorizedScene(tx, ref, actor);
			const row = tx.select({
				revision: sceneFogExplorations.revision,
				uploadedAt: sceneFogExplorations.uploadedAt,
			})
				.from(sceneFogExplorations)
				.where(forFloor(ref, actor.userId))
				.get();
			const { width, height, revision, runs } = upload;
			if (width !== scene.width || height !== scene.height) {
				throw new AppError("FOG_EXPLORATION_DIMENSIONS", "Exploration dimensions do not match the scene", 400);
			}
			if (revision.scene !== scene.revision || revision.user !== (row?.revision ?? 0)) {
				throw new AppError("FOG_EXPLORATION_STALE", "Reload exploration before uploading", 409);
			}
			if (row?.uploadedAt != null) {
				const retryAfterMs = row.uploadedAt + FOG_EXPLORATION_UPLOAD_INTERVAL_MS - now;
				if (retryAfterMs > 0) {
					throw new AppError(
						"FOG_EXPLORATION_THROTTLED",
						"Exploration uploads are too frequent",
						429,
						{ retryAfterMs, retryAfterSeconds: Math.ceil(retryAfterMs / 1000) },
					);
				}
			}
			const values = { width, height, runsJson: JSON.stringify(runs), uploadedAt: now };
			tx.insert(sceneFogExplorations)
				.values({ ...values, sceneId: ref.sceneId, userId: actor.userId, levelId: ref.levelId ?? "" })
				.onConflictDoUpdate({ target: fogKey, set: values })
				.run();
		}, { behavior: "immediate" });
	}

	reset(ref: SceneRef, actor: ExplorationActor, userId?: string): void {
		if (actor.role !== "gm") throw new ForbiddenError();
		this.db.transaction((tx) => {
			const scene = authorizedScene(tx, ref, actor);
			if (userId !== undefined) {
				const existing = tx.select({ userId: sceneFogExplorations.userId })
					.from(sceneFogExplorations)
					.where(forUser(ref.sceneId, userId))
					.get();
				if (!existing && userId !== scene.ownerId && !hasActiveSeat(tx, ref.sessionId, userId)) {
					throw new AppError("FOG_EXPLORATION_USER_NOT_FOUND", "User has no exploration in this session", 404);
				}
				tx.insert(sceneFogExplorations)
					.values(scene.levelIds.map((levelId) => ({ sceneId: ref.sceneId, userId, revision: 1, levelId })))
					.onConflictDoUpdate({
						target: fogKey,
						set: { ...emptyBitmap, revision: sql`${sceneFogExplorations.revision} + 1` },
					})
					.run();
				return;
			}
			tx.update(sessionScenes)
				.set({ explorationRevision: scene.revision + 1 })
				.where(eq(sessionScenes.id, ref.sceneId))
				.run();
			tx.update(sceneFogExplorations)
				.set(emptyBitmap)
				.where(eq(sceneFogExplorations.sceneId, ref.sceneId))
				.run();
		}, { behavior: "immediate" });
	}
}
