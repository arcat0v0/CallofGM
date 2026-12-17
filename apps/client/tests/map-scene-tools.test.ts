import { describe, expect, test } from "bun:test";
import {
	defaultMapConfig,
	type MapPoint,
	type SceneActor,
	type SceneDoc,
	type SceneDocCollection,
} from "@cogm/shared";
import { DrawingTool, type DrawingOverlay } from "../src/features/map/drawings/drawing-tool";
import type { MapPointerEvent } from "../src/features/map/engine/tools";
import { withFogEnabled } from "../src/features/map/fog/fog-actions";
import { FogTool, type FogOverlay } from "../src/features/map/fog/fog-tool";
import { NoteTool } from "../src/features/map/notes/note-tool";
import { PingHub, PresenceController } from "../src/features/map/presence/presence-controller";
import { PING_MIN_INTERVAL_MS } from "../src/features/map/presence/ping-model";
import { LocalOverrides } from "../src/features/map/scene-tools/overrides";
import {
	createSceneToolSettings,
	type SceneToolSettings,
} from "../src/features/map/scene-tools/settings";
import { createScenePermissions } from "../src/features/map/store/scene-doc-store";
import { TypedEmitter } from "../src/features/map/engine/emitter";
import type { MapEngineEvents } from "../src/features/map/engine/map-engine";
import {
	buildTileInput,
	collectSceneAssets,
} from "../src/features/map/tiles/tile-actions";
import type { TileBox, TileDoc } from "../src/features/map/tiles/tile-geometry";
import { TileTool, type TileOverlay } from "../src/features/map/tiles/tile-tool";

const GM: SceneActor = { isGm: true, userId: "gm", seatRole: null, characterId: null };
const PLAYER: SceneActor = { isGm: false, userId: "u1", seatRole: "pc", characterId: "pc1" };

function pointer(x: number, y: number, extra: Partial<MapPointerEvent> = {}): MapPointerEvent {
	return {
		world: { x, y },
		screen: { x, y },
		button: 0,
		buttons: 1,
		pointerId: 1,
		pointerType: "mouse",
		isPrimary: true,
		shiftKey: false,
		ctrlKey: false,
		altKey: false,
		metaKey: false,
		original: undefined as never,
		...extra,
	};
}

type Call = { collection: SceneDocCollection; docs?: unknown[]; ids?: string[] };

function harness(actor: SceneActor, docs: Partial<Record<SceneDocCollection, unknown[]>> = {}, allowPlayerDrawings = true) {
	const created: Call[] = [];
	const updated: Call[] = [];
	const removed: Call[] = [];
	const errors: unknown[] = [];
	const store = {
		permissions: createScenePermissions(actor, { allowPlayerDrawings }),
		getDocs: (collection: SceneDocCollection) => (docs[collection] ?? []) as never,
		getDoc: (collection: SceneDocCollection, id: string) =>
			((docs[collection] ?? []) as Array<{ id: string }>).find((doc) => doc.id === id) as never,
		subscribe: () => () => undefined,
		create: async (collection: SceneDocCollection, input: unknown[]) => {
			created.push({ collection, docs: input });
			return input.map((_, index) => `new-${index}`);
		},
		update: async (collection: SceneDocCollection, input: unknown[]) => {
			updated.push({ collection, docs: input });
		},
		remove: async (collection: SceneDocCollection, ids: readonly string[]) => {
			removed.push({ collection, ids: [...ids] });
		},
	};
	const events = new TypedEmitter<MapEngineEvents>();
	const engine = {
		config: defaultMapConfig({ canvas: { width: 2000, height: 1500 }, padding: 0 }),
		getView: () => ({ center: { x: 0, y: 0 }, scale: 1 }),
		reportCommandError: (error: unknown) => errors.push(error),
		events,
	};
	return { store, engine, created, updated, removed, errors, events };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("绘图工具", () => {
	/** `now` 默认每次调用前进 1 秒：连续点按不会被当成双击 */
	function setup(
		actor: SceneActor,
		docs: Partial<Record<SceneDocCollection, unknown[]>> = {},
		allow = true,
		now: () => number = (() => {
			let clock = 0;
			return () => (clock += 1000);
		})(),
	) {
		const base = harness(actor, docs, allow);
		const settings = createSceneToolSettings();
		const shown: unknown[] = [];
		const overlay: DrawingOverlay = { show: (draft) => void shown.push(draft) };
		const tool = new DrawingTool({
			engine: base.engine as never,
			store: base.store as never,
			settings: settings.drawing,
			overlay,
			defaultColors: () => ({ stroke: "#eeeeee", fill: "#3366ff" }),
			now,
		});
		tool.activate();
		return { ...base, settings, tool, shown };
	}

	test("手绘：拖动后提交一条 freehand，点按不成笔迹", async () => {
		const { tool, created } = setup(PLAYER);
		expect(tool.onPointerDown(pointer(0, 0))).toBe(true);
		tool.onPointerMove(pointer(40, 5));
		tool.onPointerMove(pointer(80, 0));
		tool.onPointerUp(pointer(120, 10));
		await settle();
		expect(created).toHaveLength(1);
		expect(created[0]?.collection).toBe("drawings");
		const doc = created[0]?.docs?.[0] as { type: string; points: number[]; stroke: { color: string } };
		expect(doc.type).toBe("freehand");
		expect(doc.points.slice(0, 2)).toEqual([0, 0]);
		expect(doc.stroke.color).toBe("#eeeeee");

		tool.onPointerDown(pointer(5, 5));
		tool.onPointerUp(pointer(5, 5));
		await settle();
		expect(created).toHaveLength(1);
	});

	test("矩形：Shift 约束为正方形，起止点太近不创建；GM 的隐藏标记生效", async () => {
		const { tool, created, settings } = setup(GM);
		settings.drawing.update({ shape: "rect", hidden: true });
		tool.onPointerDown(pointer(10, 10));
		tool.onPointerUp(pointer(110, 40, { shiftKey: true }));
		await settle();
		expect(created[0]?.docs?.[0]).toMatchObject({ type: "rect", points: [10, 10, 110, 110], hidden: true });
		tool.onPointerDown(pointer(10, 10));
		tool.onPointerUp(pointer(11, 11));
		await settle();
		expect(created).toHaveLength(1);
	});

	test("玩家的绘图受权限矩阵约束：团设置关闭时工具不接管手势", async () => {
		const { tool, created } = setup(PLAYER, {}, false);
		expect(tool.onPointerDown(pointer(0, 0))).toBe(false);
		tool.onTap(pointer(0, 0));
		await settle();
		expect(created).toHaveLength(0);
	});

	test("多边形：逐点点按，点回起点闭合；少于三点不提交；Backspace 撤销", async () => {
		const { tool, created, settings } = setup(PLAYER);
		settings.drawing.update({ shape: "polygon" });
		tool.onTap(pointer(0, 0));
		tool.onTap(pointer(100, 0, { screen: { x: 500, y: 0 } }));
		tool.onTap(pointer(100, 100, { screen: { x: 900, y: 900 } }));
		expect(settings.drawing.pendingVertices).toBe(3);
		expect(tool.onKeyDown({ key: "Backspace" } as KeyboardEvent)).toBe(true);
		expect(settings.drawing.pendingVertices).toBe(2);
		tool.onTap(pointer(100, 100, { screen: { x: 900, y: 900 } }));
		// 点回首个顶点附近闭合
		tool.onTap(pointer(3, 3, { screen: { x: 1700, y: 1700 } }));
		await settle();
		expect(created).toHaveLength(1);
		expect(created[0]?.docs?.[0]).toMatchObject({ type: "polygon", points: [0, 0, 100, 0, 100, 100] });
		expect(settings.drawing.pendingVertices).toBe(0);

		tool.onTap(pointer(0, 0));
		tool.onTap(pointer(50, 0, { screen: { x: 500, y: 0 } }));
		tool.finishPolygon();
		await settle();
		expect(created).toHaveLength(1);
	});

	test("多边形：在同一处快速双击也会闭合", async () => {
		const { tool, created, settings } = setup(PLAYER, {}, true, () => 5000);
		settings.drawing.update({ shape: "polygon" });
		tool.onTap(pointer(0, 0));
		tool.onTap(pointer(100, 0, { screen: { x: 500, y: 0 } }));
		tool.onTap(pointer(100, 100, { screen: { x: 900, y: 900 } }));
		tool.onTap(pointer(100, 100, { screen: { x: 900, y: 900 } }));
		await settle();
		expect(created[0]?.docs?.[0]).toMatchObject({ type: "polygon", points: [0, 0, 100, 0, 100, 100] });
	});

	test("文字：内容为空不放置，有内容时放置并带字号", async () => {
		const { tool, created, settings } = setup(PLAYER);
		settings.drawing.update({ shape: "text", fontSize: 32 });
		tool.onTap(pointer(50, 60));
		await settle();
		expect(created).toHaveLength(0);
		settings.drawing.update({ text: " 门 " });
		tool.onTap(pointer(50, 60));
		await settle();
		expect(created[0]?.docs?.[0]).toMatchObject({ type: "text", text: "门", fontSize: 32, points: [50, 60] });
	});

	test("选取只能选中自己能删除的绘图；Delete 删除选中项", async () => {
		const mine = { id: "mine", createdBy: "u1", hidden: false, type: "freehand", points: [0, 0, 100, 0], stroke: { color: "#fff", width: 4, alpha: 1 }, fill: null, fontSize: 48, sort: 0 };
		const theirs = { ...mine, id: "theirs", createdBy: "u9", points: [0, 50, 100, 50] };
		const { tool, settings, removed } = setup(PLAYER, { drawings: [mine, theirs] });
		settings.drawing.update({ shape: "select" });
		tool.onTap(pointer(50, 50));
		expect(settings.drawing.selectedId).toBeNull();
		tool.onTap(pointer(50, 1));
		expect(settings.drawing.selectedId).toBe("mine");
		expect(tool.onKeyDown({ key: "Delete" } as KeyboardEvent)).toBe(true);
		await settle();
		expect(removed).toEqual([{ collection: "drawings", ids: ["mine"] }]);
		expect(settings.drawing.selectedId).toBeNull();
	});

	test("多边形右键点按逐点撤销，非多边形模式右键与中键点按无副作用", async () => {
		const mine = { id: "mine", createdBy: "u1", hidden: false, type: "freehand", points: [0, 0, 100, 0], stroke: { color: "#fff", width: 4, alpha: 1 }, fill: null, fontSize: 48, sort: 0 };
		const { tool, created, settings, shown } = setup(PLAYER, { drawings: [mine] }, true, () => 5000);
		settings.drawing.update({ shape: "polygon" });
		tool.onTap(pointer(0, 0));
		tool.onTap(pointer(100, 0, { screen: { x: 200, y: 0 } }));
		tool.onTap(pointer(100, 100, { screen: { x: 200, y: 200 } }));
		expect(settings.drawing.pendingVertices).toBe(3);

		// 右键移动不更新多边形橡皮筋终点
		const previewsBefore = shown.length;
		tool.onPointerMove(pointer(300, 300, { buttons: 2 }));
		expect(shown.length).toBe(previewsBefore);

		// 右键点按逐点撤销并清除双击记忆，不误提交
		tool.onTap(pointer(100, 100, { button: 2 }));
		expect(settings.drawing.pendingVertices).toBe(2);
		tool.onTap(pointer(100, 100, { button: 2 }));
		expect(settings.drawing.pendingVertices).toBe(1);
		tool.onTap(pointer(100, 100, { button: 2 }));
		expect(settings.drawing.pendingVertices).toBe(0);
		expect(shown.at(-1)).toBeNull();
		expect(created).toHaveLength(0);

		// 文字和选取模式忽略右键与中键点按
		settings.drawing.update({ shape: "text", text: "标记" });
		tool.onTap(pointer(50, 60, { button: 2 }));
		tool.onTap(pointer(50, 60, { button: 1 }));
		await settle();
		expect(created).toHaveLength(0);

		settings.drawing.update({ shape: "select", selectedId: "mine" });
		tool.onTap(pointer(500, 500, { button: 2 }));
		tool.onTap(pointer(500, 500, { button: 1 }));
		expect(settings.drawing.selectedId).toBe("mine");
	});
});

describe("迷雾工具", () => {
	function setup(actor: SceneActor) {
		const base = harness(actor);
		const settings = createSceneToolSettings();
		const shown: unknown[] = [];
		const overlay: FogOverlay = { show: (draft) => void shown.push(draft) };
		const tool = new FogTool({
			engine: base.engine as never,
			store: base.store as never,
			settings: settings.fog,
			overlay,
		});
		tool.activate();
		return { ...base, settings, tool, shown };
	}

	test("矩形：拖动提交一条 reveal；操作模式随设置变为 hide", async () => {
		const { tool, created, settings } = setup(GM);
		settings.fog.update({ shape: "rect" });
		tool.onPointerDown(pointer(100, 100));
		tool.onPointerUp(pointer(300, 250));
		await settle();
		expect(created[0]).toMatchObject({ collection: "fogReveals" });
		expect(created[0]?.docs?.[0]).toEqual({ mode: "reveal", polygon: [100, 100, 300, 100, 300, 250, 100, 250] });

		settings.fog.update({ operation: "hide" });
		tool.onPointerDown(pointer(0, 0));
		tool.onPointerUp(pointer(50, 50));
		await settle();
		expect(created[1]?.docs?.[0]).toMatchObject({ mode: "hide" });
	});

	test("画笔：笔划拆成多条按顺序提交的多边形，点按是一个圆", async () => {
		const { tool, created, settings } = setup(GM);
		settings.fog.update({ shape: "brush", brushCells: 1 });
		tool.onPointerDown(pointer(0, 0));
		tool.onPointerMove(pointer(100, 0));
		tool.onPointerMove(pointer(200, 0));
		tool.onPointerMove(pointer(200, 150));
		tool.onPointerUp(pointer(200, 300));
		await settle();
		expect((created[0]?.docs ?? []).length).toBeGreaterThanOrEqual(2);
		tool.onTap(pointer(500, 500));
		await settle();
		expect(created[1]?.docs).toHaveLength(1);
	});

	test("多边形：不到三个点不提交；闭合后提交；非 GM 不接管", async () => {
		const { tool, created, settings } = setup(GM);
		settings.fog.update({ shape: "polygon" });
		tool.onTap(pointer(0, 0));
		tool.onTap(pointer(100, 0, { screen: { x: 500, y: 0 } }));
		tool.finishPolygon();
		await settle();
		expect(created).toHaveLength(0);
		tool.onTap(pointer(0, 0));
		tool.onTap(pointer(100, 0, { screen: { x: 500, y: 0 } }));
		tool.onTap(pointer(100, 100, { screen: { x: 900, y: 900 } }));
		tool.onKeyDown({ key: "Enter" } as KeyboardEvent);
		await settle();
		expect(created).toHaveLength(1);

		const player = setup(PLAYER);
		player.settings.fog.update({ shape: "rect" });
		expect(player.tool.onPointerDown(pointer(0, 0))).toBe(false);
		player.tool.onTap(pointer(0, 0));
		await settle();
		expect(player.created).toHaveLength(0);
	});

	test("启用开关写回整份地图配置，其余字段不变", () => {
		const config = defaultMapConfig({ padding: 0.3, backgroundColor: "#112233" });
		const next = withFogEnabled(config, true);
		expect(next.fog.enabled).toBe(true);
		expect(next.padding).toBe(0.3);
		expect(next.backgroundColor).toBe("#112233");
		expect(config.fog.enabled).toBe(false);
	});
});

describe("贴图工具", () => {
	const tile = (overrides: Partial<TileDoc> = {}): TileDoc => ({
		id: "t1",
		sort: 0,
		hidden: false,
		createdBy: null,
		x: 100,
		y: 100,
		width: 200,
		height: 100,
		rotation: 0,
		img: "a",
		z: 0,
		layer: "below",
		roof: false,
		occlusionAlpha: 0.2,
		alpha: 1,
		...overrides,
	});

	function setup(actor: SceneActor, docs: TileDoc[]) {
		const base = harness(actor, { tiles: docs });
		const settings = createSceneToolSettings();
		const overrides = new LocalOverrides<TileBox>(() => false);
		const overlay: TileOverlay = { show: () => undefined };
		const tool = new TileTool({
			engine: base.engine as never,
			store: base.store as never,
			settings: settings.tile,
			overrides,
			overlay,
		});
		tool.activate();
		return { ...base, settings, tool, overrides };
	}

	test("拖动贴图：选中、本地覆盖跟手、松手提交吸附后的位置", async () => {
		const { tool, settings, updated, overrides } = setup(GM, [tile()]);
		expect(tool.onPointerDown(pointer(150, 120))).toBe(true);
		expect(settings.tile.selectedId).toBe("t1");
		tool.onPointerMove(pointer(197, 183));
		expect(overrides.get("t1")).toMatchObject({ x: 100, y: 200 });
		tool.onPointerUp();
		await settle();
		expect(updated).toEqual([{ collection: "tiles", docs: [{ id: "t1", y: 200 }] }]);
	});

	test("空白处不接管（平移），点按取消选择；非 GM 不接管", () => {
		const gm = setup(GM, [tile()]);
		gm.settings.tile.update({ selectedId: "t1" });
		expect(gm.tool.onPointerDown(pointer(900, 900))).toBe(false);
		gm.tool.onTap();
		expect(gm.settings.tile.selectedId).toBeNull();
		const player = setup(PLAYER, [tile()]);
		expect(player.tool.onPointerDown(pointer(150, 120))).toBe(false);
	});

	test("Delete 删除选中的贴图", async () => {
		const { tool, settings, removed } = setup(GM, [tile()]);
		settings.tile.update({ selectedId: "t1" });
		expect(tool.onKeyDown({ key: "Delete" } as KeyboardEvent)).toBe(true);
		await settle();
		expect(removed).toEqual([{ collection: "tiles", ids: ["t1"] }]);
	});

	test("放置输入：屋顶只对 overhead 层有效；复用素材去重并限量", () => {
		const input = buildTileInput(
			"asset",
			{ x: 0, y: 0, width: 100, height: 100 },
			{ layer: "below", roof: true, occlusionAlpha: 0.3, hidden: true },
		);
		expect(input).toMatchObject({ img: "asset", layer: "below", roof: false, hidden: true });
		expect(
			buildTileInput("asset", { x: 0, y: 0, width: 1, height: 1 }, { layer: "overhead", roof: true, occlusionAlpha: 0.3, hidden: false }),
		).toMatchObject({ layer: "overhead", roof: true });
		const assets = collectSceneAssets(
			[{ img: "a" }, { img: "b" }, { img: "a" }],
			[{ img: "b" }, { img: null }, { img: "c" }] as never,
			3,
		);
		expect(assets).toEqual(["a", "b", "c"]);
		expect(collectSceneAssets([{ img: "a" }, { img: "b" }, { img: "c" }], [], 2)).toEqual(["a", "b"]);
	});
});

describe("笔记工具", () => {
	test("点空白处按面板设置放一条笔记并选中；点中笔记选中并拖动提交", async () => {
		const note = { id: "n1", sort: 0, hidden: false, createdBy: null, x: 300, y: 300, icon: "pin", label: "", text: "", handoutId: null } as SceneDoc<"notes">;
		const base = harness(GM, { notes: [note] });
		const settings = createSceneToolSettings();
		settings.note.update({ icon: "key", label: " 钥匙 ", handoutId: "h1", hidden: true });
		const overrides = new LocalOverrides<MapPoint>(() => false);
		const tool = new NoteTool({ engine: base.engine as never, store: base.store as never, settings: settings.note, overrides });
		tool.onTap(pointer(120.4, 80.6));
		await settle();
		expect(base.created[0]?.docs?.[0]).toEqual({ x: 120, y: 81, icon: "key", label: "钥匙", text: "", handoutId: "h1", hidden: true });
		expect(settings.note.selectedId).toBe("new-0");

		expect(tool.onPointerDown(pointer(305, 300))).toBe(true);
		expect(settings.note.selectedId).toBe("n1");
		tool.onPointerMove(pointer(405, 350));
		tool.onPointerUp();
		await settle();
		expect(base.updated).toEqual([{ collection: "notes", docs: [{ id: "n1", x: 400, y: 350 }] }]);
	});

	test("玩家点空白处不会放笔记", async () => {
		const base = harness(PLAYER);
		const settings = createSceneToolSettings();
		const tool = new NoteTool({
			engine: base.engine as never,
			store: base.store as never,
			settings: settings.note,
			overrides: new LocalOverrides<MapPoint>(() => false),
		});
		tool.onTap(pointer(1, 1));
		await settle();
		expect(base.created).toHaveLength(0);
	});
});

describe("ping 输入与光标上报接线", () => {
	function setup(isGm: boolean, shareCursors = true) {
		const events = new TypedEmitter<MapEngineEvents>();
		const pings: Array<{ position: MapPoint; style: string | undefined }> = [];
		const cursors: Array<MapPoint | null> = [];
		let now = 10_000;
		const hub = new PingHub();
		const settings: SceneToolSettings = createSceneToolSettings();
		const controller = new PresenceController({
			events,
			temp: {
				sendPing: (position, style) => void pings.push({ position, style }),
				sendCursor: (position) => void cursors.push(position),
				getState: () => ({ cursors: {}, pings: [], rulers: {}, dragPreviews: {} }),
			},
			isGm: () => isGm,
			settings: settings.ping,
			hub,
			ownHolderKey: () => "user:u1",
			fallbackColor: "var(--color-map-selection)",
			shareCursors: () => shareCursors,
			now: () => now,
		});
		controller.start();
		return { events, pings, cursors, hub, settings, controller, advance: (ms: number) => void (now += ms) };
	}

	test("触屏长按发 ping 并本地回显；鼠标长按不发；Alt+点击发；限频", () => {
		const { events, pings, hub, advance } = setup(false);
		const target = { x: 5, y: 6 };
		events.emit("long-press", { world: target, screen: target, pointerType: "mouse" });
		expect(pings).toHaveLength(0);
		events.emit("long-press", { world: target, screen: target, pointerType: "touch" });
		expect(pings).toEqual([{ position: target, style: "ping" }]);
		expect(hub.list()).toHaveLength(1);
		expect(hub.list()[0]?.color).toMatch(/^hsl\(/);

		// 限频：间隔内的 Alt+点击被丢弃
		events.emit("alt-click", { world: target, screen: target, shiftKey: false });
		expect(pings).toHaveLength(1);
		advance(PING_MIN_INTERVAL_MS);
		events.emit("alt-click", { world: { x: 9, y: 9 }, screen: target, shiftKey: true });
		expect(pings[1]).toEqual({ position: { x: 9, y: 9 }, style: "alert" });
	});

	test("GM 的 Shift 是拉视角；面板选 pull 对玩家退回普通", () => {
		const gm = setup(true);
		gm.events.emit("alt-click", { world: { x: 1, y: 1 }, screen: { x: 0, y: 0 }, shiftKey: true });
		expect(gm.pings[0]?.style).toBe("pull");
		const player = setup(false);
		player.settings.ping.setStyle("pull");
		player.events.emit("alt-click", { world: { x: 1, y: 1 }, screen: { x: 0, y: 0 }, shiftKey: false });
		expect(player.pings[0]?.style).toBe("ping");
	});

	test("指针移动上报光标；团设置关闭时不发；销毁时撤掉光标", () => {
		const open = setup(false, true);
		open.events.emit("pointer", { world: { x: 10, y: 10 }, screen: { x: 10, y: 10 } });
		open.events.emit("pointer", { world: null, screen: null });
		expect(open.cursors).toEqual([{ x: 10, y: 10 }, null]);
		open.events.emit("pointer", { world: { x: 20, y: 20 }, screen: { x: 20, y: 20 } });
		open.controller.dispose();
		expect(open.cursors.at(-1)).toBeNull();

		const closed = setup(false, false);
		closed.events.emit("pointer", { world: { x: 10, y: 10 }, screen: { x: 10, y: 10 } });
		expect(closed.cursors).toEqual([]);
	});
});
