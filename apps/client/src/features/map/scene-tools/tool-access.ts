/**
 * 场景工具的权限门控（纯函数）。判定来自 `@cogm/shared` 的权限矩阵（经 `SceneDocPermissions`），
 * 与服务端同源；这里只决定「哪些工具入口可用」，最终裁决永远在服务端。
 */
import type { SceneDoc } from "@cogm/shared";
import type { SceneDocPermissions } from "../store/scene-doc-store";

export type SceneToolMode = "drawing" | "tile" | "note" | "fog" | "wall" | "light" | "sound" | "region";

const TOOL_COLLECTION = {
	drawing: "drawings",
	tile: "tiles",
	note: "notes",
	fog: "fogReveals",
	wall: "walls",
	light: "lights",
	sound: "ambientSounds",
	region: "regions",
} as const;

type AccessPermissions = Pick<SceneDocPermissions, "isGm" | "canCreate">;

export function canUseSceneTool(
	permissions: AccessPermissions,
	mode: SceneToolMode,
): boolean {
	return (!(mode === "wall" || mode === "light" || mode === "sound" || mode === "region") || permissions.isGm) && permissions.canCreate(TOOL_COLLECTION[mode]);
}

/** 当前用户可用的场景工具（按工具栏顺序） */
export function availableSceneTools(
	permissions: AccessPermissions,
): SceneToolMode[] {
	return (Object.keys(TOOL_COLLECTION) as SceneToolMode[]).filter((mode) =>
		canUseSceneTool(permissions, mode),
	);
}

/** 只保留当前用户可以删除的绘图 id */
export function deletableDrawingIds(
	permissions: Pick<SceneDocPermissions, "canDelete">,
	docs: readonly SceneDoc<"drawings">[],
): string[] {
	return docs
		.filter((doc) => permissions.canDelete("drawings", doc))
		.map((doc) => doc.id);
}

/** 显隐（`hidden`）只有 GM 能改 */
export function canToggleHidden(
	permissions: Pick<SceneDocPermissions, "isGm">,
): boolean {
	return permissions.isGm;
}
