/**
 * token 交互的权限门控（纯函数）。判定委托给 `SceneDocPermissions`（与服务端同源的
 * `@cogm/shared/map/permissions`），这里只加两条客户端约定：
 * - `locked` 的 token 对所有人（含 GM）都不可拖动，GM 在 HUD 里解锁；
 * - 玩家只能移动 / 旋转自己拥有的 token，改尺寸、高度、隐藏等一律是 GM 的事。
 * 最终裁决始终在服务端，这里只用来禁用工具与控件。
 */
import type { SceneDocPermissions } from "../store/scene-doc-store";
import type { TokenDoc } from "./token-geometry";

export function canMoveToken(
	permissions: SceneDocPermissions,
	token: TokenDoc,
): boolean {
	return !token.locked && permissions.canUpdate("tokens", token, ["x", "y"]);
}

export function canRotateToken(
	permissions: SceneDocPermissions,
	token: TokenDoc,
): boolean {
	return permissions.canUpdate("tokens", token, ["rotation"]);
}

/** 尺寸、高度、性情、显示模式、条与状态、锁定等属性：只有能改任意字段者（GM）可用 */
export function canEditTokenProperties(
	permissions: SceneDocPermissions,
	token: TokenDoc,
): boolean {
	return permissions.canUpdate("tokens", token, ["width"]);
}

export function canDeleteToken(
	permissions: SceneDocPermissions,
	token: TokenDoc,
): boolean {
	return permissions.canDelete("tokens", token);
}

export function filterTokens(
	tokens: readonly TokenDoc[],
	ids: readonly string[],
	predicate: (token: TokenDoc) => boolean,
): TokenDoc[] {
	const wanted = new Set(ids);
	return tokens.filter((token) => wanted.has(token.id) && predicate(token));
}
