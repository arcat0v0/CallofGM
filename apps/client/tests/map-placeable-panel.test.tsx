import { afterEach, describe, expect, mock, test } from "bun:test";
import {
	defaultMapConfig,
	LightData,
	type MapConfig,
	type MapPoint,
	mapCanvasRect,
	type SceneActor,
	type SceneDoc,
	type SceneDocCollection,
	TokenData,
	WallData,
	NoteData,
} from "@cogm/shared";
import {
	act,
	cleanup,
	fireEvent,
	render,
	within,
	type RenderResult,
} from "@testing-library/react";
import { TypedEmitter } from "../src/features/map/engine/emitter";
import type { MapLayerId } from "../src/features/map/engine/layers";
import type { MapSession } from "../src/features/map/map-session";
import {
	createScenePermissions,
	type SceneDocStore,
	type SceneDocStoreChange,
} from "../src/features/map/store/scene-doc-store";
import { PlaceableDirectory } from "../src/features/map/toolbar/placeable-panel";

afterEach(cleanup);

const GM: SceneActor = { isGm: true, userId: "gm", seatRole: null, characterId: null };
const PLAYER: SceneActor = { isGm: false, userId: "u1", seatRole: "pc", characterId: "pc1" };
const OB: SceneActor = { isGm: false, userId: "u2", seatRole: "ob", characterId: null };

function tokenDoc(
	id: string,
	data: Partial<SceneDoc<"tokens">> = {},
): SceneDoc<"tokens"> {
	return {
		...TokenData.parse({ x: 100, y: 100 }),
		id,
		sort: 0,
		hidden: false,
		createdBy: null,
		levelId: null,
		...data,
	} as SceneDoc<"tokens">;
}

function noteDoc(
	id: string,
	data: Partial<SceneDoc<"notes">> = {},
): SceneDoc<"notes"> {
	return {
		...NoteData.parse({ x: 30, y: 40, label: "线索" }),
		id,
		sort: 0,
		hidden: false,
		createdBy: null,
		levelId: null,
		...data,
	} as SceneDoc<"notes">;
}

function wallDoc(
	id: string,
	data: Partial<SceneDoc<"walls">> = {},
): SceneDoc<"walls"> {
	return {
		...WallData.parse({ c: [0, 0, 100, 60], door: "door", ds: "locked" }),
		id,
		sort: 0,
		hidden: false,
		createdBy: null,
		levelId: null,
		...data,
	} as SceneDoc<"walls">;
}

function lightDoc(
	id: string,
	data: Partial<SceneDoc<"lights">> = {},
): SceneDoc<"lights"> {
	return {
		...LightData.parse({ x: 70, y: 80, bright: 20, dim: 40 }),
		id,
		sort: 0,
		hidden: false,
		createdBy: null,
		levelId: null,
		...data,
	} as SceneDoc<"lights">;
}

interface RectLike {
	left: number;
	top: number;
	right: number;
	bottom: number;
	width: number;
	height: number;
}

interface ViewRect {
	x: number;
	y: number;
	width: number;
	height: number;
}

const CANVAS_RECT: RectLike = {
	left: 0,
	top: 0,
	right: 1000,
	bottom: 800,
	width: 1000,
	height: 800,
};

const SIDE_PANEL_RECT: RectLike = {
	left: 88,
	top: 0,
	right: 408,
	bottom: 800,
	width: 320,
	height: 800,
};

function fakeSession(options: {
	actor?: SceneActor;
	docs?: Partial<Record<SceneDocCollection, readonly SceneDoc[]>>;
	config?: MapConfig;
	levelId?: () => string | null;
	scale?: number;
	canvasRect?: RectLike;
	canvasBounds?: { x: number; y: number; width: number; height: number };
	visible?: ViewRect;
} = {}) {
	const config = options.config ?? defaultMapConfig();
	let docs: Record<string, readonly SceneDoc[]> = {};
	for (const [collection, items] of Object.entries(options.docs ?? {})) {
		docs[collection] = items ?? [];
	}
	let permissions = createScenePermissions(options.actor ?? GM, {
		allowPlayerDrawings: true,
	});
	const listeners = new Set<(change: SceneDocStoreChange) => void>();
	const getDocsCalls: SceneDocCollection[] = [];
	const events = new TypedEmitter<{
		layers: { hidden: readonly MapLayerId[] };
		viewport: {
			visible: ViewRect;
			view: { center: { x: number; y: number }; scale: number };
			screen: { width: number; height: number };
		};
	}>();
	let hiddenLayers: MapLayerId[] = [];
	const focusOn = mock(
		(_point: MapPoint, _options?: { scale?: number }) => undefined,
	);
	const setSelection = mock(() => undefined);
	const setLayerVisible = mock(() => undefined);
	let localLevelId: string | null = options.levelId?.() ?? null;
	const setLevelId = mock((id: string | null) => {
		localLevelId = id;
	});
	const sendPing = mock(() => undefined);
	const canvasFocus = mock(() => undefined);
	const canvasRect = options.canvasRect ?? CANVAS_RECT;
	const canvasBounds = options.canvasBounds ?? mapCanvasRect(config);
	const view = { center: { x: 500, y: 400 }, scale: options.scale ?? 1 };
	let visibleRect: ViewRect = options.visible ?? {
		x: 0,
		y: 0,
		width: canvasRect.width,
		height: canvasRect.height,
	};
	const engine = {
		events,
		config,
		canvasBounds,
		get isDestroyed() {
			return false;
		},
		getHiddenLayers: () => hiddenLayers,
		setLayerVisible,
		getView: () => view,
		viewInfo: () => ({
			view,
			visible: visibleRect,
			screen: { width: canvasRect.width, height: canvasRect.height },
			resolution: 1,
			quality: null,
		}),
		focusOn,
		setSelection,
		canvas: {
			focus: canvasFocus,
			getBoundingClientRect: () => canvasRect,
		},
		getSelection: () => [],
		fitScene: mock(() => undefined),
	};
	const store = {
		kind: "session" as const,
		get permissions() {
			return permissions;
		},
		getMapConfig: () => config,
		getLevelId: () => (options.levelId ? options.levelId() : localLevelId),
		getDocs: ((collection: SceneDocCollection) => {
			getDocsCalls.push(collection);
			return docs[collection] ?? [];
		}) as SceneDocStore["getDocs"],
		getDocsAcrossLevels: ((collection: SceneDocCollection) => {
			return docs[collection] ?? [];
		}) as SceneDocStore["getDocs"],
		getDoc: (collection: SceneDocCollection, id: string) =>
			(docs[collection] ?? []).find((doc) => doc.id === id),
		subscribe: (listener: (change: SceneDocStoreChange) => void) => {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		update: mock(async () => undefined),
		create: mock(async () => []),
		remove: mock(async () => undefined),
		toggleDoor: mock(async () => undefined),
		temp: {
			sendPing,
			sendCursor: mock(() => undefined),
			sendRuler: mock(() => undefined),
			sendDragPreview: mock(() => undefined),
		},
		getSceneId: () => "scene-1",
		setLevelId,
		dispose: () => undefined,
	};
	const session = {
		engine,
		store,
		selectSettings: {
			boxMode: false,
			subscribe: () => () => undefined,
			setBoxMode: () => undefined,
		},
		measure: {},
		sceneTools: {},
		host: { kind: "session", getRuleId: () => null },
	} as unknown as MapSession;
	const notify = (change: SceneDocStoreChange) => {
		act(() => {
			for (const listener of [...listeners]) listener(change);
		});
	};
	return {
		session,
		store,
		engine,
		focusOn,
		setSelection,
		setLayerVisible,
		setLevelId,
		sendPing,
		canvasFocus,
		getDocsCalls,
		notify,
		setDocs: (next: Partial<Record<SceneDocCollection, readonly SceneDoc[]>>) => {
			docs = {};
			for (const [collection, items] of Object.entries(next)) {
				docs[collection] = items ?? [];
			}
		},
		setActor: (actor: SceneActor) => {
			permissions = createScenePermissions(actor, { allowPlayerDrawings: true });
		},
		setHidden: (next: MapLayerId[], emit = true) => {
			hiddenLayers = next;
			if (emit) act(() => events.emit("layers", { hidden: next }));
		},
		notifyLayers: (next: MapLayerId[]) => {
			act(() => events.emit("layers", { hidden: next }));
		},
		emitViewport: (next: ViewRect) => {
			visibleRect = next;
			act(() =>
				events.emit("viewport", {
					visible: next,
					view,
					screen: { width: canvasRect.width, height: canvasRect.height },
				}),
			);
		},
	};
}

function stubPanelRect(view: ReturnType<typeof render>, rect: RectLike) {
	const panel = view.container.firstElementChild;
	if (!panel) return;
	Object.defineProperty(panel, "getBoundingClientRect", {
		configurable: true,
		value: () => rect,
	});
}

describe("placeable directory access and listing", () => {
	test("players and observers get no entry and never enumerate documents", () => {
		for (const actor of [PLAYER, OB]) {
			const h = fakeSession({
				actor,
				docs: { tokens: [tokenDoc("t1", { name: "秘密棋子" })] },
			});
			const directory = render(<PlaceableDirectory session={h.session} />);
			expect(directory.container.innerHTML).toBe("");
			expect(h.getDocsCalls).toEqual([]);
			directory.unmount();
		}
	});

	test("GM directory shows search, kind filter, type, title, hidden state and the list scrolls", () => {
		const level = { value: "upper" as string | null };
		const config = defaultMapConfig({
			levels: [{ id: "upper", name: "二楼", bottom: 10, top: 20 }],
		});
		const h = fakeSession({
			docs: {
				tokens: [
					tokenDoc("ground", { name: "地面棋子", levelId: null }),
					tokenDoc("upper", { name: "哥布林", levelId: "upper", hidden: true }),
				],
				notes: [noteDoc("n1", { levelId: "upper" })],
				walls: [wallDoc("w1", { levelId: "upper" })],
			},
			config,
			levelId: () => level.value,
		});
		level.value = "upper";
		const view = render(<PlaceableDirectory session={h.session} />);
		expect(view.queryByRole("button", { name: "查找地图对象" })).toBeNull();
		expect(view.getByRole("searchbox", { name: "搜索名称" })).toBeTruthy();
		expect(view.getByRole("combobox", { name: "对象种类" }).textContent).toContain("全部种类");
		expect(view.getByRole("button", { name: "定位 哥布林" })).toBeTruthy();
		expect(view.getByRole("button", { name: "定位 线索" })).toBeTruthy();
		expect(view.getByRole("button", { name: "定位 门（上锁）" })).toBeTruthy();
		expect(view.queryByRole("button", { name: "定位 地面棋子" })).toBeNull();
		expect(view.getByText("隐藏")).toBeTruthy();
		expect(view.getByText("门（上锁）")).toBeTruthy();
		const list = view.getByRole("list", { name: "地图对象列表" });
		expect(list.className).toContain("overflow-y-auto");
		expect(list.className).toContain("min-h-24");
		const search = view.getByRole("searchbox", { name: "搜索名称" });
		fireEvent.input(search, { target: { value: "线索" } });
		expect(view.queryByRole("button", { name: "定位 哥布林" })).toBeNull();
		expect(view.getByRole("button", { name: "定位 线索" })).toBeTruthy();
		expect(view.getByText("1 个对象")).toBeTruthy();
		fireEvent.input(search, { target: { value: "不存在" } });
		expect(view.getByText("没有匹配的对象")).toBeTruthy();
	});

	test("empty floor state, hidden layers and many-object paging", () => {
		const empty = fakeSession({ docs: {} });
		const emptyView = render(<PlaceableDirectory session={empty.session} />);
		expect(emptyView.getByText("当前楼层没有可查找的对象")).toBeTruthy();
		emptyView.unmount();

		const hidden = fakeSession({
			docs: {
				tokens: [tokenDoc("t1", { name: "隐藏层棋子" })],
				notes: [noteDoc("n1")],
			},
		});
		const hiddenView = render(<PlaceableDirectory session={hidden.session} />);
		expect(hiddenView.getByRole("button", { name: "定位 隐藏层棋子" })).toBeTruthy();
		hidden.setHidden(["tokens"]);
		expect(hiddenView.queryByRole("button", { name: "定位 隐藏层棋子" })).toBeNull();
		expect(hiddenView.getByRole("button", { name: "定位 线索" })).toBeTruthy();
		hidden.notifyLayers([]);
		expect(hiddenView.getByRole("button", { name: "定位 隐藏层棋子" })).toBeTruthy();
		expect(hidden.setLayerVisible).not.toHaveBeenCalled();
		hiddenView.unmount();

		const manyTokens = Array.from({ length: 65 }, (_, index) =>
			tokenDoc(`t${index}`, { x: (index % 10) * 100, y: Math.floor(index / 10) * 100, name: `棋子 ${index}` }),
		);
		const many = fakeSession({ docs: { tokens: manyTokens } });
		const manyView = render(<PlaceableDirectory session={many.session} />);
		const list = manyView.getByRole("list", { name: "地图对象列表" });
		expect(within(list).getAllByRole("button")).toHaveLength(60);
		expect(manyView.getByText("65 个对象")).toBeTruthy();
		fireEvent.click(manyView.getByRole("button", { name: "显示更多（还剩 5 个）" }));
		expect(within(list).getAllByRole("button")).toHaveLength(65);
	});

	test("document updates, deletions and floor changes refresh the list", () => {
		const level = { value: null as string | null };
		const config = defaultMapConfig({
			levels: [{ id: "upper", name: "二楼", bottom: 10, top: 20 }],
		});
		const h = fakeSession({
			docs: {
				tokens: [
					tokenDoc("ground", { name: "旧名", levelId: null }),
					tokenDoc("upper", { name: "上层棋子", levelId: "upper" }),
				],
			},
			config,
			levelId: () => level.value,
		});
		const view = render(<PlaceableDirectory session={h.session} />);
		expect(view.getByRole("button", { name: "定位 旧名" })).toBeTruthy();
		expect(view.queryByRole("button", { name: "定位 上层棋子" })).toBeNull();

		const renamed = tokenDoc("ground", { name: "新名", levelId: null });
		h.setDocs({ tokens: [renamed, tokenDoc("upper", { name: "上层棋子", levelId: "upper" })] });
		h.notify({ type: "docs", collection: "tokens", added: [], updated: [renamed], removedIds: [] });
		expect(view.getByRole("button", { name: "定位 新名" })).toBeTruthy();
		expect(view.queryByRole("button", { name: "定位 旧名" })).toBeNull();

		level.value = "upper";
		h.notify({ type: "reset", levelChanged: true });
		expect(view.getByRole("button", { name: "定位 上层棋子" })).toBeTruthy();
		expect(view.queryByRole("button", { name: "定位 新名" })).toBeNull();

		h.setDocs({ tokens: [] });
		h.notify({ type: "docs", collection: "tokens", added: [], updated: [], removedIds: ["upper"] });
		expect(view.getByText("当前楼层没有可查找的对象")).toBeTruthy();
	});
});

describe("placeable local locate", () => {
	test("locates locally while keeping the target clear of the panel", () => {
		const h = fakeSession({
			docs: { tokens: [tokenDoc("t1", { name: "英雄", x: 100, y: 100 })] },
		});
		const view = render(<PlaceableDirectory session={h.session} />);
		stubPanelRect(view, SIDE_PANEL_RECT);
		fireEvent.click(view.getByRole("button", { name: "定位 英雄" }));
		expect(h.focusOn).toHaveBeenCalledTimes(1);
		expect(h.focusOn.mock.calls[0]).toEqual([{ x: -54, y: 150 }, { scale: 1 }]);
		expect(h.canvasFocus).not.toHaveBeenCalled();
		expect(view.getByText("已定位 英雄")).toBeTruthy();
		expect(h.store.update).not.toHaveBeenCalled();
		expect(h.store.create).not.toHaveBeenCalled();
		expect(h.store.remove).not.toHaveBeenCalled();
		expect(h.sendPing).not.toHaveBeenCalled();
		expect(h.setLayerVisible).not.toHaveBeenCalled();
		expect(h.setSelection).not.toHaveBeenCalled();
		expect(h.setLevelId).not.toHaveBeenCalled();
	});

	test("rechecks hidden layers and deletion before locating", () => {
		const scenarios = [
			{
				create: () =>
					fakeSession({ docs: { tokens: [tokenDoc("t1", { name: "英雄" })] } }),
				change: (h: ReturnType<typeof fakeSession>) => h.setHidden(["tokens"], false),
			},
			{
				create: () =>
					fakeSession({ docs: { tokens: [tokenDoc("t1", { name: "英雄" })] } }),
				change: (h: ReturnType<typeof fakeSession>) => h.setDocs({ tokens: [] }),
			},
		];
		for (const scenario of scenarios) {
			const h = scenario.create();
			const view = render(<PlaceableDirectory session={h.session} />);
			scenario.change(h);
			fireEvent.click(view.getByRole("button", { name: "定位 英雄" }));
			expect(h.focusOn).not.toHaveBeenCalled();
			expect(view.getByText("该对象已不可定位")).toBeTruthy();
			view.unmount();
		}
		const lost = fakeSession({ docs: { tokens: [tokenDoc("t1", { name: "英雄" })] } });
		const lostView = render(<PlaceableDirectory session={lost.session} />);
		lost.setActor(PLAYER);
		lost.notify({ type: "access" });
		expect(lostView.queryByRole("button", { name: "定位 英雄" })).toBeNull();
		expect(lost.focusOn).not.toHaveBeenCalled();
		lostView.unmount();
	});

	async function chooseOption(
		view: RenderResult,
		label: string,
		option: string,
	) {
		fireEvent.keyDown(view.getByRole("combobox", { name: label }), { key: "Enter" });
		fireEvent.click(
			await within(view.baseElement).findByRole("option", { name: option }),
		);
	}

	function openAdvanced(view: RenderResult) {
		const toggle = view.getByRole("button", { name: /高级筛选/ });
		if (toggle.getAttribute("aria-expanded") !== "true") {
			fireEvent.click(toggle);
		}
	}

	test("filters by floor from raw data and locating explicitly switches the GM floor", async () => {
		const config = defaultMapConfig({
			levels: [{ id: "upper", name: "二楼", bottom: 10, top: 20 }],
		});
		const h = fakeSession({
			docs: {
				tokens: [
					tokenDoc("ground", { name: "地面棋子", levelId: null }),
					tokenDoc("upper", { name: "上层棋子", levelId: "upper", x: 200, y: 200 }),
				],
			},
			config,
		});
		const view = render(<PlaceableDirectory session={h.session} />);
		expect(view.getByRole("button", { name: "定位 地面棋子" })).toBeTruthy();
		expect(view.queryByRole("button", { name: "定位 上层棋子" })).toBeNull();
		expect(view.getByRole("combobox", { name: "楼层" }).textContent).toContain("当前楼层");

		await chooseOption(view, "楼层", "二楼");
		expect(view.queryByRole("button", { name: "定位 地面棋子" })).toBeNull();
		expect(view.getByRole("button", { name: "定位 上层棋子" })).toBeTruthy();
		fireEvent.click(view.getByRole("button", { name: "定位 上层棋子" }));
		expect(h.setLevelId).toHaveBeenCalledWith("upper");
		expect(h.focusOn).toHaveBeenCalledTimes(1);
		expect(view.getByText("已定位 上层棋子")).toBeTruthy();

		await chooseOption(view, "楼层", "全部楼层");
		expect(view.getByRole("button", { name: "定位 地面棋子" })).toBeTruthy();
		expect(view.getByRole("button", { name: "定位 上层棋子" })).toBeTruthy();
		fireEvent.click(view.getByRole("button", { name: "定位 地面棋子" }));
		expect(h.setLevelId).toHaveBeenLastCalledWith(null);
		expect(h.focusOn).toHaveBeenCalledTimes(2);

		fireEvent.click(view.getByRole("button", { name: "重置筛选" }));
		expect(view.getByRole("button", { name: "定位 地面棋子" })).toBeTruthy();
		expect(view.queryByRole("button", { name: "定位 上层棋子" })).toBeNull();
	});

	test("keeps advanced filters collapsed with active count and clear entry", async () => {
		const h = fakeSession({
			docs: {
				tokens: [
					tokenDoc("visible", { name: "甲", x: 100, y: 100 }),
					tokenDoc("hidden", { name: "乙", x: 200, y: 200, hidden: true, locked: true }),
				],
				lights: [lightDoc("dark", { luminosity: -0.5 })],
			},
		});
		const view = render(<PlaceableDirectory session={h.session} />);
		expect(view.queryByRole("combobox", { name: "隐藏状态" })).toBeNull();
		expect(view.queryByRole("combobox", { name: "锁定状态" })).toBeNull();
		expect(view.queryByRole("checkbox", { name: "仅当前视野" })).toBeNull();
		expect(view.queryByRole("button", { name: "重置筛选" })).toBeNull();
		const toggle = view.getByRole("button", { name: /高级筛选/ });
		expect(toggle.getAttribute("aria-expanded")).toBe("false");
		expect(toggle.getAttribute("aria-controls")).toBeTruthy();
		expect(view.getByText("查找对象，点按仅在本机定位。")).toBeTruthy();
		expect(view.getByRole("button", { name: "定位 甲" })).toBeTruthy();

		openAdvanced(view);
		expect(view.getByRole("combobox", { name: "隐藏状态" }).textContent).toBe(
			"隐藏：不限",
		);
		expect(view.getByRole("combobox", { name: "锁定状态" }).textContent).toBe(
			"锁定：不限",
		);
		expect(view.getByRole("button", { name: /高级筛选/ }).getAttribute("aria-expanded")).toBe(
			"true",
		);
		await chooseOption(view, "隐藏状态", "隐藏：仅隐藏");
		expect(view.getByRole("button", { name: /高级筛选/ }).textContent).toContain(
			"已启用 1 项",
		);
		expect(view.getByRole("button", { name: "重置筛选" })).toBeTruthy();
		await chooseOption(view, "锁定状态", "锁定：仅锁定");
		expect(view.getByRole("button", { name: /高级筛选/ }).textContent).toContain(
			"已启用 2 项",
		);

		fireEvent.click(view.getByRole("button", { name: /高级筛选/ }));
		expect(view.queryByRole("combobox", { name: "隐藏状态" })).toBeNull();
		expect(view.getByRole("button", { name: /高级筛选/ }).textContent).toContain(
			"已启用 2 项",
		);
		expect(view.getByRole("button", { name: "定位 乙" })).toBeTruthy();
		expect(view.queryByRole("button", { name: "定位 甲" })).toBeNull();

		fireEvent.click(view.getByRole("button", { name: "重置筛选" }));
		expect(view.queryByRole("button", { name: "重置筛选" })).toBeNull();
		expect(view.getByRole("button", { name: /高级筛选/ }).textContent).not.toContain(
			"已启用",
		);
		expect(view.getByRole("button", { name: /高级筛选/ }).getAttribute("aria-expanded")).toBe(
			"false",
		);
		expect(view.getByRole("button", { name: "定位 甲" })).toBeTruthy();
		expect(view.getByRole("button", { name: "定位 乙" })).toBeTruthy();
	});

	test("keeps primary kind and floor filters on one compact row with results visible", () => {
		const config = defaultMapConfig({
			levels: [{ id: "upper", name: "二楼", bottom: 10, top: 20 }],
		});
		const h = fakeSession({
			docs: {
				tokens: [
					tokenDoc("first", { name: "首项", x: 100, y: 100 }),
					tokenDoc("second", { name: "次项", x: 300, y: 300 }),
				],
			},
			config,
		});
		const view = render(<PlaceableDirectory session={h.session} />);
		const kindSelect = view.getByRole("combobox", { name: "对象种类" });
		const levelSelect = view.getByRole("combobox", { name: "楼层" });
		expect(kindSelect.parentElement).toBe(levelSelect.parentElement);
		expect(kindSelect.parentElement?.className).toContain("grid-cols-2");
		expect(view.queryByRole("group", { name: "高级筛选" })).toBeNull();
		expect(view.queryByRole("combobox", { name: "隐藏状态" })).toBeNull();
		expect(view.queryByRole("combobox", { name: "锁定状态" })).toBeNull();
		expect(view.getByRole("button", { name: "定位 首项" })).toBeTruthy();
		expect(view.getByRole("button", { name: "定位 次项" })).toBeTruthy();
		expect(view.queryByRole("button", { name: "重置筛选" })).toBeNull();
	});

	test("filters hidden, locked and kind-specific properties and resets", async () => {
		const h = fakeSession({
			docs: {
				tokens: [
					tokenDoc("visible", { name: "甲", x: 100, y: 100 }),
					tokenDoc("hidden", { name: "乙", x: 200, y: 200, hidden: true, locked: true }),
				],
				lights: [
					lightDoc("dark", { luminosity: -0.5 }),
					lightDoc("lit", { luminosity: 0.4 }),
				],
				walls: [
					wallDoc("lockedDoor", { door: "door", ds: "locked" }),
					wallDoc("plain", { door: "none", ds: "closed" }),
				],
			},
		});
		const view = render(<PlaceableDirectory session={h.session} />);
		expect(view.getByText("6 个对象")).toBeTruthy();
		openAdvanced(view);

		await chooseOption(view, "隐藏状态", "隐藏：仅隐藏");
		expect(view.getByRole("button", { name: "定位 乙" })).toBeTruthy();
		expect(view.queryByRole("button", { name: "定位 甲" })).toBeNull();
		expect(view.getByText("1 个对象")).toBeTruthy();

		await chooseOption(view, "隐藏状态", "隐藏：不限");
		await chooseOption(view, "锁定状态", "锁定：仅锁定");
		expect(view.getByRole("button", { name: "定位 乙" })).toBeTruthy();
		expect(view.getByRole("button", { name: "定位 门（上锁）" })).toBeTruthy();
		expect(view.queryByRole("button", { name: "定位 甲" })).toBeNull();
		expect(view.getByText("2 个对象")).toBeTruthy();

		await chooseOption(view, "锁定状态", "锁定：不限");
		await chooseOption(view, "对象种类", "光源");
		expect(view.getByRole("combobox", { name: "属性条件" })).toBeTruthy();
		await chooseOption(view, "属性条件", "黑暗源");
		expect(view.getByRole("button", { name: "定位 黑暗源" })).toBeTruthy();
		expect(view.queryByRole("button", { name: "定位 光源" })).toBeNull();
		expect(view.getByText("1 个对象")).toBeTruthy();
		expect(view.getByRole("button", { name: /高级筛选/ }).textContent).toContain(
			"已启用 1 项",
		);

		await chooseOption(view, "对象种类", "棋子");
		expect(view.getByRole("combobox", { name: "属性条件" }).textContent).toContain(
			"不限属性",
		);
		expect(view.getByRole("button", { name: "定位 甲" })).toBeTruthy();
		expect(view.getByRole("button", { name: "定位 乙" })).toBeTruthy();

		fireEvent.click(view.getByRole("button", { name: "重置筛选" }));
		expect(view.getByText("6 个对象")).toBeTruthy();
		expect(view.getByRole("combobox", { name: "对象种类" }).textContent).toContain(
			"全部种类",
		);
		expect(view.getByRole("button", { name: /高级筛选/ }).getAttribute("aria-expanded")).toBe(
			"false",
		);
		openAdvanced(view);
		expect(view.getByRole("combobox", { name: "隐藏状态" }).textContent).toBe(
			"隐藏：不限",
		);
		expect(view.getByRole("combobox", { name: "锁定状态" }).textContent).toBe(
			"锁定：不限",
		);
	});

	test("viewport filter updates when the camera pans and zooms", () => {
		const h = fakeSession({
			docs: {
				tokens: [
					tokenDoc("near", { name: "视野内", x: 50, y: 50 }),
					tokenDoc("far", { name: "视野外", x: 900, y: 900 }),
				],
			},
			visible: { x: 0, y: 0, width: 200, height: 200 },
		});
		const view = render(<PlaceableDirectory session={h.session} />);
		expect(view.getByRole("button", { name: "定位 视野内" })).toBeTruthy();
		expect(view.getByRole("button", { name: "定位 视野外" })).toBeTruthy();
		openAdvanced(view);
		fireEvent.click(view.getByRole("checkbox", { name: "仅当前视野" }));
		expect(view.getByText("已启用 1 项")).toBeTruthy();
		expect(view.getByRole("button", { name: "定位 视野内" })).toBeTruthy();
		expect(view.queryByRole("button", { name: "定位 视野外" })).toBeNull();
		h.emitViewport({ x: 800, y: 800, width: 300, height: 300 });
		expect(view.queryByRole("button", { name: "定位 视野内" })).toBeNull();
		expect(view.getByRole("button", { name: "定位 视野外" })).toBeTruthy();
		fireEvent.click(view.getByRole("button", { name: "重置筛选" }));
		expect(view.queryByRole("checkbox", { name: "仅当前视野" })).toBeNull();
		expect(view.getByRole("button", { name: "定位 视野内" })).toBeTruthy();
		openAdvanced(view);
		expect(view.getByRole("checkbox", { name: "仅当前视野" }).getAttribute("aria-checked")).toBe(
			"false",
		);
	});

	test("reports feedback when the target is pinned under the panel near the canvas boundary", () => {
		const h = fakeSession({
			docs: { lights: [lightDoc("l1", { x: -800, y: 400 })] },
			scale: 0.5,
		});
		const onLocate = mock(() => {});
		const view = render(<PlaceableDirectory session={h.session} onLocate={onLocate} />);
		stubPanelRect(view, SIDE_PANEL_RECT);
		fireEvent.click(view.getByRole("button", { name: "定位 光源" }));
		expect(h.focusOn).toHaveBeenCalledTimes(1);
		expect(onLocate).toHaveBeenCalledWith({ x: -800, y: 400 }, true);
		expect(view.getByText("已定位 光源，目标靠近画布边缘")).toBeTruthy();
	});
});
