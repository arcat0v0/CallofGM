import type { GmConsoleStageCtx } from "@cogm/theme-sdk";
import { useContext } from "react";
import { StageFrameModeOverride } from "@/features/session-stage/canonical-stage";
import { PlayStage } from "./play-stage";

export function GmConsoleStage({ view, nodes }: GmConsoleStageCtx) {
	const frameMode = useContext(StageFrameModeOverride);
	return (
		<PlayStage
			viewport="desktop"
			view={view}
			frameMode={frameMode}
			workbench
			nodes={{
				sceneInfo: nodes.sceneInfo,
				portrait: nodes.portrait,
				dialogue: nodes.dialogue,
				audio: null,
			}}
		/>
	);
}
