import type {
	SceneDto,
	SessionSnapshotPayload,
	SwitchSceneCommand,
} from "@cogm/shared";

export type SceneOption = {
	id: string;
	name: string;
	kind: "stage" | "map";
	thumbnail: string | null;
	sessionOnly: boolean;
	command: SwitchSceneCommand;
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
			sessionOnly: false,
			command: instance
				? { sessionSceneId: instance.id }
				: { sceneId: scene.id },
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
				sessionOnly: true,
				command: { sessionSceneId: map.id },
			}),
		);
	return [...standalone, ...catalog];
}
