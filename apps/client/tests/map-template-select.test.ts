import { afterEach, describe, expect, test } from "bun:test";
import {
	defaultMapConfig,
	dnd5r,
	type MapConfig,
	type SceneDocCollection,
} from "@cogm/shared";
import {
	Container,
	EventBoundary,
	FederatedPointerEvent,
	Point,
	Ticker,
} from "pixi.js";
import {
	MAP_LAYER_ORDER,
	type MapLayerId,
} from "../src/features/map/engine/layers";
import { MapEngine } from "../src/features/map/engine/map-engine";
import { qualityProfile } from "../src/features/map/engine/quality";
import { gridFromConfig } from "../src/features/map/engine/renderers/grid-lines";
import { pickTemplateShape } from "../src/features/map/measure/template-geometry";
import { TemplateSettings } from "../src/features/map/measure/template-settings";
import { TemplateTool } from "../src/features/map/measure/template-tool";
import { createScenePermissions } from "../src/features/map/store/scene-doc-store";
import {
	SelectTool,
	SelectToolSettings,
	type SelectToolStore,
} from "../src/features/map/tokens/select-tool";
import { TokenInteraction } from "../src/features/map/tokens/token-interaction";

let cleanup: (() => void) | undefined;
afterEach(() => {
	cleanup?.();
	cleanup = undefined;
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function createHarness() {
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
	const selectSettings = new SelectToolSettings();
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
				templates: {
					pick: (point) =>
						pickTemplateShape(
							context.store.getDocs("templates"),
							gridFromConfig(context.engine.config.grid),
							point,
						)?.id ?? null,
					select: (id) => templates.select(id),
				},
			}),
	});
	engine.setToolMode("select");
	cleanup = () => {
		engine.destroy();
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
});
