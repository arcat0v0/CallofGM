/**
 * HUD 与环形菜单修改 token 的统一入口：按权限筛掉无权修改的 token，其余批量提交。
 * 判定与服务端同源（`SceneDocPermissions`），服务端仍是最终裁决。
 */
import type { TokenData } from "@cogm/shared";
import type { MapSession } from "../map-session";
import type { TokenDoc } from "../tokens/token-geometry";

export type TokenPatch = Partial<TokenData> & { hidden?: boolean };

export function tokensOf(session: MapSession, ids: readonly string[]): TokenDoc[] {
	const wanted = new Set(ids);
	return session.store.getDocs("tokens").filter((token) => wanted.has(token.id));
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
	patch: TokenPatch,
): Promise<void> {
	const targets = editableTokens(session, tokens, Object.keys(patch));
	if (targets.length === 0) {
		return;
	}
	try {
		await session.store.update(
			"tokens",
			targets.map((token) => ({ id: token.id, ...patch })),
		);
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
