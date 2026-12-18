import { afterEach, describe, expect, mock, test } from "bun:test";
import { defaultMapConfig, type SceneActor, TokenData } from "@cogm/shared";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { TypedEmitter } from "../src/features/map/engine/emitter";
import type { MapEngineEvents } from "../src/features/map/engine/map-engine";
import type { MapToolMode } from "../src/features/map/engine/tools";
import { EMPTY_LIST } from "../src/features/map/host/types";
import type { MapSession } from "../src/features/map/map-session";
import { RulerController } from "../src/features/map/measure/ruler-controller";
import { TemplateSettings } from "../src/features/map/measure/template-settings";
import { createSceneToolSettings } from "../src/features/map/scene-tools/settings";
import { emptyTempState } from "../src/features/map/store/map-state";
import { createScenePermissions, type SceneDocStoreChange } from "../src/features/map/store/scene-doc-store";
import { SelectToolSettings } from "../src/features/map/tokens/select-tool";
import { MapToolbar } from "../src/features/map/toolbar/map-toolbar";
import type { MapToolbarCapabilities } from "../src/features/map/toolbar/toolbar-model";

afterEach(cleanup);

const GM: SceneActor = { isGm: true, userId: "gm", seatRole: null, characterId: null };
const PLAYER: SceneActor = { isGm: false, userId: "u1", seatRole: "pc", characterId: "pc1" };
const OB: SceneActor = { isGm: false, userId: "u2", seatRole: "ob", characterId: null };

const TEMPLATE_SNAPSHOT = { shape: "circle" } as const;

function fakeSession(
	actor: SceneActor,
	options: { temp?: boolean; allowPlayerDrawings?: boolean; hostKind?: "session" | "module" | "preview" } = {},
) {
	const events = new TypedEmitter<MapEngineEvents>();
	const modeCalls: MapToolMode[] = [];
	const layerCalls: Array<[string, boolean]> = [];
	const config = defaultMapConfig();
	let targets: readonly string[] = [];
	const setSelectionCalls: Array<readonly string[]> = [];
	const engine = {
		events,
		toolMode: "select" as MapToolMode,
		// 只记录调用，不真的切换模式，免得渲染各工具的选项面板
		setToolMode: (mode: MapToolMode) => {
			modeCalls.push(mode);
		},
		getSelection: () => [] as string[],
		setSelection: (ids: readonly string[]) => {
			setSelectionCalls.push(ids);
		},
		getTargets: () => targets,
		setTargets: (ids: readonly string[]) => {
			targets = ids;
			events.emit("targets", { ids });
		},
		getHiddenLayers: () => [] as string[],
		setLayerVisible: (id: string, visible: boolean) => {
			layerCalls.push([id, visible]);
		},
		fitScene: () => undefined,
		viewInfo: () => ({ screen: { width: 1024, height: 768 } }),
		config,
		// 每个变量名解析成不同的颜色（色板用颜色值作 key）
		colors: {
			resolveVar: (name: string) => ({
				color: [...name].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) & 0xffffff, 7),
				alpha: 1,
			}),
		},
	};
	const tempState = emptyTempState();
	const store = {
		kind: "session" as const,
		permissions: createScenePermissions(actor, {
			allowPlayerDrawings: options.allowPlayerDrawings ?? true,
		}),
		temp: options.temp === false ? null : {
			getState: () => tempState,
			subscribe: () => () => undefined,
		},
		subscribe: () => () => undefined,
		getMapConfig: () => config,
		getSceneId: () => "test-map",
		getDocs: () => [],
	};
	const session = {
		engine,
		store,
		selectSettings: new SelectToolSettings(),
		measure: {
			templates: { subscribe: () => () => undefined, getSnapshot: () => TEMPLATE_SNAPSHOT },
		},
		sceneTools: {},
		host: { kind: options.hostKind ?? "session", getRuleId: () => null },
	} as unknown as MapSession;
	return { session, modeCalls, layerCalls, setSelectionCalls, targets: () => targets };
}

function interactiveSession(actor: SceneActor = GM) {
	const result = fakeSession(actor);
	const { session } = result;
	const config = session.engine.config;
	Object.assign(session, {
		sceneTools: createSceneToolSettings(),
		measure: {
			ruler: new RulerController({
				broadcaster: null,
				canBroadcast: () => false,
			}),
			templates: new TemplateSettings(),
			getPolicy: () => null,
			onError: () => {},
		},
	});
	Object.assign(session.host, {
		characters: EMPTY_LIST,
		tokens: { sessionCharacters: null, moduleId: null },
		handouts: { catalog: EMPTY_LIST, granted: EMPTY_LIST },
		config: { save: async () => {} },
	});
	Object.assign(session.store, {
		getSceneName: () => "测试地图",
		getDoc: () => undefined,
		getLevelId: () => null,
		setLevelId: () => {},
	});
	Object.assign(session.engine.colors, {
		get: () => ({ color: "#ffffff", alpha: 1 }),
	});
	Object.assign(session.engine, {
		toolMode: "select",
		setToolMode(mode: MapToolMode) {
			Object.assign(session.engine, { toolMode: mode });
			session.engine.events.emit("tool", { mode });
		},
		canvas: document.createElement("canvas"),
		getView: () => ({ x: 0, y: 0, scale: 1 }),
		getSelection: () => [],
		setSelection: () => {},
		getTargets: () => [],
		setTargets: () => {},
		getHiddenLayers: () => [],
		setLayerVisible: () => {},
		fitScene: () => {},
		focusOn: () => {},
		getVisionPerspective: () => null,
		setVisionPerspective: () => {},
		config,
	});
	return result;
}

function openMore(view: ReturnType<typeof render>) {
	fireEvent.click(view.getByRole("button", { name: "更多工具" }));
}

function names(view: ReturnType<typeof render>): string[] {
	return view.getAllByRole("button").map((button) => button.getAttribute("aria-label") ?? "");
}

function playerMap(actor = PLAYER) {
	const { session, modeCalls } = fakeSession(actor);
	const focusOn = mock(() => {});
	const setSelection = mock(() => {});
	const token = {
		...TokenData.parse({ x: 400, y: 700, characterId: "pc1", name: "秘密名字" }),
		id: "own", hidden: false, sort: 0, createdBy: null,
	};
	const tokens = [token];
	const fog: { mode: "reveal" | "hide"; polygon: number[] }[] = [];
	const listeners = new Set<(change: SceneDocStoreChange) => void>();
	Object.assign(session.store, {
		getDocs: (collection: string) => collection === "tokens" ? tokens : fog,
		subscribe: (listener: (change: SceneDocStoreChange) => void) => {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
	});
	Object.assign(session.engine, {
		focusOn, setSelection,
		canvas: document.createElement("canvas"),
		getView: () => ({ scale: 0.09 }),
		isTokenConcealed: () => false,
		canSeeWorld: () => true,
		getVisibleVision: () => [],
	});
	const notify = (change: SceneDocStoreChange) => act(() => {
		for (const listener of listeners) listener(change);
	});
	return { session, modeCalls, focusOn, setSelection, token, tokens, fog, notify };
}

describe("定位我的棋子", () => {
	test("桌面和抽屉均需主动点击，定位到棋子中心并将一格放大到 48 像素", () => {
		for (const variant of ["rail", "drawer"] as const) {
			const { session, modeCalls, focusOn, setSelection } = playerMap();
			const view = render(<MapToolbar session={session} variant={variant} />);
			expect(names(view).slice(0, 4)).toEqual(["浏览与选择", "定位我的棋子", "指定目标", "标尺"]);
			expect(view.container.textContent).not.toContain("秘密名字");
			const locate = view.getByRole("button", { name: "定位我的棋子" });
			expect(locate.textContent).toBe("我的");
			expect(focusOn).not.toHaveBeenCalled();
			expect(setSelection).not.toHaveBeenCalled();
			openMore(view);
			fireEvent.click(locate);
			expect(view.queryByRole("group", { name: "更多工具" })).toBeNull();
			expect(modeCalls).toEqual(["select"]);
			expect(focusOn).toHaveBeenCalledWith({ x: 450, y: 750 }, { scale: 0.48 });
			expect(setSelection).toHaveBeenCalledWith(["own"]);
			view.unmount();
		}
	});

	test("多枚时优先已选中的己方棋子，保留更大缩放", () => {
		const { session, token, tokens, focusOn, setSelection } = playerMap();
		tokens.push({ ...token, characterId: null, ownerUserIds: ["u1"], id: "second", x: 1200, width: 2 });
		Object.assign(session.engine, { getSelection: () => ["second"], getView: () => ({ scale: 1.25 }) });
		const view = render(<MapToolbar session={session} variant="rail" />);
		fireEvent.click(view.getByRole("button", { name: "定位我的棋子" }));
		expect(focusOn).toHaveBeenCalledWith({ x: 1300, y: 750 }, { scale: 1.25 });
		expect(setSelection).toHaveBeenCalledWith(["second"]);
	});

	test("主持人、观战者、模组、非己方、隐藏或其他楼层棋子不提供入口", () => {
		for (const kind of ["gm", "ob", "module", "other", "hidden", "upper"]) {
			const actor = kind === "gm" ? GM : kind === "ob" ? { ...PLAYER, seatRole: "ob" as const } : PLAYER;
			const { session, token } = playerMap(actor);
			if (kind === "module") Object.assign(session.host, { kind: "module" });
			if (kind === "other") token.characterId = "other";
			if (kind === "hidden") token.hidden = true;
			if (kind === "upper") {
				session.engine.config.levels.push({ id: "up", name: "二楼", bottom: 10, top: 20 });
				Object.assign(token, { levelId: "up" });
			}
			const view = render(<MapToolbar session={session} variant="rail" />);
			expect(names(view)).not.toContain("定位我的棋子");
			view.unmount();
		}
	});

	test("手动迷雾按最后一次揭示或遮蔽更新，动态视野、隐形与图层均限制定位", () => {
		const { session, fog, notify, focusOn } = playerMap();
		const { engine } = session;
		engine.config.fog.enabled = true;
		const view = render(<MapToolbar session={session} variant="drawer" />);
		const locate = () => view.queryByRole("button", { name: "定位我的棋子" });
		const polygon = [400, 700, 500, 700, 500, 800, 400, 800];
		const updateFog = () => notify({ type: "docs", collection: "fogReveals", added: [], updated: [], removedIds: [] });
		expect(locate()).toBeNull();
		fog.push({ mode: "reveal", polygon });
		updateFog();
		const button = view.getByRole("button", { name: "定位我的棋子" });
		fog.push({ mode: "hide", polygon });
		fireEvent.click(button);
		expect(focusOn).not.toHaveBeenCalled();
		updateFog();
		expect(locate()).toBeNull();
		engine.config.fog.enabled = false;
		engine.config.tokenVision = true;
		const vision = () => act(() => engine.events.emit("vision", undefined));
		engine.getVisibleVision = () => null;
		vision();
		expect(locate()).toBeNull();
		engine.getVisibleVision = () => [];
		vision();
		expect(locate()).toBeTruthy();
		engine.canSeeWorld = () => false;
		vision();
		expect(locate()).toBeNull();
		engine.canSeeWorld = () => true;
		engine.isTokenConcealed = () => true;
		vision();
		expect(locate()).toBeNull();
		engine.isTokenConcealed = () => false;
		vision();
		expect(locate()).toBeTruthy();
		engine.getHiddenLayers = () => ["tokens"];
		act(() => engine.events.emit("layers", { hidden: ["tokens"] }));
		expect(locate()).toBeNull();
	});
});

describe("MapToolbar", () => {
	test("GM 的竖条有全部工具模式与面板入口", () => {
		const { session } = fakeSession(GM);
		const view = render(<MapToolbar session={session} variant="rail" />);
		expect(view.getByRole("toolbar", { name: "地图工具栏" }).getAttribute("aria-orientation")).toBe(
			"vertical",
		);
		expect(names(view)).toEqual(["浏览与选择", "无约束移动", "放置 token", "指定目标", "标尺", "地图对象", "更多工具", "收起工具栏"]);
		expect(view.getByRole("button", { name: "放置 token" }).textContent).toContain("放置 token");
		expect(view.getByRole("button", { name: "浏览与选择" }).title).toContain("右键拖动平移");
		openMore(view);
		for (const name of ["测量与标注", "场景编辑", "显示"]) {
			expect(view.getByRole("group", { name })).toBeTruthy();
		}
		for (const name of [
			"测量模板", "绘图", "贴图", "笔记", "迷雾", "墙体", "光源", "环境音", "区域",
			"图层", "场景设置", "指向提示", "显示与画质",
		]) expect(names(view)).toContain(name);
		expect(names(view)).not.toContain("框选");
	});

	test("GM 从主栏或手机更多工具直接搜索对象，Esc 返回入口，切换画布工具关闭目录", () => {
		for (const variant of ["rail", "drawer"] as const) {
			const { session } = fakeSession(GM);
			const view = render(<MapToolbar session={session} variant={variant} />);
			const showDirectory = () => {
				if (variant === "drawer") openMore(view);
				fireEvent.click(view.getByRole("button", { name: "地图对象" }));
				return view.getByRole("searchbox");
			};
			const search = showDirectory();
			expect(document.activeElement).toBe(search);
			fireEvent.keyDown(search, { key: "Escape" });
			expect(view.queryByRole("searchbox")).toBeNull();
			expect(document.activeElement).toBe(view.getByRole("button", {
				name: variant === "rail" ? "地图对象" : "更多工具",
			}));
			showDirectory();
			act(() => session.engine.events.emit("tool", { mode: "select" }));
			expect(view.queryByRole("searchbox")).toBeNull();
			view.unmount();
		}
	});

	test("玩家只看到被允许的工具和显示设置", () => {
		const { session } = fakeSession(PLAYER);
		const view = render(<MapToolbar session={session} variant="rail" />);
		expect(names(view)).toEqual(["浏览与选择", "指定目标", "标尺", "更多工具", "收起工具栏"]);
		openMore(view);
		expect(names(view)).toEqual([
			"浏览与选择",
			"指定目标",
			"标尺",
			"更多工具",
			"收起工具栏",
			"关闭面板",
			"测量模板",
			"绘图",
			"指向提示",
			"图层",
			"显示与画质",
		]);
	});

	test("GM 关闭玩家绘图后，玩家的工具栏里没有绘图", () => {
		const { session } = fakeSession(PLAYER, { allowPlayerDrawings: false });
		const view = render(<MapToolbar session={session} variant="rail" />);
		openMore(view);
		expect(names(view)).not.toContain("绘图");
		expect(names(view)).toContain("标尺");
	});

	test("能力配置收窄入口：模组编辑器式的嵌入没有 ping 与放置，也没有框选", () => {
		const { session } = fakeSession(GM, { temp: false });
		const capabilities: MapToolbarCapabilities = {
			modes: ["ruler", "tile", "note"],
			panels: ["layers", "scene"],
			boxSelect: false,
		};
		const view = render(
			<MapToolbar session={session} variant="rail" capabilities={capabilities} />,
		);
		openMore(view);
		expect(names(view)).toEqual([
			"浏览与选择",
			"标尺",
			"更多工具",
			"收起工具栏",
			"关闭面板",
			"笔记",
			"贴图",
			"场景设置",
			"图层",
		]);
	});

	test("点击模式按钮切换引擎的交互模式", () => {
		const { session, modeCalls } = fakeSession(GM);
		const view = render(<MapToolbar session={session} variant="rail" />);
		fireEvent.click(view.getByRole("button", { name: "标尺" }));
		openMore(view);
		fireEvent.click(view.getByRole("button", { name: "迷雾" }));
		expect(modeCalls).toEqual(["ruler", "fog"]);
	});

	const morePanels = [
		"测量模板",
		"绘图",
		"贴图",
		"笔记",
		"迷雾",
		"墙体",
		"光源",
		"区域",
		"图层",
		"场景设置",
		"指向提示",
		"显示与画质",
	] as const;

	for (const variant of ["rail", "drawer"] as const) {
		test(`${variant} 的更多工具子面板都返回更多工具而不是折叠`, () => {
			for (const label of morePanels) {
				const { session } = interactiveSession();
				const view = render(<MapToolbar session={session} variant={variant} />);
				openMore(view);
				fireEvent.click(view.getByRole("button", { name: label }));
				const back = view.getByRole("button", { name: "返回更多工具" });
				expect(view.queryByRole("button", { name: "收起选项" })).toBeNull();
				expect(view.queryByRole("button", { name: "收起面板" })).toBeNull();
				expect(view.queryByRole("button", { name: "展开面板" })).toBeNull();

				fireEvent.click(back);
				expect(view.getByRole("group", { name: "更多工具" })).toBeTruthy();
				expect(session.engine.toolMode).toBe("select");

				fireEvent.click(view.getByRole("button", { name: label }));
				expect(view.getByRole("button", { name: "返回更多工具" })).toBeTruthy();
				view.unmount();
			}
		});
	}

	test("直接打开的工具面板不显示返回更多工具，关闭后回到选择模式", () => {
		const { session } = interactiveSession();
		const view = render(<MapToolbar session={session} variant="rail" />);
		fireEvent.click(view.getByRole("button", { name: "标尺" }));
		expect(view.getByRole("group", { name: "标尺" })).toBeTruthy();
		expect(view.queryByRole("button", { name: "返回更多工具" })).toBeNull();

		fireEvent.click(view.getByRole("button", { name: "退出并回到选择" }));
		expect(session.engine.toolMode).toBe("select");
		expect(view.queryByRole("group", { name: "标尺" })).toBeNull();
	});

	test("桌面直接切楼层，抽屉可从更多工具切楼层，玩家不可切换", () => {
		const config = defaultMapConfig({ levels: [{ id: "up", name: "二楼", bottom: 10, top: 20 }] });
		for (const variant of ["rail", "drawer"] as const) {
			const { session } = fakeSession(GM);
			session.store.getMapConfig = () => config;
			const view = render(<MapToolbar session={session} variant={variant} />);
			if (variant === "drawer") openMore(view);
			expect(view.getByRole("combobox", { name: "当前楼层" })).toBeTruthy();
			const player = fakeSession(PLAYER);
			player.session.store.getMapConfig = () => config;
			view.rerender(<MapToolbar session={player.session} variant={variant} />);
			expect(view.queryByRole("combobox", { name: "当前楼层" })).toBeNull();
			view.unmount();
		}
	});

	test("当前工具在次级菜单和折叠时仍显示名称", () => {
		const { session } = fakeSession(GM);
		Object.assign(session.engine, { toolMode: "align" });
		const view = render(<MapToolbar session={session} variant="drawer" />);
		expect(view.getByRole("button", { name: "更多工具" }).textContent).toBe("两点对齐");
		fireEvent.click(view.getByRole("button", { name: "收起工具栏" }));
		expect(view.getByRole("button", { name: "展开工具栏" }).textContent).toBe("两点对齐");
	});

	test("图层入口打开面板，开关只改引擎的本机图层显示；面板可关闭", () => {
		const { session, layerCalls } = fakeSession(GM);
		const view = render(<MapToolbar session={session} variant="rail" />);
		openMore(view);
		fireEvent.click(view.getByRole("button", { name: "图层" }));
		expect(view.getByRole("group", { name: "图层" })).toBeTruthy();

		fireEvent.click(view.getByRole("switch", { name: "网格" }));
		expect(layerCalls).toEqual([["grid", false]]);
		// 贴图开关同时作用于 token 上下两层
		fireEvent.click(view.getByRole("switch", { name: "贴图" }));
		expect(layerCalls.slice(1)).toEqual([
			["tilesBelow", false],
			["tilesOverhead", false],
		]);
		// GM 有迷雾开关
		expect(view.getByRole("switch", { name: "迷雾" })).toBeTruthy();

		fireEvent.click(view.getByRole("button", { name: "关闭面板" }));
		expect(view.queryByRole("group", { name: "图层" })).toBeNull();
	});

	test("图层面板可按保存的中心和比例回到本机初始视角", () => {
		const { session } = fakeSession(PLAYER);
		const focusOn = mock(() => {});
		Object.assign(session.engine, { focusOn });
		session.store.getMapConfig = () => defaultMapConfig({ initialView: { x: 505, y: 217, scale: 0.6 } });
		const view = render(<MapToolbar session={session} variant="rail" />);
		openMore(view);
		fireEvent.click(view.getByRole("button", { name: "图层" }));
		fireEvent.click(view.getByRole("button", { name: "回到初始视角" }));
		expect(focusOn).toHaveBeenCalledWith({ x: 505, y: 217 }, { scale: 0.6 });
	});

	test("玩家的图层面板里没有迷雾开关", () => {
		const { session } = fakeSession(PLAYER);
		const view = render(<MapToolbar session={session} variant="rail" />);
		openMore(view);
		fireEvent.click(view.getByRole("button", { name: "图层" }));
		expect(view.getByRole("switch", { name: "网格" })).toBeTruthy();
		expect(view.queryByRole("switch", { name: "迷雾" })).toBeNull();
	});

	test("场景设置面板显示当前网格并只对 GM 开放", () => {
		const { session } = fakeSession(GM);
		const view = render(<MapToolbar session={session} variant="rail" />);
		openMore(view);
		fireEvent.click(view.getByRole("button", { name: "场景设置" }));
		const panel = view.getByRole("group", { name: "场景设置" });
		expect(panel.textContent).toContain("网格类型");
		expect(view.getByRole("combobox", { name: "天气" }).textContent).toBe("无");
		expect((view.getByLabelText("距离单位") as HTMLInputElement).value).toBe("ft");
	});

	test("底部抽屉形态：同一批按钮，可收起成一个按钮再展开", () => {
		const { session } = fakeSession(PLAYER);
		const view = render(<MapToolbar session={session} variant="drawer" />);
		expect(view.getByRole("toolbar", { name: "地图工具栏" }).getAttribute("aria-orientation")).toBe(
			"horizontal",
		);
		expect(names(view)).toContain("标尺");

		fireEvent.click(view.getByRole("button", { name: "收起工具栏" }));
		expect(names(view)).toEqual(["展开工具栏"]);
		fireEvent.click(view.getByRole("button", { name: "展开工具栏" }));
		openMore(view);
		expect(names(view)).toContain("测量模板");
	});

	test("浮动内容竖条形态在右侧工作区，抽屉形态在工具条上方", () => {
		const rail = fakeSession(GM);
		const railView = render(
			<MapToolbar session={rail.session} variant="rail" floating={<div data-testid="floating" />} />,
		);
		const toolbar = railView.getByRole("toolbar", { name: "地图工具栏" });
		const railFloating = railView.getByTestId("floating");
		expect(toolbar.contains(railFloating)).toBe(false);
		railView.unmount();

		const drawer = fakeSession(GM);
		const drawerView = render(
			<MapToolbar session={drawer.session} variant="drawer" floating={<div data-testid="floating" />} />,
		);
		const bar = drawerView.getByRole("toolbar", { name: "地图工具栏" });
		const drawerFloating = drawerView.getByTestId("floating");
		// 浮动内容在 DOM 里先于工具条，视觉上叠在它上方
		expect(
			drawerFloating.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
	});
});

describe("触控与键盘", () => {
	test("触屏保留单指框选开关，并遵守宿主开关", () => {
		const original = window.matchMedia;
		window.matchMedia = (query: string) => {
			const result = original.call(window, query);
			Object.defineProperty(result, "matches", { value: query === "(pointer: coarse)" });
			return result;
		};
		try {
			const { session } = fakeSession(GM);
			const updates: boolean[] = [];
			session.selectSettings.setBoxMode = (on) => { updates.push(on); };
			const view = render(<MapToolbar session={session} variant="drawer" />);
			fireEvent.click(view.getByRole("button", { name: "框选" }));
			expect(updates).toEqual([true]);
			openMore(view);
			expect(view.getByText(/单指拖动空白处平移/)).toBeTruthy();
			view.rerender(<MapToolbar session={session} variant="drawer" capabilities={{ boxSelect: false }} />);
			expect(view.queryByRole("button", { name: "框选" })).toBeNull();
			view.unmount();

			const player = render(<MapToolbar session={playerMap().session} variant="drawer" />);
			expect(names(player)).toEqual([
				"浏览与选择", "定位我的棋子", "指定目标", "标尺", "框选", "更多工具", "收起工具栏",
			]);
		} finally {
			window.matchMedia = original;
		}
	});

	test("目标模式：OB 与非团内宿主不显示；GM/PC 可进入、查看旁白提示并清空目标且不改选择", () => {
		for (const { actor, hostKind } of [
			{ actor: OB, hostKind: "session" as const },
			{ actor: GM, hostKind: "module" as const },
			{ actor: GM, hostKind: "preview" as const },
		]) {
			const { session } = fakeSession(actor, { hostKind });
			const view = render(<MapToolbar session={session} variant="rail" />);
			expect(names(view)).not.toContain("指定目标");
			view.unmount();
		}

		const { session, modeCalls, setSelectionCalls, targets } = fakeSession(PLAYER);
		Object.assign(session.engine, {
			toolMode: "target" as MapToolMode,
			getSelection: () => ["own"],
		});
		session.engine.setTargets(["e1", "e2"]);
		const view = render(<MapToolbar session={session} variant="drawer" />);

		const targetButton = view.getByRole("button", { name: "指定目标" });
		expect(targetButton.textContent).toBe("目标");
		expect(targetButton.getAttribute("aria-pressed")).toBe("true");
		expect(targetButton.getAttribute("aria-description")).toContain("点击棋子替换或取消目标");
		// 目标模式为主栏按钮，不误亮「更多工具」，也不显示「取消选择」以免误清移动选择
		expect(view.getByRole("button", { name: "更多工具" }).getAttribute("aria-pressed")).toBe("false");
		expect(view.queryByRole("button", { name: "取消选择" })).toBeNull();

		const panel = view.getByRole("group", { name: "指定目标" });
		expect(panel.textContent).toContain("已指定 2 个目标");
		const additiveToggle = view.getByRole("button", { name: "多选追加" });
		expect(additiveToggle.getAttribute("aria-pressed")).toBe("false");
		fireEvent.click(additiveToggle);
		expect(additiveToggle.getAttribute("aria-pressed")).toBe("true");
		expect(session.selectSettings.targetAdditive).toBe(true);
		fireEvent.click(view.getByRole("button", { name: "清空目标" }));
		expect(targets()).toEqual([]);
		expect(setSelectionCalls).toEqual([]);
		expect(panel.textContent).toContain("未指定目标");

		// 窄屏画布下隐藏长说明段落，保留紧凑计数、多选追加与清空按钮不遮地图
		Object.assign(session.engine, {
			viewInfo: () => ({ screen: { width: 360, height: 420 } }),
		});
		act(() => {
			session.engine.events.emit("viewport", {
				screen: { width: 360, height: 420 },
			} as never);
		});
		expect(panel.textContent).not.toContain("退出目标模式自动关闭");
		expect(additiveToggle.getAttribute("aria-pressed")).toBe("true");

		// 收起工具栏时显示当前目标工具名与旁白描述
		fireEvent.click(view.getByRole("button", { name: "收起工具栏" }));
		const expand = view.getByRole("button", { name: "展开工具栏" });
		expect(expand.textContent).toBe("指定目标");
		expect(expand.getAttribute("aria-description")).toBe("当前工具为指定目标");
		fireEvent.click(expand);

		// 再次点击目标按钮退出回选择模式
		fireEvent.click(view.getByRole("button", { name: "指定目标" }));
		expect(modeCalls.at(-1)).toBe("select");
	});

	test("触屏目标模式下切换框选保持在目标模式并给出触屏旁白提示", () => {
		const original = window.matchMedia;
		window.matchMedia = (query: string) => {
			const result = original.call(window, query);
			Object.defineProperty(result, "matches", { value: query === "(pointer: coarse)" });
			return result;
		};
		try {
			const { session, modeCalls } = fakeSession(PLAYER);
			Object.assign(session.engine, { toolMode: "target" as MapToolMode });
			const boxUpdates: boolean[] = [];
			session.selectSettings.setBoxMode = (on) => {
				boxUpdates.push(on);
			};
			const view = render(<MapToolbar session={session} variant="drawer" />);
			expect(view.getByRole("button", { name: "指定目标" }).getAttribute("aria-description")).toContain(
				"双指缩放平移",
			);
			fireEvent.click(view.getByRole("button", { name: "框选" }));
			expect(modeCalls).toEqual([]);
			expect(boxUpdates).toEqual([true]);
		} finally {
			window.matchMedia = original;
		}
	});

	test("键盘可收起更多工具，焦点回到原入口", () => {
		const { session } = fakeSession(GM);
		const view = render(<MapToolbar session={session} variant="drawer" />);
		openMore(view);
		fireEvent.keyDown(view.getByRole("button", { name: "笔记" }), { key: "Escape" });
		expect(view.queryByRole("button", { name: "笔记" })).toBeNull();
		expect(document.activeElement).toBe(view.getByRole("button", { name: "更多工具" }));
	});
});
