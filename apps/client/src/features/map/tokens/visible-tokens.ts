import { levelOfDoc, tokenCenter } from "@cogm/shared";
import type { MapEngine } from "../engine/map-engine";
import { isRevealed } from "../fog/fog-compose";
import type { SceneDocStore } from "../store/scene-doc-store";
import type { TokenDoc } from "./token-geometry";

/** 选择、指定目标和「我的」共用同一套命中条件，避免从快捷键选中迷雾后的棋子。 */
export function visibleTokens(
	engine: Pick<MapEngine, "config" | "getHiddenLayers" | "getVisibleVision" | "isTokenConcealed" | "canSeeWorld">,
	store: Pick<SceneDocStore, "getDocs" | "permissions" | "getLevelId">,
	ownedOnly = false,
): readonly TokenDoc[] {
	if (engine.getHiddenLayers().includes("tokens")) return [];
	const { config } = engine;
	const { permissions } = store;
	// 刚进图时 null 表示尚未应用视野遮罩，不能当成全图可见。
	if (!permissions.isGm && config.tokenVision && engine.getVisibleVision() === null) return [];
	const level = store.getLevelId?.() ?? null;
	const fog = !permissions.isGm && config.fog.enabled
		? store.getDocs("fogReveals").filter((doc) => levelOfDoc(config, doc) === level)
		: null;
	return store.getDocs("tokens").filter((token) => {
		if (token.hidden && !permissions.isGm) return false;
		if (ownedOnly && !permissions.ownsToken(token)) return false;
		if (levelOfDoc(config, token) !== level || engine.isTokenConcealed(token.id)) return false;
		const center = tokenCenter(token, config.grid.size);
		return engine.canSeeWorld(center) && (!fog || isRevealed(fog, center));
	});
}
