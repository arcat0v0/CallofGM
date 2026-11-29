import type { StageComposition, StagePortraitItem } from "@cogm/shared";
import { ArrowUp, MessageSquareText } from "lucide-react";
import {
	type CSSProperties,
	type PointerEvent as ReactPointerEvent,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import type { ChatMessage } from "@/features/chat/types";
import { StageFrameModeOverride } from "@/features/session-stage/canonical-stage";
import { DialogueBox } from "@/features/session-stage/dialogue-box";
import {
	PortraitLayer,
	type StageResizeCorner,
} from "@/features/session-stage/portrait-layer";
import {
	clampStageScale,
	clampStageX,
	clampStageY,
	computeSnapGuides,
	type SnapGuide,
} from "@/features/session-stage/portrait-layout";
import { SceneAudioControl } from "@/features/session-stage/scene-audio-control";
import { SceneAmbientBackdrop } from "@/features/session-stage/scene-backdrop";
import { SceneNameOverride } from "@/features/session-stage/scene-info";
import { latestStageDialogue } from "@/features/session-stage/stage-dialogue";
import { t } from "@/i18n";
import { mediaUrl } from "@/lib/api";
import { useMediaQuery } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";
import { ThemeContext } from "@/themes/runtime/theme-context";
import { ThemeSlot } from "@/themes/runtime/theme-slot";
import { GM_LG_MEDIA_QUERY, useOptionalGmFloating } from "./gm-floating-layout";
import { useGmStage } from "./gm-stage-context";
import {
	GmStageContextPill,
	GmStageDivider,
	stageActionClass,
	stagePublishClass,
} from "./gm-stage-context-pill";
import { GmStageMobileSheet } from "./gm-stage-mobile-sheet";

interface StageDrag {
	pointerId: number;
	clientX: number;
	clientY: number;
	width: number;
	height: number;
	corner?: StageResizeCorner;
	item: StagePortraitItem;
	initial: StageComposition;
	next: StageComposition | null;
}

function SnapGuidesOverlay({ guides }: { guides: SnapGuide[] }) {
	return (
		<div
			className="pointer-events-none absolute inset-0 z-50"
			aria-hidden="true"
		>
			{guides.map(({ axis, value, kind }) => (
				<div
					key={`${axis}-${value}-${kind}`}
					style={axis === "x" ? { left: `${value}%` } : { bottom: `${value}%` }}
					className={cn(
						"absolute",
						axis === "x" ? "inset-y-0 w-px" : "inset-x-0 h-px",
						kind === "center" || kind === "baseline"
							? "bg-md-primary"
							: "bg-md-secondary/85",
					)}
				/>
			))}
		</div>
	);
}

function DraftBroadcastBar({ desktop }: { desktop: boolean }) {
	const stage = useGmStage();
	if (!stage.hasUnsavedDraft) {
		return stage.stageLiveSync && !stage.ended && desktop ? (
			<div className="stage-glass absolute top-[calc(var(--gm-stage-top-inset,96px)-4px)] right-18 z-20 flex items-center gap-1.5 rounded-full px-2.5 py-1 text-label-small text-md-on-primary-container">
				<span
					className="bg-md-primary size-1.5 rounded-full"
					aria-hidden="true"
				/>
				{t("gm.stageStudio.liveSync")}
			</div>
		) : null;
	}
	const count = t("gm.stageStudio.draftCount", {
		count: stage.draftChangeCount,
	});
	const action = cn(
		stageActionClass,
		desktop ? "h-8 px-3" : "h-9 px-3 text-label-small",
	);
	const secondaryAction = cn(
		action,
		"border border-md-outline-variant/45 bg-md-surface-container-high/55 text-md-on-surface hover:bg-md-on-surface/12",
	);
	return (
		<div
			data-gm-desktop-stage-notice={desktop ? "" : undefined}
			className={cn(
				"z-20 flex flex-col items-center gap-1.5",
				desktop &&
					"pointer-events-none absolute inset-x-0 top-[calc(var(--gm-stage-top-inset,96px)-4px)]",
			)}
		>
			<div
				data-gm-draft-bar=""
				role="group"
				aria-label={t("gm.stageStudio.draftOnly")}
				className={cn(
					"stage-glass shadow-card pointer-events-auto flex max-w-full items-center gap-1 p-1 pl-2.5",
					desktop ? "rounded-full" : "w-full flex-wrap rounded-lg-inc",
					!stage.peekLive && "border-md-warning/45",
				)}
			>
				<span
					className={cn(
						"flex items-center gap-1.5 text-label-small-emph",
						!desktop && "mr-auto",
						stage.peekLive
							? "text-md-on-primary-container"
							: "text-md-on-warning-container",
					)}
					role="status"
				>
					<span
						className={cn(
							"size-1.5 shrink-0 rounded-full",
							stage.peekLive ? "bg-md-primary" : "bg-md-warning",
						)}
						aria-hidden="true"
					/>
					{stage.peekLive
						? t("gm.stageStudio.peekReadOnly")
						: desktop
							? t("gm.stageStudio.draftOnly")
							: t("gm.stageStudio.draftMobile", {
									count: stage.draftChangeCount,
								})}
				</span>
				{stage.peekLive ? (
					<button
						type="button"
						className={cn(action, stagePublishClass)}
						onClick={() => stage.setPeekLive(false)}
					>
						{t("gm.stageStudio.returnToDraft")}
					</button>
				) : (
					<>
						{desktop ? (
							<>
								<span className="text-md-on-surface-variant px-1 text-label-small tabular-nums">
									{count}
								</span>
								<GmStageDivider />
							</>
						) : null}
						<div className="ml-auto flex items-center gap-0.5">
							<button
								type="button"
								className={secondaryAction}
								onClick={() => stage.setPeekLive(true)}
							>
								{t("gm.stageStudio.peekLive")}
							</button>
							<button
								type="button"
								className={secondaryAction}
								onClick={stage.discardDraft}
							>
								{t("gm.stageStudio.discardShort")}
							</button>
							<button
								type="button"
								className={cn(action, stagePublishClass)}
								aria-keyshortcuts="Control+Enter Meta+Enter"
								onClick={() => stage.publishComposition()}
							>
								{t("gm.stageStudio.publish")}
								{desktop ? (
									<kbd
										className="font-sans text-label-small opacity-80"
										aria-hidden="true"
									>
										{t("gm.stageStudio.publishShortcut")}
									</kbd>
								) : null}
							</button>
						</div>
					</>
				)}
			</div>
			{stage.hasLiveConflict && !stage.peekLive ? (
				<div
					role="status"
					className="stage-glass pointer-events-auto flex max-w-full flex-wrap items-center gap-1 rounded-xl p-1 pl-2.5 text-label-small text-md-on-surface-variant"
				>
					{t("gm.stageStudio.conflictBanner")}
					<button type="button" className={action} onClick={stage.discardDraft}>
						{t("gm.stageStudio.conflictReload")}
					</button>
					<button
						type="button"
						className={action}
						onClick={() =>
							stage.setConflictDismissedRev(stage.stageLiveRevision)
						}
					>
						{t("gm.stageStudio.conflictKeep")}
					</button>
				</div>
			) : null}
		</div>
	);
}

function StageSceneInfo({
	viewport,
	sceneName,
}: {
	viewport: "desktop" | "portrait";
	sceneName?: string;
}) {
	return (
		<SceneNameOverride.Provider value={sceneName}>
			<ThemeSlot name="play.scene-info" ctx={{ variant: viewport }} />
		</SceneNameOverride.Provider>
	);
}

type PreviewMessage = Pick<ChatMessage, "id" | "speakerName" | "time" | "body">;

function PreviewChat({
	mobile,
	messages,
}: {
	mobile: boolean;
	messages: PreviewMessage[];
}) {
	const label = t("gm.stageStudio.chatSafeAreaLabel");
	return (
		<section
			aria-label={label}
			data-gm-preview-chat={mobile ? "mobile" : "desktop"}
			className={cn(
				"stage-glass pointer-events-none flex min-h-0 flex-col overflow-hidden p-2.5",
				mobile
					? "flex-1 rounded-lg"
					: "absolute top-5 right-5 bottom-[168px] z-20 w-[324px] rounded-lg-inc p-3.5 opacity-80",
			)}
		>
			<div className="text-md-on-surface-variant mb-2 flex shrink-0 items-center gap-1.5 text-label-medium-emph">
				<MessageSquareText className="size-3.5" aria-hidden="true" />
				{label}
			</div>
			<ol className="grid min-h-0 content-start gap-1 overflow-hidden">
				{messages.map((message) => (
					<li
						key={message.id}
						className="bg-md-surface-container-low/80 min-w-0 rounded-lg px-2.5 py-1.5"
					>
						<div className="text-md-on-surface-variant flex items-baseline justify-between gap-2 text-label-small">
							<span className="truncate">{message.speakerName}</span>
							{message.time ? (
								<span className="tabular-nums">{message.time}</span>
							) : null}
						</div>
						<p className="text-md-on-surface line-clamp-2 break-words text-body-small">
							{message.body}
						</p>
					</li>
				))}
			</ol>
			<div className="mt-auto shrink-0 pt-2">
				<div className="border-md-outline-variant/60 text-md-on-surface-variant flex items-center justify-between gap-2 rounded-full border px-2.5 py-1 text-label-small">
					{t("chat.placeholder")}
					<span className="bg-md-surface-container-high text-md-on-surface-variant grid size-6 place-items-center rounded-full">
						<ArrowUp className="size-3.5" aria-hidden="true" />
					</span>
				</div>
			</div>
		</section>
	);
}

function PlayerPreview() {
	const stage = useGmStage();
	const { previewOverlays, previewScene, playerTheme } = stage;
	const mobile = stage.previewMode === "player-mobile";
	const viewport = mobile ? "portrait" : "desktop";
	const sceneName = previewScene?.name ?? t("play.sceneFallback");
	const sceneBgUrl = mediaUrl(previewScene?.bgAssetId);
	const borrowed = previewScene && previewScene.id !== stage.scene?.id;
	const themeStyle = useMemo(() => {
		if (!playerTheme) return undefined;
		return {
			colorScheme: playerTheme.manifest.colorScheme,
			...Object.fromEntries(
				Object.entries(playerTheme.manifest.tokens ?? {}).map(
					([name, value]) => [`--color-${name}`, value],
				),
			),
		} as CSSProperties;
	}, [playerTheme]);
	const publicMessages = useMemo(
		() =>
			stage.messages.filter(
				(message) =>
					!message.hidden &&
					!message.pending &&
					!message.rejected &&
					!message.isSystem,
			),
		[stage.messages],
	);
	const latest = latestStageDialogue(publicMessages);
	const messages: PreviewMessage[] =
		publicMessages.length > 0
			? publicMessages.slice(-4)
			: [
					{
						id: "sample-1",
						speakerName: t("gm.stageStudio.sampleSpeaker"),
						time: "",
						body: t("gm.stageStudio.sampleChat1"),
					},
					{
						id: "sample-2",
						speakerName: t("gm.stageStudio.samplePlayer"),
						time: "",
						body: t("gm.stageStudio.sampleChat2"),
					},
					{
						id: "sample-3",
						speakerName: t("gm.stageStudio.sampleSpeaker"),
						time: "",
						body: t("gm.stageStudio.sampleChat3"),
					},
				];
	const stageSlot = (
		<ThemeSlot
			name="play.stage"
			ctx={{
				viewport,
				view: {
					sceneName,
					sceneBgUrl,
					status: stage.status,
					phase: stage.phase,
					hasDialogue: previewOverlays.dialogue,
				},
				nodes: {
					sceneInfo: previewOverlays.hud ? (
						<StageSceneInfo
							viewport={viewport}
							sceneName={previewScene?.name}
						/>
					) : null,
					audio: previewOverlays.hud ? (
						<SceneAudioControl variant={viewport} />
					) : null,
					portrait: (
						<>
							<PortraitLayer
								audience="player"
								publicNpcStateOnly
								compact={mobile}
								compactFootline={mobile}
								showNameplate={previewOverlays.nameplate}
								compositionOverride={stage.displayComposition}
								expressionOverrides={stage.displayExpressions}
								latestSpeakerOverride={latest?.speakerName ?? null}
							/>
							{!mobile && previewOverlays.chatGuide ? (
								<PreviewChat mobile={false} messages={messages} />
							) : null}
						</>
					),
					dialogue: previewOverlays.dialogue ? (
						<div
							className={
								!mobile && previewOverlays.chatGuide
									? "[--stage-dialogue-lines:3]"
									: undefined
							}
						>
							<ThemeSlot
								name="play.dialogue"
								ctx={{
									messageId: latest?.id ?? "stage-preview-dialogue",
									speaker:
										latest?.speakerName ?? t("gm.stageStudio.sampleSpeaker"),
									roleLabel: latest?.speakerRoleLabel || undefined,
									expressionLabel: latest?.expressionLabel,
									text: latest?.body ?? t("gm.stageStudio.sampleDialogue"),
									size: mobile ? "sm" : "md",
								}}
							/>
						</div>
					) : null,
				},
			}}
		/>
	);

	return (
		<ThemeContext.Provider
			value={{ theme: playerTheme, loading: false, error: null }}
		>
			<div
				data-gm-player-preview={viewport}
				data-cogm-theme={playerTheme?.id}
				style={themeStyle}
				className="relative flex h-full min-h-0 flex-col [--play-chat-inset:0px] [--play-stage-left-inset:0px] lg:pt-(--gm-stage-top-inset)"
			>
				{mobile ? <SceneAmbientBackdrop src={sceneBgUrl ?? undefined} /> : null}
				{borrowed ? (
					<div className="relative z-20 flex shrink-0 justify-center px-3 py-1">
						<div
							role="status"
							title={t("gm.stageStudio.borrowedSceneHint")}
							className="bg-md-tertiary-container/85 border-md-tertiary/45 text-md-on-tertiary-container flex min-w-0 items-center gap-1.5 rounded-full border pl-2.5 text-label-small"
						>
							<span className="min-w-0 truncate">
								{t("gm.stageStudio.borrowedScene", { name: previewScene.name })}
							</span>
							<button
								type="button"
								className={cn(
									stageActionClass,
									"h-7 text-md-on-tertiary-container",
								)}
								onClick={() => stage.setPreviewSceneId(null)}
							>
								{t("gm.stageStudio.previewSceneReset")}
							</button>
						</div>
					</div>
				) : null}
				{mobile ? (
					<div className="relative flex min-h-0 flex-1 items-start justify-center overflow-y-auto px-3 pb-3 lg:items-center">
						<div
							data-gm-preview-phone=""
							className="bg-md-surface-container-lowest border-md-outline-variant/70 shadow-modal flex aspect-[9/16] max-h-[min(740px,calc(100dvh-116px))] w-[min(100%,416px,calc((100dvh-116px)*9/16))] flex-col gap-2.5 overflow-hidden rounded-xl border p-2.5"
						>
							<span
								aria-hidden="true"
								className="bg-md-outline-variant h-1 w-9 shrink-0 self-center rounded-full"
							/>
							<div className="min-w-0 shrink-0">{stageSlot}</div>
							{previewOverlays.chatGuide ? (
								<PreviewChat mobile messages={messages} />
							) : null}
						</div>
					</div>
				) : (
					<div className="relative aspect-video min-h-0 px-3 [--stage-inset-top:0px] lg:flex-1 lg:px-0">
						{stageSlot}
					</div>
				)}
			</div>
		</ThemeContext.Provider>
	);
}

function DirectorCanvas() {
	const stage = useGmStage();
	const floating = useOptionalGmFloating();
	const desktop = useMediaQuery(GM_LG_MEDIA_QUERY, true);
	const rootRef = useRef<HTMLDivElement>(null);
	const dragRef = useRef<StageDrag | null>(null);
	const current = useRef(stage);
	current.current = stage;
	const [draggingId, setDraggingId] = useState<string | null>(null);
	const [guides, setGuides] = useState<SnapGuide[]>([]);
	const windowOpen = Boolean(
		desktop && floating && !floating.layout.stage.collapsed,
	);
	const showPlaceholders =
		stage.canEditStage &&
		(windowOpen || stage.hasUnsavedDraft || stage.selectedId !== null);
	const latest = latestStageDialogue(stage.messages);
	const sceneName = stage.scene?.name ?? t("play.consoleFallback");
	const sceneBgUrl = mediaUrl(stage.scene?.bgAssetId);

	function startDrag(
		characterId: string,
		event: ReactPointerEvent<HTMLElement>,
		corner?: StageResizeCorner,
	) {
		if (!stage.canEditStage || event.button !== 0) return;
		event.stopPropagation();
		if (!desktop && !corner && stage.selectedId !== characterId) return;
		const layer = rootRef.current
			?.querySelector("[data-stage-portrait-layer]")
			?.getBoundingClientRect();
		const item = stage.draftComposition.items.find(
			(placement) => placement.characterId === characterId,
		);
		if (!layer?.width || !layer.height || !item) return;
		event.preventDefault();
		dragRef.current = {
			pointerId: event.pointerId,
			clientX: event.clientX,
			clientY: event.clientY,
			width: layer.width,
			height: layer.height,
			corner,
			item,
			initial: stage.draftComposition,
			next: null,
		};
	}

	useEffect(() => {
		function move(event: PointerEvent) {
			const drag = dragRef.current;
			const editor = current.current;
			if (!drag || event.pointerId !== drag.pointerId || !editor.canEditStage)
				return;
			const dx = event.clientX - drag.clientX;
			const dy = event.clientY - drag.clientY;
			if (!drag.next && Math.hypot(dx, dy) <= 5) return;
			setDraggingId(drag.item.characterId);
			let update: Partial<StagePortraitItem>;
			if (drag.corner) {
				const xSign = drag.corner.endsWith("e") ? 1 : -1;
				const ySign = drag.corner.startsWith("n") ? -1 : 1;
				update = {
					scale: clampStageScale(
						drag.item.scale + (dx * xSign + dy * ySign) / (drag.height * 0.72),
					),
				};
			} else {
				const x = drag.item.x + (dx / drag.width) * 100;
				const y = drag.item.y - (dy / drag.height) * 100;
				const snapped = event.altKey
					? { x: clampStageX(x), y: clampStageY(y), guides: [] }
					: computeSnapGuides(drag.item.characterId, x, y, drag.initial.items);
				setGuides(snapped.guides);
				update = { x: snapped.x, y: snapped.y };
			}
			drag.next = {
				...editor.draftComposition,
				mode: "custom",
				items: editor.draftComposition.items.map((item) =>
					item.characterId === drag.item.characterId
						? { ...item, ...update }
						: item,
				),
			};
			editor.handleChangeComposition(drag.next);
		}
		function stop(event: PointerEvent) {
			const drag = dragRef.current;
			if (!drag || event.pointerId !== drag.pointerId) return;
			dragRef.current = null;
			setDraggingId(null);
			setGuides([]);
			if (!drag.next) return;
			if (event.type === "pointercancel")
				current.current.handleChangeComposition(drag.initial);
			else current.current.handleCommitComposition(drag.next);
		}
		window.addEventListener("pointermove", move);
		window.addEventListener("pointerup", stop);
		window.addEventListener("pointercancel", stop);
		return () => {
			window.removeEventListener("pointermove", move);
			window.removeEventListener("pointerup", stop);
			window.removeEventListener("pointercancel", stop);
		};
	}, []);

	useEffect(() => {
		if (stage.canEditStage) return;
		dragRef.current = null;
		setDraggingId(null);
		setGuides([]);
	}, [stage.canEditStage]);

	const dialogue = latest ? (
		<DialogueBox
			speaker={latest.speakerName}
			roleLabel={latest.speakerRoleLabel || undefined}
			expressionLabel={latest.expressionLabel}
			text={latest.body}
			size={desktop ? "md" : "sm"}
		/>
	) : null;

	return (
		<div data-gm-director-stage="" className="relative min-h-full lg:h-full">
			{!desktop ? <SceneAmbientBackdrop src={sceneBgUrl ?? undefined} /> : null}
			<div className="relative flex flex-col gap-2 px-3 py-2 lg:block lg:h-full lg:p-0">
				{!desktop ? <DraftBroadcastBar desktop={false} /> : null}
				<div
					ref={rootRef}
					className="relative aspect-video [--play-chat-inset:0px] [--play-stage-left-inset:0px] [--stage-inset-top:0px] lg:h-full lg:aspect-auto"
					onPointerDown={(event) => {
						if (
							!stage.canEditStage ||
							event.button !== 0 ||
							!(event.target instanceof Element) ||
							event.target.closest(
								"[data-stage-character], [data-gm-context-pill], [data-gm-draft-bar], [data-gm-desktop-dialogue], button, a, input, [role='dialog']",
							)
						)
							return;
						stage.setSelectedId(null);
					}}
				>
					<StageFrameModeOverride.Provider
						value={desktop ? "scaled" : "aspect"}
					>
						<ThemeSlot
							name="gm-console.stage"
							ctx={{
								view: {
									sceneName,
									sceneBgUrl,
									status: stage.status,
									phase: stage.phase,
									hasDialogue: Boolean(latest),
								},
								nodes: {
									sceneInfo:
										stage.directorRefs.hud && !stage.peekLive ? (
											<StageSceneInfo viewport="desktop" />
										) : null,
									portrait: (
										<>
											<PortraitLayer
												audience="player"
												publicNpcStateOnly
												variant="gm"
												compact={!desktop}
												compactFootline={!desktop}
												showNameplate={
													stage.directorRefs.nameplate && !stage.peekLive
												}
												showPortraitlessPlaceholders={showPlaceholders}
												compositionOverride={stage.displayComposition}
												expressionOverrides={stage.displayExpressions}
												disableTransitions={Boolean(draggingId)}
												interactive={
													stage.canEditStage
														? {
																selectedId: stage.selectedId,
																draggingId,
																onSelect: stage.setSelectedId,
																onPointerDownMove: startDrag,
																onPointerDownScale: (id, corner, event) =>
																	startDrag(id, event, corner),
															}
														: undefined
												}
											>
												{guides.length ? (
													<SnapGuidesOverlay guides={guides} />
												) : null}
											</PortraitLayer>
											{stage.hasUnsavedDraft && !stage.peekLive ? (
												<div data-gm-stage-viewfinder="" aria-hidden="true" />
											) : null}
										</>
									),
									dialogue:
										desktop && dialogue ? (
											<div data-gm-desktop-dialogue="">{dialogue}</div>
										) : null,
									audio: (
										<SceneAudioControl
											variant={desktop ? "desktop" : "portrait"}
										/>
									),
								},
							}}
						/>
					</StageFrameModeOverride.Provider>
					{desktop ? (
						<>
							<DraftBroadcastBar desktop />
							<GmStageContextPill stageRoot={rootRef} />
						</>
					) : null}
				</div>
				{!desktop && dialogue ? (
					<div className="relative mt-3">{dialogue}</div>
				) : null}
				{!desktop ? <GmStageMobileSheet /> : null}
			</div>
		</div>
	);
}

export function GmWorkbenchStage() {
	const { isPlayerPreview } = useGmStage();
	return isPlayerPreview ? <PlayerPreview /> : <DirectorCanvas />;
}
