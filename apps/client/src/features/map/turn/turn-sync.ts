/**
 * 回合追踪器与地图的联动（React 侧）：
 * - `useTurnHighlightSync`：把「当前行动者」的 token 写进高亮集合，token 渲染器据此画高亮环；
 * - `useFocusableCombatantIds` / `focusCombatant`：追踪器列表行可见性判定与点击复核定位；
 * - `visibleActiveCombatantToken` / `focusActiveCombatant`：定位当前楼层可见的行动者。
 */
import type { TurnCombatant, TurnTrackerView } from "@cogm/shared";
import { useEffect, useMemo, useState } from "react";
import { usePlayStore } from "@/stores/play-store";
import { gridFromConfig } from "../engine/renderers/grid-lines";
import { type MapSession, useTokenDocsVersion } from "../map-session";
import { tokenCenter, type TokenDoc } from "../tokens/token-geometry";
import { visibleTokens } from "../tokens/visible-tokens";
import { activeTurnTokenIds, combatantFocusPoint, tokenForCombatant } from "./turn-link";

type CombatantRef = Pick<TurnCombatant, "tokenId" | "characterId"> & {
	hidden?: boolean;
};

const EMPTY_FOCUSABLE_IDS: ReadonlySet<string> = new Set();

function reducedMotionPreferred(): boolean {
	return (
		typeof window !== "undefined" &&
		typeof window.matchMedia === "function" &&
		window.matchMedia("(prefers-reduced-motion: reduce)").matches
	);
}

function combatantHiddenFromViewer(
	session: MapSession,
	combatant: CombatantRef,
): boolean {
	return Boolean(combatant.hidden && !session.store.permissions.isGm);
}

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

/**
 * 一次性扫描当前可见 token，返回可定位的参战者 ID 集合（O(T + C)，避免追踪器逐行全表遍历）。
 */
export function focusableCombatantIds(
	session: MapSession,
	combatants: readonly Pick<TurnCombatant, "id" | "tokenId" | "characterId" | "hidden">[],
): ReadonlySet<string> {
	if (combatants.length === 0) {
		return EMPTY_FOCUSABLE_IDS;
	}
	const visible = visibleTokens(session.engine, session.store);
	if (visible.length === 0) {
		return EMPTY_FOCUSABLE_IDS;
	}
	const tokenIds = new Set<string>();
	const characterIds = new Set<string>();
	for (const token of visible) {
		tokenIds.add(token.id);
		if (token.characterId !== null) {
			characterIds.add(token.characterId);
		}
	}
	const focusable = new Set<string>();
	for (const combatant of combatants) {
		if (combatantHiddenFromViewer(session, combatant)) {
			continue;
		}
		if (
			(combatant.tokenId !== null && tokenIds.has(combatant.tokenId)) ||
			(combatant.characterId !== null && characterIds.has(combatant.characterId))
		) {
			focusable.add(combatant.id);
		}
	}
	return focusable;
}

/** 订阅地图可见性与 token/迷雾变化，为追踪器列表提供单次计算的 O(1) 可点击查询集合 */
export function useFocusableCombatantIds(
	session: MapSession | null,
	combatants: readonly Pick<TurnCombatant, "id" | "tokenId" | "characterId" | "hidden">[],
): ReadonlySet<string> {
	const [version, setVersion] = useState(0);
	useEffect(() => {
		if (!session) {
			return;
		}
		const bump = () => setVersion((current) => current + 1);
		const offStore = session.store.subscribe((change) => {
			if (
				change.type === "reset" ||
				change.type === "access" ||
				(change.type === "docs" &&
					(change.collection === "tokens" ||
						change.collection === "fogReveals"))
			) {
				bump();
			}
		});
		const offVision = session.engine.events.on("vision", bump);
		const offLayers = session.engine.events.on("layers", bump);
		return () => {
			offStore();
			offVision();
			offLayers();
		};
	}, [session]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: version 驱动在可见性/迷雾/文档变化时重算
	return useMemo(
		() => (session ? focusableCombatantIds(session, combatants) : EMPTY_FOCUSABLE_IDS),
		[session, combatants, version],
	);
}

/** 参战者在当前地图上有没有对本客户端可见的 token（决定追踪器行是否可点击） */
export function combatantHasToken(
	session: MapSession,
	combatant: CombatantRef,
): boolean {
	if (combatantHiddenFromViewer(session, combatant)) {
		return false;
	}
	return tokenForCombatant(combatant, visibleTokens(session.engine, session.store)) !== null;
}

/** 平移到参战者的可见 token（点击时复核可见性，并遵从减少动态效果）；不可见或不在当前楼层时返回 false */
export function focusCombatant(
	session: MapSession,
	combatant: CombatantRef,
): boolean {
	if (combatantHiddenFromViewer(session, combatant)) {
		return false;
	}
	const point = combatantFocusPoint(
		combatant,
		visibleTokens(session.engine, session.store),
		gridFromConfig(session.engine.config.grid).size,
	);
	if (!point) {
		return false;
	}
	session.engine.focusOn(point, { animate: !reducedMotionPreferred() });
	return true;
}

/**
 * 查找当前行动者中在当前楼层对本客户端可见的 token（严格遵守迷雾、视野、隐形、隐藏与权限）。
 * 当有多个行动者（如聚光灯规则）时，优先避开 `excludeTokenIds` 以便快速切到其他行动者。
 */
export function visibleActiveCombatantToken(
	session: MapSession,
	view: TurnTrackerView | null,
	excludeTokenIds?: readonly string[],
): { combatant: TurnCombatant; token: TokenDoc } | null {
	if (!view?.active) {
		return null;
	}
	const visible = visibleTokens(session.engine, session.store);
	if (visible.length === 0) {
		return null;
	}
	const excluded = excludeTokenIds?.length ? new Set(excludeTokenIds) : null;
	let fallback: { combatant: TurnCombatant; token: TokenDoc } | null = null;
	for (const combatant of view.combatants) {
		if (!combatant.acting || combatantHiddenFromViewer(session, combatant)) {
			continue;
		}
		const token = tokenForCombatant(combatant, visible);
		if (!token) {
			continue;
		}
		if (!excluded || !excluded.has(token.id)) {
			return { combatant, token };
		}
		fallback ??= { combatant, token };
	}
	return fallback;
}

/** 平移到当前楼层可见的行动者 token；不存在可见行动者时返回 false */
export function focusActiveCombatant(
	session: MapSession,
	view: TurnTrackerView | null,
	excludeTokenIds?: readonly string[],
): boolean {
	const match = visibleActiveCombatantToken(session, view, excludeTokenIds);
	if (!match) {
		return false;
	}
	const gridSize = gridFromConfig(session.engine.config.grid).size;
	session.engine.focusOn(tokenCenter(match.token, gridSize), {
		animate: !reducedMotionPreferred(),
	});
	return true;
}
