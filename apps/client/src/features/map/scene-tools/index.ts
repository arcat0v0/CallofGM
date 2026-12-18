import type { MapPoint } from "@cogm/shared";
import { DrawingLayerRenderer } from "../drawings/drawing-renderer";
import { PixiDrawingOverlay } from "../drawings/drawing-overlay";
import { DrawingTool } from "../drawings/drawing-tool";
import type { MapLayerRendererRegistration } from "../engine/layers";
import type { MapToolRegistration } from "../engine/tools";
import { FogLayerRenderer } from "../fog/fog-renderer";
import { PixiFogOverlay } from "../fog/fog-overlay";
import { FogTool } from "../fog/fog-tool";
import { NoteLayerRenderer } from "../notes/note-renderer";
import { NoteTool } from "../notes/note-tool";
import type { NoteViewer } from "../notes/note-visibility";
import type { SelectableElements } from "../selection/element-picker";
import { PingHub } from "../presence/presence-controller";
import { PresenceRenderer } from "../presence/presence-renderer";
import { TileLayerRenderer } from "../tiles/tile-renderer";
import { PixiTileOverlay } from "../tiles/tile-overlay";
import type { TileBox } from "../tiles/tile-geometry";
import { TileTool } from "../tiles/tile-tool";
import { resolvedToHex } from "./color-utils";
import { LocalOverrides } from "./overrides";
import { createSceneToolSettings, type SceneToolSettings } from "./settings";

export interface SceneToolsDeps {
	/** 团设置「共享光标」；模组编辑器没有团设置时恒为 false */
	shareCursors: () => boolean;
	/** 本席位在临时通道里的 holderKey（给自己的 ping 上色）；未知为 null */
	ownHolderKey: () => string | null;
	/** 笔记的查看者（GM / 已获授情报），变化时通知渲染器重新过滤 */
	noteViewer: {
		get(): NoteViewer;
		subscribe(listener: () => void): () => void;
	};
	elements?: SelectableElements;
}

export interface SceneToolsFeature {
	renderers: MapLayerRendererRegistration[];
	tools: MapToolRegistration[];
	/** React 面板与引擎内工具共享的设置 */
	settings: SceneToolSettings;
	dispose(): void;
}

function sameBox(a: TileBox, b: TileBox): boolean {
	return (
		Math.abs(a.x - b.x) < 0.5 &&
		Math.abs(a.y - b.y) < 0.5 &&
		Math.abs(a.width - b.width) < 0.5 &&
		Math.abs(a.height - b.height) < 0.5 &&
		Math.abs(a.rotation - b.rotation) < 0.05
	);
}

function samePoint(a: MapPoint, b: MapPoint): boolean {
	return Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5;
}

/**
 * 绘图 / 贴图 / 笔记 / 迷雾 / ping 与光标的引擎注册项。每次创建引擎调用一次，引擎销毁后 `dispose`。
 * 任务 10 的工具栏只需要读 `settings` 与引擎的 `setToolMode`；各面板（`scene-tool-panel.tsx`）自成一体。
 */
export function createSceneToolsFeature(deps: SceneToolsDeps): SceneToolsFeature {
	const settings = createSceneToolSettings();
	const tileOverrides = new LocalOverrides<TileBox>(sameBox);
	const noteOverrides = new LocalOverrides<MapPoint>(samePoint);
	const hub = new PingHub();

	return {
		settings,
		renderers: [
			{
				id: "scene-tools:drawings",
				layer: "drawings",
				create: () => new DrawingLayerRenderer(settings.drawing),
			},
			{
				id: "scene-tools:tiles",
				layer: "tilesBelow",
				create: () =>
					new TileLayerRenderer({ settings: settings.tile, overrides: tileOverrides }),
			},
			{
				id: "scene-tools:fog",
				layer: "fog",
				create: () => new FogLayerRenderer(),
			},
			{
				id: "scene-tools:notes",
				layer: "notes",
				create: () =>
					new NoteLayerRenderer({
						settings: settings.note,
						overrides: noteOverrides,
						viewer: deps.noteViewer,
					}),
			},
			{
				id: "scene-tools:presence",
				layer: "controls",
				create: () =>
					new PresenceRenderer({
						settings: settings.ping,
						hub,
						ownHolderKey: deps.ownHolderKey,
						shareCursors: deps.shareCursors,
					}),
			},
		],
		tools: [
			{
				mode: "drawing",
				create: ({ engine, store }) =>
					new DrawingTool({
						engine,
						store,
						settings: settings.drawing,
						overlay: new PixiDrawingOverlay(engine),
						defaultColors: () => ({
							stroke: resolvedToHex(engine.colors.resolveVar("--color-md-on-surface")),
							fill: resolvedToHex(engine.colors.resolveVar("--color-md-primary")),
						}),
						elements: deps.elements,
					}),
			},
			{
				mode: "tile",
				create: ({ engine, store }) =>
					new TileTool({
						engine,
						store,
						settings: settings.tile,
						overrides: tileOverrides,
						overlay: new PixiTileOverlay(engine),
						elements: deps.elements,
					}),
			},
			{
				mode: "note",
				create: ({ engine, store }) =>
					new NoteTool({
						engine,
						store,
						settings: settings.note,
						overrides: noteOverrides,
						elements: deps.elements,
					}),
			},
			{
				mode: "fog",
				create: ({ engine, store }) =>
					new FogTool({
						engine,
						store,
						settings: settings.fog,
						overlay: new PixiFogOverlay(engine, store, settings.fog),
						elements: deps.elements,
					}),
			},
		],
		dispose: () => {
			tileOverrides.dispose();
			noteOverrides.dispose();
		},
	};
}
