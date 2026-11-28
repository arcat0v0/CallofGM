import { RegionData, SCENE_DOC_COLLECTIONS } from "@cogm/shared";
import { ZodError } from "zod";
import { TokenSpawnInvalidError } from "../domain/errors";
import type { ModuleSceneRecord, SessionSceneRecord, StoredSceneDoc } from "./ports";
import { parseMapConfig } from "./scene-doc-service";
import {
	spawnTokenInstance,
	type TokenInstanceDeps,
	type TokenSession,
} from "./token-instances";

export interface SceneCopyResult {
	scene: SessionSceneRecord;
	/** 为预置的怪物 token 生成了人物实例 */
	charactersChanged: boolean;
}

/**
 * copy-on-first-use：GM 首次切到某模组地图场景时，按模板复制出团内实例。
 * 文档整体克隆并换 id；预置的怪物/NPC token 各自生成独立的团内实例；团内修改不回写模组。
 */
export async function instantiateModuleMap(
	deps: TokenInstanceDeps,
	session: TokenSession,
	moduleScene: ModuleSceneRecord,
	options: { sortOrder: number },
): Promise<SceneCopyResult> {
	const { repo, ids, now } = deps;
	const config = parseMapConfig(moduleScene.mapJson);
	const scene: SessionSceneRecord = {
		id: ids.nextId(),
		sessionId: session.id,
		moduleSceneId: moduleScene.id,
		name: moduleScene.name,
		mapJson: JSON.stringify(config),
		sortOrder: options.sortOrder,
	};
	await repo.insertSessionScene({ ...scene, createdAt: now });

	const templateDocs = await repo.listAllDocs({
		kind: "module",
		id: moduleScene.id,
	});
	const tokenIds = new Map<string, string>();
	const noteIds = new Map<string, string>();
	const regionIds = new Map(templateDocs.regions.map(({ id }) => [id, ids.nextId()]));
	let charactersChanged = false;
	for (const collection of SCENE_DOC_COLLECTIONS) {
		const cloned: StoredSceneDoc[] = [];
		for (const doc of templateDocs[collection]) {
			const id = collection === "regions" ? regionIds.get(doc.id)! : ids.nextId();
			let data = { ...doc.data };
			if (collection === "tokens") {
				tokenIds.set(doc.id, id);
				const resolved = await resolveTokenCharacter(deps, session, data);
				data = resolved.data;
				charactersChanged ||= resolved.spawned;
			} else if (collection === "templates") {
				const origin = data.originTokenId;
				data.originTokenId =
					typeof origin === "string" ? (tokenIds.get(origin) ?? null) : null;
			} else if (collection === "notes") {
				noteIds.set(doc.id, id);
			} else if (collection === "regions") {
				const region = RegionData.safeParse(data);
				if (region.success) {
					data.behaviors = region.data.behaviors.map((behavior) => {
						if (behavior.type !== "trigger") return behavior;
						const { action } = behavior;
						if (action.type === "showNote") {
							const noteId = noteIds.get(action.noteId);
							if (noteId) return { ...behavior, action: { ...action, noteId } };
						}
						if (action.type === "teleport" && action.regionId) {
							const regionId = regionIds.get(action.regionId);
							if (regionId) return { ...behavior, action: { ...action, regionId } };
						}
						return behavior;
					});
				}
			}
			cloned.push({ ...doc, id, createdAt: now, updatedAt: now, data });
		}
		await repo.insertDocs({ kind: "session", id: scene.id }, collection, cloned);
	}
	return { scene, charactersChanged };
}

/**
 * 模板 token 指向资料库 NPC 来源：每个 token 生成独立的团内实例，token 改指实例；
 * 来源已被删除 / 换了规则 / 人物卡已无法解析时降级为无人物 token（保留名字与图片）。
 * 模板里没有玩家所有者，复制时一律清空，实例 token 永不关联。
 */
async function resolveTokenCharacter(
	deps: TokenInstanceDeps,
	session: TokenSession,
	data: Record<string, unknown>,
): Promise<{ data: Record<string, unknown>; spawned: boolean }> {
	const detached = { ...data, characterId: null, linked: false, ownerUserIds: [] };
	const sourceId = data.characterId;
	if (typeof sourceId !== "string") {
		return { data: detached, spawned: false };
	}
	try {
		const { instanceId } = await spawnTokenInstance(deps, session, sourceId);
		return {
			data: { ...detached, characterId: instanceId },
			spawned: true,
		};
	} catch (error) {
		if (error instanceof TokenSpawnInvalidError || error instanceof ZodError) {
			return { data: detached, spawned: false };
		}
		throw error;
	}
}

