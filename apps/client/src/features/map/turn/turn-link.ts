/**
 * 回合追踪器 ↔ 地图 token 的对应关系（纯函数）。
 *
 * 追踪器的参战者是人物（`characterId`），token 文档用 `characterId` 指向同一个人物，
 * 所以两者在客户端按人物对应即可，且 token 增删后无需重新下发追踪器视图。
 * 参战者带显式 `tokenId`（规则愿意指定时）优先于按人物查找。
 */
import type { MapPoint, SceneDoc, TurnCombatant, TurnTrackerView } from "@cogm/shared";
import { tokenCenter } from "../tokens/token-geometry";

type TokenRef = Pick<
	SceneDoc<"tokens">,
	"id" | "characterId" | "x" | "y" | "width" | "height"
>;

type CombatantRef = Pick<TurnCombatant, "tokenId" | "characterId">;

/** 参战者在地图上的全部 token：显式 `tokenId` 命中则只取它，否则取指向同一人物的 token */
export function tokensForCombatant<T extends TokenRef>(
	combatant: CombatantRef,
	tokens: readonly T[],
): T[] {
	if (combatant.tokenId !== null) {
		const explicit = tokens.find((token) => token.id === combatant.tokenId);
		if (explicit) {
			return [explicit];
		}
	}
	if (combatant.characterId === null) {
		return [];
	}
	return tokens.filter((token) => token.characterId === combatant.characterId);
}

/** 点击追踪器要定位的 token（同一人物有多个 token 时取文档顺序里的第一个） */
export function tokenForCombatant<T extends TokenRef>(
	combatant: CombatantRef,
	tokens: readonly T[],
): T | null {
	return tokensForCombatant(combatant, tokens)[0] ?? null;
}

/** 当前行动者的 token id（回合未进行或无人行动时为空），用于地图高亮 */
export function activeTurnTokenIds(
	view: Pick<TurnTrackerView, "active" | "combatants"> | null,
	tokens: readonly TokenRef[],
): string[] {
	if (!view?.active) {
		return [];
	}
	const ids = new Set<string>();
	for (const combatant of view.combatants) {
		if (!combatant.acting) {
			continue;
		}
		for (const token of tokensForCombatant(combatant, tokens)) {
			ids.add(token.id);
		}
	}
	return [...ids];
}

/** 点击参战者后地图应平移到的点（token 中心）；地图上没有它的 token 时为 null */
export function combatantFocusPoint(
	combatant: CombatantRef,
	tokens: readonly TokenRef[],
	gridSize: number,
): MapPoint | null {
	const token = tokenForCombatant(combatant, tokens);
	return token ? tokenCenter(token, gridSize) : null;
}

/** 查找某个 token 对应的参战者（回合未进行返回 null；显式 tokenId 优先于按人物匹配） */
export function combatantForToken(
	view: Pick<TurnTrackerView, "active" | "combatants"> | null,
	token: Pick<TokenRef, "id" | "characterId">,
): TurnCombatant | null {
	if (!view?.active) {
		return null;
	}
	const explicit = view.combatants.find((combatant) => combatant.tokenId === token.id);
	if (explicit) {
		return explicit;
	}
	if (token.characterId === null) {
		return null;
	}
	return (
		view.combatants.find(
			(combatant) =>
				combatant.tokenId === null && combatant.characterId === token.characterId,
		) ?? null
	);
}
