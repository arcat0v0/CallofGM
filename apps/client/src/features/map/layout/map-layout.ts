/**
 * 团内地图模式的版面判定（纯函数）。
 *
 * - `stage`：舞台场景，布局保持原样；
 * - `map-sidebar`：地图场景 + 桌面 / 手机横屏：地图占主区域（画布避开侧栏），聊天 / 骰子 / 回合追踪在侧栏，
 *   工具栏是地图左侧的竖条；
 * - `map-compact`：地图场景 + 手机竖屏：地图铺满，聊天 / 骰子 / 回合追踪收进底部面板，
 *   工具栏是底部抽屉。
 *
 * 玩家端的视口来自 `usePlayViewport`，GM 控制台只有「桌面（lg 以上）/ 其余」两档。
 */
import type { PlayViewport } from "@cogm/theme-sdk";

export type MapLayoutMode = "stage" | "map-sidebar" | "map-compact";

/** 工具栏形态：竖条（桌面）/ 底部抽屉（手机竖屏） */
export type MapToolbarVariant = "rail" | "drawer";

export function selectMapLayoutMode({
	isMapScene,
	viewport,
}: {
	isMapScene: boolean;
	viewport: PlayViewport;
}): MapLayoutMode {
	if (!isMapScene) {
		return "stage";
	}
	return viewport === "portrait" ? "map-compact" : "map-sidebar";
}

export function toolbarVariantFor(mode: MapLayoutMode): MapToolbarVariant {
	return mode === "map-compact" ? "drawer" : "rail";
}

/** 地图画布是否作为圆角卡片嵌在主区域里（紧凑版面下地图铺满，不圆角） */
export function isFramedMap(mode: MapLayoutMode): boolean {
	return mode === "map-sidebar";
}

/** GM 控制台的视口档位：lg（1024px）以上为桌面，其余走移动端单列版面 */
export function gmViewport(isDesktop: boolean): PlayViewport {
	return isDesktop ? "desktop" : "portrait";
}
