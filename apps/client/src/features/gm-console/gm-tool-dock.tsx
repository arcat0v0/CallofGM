import type { LucideIcon } from "lucide-react";
import {
	BookOpen,
	ChevronDown,
	Dices,
	Headphones,
	Image as ImageIcon,
	Map as MapIcon,
	Music2,
	ScrollText,
	Swords,
	Users,
} from "lucide-react";
import { useEffect, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { ToolDock, ToolDockButton } from "@/components/shared/tool-dock";
import { Button } from "@/components/ui/button";
import type { VoiceController } from "@/features/voice/voice-controller";
import { VoicePanelBody } from "@/features/voice/voice-panel";
import { VoiceSpeakerOverlay } from "@/features/voice/voice-speaker-overlay";
import { ContentLibrary } from "@/features/content-library/content-library";
import { TurnTrackerPanel } from "@/features/turn-tracker/turn-tracker-panel";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { getRuleComponent } from "@/rules/registry";
import { usePlayStore } from "@/stores/play-store";
import { AudioPanel } from "./audio-panel";
import { CharactersPanel } from "./characters-panel";
import { CheckPanel } from "./check-panel";
import { useOptionalGmFloating } from "./gm-floating-layout";
import {
	GmFloatingToolSlotProvider,
	GmFloatingWindow,
} from "./gm-floating-window";
import { GmPanelShell, gmWidePanelClass } from "./gm-panel-fields";
import { useOptionalGmStage } from "./gm-stage-context";
import { GmStagePreviewBar } from "./gm-stage-preview-bar";
import { type GmTool, useGmTool } from "./gm-tool-context";
import { HandoutPanel } from "./handout-panel";
import { ScenePanel } from "./scene-panel";

const TOOLS: Array<{
	id: GmTool;
	labelKey: string;
	titleKey: string;
	icon: LucideIcon;
	wide?: boolean;
}> = [
	{
		id: "scene",
		labelKey: "gm.workbench.toolScene",
		titleKey: "gm.workbench.sceneTitle",
		icon: MapIcon,
	},
	{
		id: "characters",
		labelKey: "gm.workbench.toolCharacters",
		titleKey: "gm.workbench.charactersTitle",
		icon: Users,
		wide: true,
	},
	{
		id: "handouts",
		labelKey: "gm.workbench.toolHandouts",
		titleKey: "gm.workbench.handoutTitle",
		icon: ScrollText,
		wide: true,
	},
	{
		id: "check",
		labelKey: "gm.workbench.toolCheck",
		titleKey: "gm.workbench.checkTitle",
		icon: Dices,
	},
	{
		id: "turn",
		labelKey: "turnTracker.title",
		titleKey: "turnTracker.title",
		icon: Swords,
	},
	{
		id: "library",
		labelKey: "contentLibrary.title",
		titleKey: "contentLibrary.title",
		icon: BookOpen,
		wide: true,
	},
	{
		id: "audio",
		labelKey: "gm.workbench.toolAudio",
		titleKey: "gm.workbench.audioTitle",
		icon: Music2,
		wide: true,
	},
	{
		id: "voice",
		labelKey: "voice.title",
		titleKey: "voice.title",
		icon: Headphones,
		wide: true,
	},
];

function SceneDockButton({
	active,
	disabled,
	label,
	onClick,
}: {
	active: boolean;
	disabled: boolean;
	label: string;
	onClick: () => void;
}) {
	// 地图改名时只有实例随 scene:map-updated 更新。
	const mapName = usePlayStore((state) => state.mapScene?.name);
	const stageName = usePlayStore((state) => state.scene?.name);
	const name = mapName ?? stageName;
	const summary = name
		? t("gm.workbench.sceneSummary", {
				kind: t(
					mapName ? "gm.module.sceneKindMap" : "gm.module.sceneKindStage",
				),
				name,
			})
		: undefined;
	const Icon = summary && !mapName ? ImageIcon : MapIcon;
	return (
		<Button
			type="button"
			variant={active ? "tonal" : "ghost"}
			size="sm"
			aria-label={label}
			aria-description={summary}
			aria-expanded={active}
			title={summary ?? label}
			disabled={disabled}
			onClick={onClick}
			className={cn(
				"h-10 gap-2 px-3 text-label-medium max-lg:flex-col max-lg:gap-0.5 max-lg:px-1 max-lg:text-label-small",
				!active && "text-foreground-muted hover:text-foreground",
			)}
		>
			<Icon className={cn(!active && "text-md-tertiary")} />
			<span className="flex max-w-36 flex-col items-start">
				<span className="flex items-center gap-1">
					{label}
					<ChevronDown className="max-lg:hidden lg:size-3.5!" />
				</span>
				{summary ? (
					<span
						className={cn(
							"max-w-full truncate text-label-medium-emph max-lg:hidden",
							!active && "text-md-secondary",
						)}
					>
						{summary}
					</span>
				) : null}
			</span>
		</Button>
	);
}

function GmToolDock({ voice }: { voice: VoiceController }) {
	const { activeTool, closeTool, toggleTool } = useGmTool();
	const floating = useOptionalGmFloating();
	const isPlayerPreview = useOptionalGmStage()?.isPlayerPreview ?? false;
	const ended = usePlayStore((state) => state.status === "ended");
	const voiceSnapshot = useSyncExternalStore(
		voice.subscribe,
		voice.getSnapshot,
	);
	const voiceJoined = voiceSnapshot.member !== null;
	const ruleId = usePlayStore((state) => state.ruleId);
	const supportsTurnTracker = Boolean(
		getRuleComponent(ruleId)?.turnTrackerControls,
	);
	const tools = TOOLS.filter(
		(tool) => tool.id !== "turn" || supportsTurnTracker,
	);
	const activeMeta = tools.find((item) => item.id === activeTool) ?? null;
	const desktopFloating = Boolean(floating?.isDesktop && floating.portalHost);

	useEffect(() => {
		if (!activeMeta || !floating?.isDesktop) {
			return;
		}
		floating.prepareToolWindow(Boolean(activeMeta.wide));
	}, [activeMeta, floating?.isDesktop, floating?.prepareToolWindow]);

	useEffect(() => {
		if (!activeTool || isPlayerPreview) {
			return;
		}
		function onKeyDown(event: KeyboardEvent) {
			if (event.key === "Escape" && !event.defaultPrevented) {
				closeTool();
			}
		}
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [activeTool, closeTool, isPlayerPreview]);

	useEffect(() => {
		if (ended && activeTool) {
			closeTool();
		}
	}, [activeTool, closeTool, ended]);

	const panel =
		activeTool === "scene" ? (
			<ScenePanel onClose={closeTool} />
		) : activeTool === "characters" ? (
			<CharactersPanel onClose={closeTool} />
		) : activeTool === "handouts" ? (
			<HandoutPanel onClose={closeTool} />
		) : activeTool === "check" ? (
			<CheckPanel onClose={closeTool} />
		) : activeTool === "turn" ? (
			<GmPanelShell
				title={t("turnTracker.title")}
				subtitle={t("turnTracker.description")}
				onClose={closeTool}
			>
				<TurnTrackerPanel onFocusToken={closeTool} />
			</GmPanelShell>
		) : activeTool === "library" && ruleId ? (
			<GmPanelShell
				title={t("contentLibrary.title")}
				subtitle={t("contentLibrary.description")}
				onClose={closeTool}
			>
				<ContentLibrary ruleId={ruleId} />
			</GmPanelShell>
		) : activeTool === "audio" ? (
			<AudioPanel onClose={closeTool} />
		) : activeTool === "voice" ? (
			<GmPanelShell
				title={t("voice.title")}
				subtitle={t("voice.description")}
				onClose={closeTool}
				className={gmWidePanelClass}
			>
				<VoicePanelBody voice={voice} snapshot={voiceSnapshot} />
			</GmPanelShell>
		) : null;

	return (
		<>
			{activeTool &&
			!isPlayerPreview &&
			!desktopFloating &&
			typeof document !== "undefined"
				? createPortal(
						<div
							aria-hidden
							className="bg-md-scrim/25 animate-in fade-in fixed inset-0 z-[35] duration-200 lg:hidden"
							onClick={closeTool}
						/>,
						document.body,
					)
				: null}
			<div className="relative z-30 max-w-full">
				{isPlayerPreview ? (
					<GmStagePreviewBar />
				) : (
					<ToolDock
						label={t("gm.workbench.tools")}
						className="shadow-overlay max-w-full gap-0 overflow-x-auto p-1 [scrollbar-width:none] lg:gap-0.5"
					>
						{tools.map((tool) => {
							const active =
								activeTool === tool.id || (tool.id === "voice" && voiceJoined);
							const label = t(tool.labelKey);
							if (tool.id === "scene") {
								const collapsed =
									active && desktopFloating && floating?.layout.tool.collapsed;
								return (
									<SceneDockButton
										key={tool.id}
										label={label}
										active={active && !collapsed}
										disabled={ended}
										onClick={() =>
											collapsed
												? floating.expandFromOrb("tool")
												: toggleTool("scene")
										}
									/>
								);
							}
							return (
								<ToolDockButton
									key={tool.id}
									icon={tool.icon}
									label={label}
									active={active}
									disabled={ended}
									wideOnlyLabel
									className="max-lg:flex-col max-lg:gap-0.5 max-lg:px-1 max-lg:[&>span]:inline max-lg:[&>span]:text-label-small min-[1440px]:gap-1 min-[1440px]:px-2"
									onClick={() => toggleTool(tool.id)}
								/>
							);
						})}
					</ToolDock>
				)}
				{panel ? (
					desktopFloating && activeMeta ? (
						<GmFloatingWindow
							id="tool"
							tier="tool"
							title={t(activeMeta.titleKey)}
							icon={activeMeta.icon}
							orbDot="live"
							orbTooltipSub={t("gm.workbench.floating.toolSub")}
							resizable
							onClose={closeTool}
							bodyClassName="p-4"
						>
							<GmFloatingToolSlotProvider value>
								{panel}
							</GmFloatingToolSlotProvider>
						</GmFloatingWindow>
					) : !isPlayerPreview ? (
						<div
							className={cn(
								"fixed inset-x-3 top-16 z-40 flex justify-center lg:absolute lg:inset-x-auto lg:top-[calc(100%_+_12px)] lg:left-1/2 lg:z-30 lg:-translate-x-1/2",
								activeTool === "scene" &&
									"max-lg:[@media(max-height:540px)]:top-2",
							)}
						>
							{panel}
						</div>
					) : null
				) : null}
			</div>
			{!isPlayerPreview ? (
				<VoiceSpeakerOverlay
					voice={voice}
					panelOpen={activeTool === "voice"}
					placement="gm"
				/>
			) : null}
		</>
	);
}

export { GmToolDock };
