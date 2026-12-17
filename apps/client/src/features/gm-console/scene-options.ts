import type {
	MapConfig,
	SceneDto,
	SessionSnapshotPayload,
	SwitchSceneCommand,
} from "@cogm/shared";

export type SceneOption = {
	id: string;
	name: string;
	kind: "stage" | "map";
	thumbnail: string | null;
	source: "module" | "copy" | "session";
	command: SwitchSceneCommand;
	/** 模组地图配置；舞台或未关联模组的团内地图为 null */
	map?: MapConfig | null;
};

/** 同一张地图仅列一次，优先打开已经保存棋子位置的团内实例。 */
export function sceneOptions(
	scenes: readonly SceneDto[],
	maps: NonNullable<SessionSnapshotPayload["sessionMaps"]>,
): SceneOption[] {
	const instances = new Map(maps.map((map) => [map.moduleSceneId, map]));
	const catalogIds = new Set(scenes.map((scene) => scene.id));
	const catalog = scenes.map((scene): SceneOption => {
		const instance = instances.get(scene.id);
		const background = scene.map?.background;
		return {
			id: scene.id,
			name: instance?.name ?? scene.name,
			kind: scene.kind,
			thumbnail: background
				? background.kind === "image"
					? background.assetId
					: null
				: scene.bgAssetId,
			source: instance ? "copy" : "module",
			command: instance
				? { sessionSceneId: instance.id }
				: { sceneId: scene.id },
			map: scene.kind === "map" ? (scene.map ?? null) : null,
		};
	});
	// 本团新建的地图没有模板。原模组场景移除后，团内副本也仍可访问。
	const standalone = maps
		.filter(
			(map) => map.moduleSceneId === null || !catalogIds.has(map.moduleSceneId),
		)
		.map(
			(map): SceneOption => ({
				id: map.moduleSceneId ?? map.id,
				name: map.name,
				kind: "map",
				thumbnail: null,
				source: "session",
				command: { sessionSceneId: map.id },
				map: null,
			}),
		);
	return [...standalone, ...catalog];
}
