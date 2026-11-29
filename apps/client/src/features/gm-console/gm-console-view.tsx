import type { CatalogHandoutDto, SceneDto, TrackDto } from "@cogm/shared";
import { useParams } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { SchemeIsland } from "@/components/shared/scheme-island";
import { useDiceEventStore } from "@/features/dice-animation/dice-event-store";
import { GmHistoryOverlay } from "@/features/history/gm-history-overlay";
import {
	gmViewport,
	selectMapLayoutMode,
} from "@/features/map/layout/map-layout";
import { MapStage } from "@/features/map/layout/map-stage";
import { ConnectionBanner } from "@/features/play/connection-banner";
import { SessionTerminalOverlay } from "@/features/play/session-terminal-overlay";
import { DialogueBox } from "@/features/session-stage/dialogue-box";
import { SessionLoadingTransition } from "@/features/session-stage/session-loading-transition";
import { t, useI18nVersion } from "@/i18n";
import { fetchAllPages, mediaUrl } from "@/lib/api";
import { usePlayAudio } from "@/lib/bgm";
import { useMediaQuery } from "@/lib/use-media-query";
import { useSessionConnection } from "@/lib/use-session-connection";
import { usePlayStore } from "@/stores/play-store";
import { GmThemeScope } from "@/themes/runtime/gm-theme-scope";
import { ThemeSlot } from "@/themes/runtime/theme-slot";
import { GmChatPanel } from "./gm-chat-panel";
import { GmFloatingProvider } from "./gm-floating-layout";
import { GmFloatingSnapGuides } from "./gm-floating-window";
import { GmPanel } from "./gm-panel";
import { GmStageProvider, useGmStage } from "./gm-stage-context";
import { GmToolProvider, useGmTool } from "./gm-tool-context";
import { GmToolDock } from "./gm-tool-dock";
import { GmTopBar } from "./gm-top-bar";
import { GmWorkbenchStage } from "./gm-workbench-stage";

function GmFloatingBridge({ children }: { children: React.ReactNode }) {
	const { activeTool, closeTool } = useGmTool();
	const { isPlayerPreview } = useGmStage();
	return (
		<GmFloatingProvider
			hasActiveTool={activeTool !== null}
			onResetExtra={closeTool}
			hiddenForPreview={isPlayerPreview}
		>
			{children}
			<GmFloatingSnapGuides />
		</GmFloatingProvider>
	);
}

function GmStageArea({
	mapLayout,
}: {
	mapLayout: ReturnType<typeof selectMapLayoutMode>;
}) {
	const { isPlayerPreview } = useGmStage();

	if (mapLayout === "stage" || isPlayerPreview) {
		return (
			<SchemeIsland>
				<GmWorkbenchStage />
			</SchemeIsland>
		);
	}

	return (
		<div className="relative size-full">
			<MapStage
				layout={mapLayout}
				portraitVariant="gm"
				showNameplate={false}
				renderDialogue={(message) => (
					<DialogueBox
						speaker={message.speakerName}
						roleLabel={message.speakerRoleLabel || undefined}
						expressionLabel={message.expressionLabel}
						text={message.body}
						size={mapLayout === "map-compact" ? "sm" : "md"}
					/>
				)}
			/>
		</div>
	);
}

function GmConsoleView() {
	useI18nVersion();
	const { sessionId } = useParams({ from: "/gm/session/$sessionId" });
	const observeMessage = useDiceEventStore((state) => state.observe);
	const { retry, voice } = useSessionConnection(sessionId, {
		ensurePlayer: false,
		onLiveEvent: observeMessage,
	});
	usePlayAudio();
	const status = usePlayStore((state) => state.status);
	const scene = usePlayStore((state) => state.scene);
	const isMapScene = usePlayStore((state) => state.mapScene !== null);
	// 与布局的 lg 断点一致：桌面地图嵌在两侧面板之间，其余地图铺满当前页签
	const isDesktop = useMediaQuery("(min-width: 1024px)", true);
	const layoutMode = selectMapLayoutMode({
		isMapScene,
		viewport: gmViewport(isDesktop),
	});
	const moduleId = usePlayStore((state) => state.moduleId);
	const snapshotReady = usePlayStore((state) => state.snapshotReady);
	const storeSessionId = usePlayStore((state) => state.sessionId);
	const terminal = usePlayStore((state) => state.terminal);
	const setCatalog = usePlayStore((state) => state.setCatalog);
	const catalogRevision = usePlayStore((state) => state.catalogRevision);
	const setCatalogStatus = usePlayStore((state) => state.setCatalogStatus);
	const [historyOpen, setHistoryOpen] = useState(false);
	const ready = snapshotReady && storeSessionId === sessionId;

	useEffect(() => {
		if (!moduleId) {
			return;
		}
		let cancelled = false;
		setCatalogStatus("loading");
		void (async () => {
			try {
				const [scenes, tracks, handouts] = await Promise.all([
					fetchAllPages<SceneDto>(
						`/gm/modules/${encodeURIComponent(moduleId)}/scenes`,
					),
					fetchAllPages<TrackDto>(
						`/gm/modules/${encodeURIComponent(moduleId)}/tracks`,
					),
					fetchAllPages<CatalogHandoutDto>(
						`/gm/modules/${encodeURIComponent(moduleId)}/handouts`,
					),
				]);
				if (
					cancelled ||
					usePlayStore.getState().catalogRevision !== catalogRevision
				) {
					return;
				}
				setCatalog({ scenes, tracks, handouts });
			} catch {
				if (
					!cancelled &&
					usePlayStore.getState().catalogRevision === catalogRevision
				) {
					setCatalogStatus("error");
				}
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [catalogRevision, moduleId, setCatalog, setCatalogStatus]);

	// Map backgrounds load through the map engine.
	const sceneBgUrl = isMapScene ? null : mediaUrl(scene?.bgAssetId);
	const terminalOverlay = (
		<SessionTerminalOverlay sessionId={sessionId} onRetry={retry} />
	);

	return (
		<GmThemeScope>
			<GmToolProvider>
				<GmStageProvider key={sessionId}>
					<GmFloatingBridge>
						<div className="bg-background relative h-dvh w-full overflow-hidden">
							<SessionLoadingTransition
								ready={ready}
								suppressed={Boolean(terminal)}
								variant="console"
								eyebrow={t("gm.workbench.role")}
								title={t("gm.workbench.loadingTitle")}
								description={t("gm.workbench.loadingDescription")}
								preloadImageUrl={sceneBgUrl}
								fallbackOverlay={terminalOverlay}
							>
								<ThemeSlot
									name="gm-console.layout"
									ctx={{
										nodes: {
											topbar: <GmTopBar />,
											controls: <GmPanel />,
											stage: <GmStageArea mapLayout={layoutMode} />,
											chat: (
												<GmChatPanel
													onOpenHistory={() => setHistoryOpen(true)}
												/>
											),
											dock: <GmToolDock voice={voice} />,
											overlays: terminalOverlay,
											connection: <ConnectionBanner />,
											endedBanner: null,
										},
										view: { sessionId, status, mapMode: isMapScene },
									}}
								/>
								<GmHistoryOverlay
									open={historyOpen}
									onOpenChange={setHistoryOpen}
								/>
							</SessionLoadingTransition>
						</div>
					</GmFloatingBridge>
				</GmStageProvider>
			</GmToolProvider>
		</GmThemeScope>
	);
}

export { GmConsoleView };
