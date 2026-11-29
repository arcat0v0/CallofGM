import { cn } from "@/lib/utils";
import { usePlayStore } from "@/stores/play-store";
import { useOptionalGmFloating } from "./gm-floating-layout";
import {
	AudioMiniCard,
	CharacterStateCard,
	PhaseCard,
	QueueCard,
} from "./gm-panel-stage";
import { GmStageComposerWindow } from "./gm-stage-window";
import { useGmTool } from "./gm-tool-context";

function GmPanel({ className }: { className?: string }) {
	const ended = usePlayStore((state) => state.status === "ended");
	const isMapScene = usePlayStore((state) => state.mapScene !== null);
	const { activeTool } = useGmTool();
	const floating = useOptionalGmFloating();
	const desktopFloating = Boolean(floating?.isDesktop && floating.portalHost);

	if (desktopFloating) {
		return (
			<>
				{isMapScene ? null : <GmStageComposerWindow />}
				<PhaseCard />
				<QueueCard />
				<CharacterStateCard />
				{activeTool !== "audio" ? <AudioMiniCard /> : null}
			</>
		);
	}

	return (
		<div
			className={cn(
				"-mx-1.5 flex h-full min-h-0 flex-col gap-2 overflow-y-auto px-1.5 py-1 2xl:gap-3",
				ended && "pointer-events-none opacity-45",
				className,
			)}
		>
			<PhaseCard />
			<div className="min-h-20 flex-1">
				<QueueCard className="h-full" />
			</div>
			<CharacterStateCard />
			{activeTool !== "audio" ? <AudioMiniCard /> : null}
		</div>
	);
}

export { GmPanel };
