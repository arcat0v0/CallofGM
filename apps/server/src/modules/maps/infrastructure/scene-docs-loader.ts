import { emptySceneDocs, SCENE_DOC_COLLECTIONS, type SceneDocsSnapshot } from "@cogm/shared";
import { eq } from "drizzle-orm";
import type { DbClient } from "@/platform/db/client";
import { sessionScenes } from "@/platform/db/schema";
import {
	docAudience,
	type HandoutAudiences,
	NO_HANDOUT_AUDIENCES,
	viewerCanSee,
} from "../application/note-audience";
import { toPlayerWireDoc, toWireDoc } from "../application/scene-docs";
import { loadAllDocs, loadHandoutAudiences } from "./drizzle-maps-repository";

export interface SceneDocsViewer {
	isGm: boolean;
	/** 玩家认领的人物；决定能看到哪些关联了秘密情报的笔记 */
	claimedCharacterId?: string | null;
}

/**
 * 快照用：GM 看到全部文档；玩家只拿到自己可见的文档
 * （非 hidden；关联情报的笔记仅限已获授该情报者）。服务端过滤，不下发后在前端隐藏。
 */
export async function loadSceneDocsSnapshot(
	db: DbClient,
	sessionSceneId: string,
	viewer: SceneDocsViewer | boolean,
): Promise<SceneDocsSnapshot> {
	const { isGm, claimedCharacterId = null } =
		typeof viewer === "boolean" ? { isGm: viewer } : viewer;
	const all = await loadAllDocs(db, { kind: "session", id: sessionSceneId });
	let audiences: HandoutAudiences = NO_HANDOUT_AUDIENCES;
	if (
		!isGm &&
		all.notes.some((note) => typeof note.data.handoutId === "string")
	) {
		const [scene] = await db
			.select({ sessionId: sessionScenes.sessionId })
			.from(sessionScenes)
			.where(eq(sessionScenes.id, sessionSceneId));
		if (scene) {
			audiences = await loadHandoutAudiences(db, scene.sessionId);
		}
	}
	const docs: SceneDocsSnapshot["docs"] = emptySceneDocs();
	for (const collection of SCENE_DOC_COLLECTIONS) {
		docs[collection] = all[collection]
			.filter((doc) =>
				viewerCanSee(docAudience(collection, doc, audiences), {
					isGm,
					claimedCharacterId,
				}),
			)
			.map((doc) => isGm ? toWireDoc(doc) : toPlayerWireDoc(collection, doc));
	}
	return { sceneId: sessionSceneId, docs };
}
