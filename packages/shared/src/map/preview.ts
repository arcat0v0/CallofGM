import { z } from "zod";
import { MapConfig } from "./config";
import { SceneDocsSnapshot } from "./docs";

/**
 * GM 独立只读查看团内地图实例的响应载荷（不切换全团、不写入探索或历史）。
 */
export const SessionMapPreviewResponse = z.object({
	sessionId: z.string(),
	sceneId: z.string(),
	moduleSceneId: z.string().nullable(),
	name: z.string(),
	map: MapConfig,
	docs: SceneDocsSnapshot.shape.docs,
});
export type SessionMapPreviewResponse = z.infer<
	typeof SessionMapPreviewResponse
>;
