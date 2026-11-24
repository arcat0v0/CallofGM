import type { SceneDocsSnapshot } from "@cogm/shared";
import type { DbClient } from "@/platform/db/client";
import type { StoredSceneDoc } from "../application/ports";
import { toWireDoc } from "../application/scene-docs";
import { loadAllDocs } from "./drizzle-maps-repository";

/** 快照用：GM 看到全部文档；玩家只拿到非 hidden 文档（服务端过滤，不下发后在前端隐藏） */
export async function loadSceneDocsSnapshot(
	db: DbClient,
	sessionSceneId: string,
	isGm: boolean,
): Promise<SceneDocsSnapshot> {
	const all = await loadAllDocs(db, { kind: "session", id: sessionSceneId });
	const wire = (docs: StoredSceneDoc[]) =>
		docs.filter((doc) => isGm || !doc.hidden).map(toWireDoc) as SceneDocsSnapshot["docs"]["tokens"];
	return {
		sceneId: sessionSceneId,
		docs: {
			tokens: wire(all.tokens),
			tiles: wire(all.tiles),
			drawings: wire(all.drawings),
			templates: wire(all.templates),
			notes: wire(all.notes),
			fogReveals: wire(all.fogReveals),
		},
	};
}
