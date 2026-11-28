/**
 * 回合追踪器与地图的联动（React 侧）：
 * - `useTurnHighlightSync`：把「当前行动者」的 token 写进高亮集合，token 渲染器据此画高亮环；
 * - `focusCombatant`：点击追踪器里的参战者，地图平移到其 token。
 */
import type { TurnCombatant } from "@cogm/shared";
import { useEffect } from "react";
import { usePlayStore } from "@/stores/play-store";
import { gridFromConfig } from "../engine/renderers/grid-lines";
import { type MapSession, useTokenDocsVersion } from "../map-session";
import { activeTurnTokenIds, combatantFocusPoint, tokenForCombatant } from "./turn-link";

type CombatantRef = Pick<TurnCombatant, "tokenId" | "characterId">;

export function useTurnHighlightSync(session: MapSession | null): void {
	const view = usePlayStore((state) => state.turnTracker);
	// token 增删、换场景、权限变化后重新对应
	const version = useTokenDocsVersion(session);
	// biome-ignore lint/correctness/useExhaustiveDependencies: version 只用来触发重算
	useEffect(() => {
		const highlight = session?.turnHighlight;
		if (!session || !highlight) {
			return;
		}
		highlight.set(activeTurnTokenIds(view, session.store.getDocs("tokens")));
	}, [session, view, version]);
	useEffect(() => {
		const highlight = session?.turnHighlight;
		return () => {
			highlight?.set([]);
		};
	}, [session]);
}

/** 参战者在当前地图上有没有 token（决定追踪器行是否可点击） */
export function combatantHasToken(
	session: MapSession,
	combatant: CombatantRef,
): boolean {
	return tokenForCombatant(combatant, session.store.getDocs("tokens")) !== null;
}

/** 平移到参战者的 token（带动画）；该参战者不在地图上时返回 false */
export function focusCombatant(
	session: MapSession,
	combatant: CombatantRef,
): boolean {
	const point = combatantFocusPoint(
		combatant,
		session.store.getDocs("tokens"),
		gridFromConfig(session.engine.config.grid).size,
	);
	if (!point) {
		return false;
	}
	session.engine.focusOn(point, { animate: true });
	return true;
}
