import type { MapConfig, MapLevel } from "./config";

export type SceneLevelId = MapLevel["id"] | null;

export function sceneLevelExists(config: Pick<MapConfig, "levels">, id: SceneLevelId): boolean {
	return id === null || config.levels.some((level) => level.id === id);
}

export function docsOnLevel<T extends { levelId?: SceneLevelId }>(
	docs: readonly T[],
	id: SceneLevelId,
): T[] {
	return docs.filter((doc) => (doc.levelId ?? null) === id);
}

/** An upper floor inherits the ground canvas dimensions only when it has no background. */
export function mapConfigForLevel(config: MapConfig, id: SceneLevelId): MapConfig {
	const level = config.levels.find((level) => level.id === id);
	if (!level) return config;
	return {
		...config,
		background: level.background ?? null,
		foreground: null,
		canvas: config.background
			? { width: config.background.width, height: config.background.height }
			: config.canvas,
	};
}

export function levelOfDoc(config: Pick<MapConfig, "levels">, doc: { levelId?: SceneLevelId }): SceneLevelId {
	const id = doc.levelId ?? null;
	return sceneLevelExists(config, id) ? id : null;
}
