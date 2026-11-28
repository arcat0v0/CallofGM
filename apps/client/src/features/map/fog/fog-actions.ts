/**
 * 迷雾的整体动作（GM）：启用 / 关闭、全部揭开、重置。
 * 启用开关写在地图配置里（团内走 `scene-map:update`），其余是对 `fogReveals` 的批量增删。
 */
import type { MapConfig } from "@cogm/shared";
import type { MapSession } from "../map-session";
import { saveSessionMapConfig } from "../store/map-config-actions";
import { revealAllPolygon } from "./fog-geometry";

/** 启用 / 关闭手动迷雾：整份配置回写（配置里其他字段保持不变） */
export function withFogEnabled(config: MapConfig, enabled: boolean): MapConfig {
	return { ...config, fog: { ...config.fog, enabled } };
}

export async function setFogEnabled(
	session: MapSession,
	enabled: boolean,
): Promise<void> {
	await saveSessionMapConfig(session, withFogEnabled(session.engine.config, enabled));
}

/** 重置：删除全部迷雾操作，场景回到「全部被遮住」 */
export async function resetFog(session: MapSession): Promise<void> {
	const ids = session.store.getDocs("fogReveals").map((doc) => doc.id);
	if (ids.length > 0) {
		await session.store.remove("fogReveals", ids);
	}
}

/** 全部揭开：先创建覆盖整张画布的揭开多边形，成功后再清理旧操作（失败时迷雾保持原样） */
export async function revealAllFog(session: MapSession): Promise<void> {
	const { store, engine } = session;
	const previous = store.getDocs("fogReveals").map((doc) => doc.id);
	await store.create("fogReveals", [
		{ mode: "reveal", polygon: revealAllPolygon(engine.canvasBounds) },
	]);
	if (previous.length > 0) {
		await store.remove("fogReveals", previous);
	}
}
