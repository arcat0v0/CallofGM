/**
 * 团内的地图宿主：数据全部来自 play store，写入走 WS 命令。
 * 这里原样承接了面板过去直接读 play store 的那部分，行为不变。
 */
import type { MapConfig } from "@cogm/shared";
import { usePlayStore } from "@/stores/play-store";
import { createPlayStoreSceneToolsDeps } from "../scene-tools/play-bindings";
import { saveSessionMapConfig } from "../store/map-config-actions";
import type { SceneDocStore } from "../store/scene-doc-store";
import { createPlayStoreCharacterSource } from "../tokens/character-source";
import {
	type MapConfigAdapter,
	type MapEnvironment,
	type MapHost,
	selectorList,
} from "./types";

type PlayStoreApi = Pick<typeof usePlayStore, "getState" | "subscribe">;

/** 团内改地图配置：整份配置经 `scene-map:update` 提交，等服务端回执（实现见 `saveSessionMapConfig`） */
export const sessionConfigAdapter: MapConfigAdapter = {
	save: (store: SceneDocStore, config: MapConfig) =>
		saveSessionMapConfig({ store }, config),
};

export function createSessionMapHost(
	play: PlayStoreApi = usePlayStore,
	config: MapConfigAdapter = sessionConfigAdapter,
): MapHost {
	const characters = selectorList(play, (state) => state.characters);
	return {
		kind: "session",
		getRuleId: () => play.getState().ruleId,
		characters,
		tokens: { sessionCharacters: characters, moduleId: null },
		handouts: {
			catalog: selectorList(play, (state) => state.catalogHandouts),
			granted: selectorList(play, (state) => state.handouts),
		},
		config,
	};
}

/** 团内地图画布的环境：`SessionSceneDocStore`（play store 的 map-slice + WS 命令） */
export function createSessionEnvironment(
	play: PlayStoreApi = usePlayStore,
): MapEnvironment {
	return {
		async createStore() {
			const { SessionSceneDocStore } = await import(
				"../store/session-scene-doc-store"
			);
			return new SessionSceneDocStore(play);
		},
		host: createSessionMapHost(play),
		characters: createPlayStoreCharacterSource(play),
		sceneTools: createPlayStoreSceneToolsDeps(play),
		exploration: {
			identity(sceneId) {
				const { sessionId, viewer } = play.getState();
				return sessionId && viewer.holderKind === "user" && viewer.holderId
					? { sessionId, sceneId, userId: viewer.holderId }
					: null;
			},
			subscribeReset(callback) {
				return play.subscribe((state, previous) => {
					const reset = state.fogExplorationReset;
					if (reset && reset !== previous.fogExplorationReset) callback(reset.sceneId);
				});
			},
		},
	};
}
