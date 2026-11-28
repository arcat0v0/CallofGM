import {
	CloudFog,
	ImagePlus,
	MousePointer2,
	Pencil,
	Radio,
	StickyNote,
} from "lucide-react";
import { useEffect } from "react";
import { ToolDock, ToolDockButton } from "@/components/shared/tool-dock";
import {
	Popover,
	PopoverTrigger,
} from "@/components/ui/popover";
import { t, useI18nVersion } from "@/i18n";
import { cn } from "@/lib/utils";
import { DrawingPanel } from "../drawings/drawing-panel";
import type { MapToolMode } from "../engine/tools";
import { FogPanel } from "../fog/fog-panel";
import { type MapSession, useMapSession } from "../map-session";
import { NotePanel } from "../notes/note-panel";
import type { PingStyle } from "../store/map-state";
import { TilePanel } from "../tiles/tile-panel";
import { IslandPopoverContent } from "./panel-parts";
import { availableSceneTools, type SceneToolMode } from "./tool-access";
import {
	useCollectionVersion,
	useObservable,
	useToolMode,
} from "./use-observable";

const TOOL_ICONS = {
	drawing: Pencil,
	tile: ImagePlus,
	note: StickyNote,
	fog: CloudFog,
} as const satisfies Record<SceneToolMode, unknown>;

const PING_STYLES: readonly PingStyle[] = ["ping", "alert", "pull"];

function PingPicker({ session }: { session: MapSession }) {
	const settings = useObservable(session.sceneTools.ping);
	const isGm = session.store.permissions.isGm;
	return (
		<Popover>
			<PopoverTrigger asChild>
				<ToolDockButton
					icon={Radio}
					label={t("map.ping.label")}
					showLabel={false}
					title={t("map.ping.hint")}
				/>
			</PopoverTrigger>
			<IslandPopoverContent
				side="top"
				align="center"
				className="flex w-64 max-w-[calc(100vw-1.5rem)] flex-col gap-2"
			>
				<h2 className="text-title-small-emph">{t("map.ping.title")}</h2>
				<div role="radiogroup" aria-label={t("map.ping.title")} className="flex flex-col gap-1">
					{PING_STYLES.filter((style) => style !== "pull" || isGm).map((style) => (
						<button
							key={style}
							type="button"
							role="radio"
							aria-checked={settings.style === style}
							className={cn(
								"flex flex-col rounded-lg px-3 py-2 text-left outline-none transition-colors focus-visible:ring-4 focus-visible:ring-focus-ring/50",
								settings.style === style
									? "bg-md-secondary-container text-md-on-secondary-container"
									: "hover:bg-md-on-surface/8",
							)}
							onClick={() => settings.setStyle(style)}
						>
							<span className="text-label-large">{t(`map.ping.style.${style}`)}</span>
							<span className="text-md-on-surface-variant text-label-small">
								{t(`map.ping.style.${style}Hint`)}
							</span>
						</button>
					))}
				</div>
				<p className="text-md-on-surface-variant text-label-small">{t("map.ping.hint")}</p>
			</IslandPopoverContent>
		</Popover>
	);
}

/**
 * 场景工具入口（任务 9 的临时工具条，任务 10 的 GM 工具栏 / 移动端抽屉会接管入口）：
 * 底部居中的横条（叠在 `MapControls` 之上）：浏览（选择）、绘图、贴图、笔记、迷雾，以及 ping 样式；当前模式的选项面板在它上方。
 * 入口按权限矩阵显示：玩家只有绘图（团设置允许时），OB 没有。
 */
export function SceneToolDock() {
	useI18nVersion();
	const session = useMapSession();
	const mode = useToolMode(session);
	// 席位 / 团设置变化会改变可用工具
	useCollectionVersion(session);

	const tools = session ? availableSceneTools(session.store.permissions) : [];
	const hasPing = session?.store.temp != null;
	const sceneMode = (tools as readonly MapToolMode[]).includes(mode)
		? (mode as SceneToolMode)
		: null;

	// 当前模式的工具不再可用（如 GM 关闭了玩家绘图）：退回浏览
	useEffect(() => {
		const isSceneMode =
			mode === "drawing" || mode === "tile" || mode === "note" || mode === "fog";
		if (session && isSceneMode && sceneMode === null) {
			session.engine.setToolMode("select");
		}
	}, [session, mode, sceneMode]);

	if (!session || (tools.length === 0 && !hasPing)) {
		return null;
	}
	const { engine } = session;

	return (
		<>
			<ToolDock
				label={t("map.tools.label")}
				className="pointer-events-auto absolute bottom-[4.75rem] left-1/2 z-10 -translate-x-1/2 p-1"
			>
				<ToolDockButton
					icon={MousePointer2}
					label={t("map.tools.browse")}
					showLabel={false}
					active={mode === "select"}
					onClick={() => engine.setToolMode("select")}
				/>
				{tools.map((tool) => (
					<ToolDockButton
						key={tool}
						icon={TOOL_ICONS[tool]}
						label={t(`map.tools.${tool}`)}
						showLabel={false}
						active={mode === tool}
						onClick={() => engine.setToolMode(mode === tool ? "select" : tool)}
					/>
				))}
				{hasPing ? <PingPicker session={session} /> : null}
			</ToolDock>
			{sceneMode === "drawing" ? <DrawingPanel session={session} /> : null}
			{sceneMode === "tile" ? <TilePanel session={session} /> : null}
			{sceneMode === "note" ? <NotePanel session={session} /> : null}
			{sceneMode === "fog" ? <FogPanel session={session} /> : null}
		</>
	);
}
