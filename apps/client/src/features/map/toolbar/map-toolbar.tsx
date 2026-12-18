import type { MapPoint } from "@cogm/shared";
import type { LucideIcon } from "lucide-react";
import {
	BoxSelect,
	BrickWall,
	Shapes,
	Lamp,
	Volume2,
	ChevronDown,
	ChevronLeft,
	Ellipsis,
	Crosshair,
	CloudFog,
	Gauge,
	Ghost,
	ImagePlus,
	Layers,
	MousePointer2,
	Pencil,
	Radio,
	Redo2,
	Ruler,
	Search,
	SlidersHorizontal,
	StickyNote,
	Undo2,
	UserPlus,
	X,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { ToolDock, ToolDockButton } from "@/components/shared/tool-dock";
import { t, useI18nVersion } from "@/i18n";
import { useMediaQuery } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";
import { DrawingPanel } from "../drawings/drawing-panel";
import { RegionPanel } from "../regions/region-panel";
import { EditPanel } from "../edit/edit-panel";
import { formatKeyLabel, useMapKeybindings } from "../engine/keybindings";
import type { MapToolbarMode } from "../engine/tools";
import { FogPanel } from "../fog/fog-panel";
import { RulerPanel } from "../hud/ruler-panel";
import { TemplatePanel } from "../hud/template-panel";
import type { MapToolbarVariant } from "../layout/map-layout";
import { type MapSession, useEngineSelection } from "../map-session";
import { useTemplateSettings } from "../measure/use-measure";
import { TEMPLATE_SHAPE_ICONS } from "../measure/template-shape-icons";
import { NotePanel } from "../notes/note-panel";
import { TilePanel } from "../tiles/tile-panel";
import { TargetPanel } from "../tokens/target-panel";
import {
	PanelNavigationProvider,
	PanelShell,
} from "../scene-tools/panel-parts";
import { useCollectionVersion, useToolMode } from "../scene-tools/use-observable";
import { LayersPanel } from "./layers-panel";
import { PingPanel, PlacePanel, ViewPanel } from "./entry-panels";
import { useMapHistory } from "./map-history-controls";
import { LevelSelect } from "./level-select";
import { LocateMyToken } from "./locate-my-token";
import { PlaceableDirectory, PlaceableMarker } from "./placeable-panel";
import { SceneConfigPanel } from "./scene-config-panel";
import {
	fallbackMode,
	type MapToolbarCapabilities,
	resolveToolbar,
	type ToolbarPanelId,
} from "./toolbar-model";
import { DockAction, type ToolAction, ToolGroups } from "./tool-groups";
import { useBoxMode, useFreeMove } from "./use-toolbar";

const MODE_ICONS: Record<Exclude<MapToolbarMode, "template">, LucideIcon> = {
	select: MousePointer2,
	target: Crosshair,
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
	objects: Search,
	ping: Radio,
	view: Gauge,
};

const MODE_LABEL_KEYS: Record<MapToolbarMode, string> = {
	select: "map.tools.browse",
	target: "map.target.label",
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
export function MapToolbar({ session, variant, capabilities, floating, className }: MapToolbarProps) {
	useI18nVersion();
	// 席位、团设置、场景变化会改变可用工具
	useCollectionVersion(session);
	const mode = useToolMode(session);
	const selection = useEngineSelection(session);
	const boxMode = useBoxMode(session);
	const freeMove = useFreeMove(session);
	const history = useMapHistory(session);
	const historyActions: ToolAction[] = history
		? [
				{
					icon: Undo2,
					label: t("map.history.undo"),
					disabled: history.snapshot.busy || !history.snapshot.canUndo,
					title: t("map.history.undoHint"),
					onClick: history.undo,
				},
				{
					icon: Redo2,
					label: t("map.history.redo"),
					disabled: history.snapshot.busy || !history.snapshot.canRedo,
					title: t("map.history.redoHint"),
					onClick: history.redo,
				},
			]
		: [];
	const { shape } = useTemplateSettings(session.measure.templates);
	const [openPanel, setOpenPanel] = useState<ToolbarPanelId | "more" | null>(null);
	const [panelParent, setPanelParent] = useState<"more" | null>(null);
	const [expanded, setExpanded] = useState(true);
	const [marker, setMarker] = useState<MapPoint | null>(null);
	useEffect(() => {
		if (!marker) return;
		const clear = () => setMarker(null);
		const timeout = setTimeout(clear, 1800);
		const unsubscribe = session.store.subscribe((change) => {
			if (change.type === "reset" || change.type === "access") clear();
		});
		return () => {
			clearTimeout(timeout);
			unsubscribe();
		};
	}, [session, marker]);

	const resolved = resolveToolbar(
		{
			permissions: session.store.permissions,
			hasTempChannel: session.store.temp !== null,
			supportsTargets: session.host.kind === "session",
			supportsFreeMove:
				session.host.kind === "session" && session.store.kind === "session",
			preview: session.host.kind === "preview",
		},
		capabilities,
	);
	const { engine } = session;
	const levels = session.store.getMapConfig()?.levels ?? [];

	// 换图或失去 GM / 宿主资格时自动关闭本机「无约束移动」，即使当前未处于选择工具也确保复位
	useEffect(() => {
		return session.store.subscribe((change) => {
			if (change.type === "reset" && !change.levelChanged) {
				session.selectSettings.setFreeMove?.(false);
			}
		});
	}, [session]);

	useEffect(() => {
		if (!resolved.freeMove && freeMove) {
			session.selectSettings.setFreeMove?.(false);
		}
	}, [freeMove, resolved.freeMove, session]);

	// 当前模式不再可用（如 GM 关闭了玩家绘图）：退回浏览
	useEffect(() => {
		if (fallbackMode(mode, resolved.modes) !== null) {
			engine.setToolMode("select");
		}
	}, [engine, mode, resolved.modes]);

	// 入口面板对应的权限被收回（席位变化等）：关掉它
	useEffect(() => {
		if (openPanel && openPanel !== "more" && !resolved.panels.includes(openPanel)) {
			setOpenPanel(null);
			setPanelParent(null);
		}
	}, [openPanel, resolved.panels]);

	function switchMode(next: MapToolbarMode) {
		const fromMore = openPanel === "more";
		const target = mode === next && next !== "select" ? "select" : next;
		setOpenPanel(null);
		engine.setToolMode(target);
		setPanelParent(fromMore && target !== "select" ? "more" : null);
		// 选好工具后，键盘手势立即作用于画布，无需先点空地丢掉选择。
		engine.canvas?.focus({ preventScroll: true });
	}

	const rail = variant === "rail";
	const touch = useMediaQuery("(pointer: coarse)");
	const coarsePointer = useMediaQuery("(any-pointer: coarse)");
	const showBox = resolved.boxSelect && (touch || coarsePointer);
	const keybindings = useMapKeybindings();
	const keyLabels = {
		ruler: formatKeyLabel(keybindings.toggleRuler),
		add: formatKeyLabel(keybindings.addWaypoint),
		undo: formatKeyLabel(keybindings.undoWaypoint),
		target: formatKeyLabel(keybindings.toggleTarget),
		zoomIn: formatKeyLabel(keybindings.zoomIn),
		zoomOut: formatKeyLabel(keybindings.zoomOut),
	};
	const selectHint = touch
		? t(boxMode ? "map.controls.boxSelectHint" : "map.controls.touchHint")
		: t("map.keys.desktopHint", keyLabels);
	const targetHint = touch
		? t(boxMode ? "map.target.boxHint" : "map.target.touchHint")
		: t("map.keys.targetDesktopHint", keyLabels);
	const hint = mode === "target" ? targetHint : selectHint;
	const panelRef = useRef<HTMLFieldSetElement>(null);
	const placeRef = useRef<HTMLButtonElement>(null);
	const objectsRef = useRef<HTMLButtonElement>(null);
	const moreRef = useRef<HTMLButtonElement>(null);
	const closePanel = () => {
		setOpenPanel(null);
		if (openPanel !== "more") setPanelParent(null);
		const trigger = openPanel === "place" ? placeRef : openPanel === "objects" && rail ? objectsRef : moreRef;
		trigger.current?.focus({ preventScroll: true });
	};

	function backToMore() {
		if (mode !== "select") engine.setToolMode("select");
		setOpenPanel("more");
		setPanelParent(null);
		moreRef.current?.focus({ preventScroll: true });
	}

	useEffect(() => {
		if (openPanel && expanded) {
			// 手机打开目录时不要唤起软键盘。
			const root = panelRef.current;
			const input = !touch && (openPanel === "place" || openPanel === "objects") && root?.querySelector("input");
			(input || root)?.focus({ preventScroll: true });
		}
	}, [openPanel, expanded, touch]);

	// 画布快捷键切换工具时，应同步露出新工具的选项。
	useEffect(
		() =>
			engine.events.on("tool", () => {
				setOpenPanel(null);
				setPanelParent(null);
			}),
		[engine],
	);

	function toolAction(id: MapToolbarMode): ToolAction {
		return {
			icon: id === "template" ? TEMPLATE_SHAPE_ICONS[shape] : MODE_ICONS[id],
			label: t(MODE_LABEL_KEYS[id]),
			active: mode === id,
			onClick: () => switchMode(id),
		};
	}
	function panelAction(id: ToolbarPanelId): ToolAction {
		return {
			icon: PANEL_ICONS[id],
			label: t(`map.panels.${id}`),
			active: openPanel === id,
			onClick: () => {
				const fromMore = openPanel === "more";
				if (id === "place" && mode !== "select") engine.setToolMode("select");
				const next = openPanel === id ? null : id;
				setOpenPanel(next);
				setPanelParent(next && fromMore ? "more" : null);
			},
		};
	}

	const level =
		session.store.permissions.isGm && levels.length > 0 ? (
			<LevelSelect
				label={t("map.level.current")}
				className={rail ? "w-full shrink-0 gap-0 px-1 text-label-medium" : "shrink-0"}
				levels={levels}
				value={session.store.getLevelId?.() ?? null}
				onChange={(id) => session.store.setLevelId?.(id ?? null)}
			/>
		) : null;
	const markup = resolved.modes.filter((id) => ["template", "drawing", "note"].includes(id)).map(toolAction);
	if (resolved.panels.includes("ping")) markup.push(panelAction("ping"));
	const edit = resolved.modes
		.filter((id) => ["tile", "fog", "wall", "light", "sound", "region"].includes(id))
		.map(toolAction);
	if (resolved.panels.includes("scene")) edit.push(panelAction("scene"));
	if (!rail) edit.push(...historyActions);
	const hasObjects = resolved.panels.includes("objects");
	const display = resolved.panels.filter((id) => id === "layers" || id === "view" || (!rail && id === "objects")).map(panelAction);
	const hasMore = markup.length + edit.length + display.length > 0 || (!rail && !!level);
	const current =
		mode === "align" ? { label: t("gm.module.mapWizard.align.title"), icon: Crosshair } : toolAction(mode);
	const secondary = mode !== "select" && mode !== "target" && mode !== "ruler" ? current : null;
	const moreLabel = t("map.toolbar.more");
	const moreOpen = openPanel === "more";
	const placeOpen = openPanel === "place";
	const objectsOpen = openPanel === "objects";
	const moreActive = openPanel && !moreOpen && !placeOpen && !(objectsOpen && rail)
		? panelAction(openPanel)
		: secondary;
	const clear = mode !== "target" && selection.length ? (
		<ToolDockButton
			icon={X}
			label={t("map.controls.clearSelection")}
			showLabel={!rail}
			className="min-h-11 min-w-11"
			onClick={() => engine.setSelection([])}
		/>
	) : null;
	const buttons = (
		<>
			<DockAction
				rail={rail}
				action={{ ...toolAction("select"), active: mode === "select" && !placeOpen }}
				caption={t("map.toolbar.select")}
				title={selectHint}
			/>
			{resolved.freeMove ? (
				<DockAction
					rail={rail}
					caption={t("map.freeMove.short")}
					title={t(freeMove ? "map.freeMove.activeHint" : "map.freeMove.inactiveHint")}
					description={t(freeMove ? "map.freeMove.activeHint" : "map.freeMove.inactiveHint")}
					action={{
						icon: Ghost,
						label: t("map.freeMove.label"),
						active: freeMove,
						onClick: () => {
							const next = !freeMove;
							if (mode !== "select") engine.setToolMode("select");
							setOpenPanel(null);
							session.selectSettings.setFreeMove?.(next);
							engine.canvas?.focus({ preventScroll: true });
						},
					}}
				/>
			) : null}
			{resolved.panels.includes("place") ? (
				<DockAction ref={placeRef} rail={rail} action={panelAction("place")} primary expanded={placeOpen}
					caption={rail ? undefined : t("map.toolbar.placeShort")} />
			) : session.host.kind === "session" && !session.store.permissions.isGm ? (
				<LocateMyToken session={session} rail={rail} onSelect={() => switchMode("select")} />
			) : null}
			{resolved.modes.includes("target") ? (
				<DockAction
					rail={rail}
					action={toolAction("target")}
					caption={t("map.target.short")}
					title={targetHint}
				/>
			) : null}
			{resolved.modes.includes("ruler") ? (
				<DockAction rail={rail} action={toolAction("ruler")} title={t("map.keys.rulerButtonHint", keyLabels)} />
			) : null}
			{rail && hasObjects ? (
				<DockAction ref={objectsRef} rail={rail} action={panelAction("objects")} expanded={objectsOpen}
					title={t("map.placeables.hint")} />
			) : null}
			{showBox ? (
				<DockAction
					rail={rail}
					title={mode === "target" ? t("map.target.boxHint") : t("map.controls.boxSelectHint")}
					action={{
						icon: BoxSelect,
						label: t("map.controls.boxSelect"),
						active: boxMode,
						onClick: () => {
							if (mode !== "select" && mode !== "target") engine.setToolMode("select");
							setOpenPanel(null);
							session.selectSettings.setBoxMode(!boxMode);
						},
					}}
				/>
			) : null}
			{hasMore ? (
				<DockAction
					ref={moreRef}
					rail={rail}
					expanded={moreOpen}
					caption={moreActive?.label ?? t("map.toolbar.moreShort")}
					description={t("map.toolbar.current", { name: current.label })}
					action={{
						icon: moreActive?.icon ?? Ellipsis,
						label: moreLabel,
						active: !!moreActive,
						onClick: () => setOpenPanel(moreOpen ? null : "more"),
					}}
				/>
			) : null}
			{rail && level}
			{rail || !hasMore ? clear : null}
			{rail
				? historyActions.map((action) => (
						<DockAction
							key={action.label}
							rail={rail}
							action={action}
							title={action.title}
						/>
					))
				: null}
			<ToolDockButton
				icon={rail ? ChevronLeft : ChevronDown}
				label={t("map.toolbar.collapse")}
				showLabel={false}
				className="min-h-11 min-w-11"
				onClick={() => setExpanded(false)}
			/>
		</>
	);

	const hasMode = (toolMode: MapToolbarMode) => resolved.modes.includes(toolMode);
	let panel: ReactNode = null;
	if (moreOpen && hasMore) {
		panel = (
			<ToolGroups
				markup={markup}
				edit={edit}
				display={display}
				level={
					!rail && (
						<>
							{level}
							{clear}
						</>
					)
				}
				hint={hint}
				onClose={closePanel}
			/>
		);
	} else if (objectsOpen && hasObjects) {
		const title = t("map.panels.objects");
		panel = (
			<PanelShell title={title} label={title} onClose={closePanel}>
				<PlaceableDirectory session={session} onLocate={(point, covered) => {
					setMarker(point);
					if (covered || !rail) {
						setOpenPanel(null);
						setPanelParent(null);
						engine.canvas?.focus({ preventScroll: true });
					}
				}} />
			</PanelShell>
		);
	} else if (openPanel === "layers") {
		panel = (
			<LayersPanel session={session} hiddenToggles={capabilities?.hiddenLayerToggles} onClose={closePanel} />
		);
	} else if (openPanel === "scene") {
		panel = <SceneConfigPanel session={session} saveConfig={capabilities?.saveConfig} onClose={closePanel} />;
	} else if (placeOpen && resolved.panels.includes("place")) {
		panel = <PlacePanel key={session.store.getSceneId()} session={session} onClose={closePanel} />;
	} else if (openPanel === "ping") {
		panel = <PingPanel session={session} onClose={closePanel} />;
	} else if (openPanel === "view") {
		panel = <ViewPanel session={session} onClose={closePanel} />;
	} else if (mode === "target" && hasMode("target")) {
		panel = <TargetPanel session={session} hint={targetHint} />;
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

	const dock = (
		<ToolDock
			label={t("map.toolbar.label")}
			orientation={rail ? "vertical" : "horizontal"}
			className={cn(
				"pointer-events-auto z-15 min-h-0 max-w-full self-start rounded-lg p-1",
				!rail && expanded && "w-full shrink-0",
				rail
					? "max-h-full w-22 gap-0.5 overflow-y-auto overscroll-contain [scrollbar-width:thin]"
					: "flex-wrap justify-center gap-0",
			)}
		>
			{expanded ? (
				buttons
			) : (
				<DockAction
					rail={rail}
					caption={current.label}
					title={t("map.toolbar.expand")}
					description={t("map.toolbar.current", { name: current.label })}
					action={{ icon: current.icon, label: t("map.toolbar.expand"), onClick: () => setExpanded(true) }}
				/>
			)}
		</ToolDock>
	);
	const panelNavigation =
		openPanel !== "more" && panelParent === "more"
			? { label: t("map.toolbar.backToMore"), onBack: backToMore }
			: null;
	const options = expanded && panel ? (
		<fieldset
			aria-label={t("map.tools.label")}
			ref={panelRef}
			tabIndex={-1}
			onKeyDown={(event) => {
				if (event.key === "Escape" && openPanel && !event.defaultPrevented) {
					event.stopPropagation();
					closePanel();
				}
			}}
			className={cn(
				"z-15 flex min-h-0 min-w-0 items-start outline-none",
				rail ? "absolute inset-y-0 left-0 w-[min(20rem,100%)]" : "max-h-[60%] w-full",
			)}
		>
			<PanelNavigationProvider value={panelNavigation}>
				{panel}
			</PanelNavigationProvider>
		</fieldset>
	) : null;

	const freeMoveBadge =
		resolved.freeMove && freeMove && !options ? (
			<div
				role="status"
				data-slot="map-free-move-status"
				className={cn(
					"bg-md-tertiary-container/92 border-md-tertiary/45 text-md-on-tertiary-container pointer-events-auto z-15 inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-label-small-emph shadow-overlay",
					rail ? "absolute top-0 left-0" : "self-center",
				)}
			>
				<Ghost className="size-3.5 shrink-0" aria-hidden="true" />
				<span className="truncate">{t("map.freeMove.statusOn")}</span>
				<button
					type="button"
					aria-label={t("map.freeMove.disable")}
					onClick={() => {
						session.selectSettings.setFreeMove?.(false);
						engine.canvas?.focus({ preventScroll: true });
					}}
					className="hover:bg-md-on-tertiary-container/15 focus-visible:ring-focus-ring inline-flex size-5 shrink-0 items-center justify-center rounded-full outline-none focus-visible:ring-2"
				>
					<X className="size-3.5" aria-hidden="true" />
				</button>
			</div>
		) : null;

	return (
		<div
			data-slot="map-toolbar"
			data-variant={variant}
			className={cn(
				"pointer-events-none size-full min-h-0 gap-2 p-2",
				rail ? "grid grid-cols-[auto_minmax(0,1fr)] grid-rows-[minmax(0,1fr)]" : "flex flex-col justify-end",
				className,
			)}
		>
			{marker && hasObjects ? <PlaceableMarker session={session} point={marker} /> : null}
			{rail ? (
				<>
					{dock}
					<div className="relative min-h-0 min-w-0">
						{freeMoveBadge}
						{options}
						{floating ? (
							<div className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center">
								{floating}
							</div>
						) : null}
					</div>
				</>
			) : (
				<>
					{options}
					{freeMoveBadge}
					{floating}
					{dock}
				</>
			)}
		</div>
	);
}
