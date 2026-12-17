import { afterEach, describe, expect, test } from "bun:test";
import {
	AmbientSoundData,
	defaultMapConfig,
	LightData,
	type SceneDocCollection,
	WallData,
} from "@cogm/shared";
import { Container, EventBoundary, FederatedPointerEvent, Point, Ticker } from "pixi.js";
import { DrawingTool } from "../src/features/map/drawings/drawing-tool";
import { mapEditing } from "../src/features/map/edit/edit-state";
import { editingTools } from "../src/features/map/edit/edit-tool";
import { MAP_LAYER_ORDER, type MapLayerId } from "../src/features/map/engine/layers";
import { MapEngine } from "../src/features/map/engine/map-engine";
import { qualityProfile } from "../src/features/map/engine/quality";
import { regionSettings, RegionTool } from "../src/features/map/regions/region-tool";
import { createSceneToolSettings } from "../src/features/map/scene-tools/settings";
import { createScenePermissions } from "../src/features/map/store/scene-doc-store";

let cleanup: (() => void) | undefined;
afterEach(() => {
	cleanup?.();
	cleanup = undefined;
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** 真实 MapEngine + pixi-viewport 输入链，验证右键拖动平移、短拖防误触、右键点按与 contextmenu 顺序。 */
function createEngineHarness() {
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
				mapPositionToPoint: (point: Point, x: number, y: number) => point.set(x, y),
			},
			scheduler: {},
		},
		destroy: () => ticker.destroy(),
	};
	const config = defaultMapConfig({ padding: 0 });
	const docs: Record<string, Array<Record<string, unknown> & { id: string }>> = {
		walls: [],
		lights: [{ id: "l1", sort: 0, hidden: false, createdBy: "gm", ...LightData.parse({ x: 300, y: 300 }) }],
		ambientSounds: [{ id: "s1", sort: 0, hidden: false, createdBy: "gm", ...AmbientSoundData.parse({ x: 300, y: 300, assetId: "a1", radius: 5 }) }],
		regions: [],
		drawings: [{ id: "d1", sort: 0, hidden: false, createdBy: "gm", type: "freehand", points: [10, 10, 80, 10], stroke: { color: "#fff", width: 4, alpha: 1 }, fill: null, fontSize: 48 }],
	};
	const created: Array<{ collection: SceneDocCollection; docs: unknown[] }> = [];
	const updated: Array<{ collection: SceneDocCollection; docs: unknown[] }> = [];
	const removed: Array<{ collection: SceneDocCollection; ids: string[] }> = [];
	const store = {
		permissions: createScenePermissions(
			{ isGm: true, userId: "gm", seatRole: null, characterId: null },
			{ allowPlayerDrawings: true },
		),
		getDocs: (collection: SceneDocCollection) => (docs[collection] ?? []) as never,
		getDoc: (collection: SceneDocCollection, id: string) =>
			(docs[collection] ?? []).find((doc) => doc.id === id) as never,
		subscribe: () => () => undefined,
		create: async (collection: SceneDocCollection, items: unknown[]) => {
			created.push({ collection, docs: items });
			const list = (docs[collection] ??= []);
			return items.map((item, idx) => {
				const id = `${collection}-${list.length + idx + 1}`;
				if (collection === "walls") {
					list.push({ id, sort: 0, hidden: false, createdBy: "gm", ...WallData.parse(item) });
				} else {
					list.push({ id, sort: 0, hidden: false, createdBy: "gm", ...(item as Record<string, unknown>) });
				}
				return id;
			});
		},
		update: async (collection: SceneDocCollection, items: unknown[]) => {
			updated.push({ collection, docs: items });
		},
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
	viewport.drag({ mouseButtons: "all", wheel: false }).pinch().wheel({ trackpadPinch: true });
	engine["bindInput"]();

	const sceneSettings = createSceneToolSettings();
	for (const reg of editingTools) {
		engine.registerTool(reg);
	}
	engine.registerTool({
		mode: "region",
		create: (ctx) => new RegionTool(ctx),
	});
	let clock = 0;
	engine.registerTool({
		mode: "drawing",
		create: (ctx) =>
			new DrawingTool({
				engine: ctx.engine,
				store: ctx.store,
				settings: sceneSettings.drawing,
				overlay: { show() {} },
				defaultColors: () => ({ stroke: "#eeeeee", fill: "#3366ff" }),
				now: () => (clock += 1000),
			}),
	});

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
		extra: Partial<FederatedPointerEvent> = {},
	) {
		const e = Object.assign(new FederatedPointerEvent(boundary), {
			target: viewport,
			global: new Point(x, y),
			button: 0,
			buttons: type === "pointerup" ? 0 : 1,
			pointerId: 1,
			pointerType: "mouse",
			isPrimary: true,
			...extra,
		});
		viewport.emit(type, e);
		if (type === "pointermove") viewport.emit("globalpointermove", e);
	}

	function leftClick(x: number, y: number, extra: Partial<FederatedPointerEvent> = {}) {
		pointer("pointerdown", x, y, { button: 0, buttons: 1, ...extra });
		pointer("pointerup", x, y, { button: 0, buttons: 0, ...extra });
	}

	/** 模拟跨平台右键拖动：支持在 pointerdown 后（Linux/macOS）或 pointerup 后（Windows）派发 contextmenu */
	function rightDrag(
		from: [number, number],
		to: [number, number],
		contextOrder: "on-down" | "on-up",
	) {
		pointer("pointerdown", from[0], from[1], { button: 2, buttons: 2 });
		let menuNotPrevented = true;
		if (contextOrder === "on-down") {
			menuNotPrevented = canvas.dispatchEvent(new Event("contextmenu", { cancelable: true }));
		}
		pointer("pointermove", to[0], to[1], { button: 2, buttons: 2 });
		pointer("pointerup", to[0], to[1], { button: 2, buttons: 0 });
		if (contextOrder === "on-up") {
			menuNotPrevented = canvas.dispatchEvent(new Event("contextmenu", { cancelable: true }));
		}
		return menuNotPrevented;
	}

	function rightTap(x: number, y: number, contextOrder: "on-down" | "on-up" = "on-up") {
		return rightDrag([x, y], [x, y], contextOrder);
	}

	return {
		engine,
		viewport,
		canvas,
		sceneSettings,
		created,
		updated,
		removed,
		pointer,
		leftClick,
		rightDrag,
		rightTap,
	};
}

describe("GM 编辑工具统一右键手势（真实引擎输入）", () => {
	test("墙体模式：右键拖动平移不结束墙链且抑制菜单，右键点按结束墙链，Esc/数字键/触屏长按保持不变", async () => {
		const h = createEngineHarness();
		h.engine.setToolMode("wall");
		const state = mapEditing(h.engine);

		// 建起一条墙链
		h.leftClick(100, 100);
		await settle();
		h.leftClick(200, 100);
		await settle();
		expect(h.created).toHaveLength(1);
		expect(state.get().start).toEqual({ x: 200, y: 100 });

		// Linux/macOS 时序（down 触发 contextmenu）与 Windows 时序（up 触发 contextmenu）右键平移都不中断墙链
		expect(h.rightDrag([250, 250], [290, 250], "on-down")).toBe(false);
		expect(h.viewport.x).toBe(40);
		expect(state.get().start).toEqual({ x: 200, y: 100 });
		expect(h.created).toHaveLength(1);

		// 5px 短距右键平移（触发 viewport drag-start）也不中断墙链
		expect(h.rightDrag([250, 250], [255, 250], "on-up")).toBe(false);
		expect(h.viewport.x).toBe(45);
		expect(state.get().start).toEqual({ x: 200, y: 100 });

		// 鼠标长按不误清墙链，右键点按才结束墙链
		const activeTool = h.engine["switcher"].tool!;
		expect(
			activeTool.onLongPress?.({
				world: { x: 200, y: 100 },
				screen: { x: 200, y: 100 },
				button: 2,
				buttons: 2,
				pointerId: 1,
				pointerType: "mouse",
				isPrimary: true,
				shiftKey: false,
				ctrlKey: false,
				altKey: false,
				metaKey: false,
				original: undefined as never,
			}),
		).toBe(false);
		expect(state.get().start).toEqual({ x: 200, y: 100 });

		expect(h.rightTap(250, 250, "on-down")).toBe(false);
		expect(state.get().start).toBeNull();
		expect(h.created).toHaveLength(1);

		// 重新起链后：触屏长按仍结束墙链，Esc 仍结束墙链，数字键仍切预设
		h.leftClick(100, 200);
		await settle();
		expect(state.get().start).not.toBeNull();
		expect(
			activeTool.onLongPress?.({
				world: { x: 100, y: 200 },
				screen: { x: 100, y: 200 },
				button: 0,
				buttons: 1,
				pointerId: 1,
				pointerType: "touch",
				isPrimary: true,
				shiftKey: false,
				ctrlKey: false,
				altKey: false,
				metaKey: false,
				original: undefined as never,
			}),
		).toBe(true);
		expect(state.get().start).toBeNull();

		h.leftClick(100, 200);
		await settle();
		h.canvas.focus();
		expect(h.canvas.dispatchEvent(new KeyboardEvent("keydown", { key: "2", bubbles: true, cancelable: true }))).toBe(false);
		expect(state.get().preset).toBe("terrain");
		expect(h.canvas.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }))).toBe(false);
		expect(state.get().start).toBeNull();
	});

	test("光源与环境音模式：右键拖动平移且不新建、不取消选中，右键点按无副作用", async () => {
		const h = createEngineHarness();
		const state = mapEditing(h.engine);

		h.engine.setToolMode("light");
		state.set({ sourceId: "l1" });
		expect(h.rightDrag([200, 200], [260, 200], "on-down")).toBe(false);
		expect(h.viewport.x).toBe(60);
		expect(state.get().sourceId).toBe("l1");
		expect(h.created).toHaveLength(0);
		expect(h.rightTap(100, 100, "on-up")).toBe(false);
		await settle();
		expect(state.get().sourceId).toBe("l1");
		expect(h.created).toHaveLength(0);

		h.engine.setToolMode("sound");
		state.set({ sourceId: "s1", soundAssetId: "a1" });
		expect(h.rightDrag([200, 200], [230, 200], "on-up")).toBe(false);
		expect(h.viewport.x).toBe(90);
		expect(state.get().sourceId).toBe("s1");
		expect(h.created).toHaveLength(0);
		expect(h.rightTap(100, 100, "on-down")).toBe(false);
		await settle();
		expect(state.get().sourceId).toBe("s1");
		expect(h.created).toHaveLength(0);
	});

	test("区域多边形：右键拖动平移不提交不撤点，右键点按撤销上一点，非多边形与触屏/Enter/Esc 不受影响", async () => {
		const h = createEngineHarness();
		h.engine.setToolMode("region");
		const settings = regionSettings(h.engine);
		settings.set({ mode: "draw", kind: "polygon" });

		// 依次放三个顶点
		h.leftClick(100, 100);
		h.leftClick(200, 100);
		h.leftClick(200, 200);
		await settle();
		expect(settings.get().points).toHaveLength(3);
		expect(h.created).toHaveLength(0);

		// 两种 contextmenu 时序的右键平移（含 5px 短拖）都不提交、不撤点
		expect(h.rightDrag([300, 300], [350, 300], "on-down")).toBe(false);
		expect(h.viewport.x).toBe(50);
		expect(settings.get().points).toHaveLength(3);
		expect(h.created).toHaveLength(0);

		expect(h.rightDrag([300, 300], [305, 300], "on-up")).toBe(false);
		expect(h.viewport.x).toBe(55);
		expect(settings.get().points).toHaveLength(3);
		expect(h.created).toHaveLength(0);

		// 鼠标长按不误提交
		const activeTool = h.engine["switcher"].tool!;
		expect(
			activeTool.onLongPress?.({
				world: { x: 200, y: 200 },
				screen: { x: 200, y: 200 },
				button: 2,
				buttons: 2,
				pointerId: 1,
				pointerType: "mouse",
				isPrimary: true,
				shiftKey: false,
				ctrlKey: false,
				altKey: false,
				metaKey: false,
				original: undefined as never,
			}),
		).toBe(false);
		await settle();
		expect(h.created).toHaveLength(0);

		// 右键点按逐点撤销上一个顶点且不提交
		expect(h.rightTap(300, 300, "on-down")).toBe(false);
		expect(settings.get().points).toHaveLength(2);
		expect(h.rightTap(300, 300, "on-up")).toBe(false);
		expect(settings.get().points).toHaveLength(1);
		expect(h.rightTap(300, 300, "on-up")).toBe(false);
		expect(settings.get().points).toHaveLength(0);
		await settle();
		expect(h.created).toHaveLength(0);

		// Esc 清空草稿、Enter 与触屏长按仍正常闭合提交
		h.leftClick(100, 100);
		h.leftClick(200, 100);
		h.leftClick(200, 200);
		h.canvas.focus();
		expect(h.canvas.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }))).toBe(false);
		expect(settings.get().points).toHaveLength(0);

		h.leftClick(100, 100);
		h.leftClick(200, 100);
		h.leftClick(200, 200);
		expect(h.canvas.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }))).toBe(false);
		await settle();
		expect(h.created).toHaveLength(1);

		h.leftClick(100, 100);
		h.leftClick(200, 100);
		h.leftClick(200, 200);
		expect(
			activeTool.onLongPress?.({
				world: { x: 200, y: 200 },
				screen: { x: 200, y: 200 },
				button: 0,
				buttons: 1,
				pointerId: 1,
				pointerType: "touch",
				isPrimary: true,
				shiftKey: false,
				ctrlKey: false,
				altKey: false,
				metaKey: false,
				original: undefined as never,
			}),
		).toBe(true);
		await settle();
		expect(h.created).toHaveLength(2);

		// 非多边形（rect 与 select）右键平移正常且点按无副作用
		settings.set({ mode: "draw", kind: "rect" });
		const beforeX = h.viewport.x;
		expect(h.rightDrag([300, 300], [340, 300], "on-up")).toBe(false);
		expect(h.viewport.x).toBe(beforeX + 40);
		expect(h.rightTap(300, 300)).toBe(false);
		await settle();
		expect(h.created).toHaveLength(2);
	});

	test("绘图多边形：右键拖动平移不撤点不提交，右键点按撤销上一顶点，文字与选取不受右键点按影响", async () => {
		const h = createEngineHarness();
		h.engine.setToolMode("drawing");
		h.sceneSettings.drawing.update({ shape: "polygon" });

		h.leftClick(100, 100);
		h.leftClick(200, 100);
		h.leftClick(200, 200);
		expect(h.sceneSettings.drawing.pendingVertices).toBe(3);

		// 右键平移（含 5px 短拖和两种 contextmenu 顺序）不撤点、不提交
		expect(h.rightDrag([300, 300], [340, 300], "on-down")).toBe(false);
		expect(h.viewport.x).toBe(40);
		expect(h.sceneSettings.drawing.pendingVertices).toBe(3);
		expect(h.rightDrag([300, 300], [305, 300], "on-up")).toBe(false);
		expect(h.viewport.x).toBe(45);
		expect(h.sceneSettings.drawing.pendingVertices).toBe(3);
		await settle();
		expect(h.created).toHaveLength(0);

		// 右键点按逐点撤销
		expect(h.rightTap(300, 300, "on-down")).toBe(false);
		expect(h.sceneSettings.drawing.pendingVertices).toBe(2);
		expect(h.rightTap(300, 300, "on-up")).toBe(false);
		expect(h.sceneSettings.drawing.pendingVertices).toBe(1);
		expect(h.rightTap(300, 300, "on-up")).toBe(false);
		expect(h.sceneSettings.drawing.pendingVertices).toBe(0);

		// 触屏单指点按多边形与 Backspace/Enter/Esc 仍正常
		h.leftClick(100, 100, { pointerType: "touch" });
		h.leftClick(200, 100, { pointerType: "touch" });
		h.leftClick(200, 200, { pointerType: "touch" });
		expect(h.sceneSettings.drawing.pendingVertices).toBe(3);
		h.canvas.focus();
		expect(h.canvas.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }))).toBe(false);
		await settle();
		expect(h.created).toHaveLength(1);

		// 文字与选取模式：右键平移正常，右键点按不放文字、不改变选中态
		h.sceneSettings.drawing.update({ shape: "text", text: "密道" });
		const beforeX = h.viewport.x;
		expect(h.rightDrag([300, 300], [330, 300], "on-up")).toBe(false);
		expect(h.viewport.x).toBe(beforeX + 30);
		expect(h.rightTap(150, 150)).toBe(false);
		await settle();
		expect(h.created).toHaveLength(1);

		h.sceneSettings.drawing.update({ shape: "select", selectedId: "d1" });
		expect(h.rightTap(400, 400)).toBe(false);
		expect(h.sceneSettings.drawing.selectedId).toBe("d1");
	});
});
