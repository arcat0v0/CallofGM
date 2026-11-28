import type { GmConsoleStageCtx } from "@cogm/theme-sdk";
import { PlayStage } from "./play-stage";

export function GmConsoleStage({ view, nodes }: GmConsoleStageCtx) {
	return (
		<PlayStage
			viewport="desktop"
			view={view}
			nodes={{
				sceneInfo: null,
				portrait: nodes.portrait,
				dialogue: nodes.dialogue,
				audio: null,
			}}
		/>
	);
}
