import type { MapConfig, MapInitialView, MapLevel } from "./config";

export type SceneLevelId = MapLevel["id"] | null;
export type LevelInitialViewSource = "level" | "fallback" | "fit";

export function sceneLevelExists(config: Pick<MapConfig, "levels">, id: SceneLevelId): boolean {
	return id === null || config.levels.some((level) => level.id === id);
}

export function docsOnLevel<T extends { levelId?: SceneLevelId }>(
	docs: readonly T[],
	id: SceneLevelId,
): T[] {
	return docs.filter((doc) => (doc.levelId ?? null) === id);
}

/**
 * 解析指定楼层生效的初始视角及来源：
 * - 基底（`id === null`）优先读取 `baseInitialView`（`null` 表示显式自适应），缺省回退旧地图全局 `initialView`；
 * - 独立楼层优先读取 `level.initialView`（`null` 表示显式自适应），缺省兼容回退旧地图全局 `initialView`。
 */
export function describeLevelInitialView(
	config: Pick<MapConfig, "initialView" | "baseInitialView" | "levels">,
	id: SceneLevelId,
): { view: MapInitialView | undefined; source: LevelInitialViewSource } {
	if (id === null) {
		if (config.baseInitialView === null) {
			return { view: undefined, source: "fit" };
		}
		if (config.baseInitialView !== undefined) {
			return { view: config.baseInitialView, source: "level" };
		}
		if (config.initialView) {
			return {
				view: config.initialView,
				source: config.levels.length > 0 ? "fallback" : "level",
			};
		}
		return { view: undefined, source: "fit" };
	}
	const level = config.levels.find((item) => item.id === id);
	if (!level) {
		return describeLevelInitialView(config, null);
	}
	if (level.initialView === null) {
		return { view: undefined, source: "fit" };
	}
	if (level.initialView !== undefined) {
		return { view: level.initialView, source: "level" };
	}
	if (config.initialView) {
		return { view: config.initialView, source: "fallback" };
	}
	return { view: undefined, source: "fit" };
}

export function resolveLevelInitialView(
	config: Pick<MapConfig, "initialView" | "baseInitialView" | "levels">,
	id: SceneLevelId,
): MapInitialView | undefined {
	return describeLevelInitialView(config, id).view;
}

/**
 * 仅保存或清除目标楼层的初始视角，绝不覆盖其他楼层、网格或全局设置：
 * - 单层地图（无附加楼层）继续直接维护 `config.initialView` 以保持旧配置格式完全兼容；
 * - 多层地图的基底写入 `baseInitialView`，附加楼层写入对应 `level.initialView`，不改动旧全局 `initialView`。
 */
export function withLevelInitialView(
	config: MapConfig,
	id: SceneLevelId,
	view: MapInitialView | null,
): MapConfig {
	if (id === null) {
		if (config.levels.length === 0) {
			const { baseInitialView: _dropBase, initialView: _dropGlobal, ...rest } = config;
			return view === null ? rest : { ...rest, initialView: view };
		}
		if (view !== null) {
			return { ...config, baseInitialView: view };
		}
		if (config.initialView !== undefined) {
			return { ...config, baseInitialView: null };
		}
		const { baseInitialView: _dropBase, ...rest } = config;
		return rest;
	}
	if (!sceneLevelExists(config, id)) {
		return config;
	}
	return {
		...config,
		levels: config.levels.map((level) => {
			if (level.id !== id) {
				return level;
			}
			if (view !== null) {
				return { ...level, initialView: view };
			}
			if (config.initialView !== undefined) {
				return { ...level, initialView: null };
			}
			const { initialView: _dropLevelView, ...rest } = level;
			return rest;
		}),
	};
}

/** An upper floor inherits the ground canvas dimensions only when it has no background. */
export function mapConfigForLevel(config: MapConfig, id: SceneLevelId): MapConfig {
	const level = config.levels.find((item) => item.id === id);
	const initialView = resolveLevelInitialView(config, id);
	if (!level) {
		return initialView === config.initialView ? config : { ...config, initialView };
	}
	return {
		...config,
		background: level.background ?? null,
		foreground: null,
		initialView,
		canvas: config.background
			? { width: config.background.width, height: config.background.height }
			: config.canvas,
	};
}

export function levelOfDoc(config: Pick<MapConfig, "levels">, doc: { levelId?: SceneLevelId }): SceneLevelId {
	const id = doc.levelId ?? null;
	return sceneLevelExists(config, id) ? id : null;
}
