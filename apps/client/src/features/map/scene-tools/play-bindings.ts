import { useIdentityStore } from "@/stores/identity-store";
import type { usePlayStore } from "@/stores/play-store";
import { grantedHandoutIds } from "../notes/note-visibility";
import { ownHolderKey } from "../presence/ping-model";
import type { SceneToolsDeps } from "./index";

type PlayStoreApi = Pick<typeof usePlayStore, "getState" | "subscribe">;

/** 团内地图把场景工具接到 play store：团设置、本席位身份、已获授的情报 */
export function createPlayStoreSceneToolsDeps(
	play: PlayStoreApi,
): SceneToolsDeps {
	return {
		shareCursors: () => play.getState().settings.shareCursors,
		ownHolderKey: () => {
			const { viewer } = play.getState();
			return ownHolderKey(
				{
					isGm: viewer.isGm,
					holderKind: viewer.holderKind ?? null,
					holderId: viewer.holderId ?? null,
				},
				useIdentityStore.getState().account?.userId ?? null,
			);
		},
		noteViewer: {
			get: () => {
				const state = play.getState();
				return {
					isGm: state.viewer.isGm,
					grantedHandoutIds: grantedHandoutIds(state.handouts),
				};
			},
			subscribe: (listener) =>
				play.subscribe((state, previous) => {
					if (
						state.handouts !== previous.handouts ||
						state.viewer !== previous.viewer
					) {
						listener();
					}
				}),
		},
	};
}
