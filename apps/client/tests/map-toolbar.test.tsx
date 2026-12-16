import { afterEach, describe, expect, test } from "bun:test";
import { defaultMapConfig, type SceneActor } from "@cogm/shared";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { TypedEmitter } from "../src/features/map/engine/emitter";
import type { MapEngineEvents } from "../src/features/map/engine/map-engine";
import type { MapToolMode } from "../src/features/map/engine/tools";
import type { MapSession } from "../src/features/map/map-session";
import { createScenePermissions } from "../src/features/map/store/scene-doc-store";
import { MapToolbar } from "../src/features/map/toolbar/map-toolbar";
import type { MapToolbarCapabilities } from "../src/features/map/toolbar/toolbar-model";

afterEach(cleanup);

const GM: SceneActor = { isGm: true, userId: "gm", seatRole: null, characterId: null };
const PLAYER: SceneActor = { isGm: false, userId: "u1", seatRole: "pc", characterId: "pc1" };

const TEMPLATE_SNAPSHOT = { shape: "circle" } as const;

function fakeSession(actor: SceneActor, options: { temp?: boolean; allowPlayerDrawings?: boolean } = {}) {
	const events = new TypedEmitter<MapEngineEvents>();
	const modeCalls: MapToolMode[] = [];
	const layerCalls: Array<[string, boolean]> = [];
	const config = defaultMapConfig();
	const engine = {
		events,
		toolMode: "select" as MapToolMode,
		// 只记录调用，不真的切换模式，免得渲染各工具的选项面板
		setToolMode: (mode: MapToolMode) => {
			modeCalls.push(mode);
		},
		getSelection: () => [] as string[],
		setSelection: () => undefined,
		getHiddenLayers: () => [] as string[],
		setLayerVisible: (id: string, visible: boolean) => {
			layerCalls.push([id, visible]);
		},
		fitScene: () => undefined,
		config,
		// 每个变量名解析成不同的颜色（色板用颜色值作 key）
		colors: {
			resolveVar: (name: string) => ({
				color: [...name].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) & 0xffffff, 7),
				alpha: 1,
			}),
		},
	};
	const store = {
		kind: "session" as const,
		permissions: createScenePermissions(actor, {
			allowPlayerDrawings: options.allowPlayerDrawings ?? true,
		}),
		temp: options.temp === false ? null : {},
		subscribe: () => () => undefined,
		getMapConfig: () => config,
		getSceneId: () => "test-map",
		getDocs: () => [],
	};
	const session = {
		engine,
		store,
		selectSettings: { boxMode: false, subscribe: () => () => undefined, setBoxMode: () => undefined },
		measure: {
			templates: { subscribe: () => () => undefined, getSnapshot: () => TEMPLATE_SNAPSHOT },
		},
		sceneTools: {},
		host: { kind: "session", getRuleId: () => null },
	} as unknown as MapSession;
	return { session, modeCalls, layerCalls };
}

function names(view: ReturnType<typeof render>): string[] {
	return view.getAllByRole("button").map((button) => button.getAttribute("aria-label") ?? "");
}

describe("MapToolbar", () => {
	test("GM 的竖条有全部工具模式与面板入口", () => {
		const { session } = fakeSession(GM);
		const view = render(<MapToolbar session={session} variant="rail" />);
		expect(view.getByRole("toolbar", { name: "地图工具栏" }).getAttribute("aria-orientation")).toBe(
			"vertical",
		);
		expect(names(view)).toEqual([
			"浏览与选择",
			"放置 token",
			"标尺",
			"测量模板",
			"绘图",
			"贴图",
			"笔记",
			"迷雾",
			"墙体",
			"光源",
			"环境音",
			"区域",
			"框选",
			"图层",
			"场景设置",
			"指向提示",
			"显示与画质",
		]);
	});

	test("玩家只有被允许的子集：没有贴图 / 笔记 / 迷雾 / 场景设置 / 放置", () => {
		const { session } = fakeSession(PLAYER);
		const view = render(<MapToolbar session={session} variant="rail" />);
		expect(names(view)).toEqual([
			"浏览与选择",
			"标尺",
			"测量模板",
			"绘图",
			"框选",
			"图层",
			"指向提示",
			"显示与画质",
		]);
	});

	test("GM 关闭玩家绘图后，玩家的工具栏里没有绘图", () => {
		const { session } = fakeSession(PLAYER, { allowPlayerDrawings: false });
		const view = render(<MapToolbar session={session} variant="rail" />);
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
		expect(names(view)).toEqual(["浏览与选择", "标尺", "贴图", "笔记", "图层", "场景设置"]);
	});

	test("点击模式按钮切换引擎的交互模式", () => {
		const { session, modeCalls } = fakeSession(GM);
		const view = render(<MapToolbar session={session} variant="rail" />);
		fireEvent.click(view.getByRole("button", { name: "标尺" }));
		fireEvent.click(view.getByRole("button", { name: "迷雾" }));
		expect(modeCalls).toEqual(["ruler", "fog"]);
	});

	test("图层入口打开面板，开关只改引擎的本机图层显示；面板可关闭", () => {
		const { session, layerCalls } = fakeSession(GM);
		const view = render(<MapToolbar session={session} variant="rail" />);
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

	test("玩家的图层面板里没有迷雾开关", () => {
		const { session } = fakeSession(PLAYER);
		const view = render(<MapToolbar session={session} variant="rail" />);
		fireEvent.click(view.getByRole("button", { name: "图层" }));
		expect(view.getByRole("switch", { name: "网格" })).toBeTruthy();
		expect(view.queryByRole("switch", { name: "迷雾" })).toBeNull();
	});

	test("场景设置面板显示当前网格并只对 GM 开放", () => {
		const { session } = fakeSession(GM);
		const view = render(<MapToolbar session={session} variant="rail" />);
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
