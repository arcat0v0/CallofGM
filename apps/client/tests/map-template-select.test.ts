import { afterEach, describe, expect, test } from "bun:test";
import {
	defaultMapConfig,
	dnd5r,
	type MapConfig,
	type MapPoint,
	type SceneDocCollection,
} from "@cogm/shared";
import {
	Container,
	EventBoundary,
	FederatedPointerEvent,
	Point,
	Ticker,
} from "pixi.js";
import { DrawingTool } from "../src/features/map/drawings/drawing-tool";
import { mapEditing } from "../src/features/map/edit/edit-state";
import { createEditingTools } from "../src/features/map/edit/edit-tool";
import {
	MAP_LAYER_ORDER,
	type MapLayerId,
} from "../src/features/map/engine/layers";
import { MapEngine } from "../src/features/map/engine/map-engine";
import { qualityProfile } from "../src/features/map/engine/quality";
import { gridFromConfig } from "../src/features/map/engine/renderers/grid-lines";
import { FogTool } from "../src/features/map/fog/fog-tool";
import { TemplateSettings } from "../src/features/map/measure/template-settings";
import { TemplateTool } from "../src/features/map/measure/template-tool";
import { NoteTool } from "../src/features/map/notes/note-tool";
import {
	RegionTool,
	regionSettings,
} from "../src/features/map/regions/region-tool";
import { LocalOverrides } from "../src/features/map/scene-tools/overrides";
import {
	DrawingSettings,
	FogSettings,
	NoteSettings,
	TileSettings,
} from "../src/features/map/scene-tools/settings";
import {
	pickSelectableElement,
	type SelectableElement,
} from "../src/features/map/selection/element-picker";
import { createScenePermissions } from "../src/features/map/store/scene-doc-store";
import type { TileBox } from "../src/features/map/tiles/tile-geometry";
import { TileTool } from "../src/features/map/tiles/tile-tool";
import {
	SelectTool,
	SelectToolSettings,
	type SelectToolStore,
} from "../src/features/map/tokens/select-tool";
import { TokenInteraction } from "../src/features/map/tokens/token-interaction";
import { visibleTokens } from "../src/features/map/tokens/visible-tokens";

let cleanup: (() => void) | undefined;
afterEach(() => {
	cleanup?.();
	cleanup = undefined;
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function createHarness(
	initialDocs: Partial<
		Record<SceneDocCollection, Array<Record<string, unknown> & { id: string }>>
	> = {},
	options: { fogEnabled?: boolean } = {},
) {
	const canvas = document.createElement("canvas");
	canvas.tabIndex = 0;
	document.body.appendChild(canvas);
	const ticker = new Ticker();
	const stage = new Container();
	const app = {
		screen: { width: 800, height: 600 },
		canvas,
		stage,
		ticker,
		renderer: {
			events: {
				domElement: canvas,
				mapPositionToPoint: (point: Point, x: number, y: number) =>
					point.set(x, y),
			},
			scheduler: {},
		},
		destroy: () => ticker.destroy(),
	};
	const config: MapConfig = defaultMapConfig({
		canvas: { width: 1200, height: 800 },
		padding: 0,
		fog: { enabled: options.fogEnabled ?? false },
	});
	const docs: Record<
		string,
		Array<Record<string, unknown> & { id: string }>
	> = {
		templates: [
			{
				id: "t1",
				sort: 1,
				hidden: false,
				createdBy: "gm",
				shape: "circle",
				x: 300,
				y: 300,
				distance: 15,
				angle: 90,
				direction: 0,
				width: 1,
				color: "#f0c11c",
				originTokenId: null,
			},
		],
		tokens: [],
		walls: [],
		fogReveals: [],
		...initialDocs,
	};
	for (const collection of [
		"templates",
		"tokens",
		"tiles",
		"drawings",
		"notes",
		"walls",
		"lights",
		"ambientSounds",
		"regions",
		"fogReveals",
	]) {
		docs[collection] ??= [];
	}
	const created: Array<{ collection: SceneDocCollection; docs: unknown[] }> =
		[];
	const removed: Array<{ collection: SceneDocCollection; ids: string[] }> = [];
	const listeners = new Set<(change: unknown) => void>();
	const store = {
		permissions: createScenePermissions(
			{ isGm: true, userId: "gm", seatRole: null, characterId: null },
			{ allowPlayerDrawings: true },
		),
		temp: null,
		subscribe: (listener: (change: unknown) => void) => {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		getDocs: (collection: SceneDocCollection) => docs[collection] ?? [],
		getDoc: (collection: SceneDocCollection, id: string) =>
			(docs[collection] ?? []).find((doc) => doc.id === id),
		create: async (collection: SceneDocCollection, items: unknown[]) => {
			created.push({ collection, docs: items });
			return items.map((_, index) => `${collection}-${index + 1}`);
		},
		update: async () => undefined,
		remove: async (collection: SceneDocCollection, ids: readonly string[]) => {
			removed.push({ collection, ids: [...ids] });
		},
	};
	const storeRef = store;
	const engine: MapEngine = Reflect.construct(MapEngine, [
		document.body,
		app,
		{ store },
		qualityProfile("low"),
		1,
		config,
	]);
	const viewport = engine["viewport"];
	const sceneRoot = engine["sceneRoot"];
	stage.addChild(viewport);
	viewport.addChild(sceneRoot);
	for (const id of MAP_LAYER_ORDER) {
		const layer = new Container({ label: `layer:${id}` });
		engine["layerMap"].set(id as MapLayerId, layer);
		sceneRoot.addChild(layer);
	}
	viewport
		.drag({ mouseButtons: "all", wheel: false })
		.pinch()
		.wheel({ trackpadPinch: true });
	engine["bindInput"]();
	const templates = new TemplateSettings();
	const drawing = new DrawingSettings();
	const tile = new TileSettings();
	const note = new NoteSettings();
	const fog = new FogSettings();
	const tileOverrides = new LocalOverrides<TileBox>(
		(a, b) =>
			a.x === b.x &&
			a.y === b.y &&
			a.width === b.width &&
			a.height === b.height &&
			a.rotation === b.rotation,
	);
	const noteOverrides = new LocalOverrides<MapPoint>(
		(a, b) => a.x === b.x && a.y === b.y,
	);
	const selectSettings = new SelectToolSettings();
	const elements = {
		pick: (point: MapPoint) => {
			const store = storeRef as unknown as Parameters<
				typeof pickSelectableElement
			>[0]["store"];
			return pickSelectableElement({
				store,
				grid: gridFromConfig(engine.config.grid),
				scale: engine.getView().scale,
				hiddenLayers: engine.getHiddenLayers(),
				tokens: visibleTokens(
					engine,
					store as unknown as Parameters<typeof visibleTokens>[1],
				),
				point,
				includeControls: engine.toolMode === "select",
				fogEnabled: engine.config.fog.enabled,
			});
		},
		clear: () => {
			if (templates.getSnapshot().pending !== null) {
				templates.setPending(null);
			}
			if (templates.getSnapshot().selectedId !== null) {
				templates.select(null);
			}
			if (drawing.selectedId !== null) {
				drawing.update({ selectedId: null });
			}
			if (tile.selectedId !== null) {
				tile.update({ selectedId: null });
			}
			if (note.selectedId !== null) {
				note.update({ selectedId: null });
			}
			if (fog.selectedId !== null) {
				fog.update({ selectedId: null });
			}
			const edit = mapEditing(engine).get();
			if (
				edit.selected.size > 0 ||
				edit.sourceId !== null ||
				edit.start !== null ||
				edit.pointer !== null
			) {
				mapEditing(engine).set({
					selected: new Set(),
					sourceId: null,
					start: null,
					pointer: null,
				});
			}
			const reg = regionSettings(engine).get();
			if (reg.selected !== null || reg.points.length > 0) {
				regionSettings(engine).set({ selected: null, points: [] });
			}
		},
		select: (element: SelectableElement) => {
			elements.clear();
			switch (element.collection) {
				case "templates":
					templates.select(element.id);
					break;
				case "drawings":
					drawing.update({ shape: "select", selectedId: element.id });
					break;
				case "tiles":
					tile.update({ selectedId: element.id });
					break;
				case "notes":
					note.update({ selectedId: element.id });
					break;
				case "walls":
					mapEditing(engine).set({
						wallAction: "select",
						selected: new Set([element.id]),
						sourceId: null,
						start: null,
						pointer: null,
						wallDragFrom: null,
					});
					break;
				case "lights":
				case "ambientSounds":
					mapEditing(engine).set({
						sourceId: element.id,
						selected: new Set(),
						start: null,
						pointer: null,
						wallDragFrom: null,
					});
					break;
				case "regions":
					regionSettings(engine).set({
						mode: "select",
						selected: element.id,
						points: [],
					});
					break;
				case "fogReveals":
					fog.update({ selectedId: element.id });
					break;
				case "tokens":
					break;
			}
		},
	};
	for (const tool of createEditingTools(elements)) {
		engine.registerTool(tool);
	}
	engine.registerTool({
		mode: "region",
		create: (context) => new RegionTool(context, elements),
	});
	engine.registerTool({
		mode: "template",
		create: (context) =>
			new TemplateTool({
				engine: context.engine,
				store: context.store,
				settings: templates,
				getPolicy: () => dnd5r.dnd5rMeasurementPolicy,
				preview: { show() {}, destroy() {} },
				fallbackColor: () => "#f0c11c",
				onError: (error) => {
					throw error;
				},
				wheelHost: null,
				elements,
			}),
	});
	engine.registerTool({
		mode: "drawing",
		create: (context) =>
			new DrawingTool({
				engine: context.engine,
				store: context.store,
				settings: drawing,
				overlay: { show() {} },
				defaultColors: () => ({ stroke: "#ffffff", fill: "#000000" }),
				elements,
			}),
	});
	engine.registerTool({
		mode: "tile",
		create: (context) =>
			new TileTool({
				engine: context.engine,
				store: context.store,
				settings: tile,
				overrides: tileOverrides,
				overlay: { show() {} },
				elements,
			}),
	});
	engine.registerTool({
		mode: "note",
		create: (context) =>
			new NoteTool({
				engine: context.engine,
				store: context.store,
				settings: note,
				overrides: noteOverrides,
				elements,
			}),
	});
	engine.registerTool({
		mode: "fog",
		create: (context) =>
			new FogTool({
				engine: context.engine,
				store: context.store,
				settings: fog,
				overlay: { show() {} },
				elements,
			}),
	});
	engine.registerTool({
		mode: "select",
		create: (context) =>
			new SelectTool({
				engine: context.engine,
				store: context.store as unknown as SelectToolStore,
				interaction: new TokenInteraction(),
				settings: selectSettings,
				overlay: { show() {} },
				elements,
			}),
	});
	engine.setToolMode("select");
	cleanup = () => {
		engine.destroy();
		tileOverrides.dispose();
		noteOverrides.dispose();
		canvas.remove();
		stage.destroy();
	};
	const boundary = new EventBoundary(viewport);
	function pointer(
		type: "pointerdown" | "pointermove" | "pointerup",
		x: number,
		y: number,
	) {
		const event = Object.assign(new FederatedPointerEvent(boundary), {
			target: viewport,
			global: new Point(x, y),
			button: 0,
			buttons: type === "pointerup" ? 0 : 1,
			pointerId: 1,
			pointerType: "mouse",
			isPrimary: true,
		});
		viewport.emit(type, event);
		if (type === "pointermove") viewport.emit("globalpointermove", event);
	}
	return {
		engine,
		canvas,
		docs,
		created,
		removed,
		templates,
		drawing,
		tile,
		note,
		fog,
		click(x: number, y: number) {
			pointer("pointerdown", x, y);
			pointer("pointerup", x, y);
		},
	};
}

describe("template selection through the real map engine", () => {
	test("select mode click on a template switches to template mode and selects it", () => {
		const h = createHarness();
		h.click(360, 300);
		expect(h.templates.getSnapshot().selectedId).toBe("t1");
		expect(h.engine.toolMode).toBe("template");
		expect(h.created).toEqual([]);
		expect(h.docs.templates).toHaveLength(1);
		expect(h.engine.getSelection()).toEqual([]);
	});

	test("deleting the template selected from select mode removes it", async () => {
		const h = createHarness();
		h.click(360, 300);
		h.canvas.dispatchEvent(
			new KeyboardEvent("keydown", {
				key: "Delete",
				bubbles: true,
				cancelable: true,
			}),
		);
		await settle();
		expect(h.removed).toEqual([{ collection: "templates", ids: ["t1"] }]);
		expect(h.templates.getSnapshot().selectedId).toBeNull();
	});

	test("clicking a template body in template mode selects it without placing another", async () => {
		const h = createHarness();
		h.engine.setToolMode("template");
		h.click(360, 300);
		await settle();
		expect(h.templates.getSnapshot().selectedId).toBe("t1");
		expect(h.created).toEqual([]);
		expect(h.docs.templates).toHaveLength(1);
	});

	test("select mode click still selects tokens while element picking is enabled", () => {
		const h = createHarness({
			templates: [],
			tokens: [
				{
					id: "tk1",
					sort: 1,
					hidden: false,
					createdBy: null,
					levelId: null,
					x: 800,
					y: 500,
					width: 1,
					height: 1,
					rotation: 0,
					elevation: 0,
					characterId: null,
					ownerUserIds: [],
					locked: false,
				},
			],
		});
		h.click(850, 550);
		expect(h.engine.getSelection()).toEqual(["tk1"]);
		expect(h.engine.toolMode).toBe("select");
	});

	test("template mode click on a token selects the token without placing a template", () => {
		const h = createHarness({
			templates: [],
			tokens: [
				{
					id: "tk1",
					sort: 1,
					hidden: false,
					createdBy: null,
					levelId: null,
					x: 800,
					y: 500,
					width: 1,
					height: 1,
					rotation: 0,
					elevation: 0,
					characterId: null,
					ownerUserIds: [],
					locked: false,
				},
			],
		});
		h.engine.setToolMode("template");
		h.click(850, 550);
		expect(h.engine.getSelection()).toEqual(["tk1"]);
		expect(h.engine.toolMode).toBe("select");
		expect(h.created).toEqual([]);
	});

	test("template mode click on blank map still places a template", async () => {
		const h = createHarness({ templates: [] });
		h.engine.setToolMode("template");
		h.click(100, 100);
		await settle();
		expect(h.created).toHaveLength(1);
		expect(h.created[0]?.collection).toBe("templates");
	});

	test("tile mode click on a token selects the token", () => {
		const h = createHarness({
			templates: [],
			tokens: [
				{
					id: "tk1",
					sort: 1,
					hidden: false,
					createdBy: null,
					levelId: null,
					x: 800,
					y: 500,
					width: 1,
					height: 1,
					rotation: 0,
					elevation: 0,
					characterId: null,
					ownerUserIds: [],
					locked: false,
				},
			],
		});
		h.engine.setToolMode("tile");
		h.click(850, 550);
		expect(h.engine.getSelection()).toEqual(["tk1"]);
		expect(h.engine.toolMode).toBe("select");
	});

	test("drawing mode tap on a token selects the token without drawing", () => {
		const h = createHarness({
			templates: [],
			tokens: [
				{
					id: "tk1",
					sort: 1,
					hidden: false,
					createdBy: null,
					levelId: null,
					x: 800,
					y: 500,
					width: 1,
					height: 1,
					rotation: 0,
					elevation: 0,
					characterId: null,
					ownerUserIds: [],
					locked: false,
				},
			],
		});
		h.engine.setToolMode("drawing");
		h.click(850, 550);
		expect(h.engine.getSelection()).toEqual(["tk1"]);
		expect(h.engine.toolMode).toBe("select");
		expect(h.created).toEqual([]);
	});

	test("note mode tap on a token selects the token without creating a note", () => {
		const h = createHarness({
			templates: [],
			tokens: [
				{
					id: "tk1",
					sort: 1,
					hidden: false,
					createdBy: null,
					levelId: null,
					x: 800,
					y: 500,
					width: 1,
					height: 1,
					rotation: 0,
					elevation: 0,
					characterId: null,
					ownerUserIds: [],
					locked: false,
				},
			],
		});
		h.engine.setToolMode("note");
		h.click(850, 550);
		expect(h.engine.getSelection()).toEqual(["tk1"]);
		expect(h.engine.toolMode).toBe("select");
		expect(h.created).toEqual([]);
	});

	test("select mode click on a drawing selects it in drawing select mode", async () => {
		const h = createHarness({
			templates: [],
			drawings: [
				{
					id: "d1",
					sort: 1,
					hidden: false,
					createdBy: "gm",
					type: "rect",
					points: [100, 100, 200, 160],
					stroke: { color: "#ffffff", width: 4, alpha: 1 },
					fill: null,
					fontSize: 48,
				},
			],
		});
		h.click(100, 130);
		expect(h.drawing.shape).toBe("select");
		expect(h.drawing.selectedId).toBe("d1");
		expect(h.engine.toolMode).toBe("drawing");
		h.canvas.dispatchEvent(
			new KeyboardEvent("keydown", {
				key: "Delete",
				bubbles: true,
				cancelable: true,
			}),
		);
		await settle();
		expect(h.removed).toEqual([{ collection: "drawings", ids: ["d1"] }]);
	});

	test("select mode click on a tile selects it in tile mode", async () => {
		const h = createHarness({
			templates: [],
			tiles: [
				{
					id: "tile1",
					sort: 1,
					hidden: false,
					createdBy: "gm",
					x: 500,
					y: 400,
					width: 100,
					height: 80,
					rotation: 0,
					img: "asset",
					z: 0,
					layer: "below",
					roof: false,
					occlusionAlpha: 0.2,
					alpha: 1,
				},
			],
		});
		h.click(550, 440);
		expect(h.tile.selectedId).toBe("tile1");
		expect(h.engine.toolMode).toBe("tile");
		h.canvas.dispatchEvent(
			new KeyboardEvent("keydown", {
				key: "Delete",
				bubbles: true,
				cancelable: true,
			}),
		);
		await settle();
		expect(h.removed).toEqual([{ collection: "tiles", ids: ["tile1"] }]);
	});

	test("select mode click on a wall selects it in wall mode and Delete removes it", async () => {
		const h = createHarness({
			templates: [],
			walls: [
				{
					id: "w1",
					sort: 1,
					hidden: false,
					createdBy: "gm",
					c: [100, 100, 200, 100],
					move: "normal",
					sight: "normal",
					light: "normal",
					sound: "normal",
					direction: "both",
					door: "none",
					ds: "closed",
					threshold: 0,
				},
			],
		});
		h.click(150, 100);
		expect(h.engine.toolMode).toBe("wall");
		expect(mapEditing(h.engine).get().wallAction).toBe("select");
		expect([...mapEditing(h.engine).get().selected]).toEqual(["w1"]);
		h.canvas.dispatchEvent(
			new KeyboardEvent("keydown", {
				key: "Delete",
				bubbles: true,
				cancelable: true,
			}),
		);
		await settle();
		expect(h.removed).toEqual([{ collection: "walls", ids: ["w1"] }]);
	});

	test("select mode click on a light selects it in light mode and Delete removes it", async () => {
		const h = createHarness({
			templates: [],
			lights: [
				{
					id: "l1",
					sort: 1,
					hidden: false,
					createdBy: "gm",
					x: 500,
					y: 300,
					bright: 20,
					dim: 40,
					luminosity: 0.5,
				},
			],
		});
		h.click(500, 300);
		expect(h.engine.toolMode).toBe("light");
		expect(mapEditing(h.engine).get().sourceId).toBe("l1");
		h.canvas.dispatchEvent(
			new KeyboardEvent("keydown", {
				key: "Delete",
				bubbles: true,
				cancelable: true,
			}),
		);
		await settle();
		expect(h.removed).toEqual([{ collection: "lights", ids: ["l1"] }]);
	});

	test("select mode click on an ambient sound selects it in sound mode", async () => {
		const h = createHarness({
			templates: [],
			ambientSounds: [
				{
					id: "s1",
					sort: 1,
					hidden: false,
					createdBy: "gm",
					x: 600,
					y: 300,
					radius: 10,
					assetId: "audio",
				},
			],
		});
		h.click(600, 300);
		expect(h.engine.toolMode).toBe("sound");
		expect(mapEditing(h.engine).get().sourceId).toBe("s1");
	});

	test("select mode click on a region selects it in region mode and Delete removes it", async () => {
		const h = createHarness({
			templates: [],
			regions: [
				{
					id: "r1",
					sort: 1,
					hidden: false,
					createdBy: "gm",
					shapes: [{ type: "rect", x: 1000, y: 500, width: 200, height: 200 }],
					behaviors: [],
					elevation: { min: null, max: null },
				},
			],
		});
		h.click(1100, 600);
		expect(h.engine.toolMode).toBe("region");
		expect(regionSettings(h.engine).get().selected).toBe("r1");
		h.canvas.dispatchEvent(
			new KeyboardEvent("keydown", {
				key: "Delete",
				bubbles: true,
				cancelable: true,
			}),
		);
		await settle();
		expect(h.removed).toEqual([{ collection: "regions", ids: ["r1"] }]);
	});

	test("select mode click on a note selects it in note mode", async () => {
		const h = createHarness({
			templates: [],
			notes: [
				{
					id: "n1",
					sort: 1,
					hidden: false,
					createdBy: "gm",
					x: 700,
					y: 300,
					icon: "pin",
					label: "秘密",
					text: "内容",
					handoutId: null,
				},
			],
		});
		h.click(700, 300);
		expect(h.note.selectedId).toBe("n1");
		expect(h.engine.toolMode).toBe("note");
		h.canvas.dispatchEvent(
			new KeyboardEvent("keydown", {
				key: "Delete",
				bubbles: true,
				cancelable: true,
			}),
		);
		await settle();
		expect(h.removed).toEqual([{ collection: "notes", ids: ["n1"] }]);
	});

	test("select mode click on a fog operation switches to fog mode and Delete removes it", async () => {
		const h = createHarness(
			{
				templates: [],
				fogReveals: [
					{
						id: "f1",
						sort: 1,
						hidden: false,
						createdBy: "gm",
						levelId: null,
						mode: "reveal",
						polygon: [200, 200, 600, 200, 600, 600, 200, 600],
					},
				],
			},
			{ fogEnabled: true },
		);
		h.click(300, 300);
		expect(h.engine.toolMode).toBe("fog");
		expect(h.fog.selectedId).toBe("f1");
		expect(h.removed).toEqual([]);
		h.canvas.dispatchEvent(
			new KeyboardEvent("keydown", {
				key: "Delete",
				bubbles: true,
				cancelable: true,
			}),
		);
		await settle();
		expect(h.removed).toEqual([{ collection: "fogReveals", ids: ["f1"] }]);
		expect(h.fog.selectedId).toBeNull();
	});

	test("fog operation is ignored when fog is disabled", () => {
		const fogReveal = {
			id: "f1",
			sort: 1,
			hidden: false,
			createdBy: "gm",
			levelId: null,
			mode: "reveal",
			polygon: [200, 200, 600, 200, 600, 600, 200, 600],
		};
		const disabled = createHarness(
			{ templates: [], fogReveals: [fogReveal] },
			{ fogEnabled: false },
		);
		disabled.click(300, 300);
		expect(disabled.engine.toolMode).toBe("select");
		expect(disabled.fog.selectedId).toBeNull();
	});

	test("hidden fog layer is not pickable in select mode", () => {
		const h = createHarness(
			{
				templates: [],
				fogReveals: [
					{
						id: "f1",
						sort: 1,
						hidden: false,
						createdBy: "gm",
						levelId: null,
						mode: "reveal",
						polygon: [200, 200, 600, 200, 600, 600, 200, 600],
					},
				],
			},
			{ fogEnabled: true },
		);
		h.engine.setLayerVisible("fog", false);
		h.click(300, 300);
		expect(h.engine.toolMode).toBe("select");
		expect(h.fog.selectedId).toBeNull();
	});

	test("fog rect tool click without drag selects existing operation instead of creating", async () => {
		const h = createHarness(
			{
				templates: [],
				fogReveals: [
					{
						id: "f1",
						sort: 1,
						hidden: false,
						createdBy: "gm",
						levelId: null,
						mode: "reveal",
						polygon: [200, 200, 600, 200, 600, 600, 200, 600],
					},
				],
			},
			{ fogEnabled: true },
		);
		h.engine.setToolMode("fog");
		h.fog.update({ shape: "rect" });
		h.click(300, 300);
		await settle();
		expect(h.fog.selectedId).toBe("f1");
		expect(h.created).toEqual([]);
	});

	test("fog panel removal deletes the selected operation and clears selection", async () => {
		const h = createHarness(
			{
				templates: [],
				fogReveals: [
					{
						id: "f1",
						sort: 1,
						hidden: false,
						createdBy: "gm",
						levelId: null,
						mode: "reveal",
						polygon: [200, 200, 600, 200, 600, 600, 200, 600],
					},
				],
			},
			{ fogEnabled: true },
		);
		h.engine.setToolMode("fog");
		h.fog.update({ shape: "rect" });
		h.click(300, 300);
		await settle();
		h.fog.removeSelected();
		await settle();
		expect(h.removed).toEqual([{ collection: "fogReveals", ids: ["f1"] }]);
		expect(h.fog.selectedId).toBeNull();
	});
});
