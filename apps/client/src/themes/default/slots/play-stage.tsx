import type { PlayStageCtx } from "@cogm/theme-sdk";
import type { CSSProperties } from "react";
import { CanonicalStageFrame } from "@/features/session-stage/canonical-stage";
import {
	SceneAmbientBackdrop,
	SceneBackdrop,
} from "@/features/session-stage/scene-backdrop";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";

export function PlayStage({
	viewport,
	view,
	nodes,
	frameMode = "scaled",
	workbench = false,
}: PlayStageCtx & { frameMode?: "scaled" | "aspect"; workbench?: boolean }) {
	const alt = view.sceneName || t("play.currentScene");
	const src = view.sceneBgUrl ?? undefined;
	const fullBleed = workbench && frameMode !== "aspect";

	if (viewport === "portrait") {
		return (
			<div className="bg-md-surface-container-lowest relative flex w-full flex-col gap-2 overflow-hidden">
				{nodes.sceneInfo || nodes.audio ? (
					<div className="relative z-20 flex shrink-0 items-center justify-between gap-2">
						{nodes.sceneInfo ? (
							<div className="stage-glass shadow-card min-w-0 flex-1 rounded-xl px-2.5 py-1.5">
								{nodes.sceneInfo}
							</div>
						) : (
							<div />
						)}
						{nodes.audio ? (
							<div className="flex shrink-0 items-center gap-1.5">
								{nodes.audio}
							</div>
						) : null}
					</div>
				) : null}
				<div className="relative aspect-video max-h-[34dvh] w-full shrink-0 overflow-hidden rounded-lg">
					<SceneAmbientBackdrop src={src} />
					<CanonicalStageFrame mode="aspect" framed>
						<SceneBackdrop src={src} alt={alt} />
						<div className="from-stage-scrim-strong pointer-events-none absolute inset-x-0 top-0 h-16 bg-linear-to-b to-transparent" />
						<div className="from-stage-scrim-strong pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-linear-to-t to-transparent" />
						{nodes.portrait}
					</CanonicalStageFrame>
				</div>
				{nodes.dialogue ? (
					<div
						className="relative z-20 shrink-0 pt-4"
						style={{ "--stage-dialogue-lines": 4 } as CSSProperties}
					>
						{nodes.dialogue}
					</div>
				) : null}
			</div>
		);
	}

	if (viewport === "landscape") {
		return (
			<div className="bg-md-surface-container-lowest relative h-full min-w-0 flex-1 overflow-hidden">
				<SceneAmbientBackdrop src={src} />
				<div
					data-stage-safe-area=""
					className="absolute top-[var(--stage-inset-top,0px)] right-[var(--stage-inset-right,var(--play-chat-inset,0px))] bottom-[var(--stage-inset-bottom,0px)] left-[var(--stage-inset-left,var(--play-stage-left-inset,0px))] flex flex-col gap-1.5 p-2 transition-[top,right,bottom,left] duration-500 ease-expressive-default-spatial"
				>
					{nodes.sceneInfo || nodes.audio ? (
						<div className="relative z-20 flex shrink-0 items-center justify-between gap-2">
							{nodes.sceneInfo ? (
								<div className="stage-glass shadow-card min-w-0 flex-initial rounded-xl px-3 py-1.5">
									{nodes.sceneInfo}
								</div>
							) : (
								<div />
							)}
							{nodes.audio ? (
								<div className="flex shrink-0 items-center gap-1.5">
									{nodes.audio}
								</div>
							) : null}
						</div>
					) : null}
					<div className="relative min-h-0 flex-1">
						<CanonicalStageFrame mode="aspect" framed>
							<SceneBackdrop src={src} alt={alt} />
							<div className="from-stage-scrim-strong pointer-events-none absolute inset-x-0 top-0 h-16 bg-linear-to-b to-transparent" />
							<div className="from-stage-scrim-strong pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-linear-to-t to-transparent" />
							{nodes.portrait}
						</CanonicalStageFrame>
						{nodes.dialogue ? (
							<div
								className="pointer-events-none absolute inset-x-0 bottom-1 z-20 flex justify-center px-3"
								style={{ "--stage-dialogue-lines": 4 } as CSSProperties}
							>
								<div className="pointer-events-auto w-full max-w-[min(640px,100%)]">
									{nodes.dialogue}
								</div>
							</div>
						) : null}
					</div>
				</div>
			</div>
		);
	}

	return (
		<div className="bg-md-surface-container-lowest relative h-full w-full overflow-hidden">
			<SceneAmbientBackdrop src={src} />
			<div
				data-stage-safe-area=""
				className={cn(
					"absolute top-[var(--stage-inset-top,0px)] right-[var(--stage-inset-right,var(--play-chat-inset,0px))] bottom-[var(--stage-inset-bottom,0px)] left-[var(--stage-inset-left,var(--play-stage-left-inset,0px))] transition-[top,right,bottom,left] duration-500 ease-expressive-default-spatial",
					!workbench && "p-3 sm:p-4",
				)}
			>
				<CanonicalStageFrame
					mode={frameMode}
					framed={!fullBleed}
					frameClassName={workbench && !fullBleed ? "rounded-xl" : undefined}
				>
					<SceneBackdrop src={src} alt={alt} />
					<div className="from-stage-scrim-strong via-stage-scrim/50 pointer-events-none absolute inset-x-0 top-0 h-44 bg-linear-to-b to-transparent" />
					<div className="from-stage-scrim-strong pointer-events-none absolute inset-x-0 bottom-0 h-64 bg-linear-to-t to-transparent" />
					{nodes.sceneInfo || nodes.audio ? (
						<div
							className={cn(
								"absolute left-6 z-40 flex max-w-[min(22rem,calc(100%-3rem))] flex-col items-start gap-2.5",
								fullBleed ? "top-[var(--gm-stage-top-inset,96px)]" : "top-5",
							)}
						>
							{nodes.sceneInfo ? (
								<div className="stage-glass shadow-card max-w-full rounded-xl px-4 py-2.5">
									{nodes.sceneInfo}
								</div>
							) : null}
							{nodes.audio}
						</div>
					) : null}
					{nodes.portrait}
					{nodes.dialogue ? (
						<div
							className="absolute inset-x-0 bottom-6 z-10 flex justify-center px-8"
							style={{ "--stage-dialogue-lines": 8 } as CSSProperties}
						>
							<div
								className={cn(
									"w-full",
									fullBleed
										? "max-w-[min(740px,calc(60vw-6.5rem))]"
										: "max-w-[860px]",
								)}
							>
								{nodes.dialogue}
							</div>
						</div>
					) : null}
				</CanonicalStageFrame>
			</div>
		</div>
	);
}
