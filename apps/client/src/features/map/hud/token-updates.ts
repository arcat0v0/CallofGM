/**
 * HUD 与环形菜单修改 token 的统一入口：按权限筛掉无权修改的 token，其余批量提交。
 * 判定与服务端同源（`SceneDocPermissions`），服务端仍是最终裁决。
 */
import type { TokenData } from "@cogm/shared";
import type { MapSession } from "../map-session";
import type { TokenDoc } from "../tokens/token-geometry";

export type TokenPatch = Partial<TokenData> & { hidden?: boolean };

export const ELEVATION_MIN = -10000;
export const ELEVATION_MAX = 10000;

/** 校验并夹紧高度值，避免浮点误差和非法输入 */
export function clampElevation(value: number): number {
	if (!Number.isFinite(value)) {
		return 0;
	}
	const clamped = Math.min(ELEVATION_MAX, Math.max(ELEVATION_MIN, value));
	const rounded = Math.round(clamped * 100) / 100;
	return Object.is(rounded, -0) ? 0 : rounded;
}

/** 相对增减高度，用于单选/批量微调 */
export function stepElevation(current: number, delta: number): number {
	if (!Number.isFinite(delta)) {
		return clampElevation(current);
	}
	return clampElevation(current + delta);
}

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
): Promise<boolean> {
	const { permissions } = session.store;
	const changes = tokens.flatMap((token) => {
		const fields = typeof patch === "function" ? patch(token) : patch;
		return permissions.canUpdate("tokens", token, Object.keys(fields))
			? [{ id: token.id, ...fields }]
			: [];
	});
	if (!changes.length) return false;
	try {
		await session.store.update("tokens", changes);
		return true;
	} catch (error) {
		session.engine.reportCommandError(error);
		return false;
	}
}

export async function deleteTokens(
	session: MapSession,
	ids: readonly string[],
): Promise<boolean> {
	const { permissions } = session.store;
	const deletable = tokensOf(session, ids).filter((token) =>
		permissions.canDelete("tokens", token),
	);
	if (deletable.length === 0) {
		return false;
	}
	try {
		await session.store.remove(
			"tokens",
			deletable.map((token) => token.id),
		);
		return true;
	} catch (error) {
		session.engine.reportCommandError(error);
		return false;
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

/**
 * 批量切换单个状态：若所有可编辑棋子均已拥有该状态则统一移除，否则为未拥有的棋子追加，
 * 保留每枚棋子各自的其他状态标记，不互相覆盖。
 */
export function batchToggleStatus(
	tokens: readonly TokenDoc[],
	statusId: string,
	max: number,
): (token: TokenDoc) => TokenPatch {
	const removeAll =
		tokens.length > 0 && tokens.every((token) => token.statusIds.includes(statusId));
	return (token) => {
		if (removeAll) {
			return {
				statusIds: token.statusIds.filter((current) => current !== statusId),
			};
		}
		if (token.statusIds.includes(statusId)) {
			return { statusIds: token.statusIds };
		}
		return {
			statusIds: [...token.statusIds, statusId].slice(-max),
		};
	};
}
