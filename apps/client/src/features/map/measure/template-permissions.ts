/**
 * 模板交互的权限门控（纯函数）。判定委托给 `SceneDocPermissions`（与服务端同源的
 * `@cogm/shared/map/permissions`）：GM 可操作全部模板；玩家只能创建，并只能修改 / 删除自己创建的。
 * 这里只用来禁用工具与控件，最终裁决始终在服务端。
 */
import type { SceneDoc } from "@cogm/shared";
import type { SceneDocPermissions } from "../store/scene-doc-store";

export type TemplateDoc = SceneDoc<"templates">;

/** 玩家可以修改的模板字段（全部几何与外观参数） */
export const TEMPLATE_EDIT_FIELDS = [
	"shape",
	"x",
	"y",
	"distance",
	"angle",
	"direction",
	"width",
	"color",
] as const;

export function canPlaceTemplate(
	permissions: Pick<SceneDocPermissions, "canCreate">,
): boolean {
	return permissions.canCreate("templates");
}

export function canEditTemplate(
	permissions: SceneDocPermissions,
	template: TemplateDoc,
): boolean {
	return permissions.canUpdate("templates", template, TEMPLATE_EDIT_FIELDS);
}

export function canRemoveTemplate(
	permissions: SceneDocPermissions,
	template: TemplateDoc,
): boolean {
	return permissions.canDelete("templates", template);
}
