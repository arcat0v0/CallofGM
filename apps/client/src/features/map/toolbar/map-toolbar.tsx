import type { LucideIcon } from "lucide-react";
import {
	BoxSelect,
	BrickWall,
	Shapes,
	Lamp,
	Volume2,
	ChevronDown,
	CloudFog,
	Gauge,
	ImagePlus,
	Layers,
	MousePointer2,
	Pencil,
	Radio,
	Ruler,
	SlidersHorizontal,
	StickyNote,
	UserPlus,
	X,
} from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { ToolDock, ToolDockButton } from "@/components/shared/tool-dock";
import { t, useI18nVersion } from "@/i18n";
import { cn } from "@/lib/utils";
import { DrawingPanel } from "../drawings/drawing-panel";
import { RegionPanel } from "../regions/region-panel";
import { EditPanel } from "../edit/edit-panel";
import type { MapToolbarMode, MapToolMode } from "../engine/tools";
import { FogPanel } from "../fog/fog-panel";
import { RulerPanel } from "../hud/ruler-panel";
import { TemplatePanel } from "../hud/template-panel";
import type { MapToolbarVariant } from "../layout/map-layout";
import { type MapSession, useEngineSelection } from "../map-session";
import { useTemplateSettings } from "../measure/use-measure";
import { TEMPLATE_SHAPE_ICONS } from "../measure/template-shape-icons";
import { NotePanel } from "../notes/note-panel";
import { TilePanel } from "../tiles/tile-panel";
import { useCollectionVersion, useToolMode } from "../scene-tools/use-observable";
import { LayersPanel } from "./layers-panel";
import { PingPanel, PlacePanel, ViewPanel } from "./entry-panels";
import { LevelSelect } from "./level-select";
import { SceneConfigPanel } from "./scene-config-panel";
import {
	fallbackMode,
	type MapToolbarCapabilities,
	resolveToolbar,
	type ToolbarPanelId,
} from "./toolbar-model";
import { useBoxMode } from "./use-toolbar";

const MODE_ICONS: Record<Exclude<MapToolbarMode, "template">, LucideIcon> = {
	select: MousePointer2,
	ruler: Ruler,
	drawing: Pencil,
	tile: ImagePlus,
	note: StickyNote,
	fog: CloudFog,
	wall: BrickWall,
	light: Lamp,
	sound: Volume2,
	region: Shapes,
};

const PANEL_ICONS: Record<ToolbarPanelId, LucideIcon> = {
	layers: Layers,
	scene: SlidersHorizontal,
	place: UserPlus,
	ping: Radio,
	view: Gauge,
};

const MODE_LABEL_KEYS: Record<MapToolbarMode, string> = {
	select: "map.tools.browse",
	ruler: "map.measure.ruler",
	template: "map.measure.template",
	drawing: "map.tools.drawing",
	tile: "map.tools.tile",
	note: "map.tools.note",
	fog: "map.tools.fog",
	wall: "map.tools.wall",
	light: "map.tools.light",
	sound: "map.tools.sound",
	region: "map.tools.region",
};

export interface MapToolbarProps {
	session: MapSession;
	/** 竖条（桌面，地图左侧）或底部抽屉（手机竖屏） */
	variant: MapToolbarVariant;
	/** 嵌入方声明的能力；缺省按权限给出全部 */
	capabilities?: MapToolbarCapabilities;
	/**
	 * 浮在地图底部的内容（团内是演绎发言的浮动对话框）。竖条形态下居中于竖条右侧的工作区，
	 * 抽屉形态下紧贴在抽屉上方，因此不会被工具栏或面板遮住。
	 */
	floating?: ReactNode;
	className?: string;
}

/**
 * 地图工具栏：一个组件同时承载「工具模式」（浏览 / 标尺 / 模板 / 绘图 / 贴图 / 笔记 / 迷雾）与
 * 「面板入口」（图层、场景设置、放置 token、ping、画质），以及当前工具的选项面板。
 *
 * - 工具与入口按权限矩阵过滤，再与 `capabilities` 取交集：玩家只有浏览 / 标尺 / 模板 / 绘图（团设置允许时）
 *   与图层、ping、画质；GM 全部可用。最终裁决永远在服务端。
 * - 竖条形态：面板紧挨着竖条右侧打开；抽屉形态：面板在抽屉上方。两者都是同一棵 flex / grid 里的兄弟，
 *   没有写死的偏移量。
 * - 组件只依赖 `MapSession`，宿主（团内画布、模组编辑器）用一个铺满地图的相对定位容器放它即可。
 */
export function MapToolbar({
	session,
	variant,
	capabilities,
	floating,
	className,
}: MapToolbarProps) {
	useI18nVersion();
	// 席位、团设置、场景变化会改变可用工具
	useCollectionVersion(session);
	const mode = useToolMode(session);
	const selection = useEngineSelection(session);
	const boxMode = useBoxMode(session);
	const { shape } = useTemplateSettings(session.measure.templates);
	const [openPanel, setOpenPanel] = useState<ToolbarPanelId | null>(null);
	const [expanded, setExpanded] = useState(true);

	const resolved = resolveToolbar(
		{
			permissions: session.store.permissions,
			hasTempChannel: session.store.temp !== null,
		},
		capabilities,
	);
	const { engine } = session;
	const levels = session.store.getMapConfig()?.levels ?? [];

	// 当前模式不再可用（如 GM 关闭了玩家绘图）：退回浏览
	useEffect(() => {
		if (fallbackMode(mode, resolved.modes) !== null) {
			engine.setToolMode("select");
		}
	}, [engine, mode, resolved.modes]);

	// 入口面板对应的权限被收回（席位变化等）：关掉它
	useEffect(() => {
		if (openPanel && !resolved.panels.includes(openPanel)) {
			setOpenPanel(null);
		}
	}, [openPanel, resolved.panels]);

	function iconFor(toolMode: MapToolMode): LucideIcon {
		if (toolMode === "template") {
			return TEMPLATE_SHAPE_ICONS[shape];
		}
		// 额外模式（网格对齐）不在工具栏里，折叠态显示浏览图标
		return MODE_ICONS[toolMode as Exclude<MapToolbarMode, "template">] ?? MousePointer2;
	}

	function switchMode(next: MapToolbarMode) {
		setOpenPanel(null);
		engine.setToolMode(mode === next && next !== "select" ? "select" : next);
	}

	function modeButton(toolMode: MapToolbarMode) {
		return (
			<ToolDockButton
				key={toolMode}
				icon={iconFor(toolMode)}
				label={t(MODE_LABEL_KEYS[toolMode])}
				showLabel={false}
				active={mode === toolMode && openPanel === null}
				onClick={() => switchMode(toolMode)}
			/>
		);
	}

	const otherPanels = resolved.panels.filter((id) => id !== "place");
	const buttons = (
		<>
			{session.store.permissions.isGm && levels.length > 0 && <LevelSelect
				label={t("map.level.current")}
				className={variant === "rail" ? "w-12 shrink-0 px-1" : "w-28 shrink-0"}
				levels={levels}
				value={session.store.getLevelId?.() ?? null}
				onChange={(id) => session.store.setLevelId?.(id ?? null)}
			/>}
			{modeButton("select")}
			{resolved.panels.includes("place") ? (
				<ToolDockButton
					icon={PANEL_ICONS.place}
					label={t("map.panels.place")}
					showLabel={variant === "drawer"}
					className="text-md-tertiary"
					active={openPanel === "place"}
					onClick={() => {
						if (mode !== "select") engine.setToolMode("select");
						setOpenPanel(openPanel === "place" ? null : "place");
					}}
				/>
			) : null}
			{resolved.modes.filter((id) => id !== "select").map(modeButton)}
			{resolved.boxSelect ? (
				<ToolDockButton
					icon={BoxSelect}
					label={t("map.controls.boxSelect")}
					title={t("map.controls.boxSelectHint")}
					showLabel={false}
					active={boxMode}
					onClick={() => session.selectSettings.setBoxMode(!boxMode)}
				/>
			) : null}
			{selection.length > 0 ? (
				<ToolDockButton
					icon={X}
					label={t("map.controls.clearSelection")}
					showLabel={false}
					onClick={() => engine.setSelection([])}
				/>
			) : null}
			{otherPanels.length > 0 ? (
				<span
					aria-hidden
					className={cn(
						"bg-md-outline-variant/60 shrink-0",
						variant === "rail" ? "my-0.5 h-px w-6" : "mx-0.5 h-6 w-px",
					)}
				/>
			) : null}
			{otherPanels.map((panel) => {
				const Icon = PANEL_ICONS[panel];
				return (
					<ToolDockButton
						key={panel}
						icon={Icon}
						label={t(`map.panels.${panel}`)}
						showLabel={false}
						active={openPanel === panel}
						onClick={() => setOpenPanel(openPanel === panel ? null : panel)}
					/>
				);
			})}
		</>
	);

	const closePanel = () => setOpenPanel(null);
	const hasMode = (toolMode: MapToolbarMode) => resolved.modes.includes(toolMode);
	let panel: ReactNode = null;
	if (openPanel === "layers") {
		panel = (
			<LayersPanel
				session={session}
				hiddenToggles={capabilities?.hiddenLayerToggles}
				onClose={closePanel}
			/>
		);
	} else if (openPanel === "scene") {
		panel = (
			<SceneConfigPanel
				session={session}
				saveConfig={capabilities?.saveConfig}
				onClose={closePanel}
			/>
		);
	} else if (openPanel === "place") {
		panel = <PlacePanel session={session} onClose={closePanel} />;
	} else if (openPanel === "ping") {
		panel = <PingPanel session={session} onClose={closePanel} />;
	} else if (openPanel === "view") {
		panel = <ViewPanel session={session} onClose={closePanel} />;
	} else if (mode === "ruler" && hasMode("ruler")) {
		panel = <RulerPanel session={session} />;
	} else if (mode === "template" && hasMode("template")) {
		panel = <TemplatePanel session={session} />;
	} else if (mode === "drawing" && hasMode("drawing")) {
		panel = <DrawingPanel session={session} />;
	} else if (mode === "tile" && hasMode("tile")) {
		panel = <TilePanel session={session} />;
	} else if (mode === "note" && hasMode("note")) {
		panel = <NotePanel session={session} />;
	} else if (mode === "fog" && hasMode("fog")) {
		panel = <FogPanel session={session} />;
	} else if (mode === "region" && hasMode("region")) {
		panel = <RegionPanel session={session} />;
	} else if ((mode === "wall" || mode === "light" || mode === "sound") && hasMode(mode)) {
		panel = <EditPanel key={mode} session={session} mode={mode} />;
	}

	if (variant === "rail") {
		return (
			<div
				data-slot="map-toolbar"
				data-variant="rail"
				className={cn(
					"pointer-events-none grid size-full grid-cols-[auto_minmax(0,1fr)] gap-2 p-3",
					className,
				)}
			>
				<ToolDock
					label={t("map.toolbar.label")}
					orientation="vertical"
					className="pointer-events-auto max-h-full self-start overflow-y-auto overscroll-contain p-1 [scrollbar-width:none]"
				>
					{buttons}
				</ToolDock>
				<div className="relative min-h-0 min-w-0">
					{panel ? (
						<div className="absolute inset-y-0 left-0 flex w-[min(20rem,100%)] items-start">
							{panel}
						</div>
					) : null}
					{floating ? (
						<div className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center">
							{floating}
						</div>
					) : null}
				</div>
			</div>
		);
	}

	return (
		<div
			data-slot="map-toolbar"
			data-variant="drawer"
			className={cn(
				"pointer-events-none flex size-full min-h-0 flex-col justify-end gap-2 p-2",
				className,
			)}
		>
			{panel ? (
				<div className="flex max-h-[65%] min-h-0 w-full">{panel}</div>
			) : null}
			{floating}
			{expanded ? (
				<ToolDock
					label={t("map.toolbar.label")}
					className="pointer-events-auto w-full max-w-full justify-start overflow-x-auto overscroll-contain p-1 [scrollbar-width:none]"
				>
					<ToolDockButton
						icon={ChevronDown}
						label={t("map.toolbar.collapse")}
						showLabel={false}
						onClick={() => setExpanded(false)}
					/>
					{buttons}
				</ToolDock>
			) : (
				<ToolDock
					label={t("map.toolbar.label")}
					className="pointer-events-auto self-start p-1"
				>
					<ToolDockButton
						icon={iconFor(mode)}
						label={t("map.toolbar.expand")}
						showLabel={false}
						onClick={() => setExpanded(true)}
					/>
				</ToolDock>
			)}
		</div>
	);
}
