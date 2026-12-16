/**
 * HUD 与环形菜单修改 token 的统一入口：按权限筛掉无权修改的 token，其余批量提交。
 * 判定与服务端同源（`SceneDocPermissions`），服务端仍是最终裁决。
 */
import type { TokenData } from "@cogm/shared";
import type { MapSession } from "../map-session";
import type { TokenDoc } from "../tokens/token-geometry";

export type TokenPatch = Partial<TokenData> & { hidden?: boolean };

export function tokensOf(session: MapSession, ids: readonly string[]): TokenDoc[] {
	if (!ids.length) return [];
	// 保持选择顺序，最后点选的棋子才是操作条和批量编辑的锚点。
	const byId = new Map(session.store.getDocs("tokens").map((token) => [token.id, token]));
	const result: TokenDoc[] = [];
	for (const id of new Set(ids)) {
		const token = byId.get(id);
		if (token && (!token.hidden || session.store.permissions.isGm)) result.push(token);
	}
	return result;
}

/** 这些 token 里，当前用户能把 `patch` 里的字段改掉的那些 */
export function editableTokens(
	session: MapSession,
	tokens: readonly TokenDoc[],
	fields: readonly string[],
): TokenDoc[] {
	const { permissions } = session.store;
	return tokens.filter((token) => permissions.canUpdate("tokens", token, fields));
}

/** 提交修改；没有任何可修改的 token 时什么也不做。失败经引擎事件交给 React 层提示。 */
export async function updateTokens(
	session: MapSession,
	tokens: readonly TokenDoc[],
	patch: TokenPatch | ((token: TokenDoc) => TokenPatch),
): Promise<void> {
	const { permissions } = session.store;
	const changes = tokens.flatMap((token) => {
		const fields = typeof patch === "function" ? patch(token) : patch;
		return permissions.canUpdate("tokens", token, Object.keys(fields))
			? [{ id: token.id, ...fields }]
			: [];
	});
	if (!changes.length) return;
	try {
		await session.store.update("tokens", changes);
	} catch (error) {
		session.engine.reportCommandError(error);
	}
}

export async function deleteTokens(
	session: MapSession,
	ids: readonly string[],
): Promise<void> {
	const { permissions } = session.store;
	const deletable = tokensOf(session, ids).filter((token) =>
		permissions.canDelete("tokens", token),
	);
	if (deletable.length === 0) {
		return;
	}
	try {
		await session.store.remove(
			"tokens",
			deletable.map((token) => token.id),
		);
	} catch (error) {
		session.engine.reportCommandError(error);
	}
}

/** 切换数组里的一项，并限制长度（资源条最多 3 个、状态最多 24 个） */
export function toggleListItem(
	list: readonly string[],
	item: string,
	max: number,
): string[] {
	return list.includes(item)
		? list.filter((current) => current !== item)
		: [...list, item].slice(-max);
}
