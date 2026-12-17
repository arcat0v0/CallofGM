import { afterEach, describe, expect, mock, test } from "bun:test";
import {
	defaultMapConfig,
	describeLevelInitialView,
	emptySceneDocs,
	MapConfig,
	mapConfigForLevel,
	resolveLevelInitialView,
	type SceneLevelId,
	withLevelInitialView,
} from "@cogm/shared";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { ScenePrivatePreviewDialog } from "../src/features/gm-console/scene-private-preview";
import type { SceneOption } from "../src/features/gm-console/scene-options";
import { TypedEmitter } from "../src/features/map/engine/emitter";
import type { MapLayerId } from "../src/features/map/engine/layers";
import { MapEngine, type MapEngineEvents } from "../src/features/map/engine/map-engine";
import { initialViewState } from "../src/features/map/engine/view";
import type { MapCanvasProps } from "../src/features/map/map-canvas";
import type { MapSession } from "../src/features/map/map-session";
import { LevelSceneDocStore } from "../src/features/map/store/level-scene-doc-store";
import {
	createScenePermissions,
	type SceneDocStoreChange,
} from "../src/features/map/store/scene-doc-store";
import { LayersPanel } from "../src/features/map/toolbar/layers-panel";
import { SceneConfigPanel } from "../src/features/map/toolbar/scene-config-panel";

afterEach(cleanup);

describe("楼层逐层初始视角：shared zod 协议与旧地图兼容回退", () => {
	test("旧地图全局 initialView 作为各楼层兼容回退，新字段可选解析", () => {
		const legacy = MapConfig.parse({
			initialView: { x: 300, y: 200, scale: 1.2 },
			levels: [
				{ id: "f2", name: "二楼", bottom: 10, top: 20 },
				{ id: "f3", name: "三楼", bottom: 20, top: 30 },
			],
		});
		expect(legacy.baseInitialView).toBeUndefined();
		expect(legacy.levels[0]?.initialView).toBeUndefined();

		// 基底与各层均兼容回退到全局 initialView
		expect(describeLevelInitialView(legacy, null)).toEqual({
			view: { x: 300, y: 200, scale: 1.2 },
			source: "fallback",
		});
		expect(describeLevelInitialView(legacy, "f2")).toEqual({
			view: { x: 300, y: 200, scale: 1.2 },
			source: "fallback",
		});
		expect(mapConfigForLevel(legacy, "f2").initialView).toEqual({
			x: 300,
			y: 200,
			scale: 1.2,
		});
	});

	test("保存或清除任意一层视角绝不覆盖其他楼层、网格与全局设置", () => {
		const initial = defaultMapConfig({
			grid: { size: 70, distance: 10, units: "m", color: "#123456", alpha: 0.5, offsetX: 3, offsetY: 4, type: "square" },
			initialView: { x: 100, y: 120, scale: 1 },
			tokenVision: true,
			levels: [
				{ id: "f2", name: "二楼", bottom: 10, top: 20 },
				{ id: "f3", name: "三楼", bottom: 20, top: 30, initialView: { x: 900, y: 800, scale: 2 } },
			],
		});

		// 1. 保存二楼视角：基底回退、三楼、网格、全局 initialView 均不受影响
		const afterF2 = withLevelInitialView(initial, "f2", { x: 500, y: 400, scale: 1.5 });
		expect(MapConfig.safeParse(afterF2).success).toBe(true);
		expect(afterF2.grid).toEqual(initial.grid);
		expect(afterF2.tokenVision).toBe(true);
		expect(afterF2.initialView).toEqual(initial.initialView);
		expect(resolveLevelInitialView(afterF2, null)).toEqual({ x: 100, y: 120, scale: 1 });
		expect(resolveLevelInitialView(afterF2, "f2")).toEqual({ x: 500, y: 400, scale: 1.5 });
		expect(resolveLevelInitialView(afterF2, "f3")).toEqual({ x: 900, y: 800, scale: 2 });

		// 2. 保存基底视角：写入 baseInitialView，不覆盖全局 initialView 与二/三楼
		const afterGround = withLevelInitialView(afterF2, null, { x: 250, y: 180, scale: 0.9 });
		expect(afterGround.initialView).toEqual(initial.initialView);
		expect(afterGround.baseInitialView).toEqual({ x: 250, y: 180, scale: 0.9 });
		expect(resolveLevelInitialView(afterGround, null)).toEqual({ x: 250, y: 180, scale: 0.9 });
		expect(resolveLevelInitialView(afterGround, "f2")).toEqual({ x: 500, y: 400, scale: 1.5 });
		expect(resolveLevelInitialView(afterGround, "f3")).toEqual({ x: 900, y: 800, scale: 2 });

		// 3. 清除二楼视角：二楼变为显式自适应（null -> undefined），不回退全局，且基底/三楼保持不变
		const afterClearF2 = withLevelInitialView(afterGround, "f2", null);
		expect(describeLevelInitialView(afterClearF2, "f2")).toEqual({
			view: undefined,
			source: "fit",
		});
		expect(mapConfigForLevel(afterClearF2, "f2").initialView).toBeUndefined();
		expect(resolveLevelInitialView(afterClearF2, null)).toEqual({ x: 250, y: 180, scale: 0.9 });
		expect(resolveLevelInitialView(afterClearF2, "f3")).toEqual({ x: 900, y: 800, scale: 2 });

		// 4. 清除基底视角：基底显式自适应，三楼与全局 initialView 保持不变
		const afterClearGround = withLevelInitialView(afterClearF2, null, null);
		expect(describeLevelInitialView(afterClearGround, null)).toEqual({
			view: undefined,
			source: "fit",
		});
		expect(afterClearGround.initialView).toEqual(initial.initialView);
		expect(resolveLevelInitialView(afterClearGround, "f3")).toEqual({ x: 900, y: 800, scale: 2 });

		// 5. 新建多层地图（无全局 initialView）：保存基底不会污染未设置的二楼
		const fresh = defaultMapConfig({
			levels: [{ id: "f2", name: "二楼", bottom: 10, top: 20 }],
		});
		const freshGround = withLevelInitialView(fresh, null, { x: 400, y: 300, scale: 1.25 });
		expect(resolveLevelInitialView(freshGround, null)).toEqual({ x: 400, y: 300, scale: 1.25 });
		expect(resolveLevelInitialView(freshGround, "f2")).toBeUndefined();

		// 6. 未知楼层 ID 安全无操作
		expect(withLevelInitialView(freshGround, "deleted-level", { x: 1, y: 2, scale: 1 })).toBe(freshGround);
	});
});

function createPanelSession(initialConfig: MapConfig, isGm = true) {
	const events = new TypedEmitter<MapEngineEvents>();
	const storeListeners = new Set<(c: SceneDocStoreChange) => void>();
	let config = initialConfig;
	let levelId: SceneLevelId = null;
	let view = { center: { x: 640, y: 420 }, scale: 1.4 };
	const focusOn = mock(() => {});
	const fitScene = mock(() => {});
	const savedConfigs: MapConfig[] = [];

	const notify = (change: SceneDocStoreChange) => {
		for (const listener of [...storeListeners]) listener(change);
	};

	const session = {
		host: { kind: "session" as const, getRuleId: () => "coc7e" },
		store: {
			kind: "session" as const,
			permissions: createScenePermissions(
				{ isGm, userId: "u1", seatRole: isGm ? null : "pc", characterId: isGm ? null : "c1" },
				{ allowPlayerDrawings: true },
			),
			getSceneId: () => "ss-1",
			getMapConfig: () => config,
			getLevelId: () => levelId,
			setLevelId: (next: SceneLevelId) => {
				levelId = next;
				notify({ type: "reset", levelChanged: true });
			},
			getDocs: () => [],
			subscribe: (listener: (c: SceneDocStoreChange) => void) => {
				storeListeners.add(listener);
				return () => storeListeners.delete(listener);
			},
		},
		engine: {
			events,
			colors: { resolveVar: () => "#ffffff" },
			getView: () => view,
			getHiddenLayers: () => [] as readonly MapLayerId[],
			setLayerVisible: () => {},
			focusOn,
			fitScene,
		},
	} as unknown as MapSession;

	const saveConfig = async (next: MapConfig) => {
		const previous = config;
		config = next;
		savedConfigs.push(next);
		notify({ type: "config", config: next, previous });
	};

	return {
		session,
		savedConfigs,
		focusOn,
		fitScene,
		saveConfig,
		setView(next: { center: { x: number; y: number }; scale: number }) {
			view = next;
		},
		setLevel(next: SceneLevelId) {
			act(() => {
				levelId = next;
				notify({ type: "reset", levelChanged: true });
			});
		},
		getConfig: () => config,
	};
}

describe("SceneConfigPanel 与 LayersPanel 逐层初始视角交互", () => {
	test("GM 在场景设置中逐层保存与清除当前层视角，不强制移动镜头，LayersPanel 按当前层回退", async () => {
		const initial = defaultMapConfig({
			initialView: { x: 100, y: 100, scale: 1 },
			levels: [
				{ id: "f2", name: "二楼走廊", bottom: 10, top: 20 },
				{ id: "f3", name: "屋顶", bottom: 20, top: 30, initialView: { x: 880, y: 660, scale: 0.75 } },
			],
		});
		const h = createPanelSession(initial, true);

		const cfgView = render(<SceneConfigPanel session={h.session} saveConfig={h.saveConfig} />);
		expect(cfgView.getByText("当前楼层：地面")).toBeTruthy();
		expect(cfgView.getByRole("status").textContent).toContain("沿用全局视角");

		// 切到二楼，保存二楼独立视角
		h.setLevel("f2");
		expect(cfgView.getByText("当前楼层：二楼走廊")).toBeTruthy();
		h.setView({ center: { x: 512, y: 384 }, scale: 1.5 });
		fireEvent.click(cfgView.getByRole("button", { name: "保存当前视角" }));
		await waitFor(() => expect(h.savedConfigs).toHaveLength(1));

		expect(resolveLevelInitialView(h.getConfig(), "f2")).toEqual({ x: 512, y: 384, scale: 1.5 });
		// 基底与三楼均未被覆盖，且保存不强制移动镜头
		expect(resolveLevelInitialView(h.getConfig(), null)).toEqual({ x: 100, y: 100, scale: 1 });
		expect(resolveLevelInitialView(h.getConfig(), "f3")).toEqual({ x: 880, y: 660, scale: 0.75 });
		expect(h.focusOn).not.toHaveBeenCalled();

		// LayersPanel 在各层分别回到正确的初始视角
		const layersView = render(<LayersPanel session={h.session} />);
		fireEvent.click(layersView.getByRole("button", { name: "回到初始视角" }));
		expect(h.focusOn).toHaveBeenLastCalledWith({ x: 512, y: 384 }, { scale: 1.5 });

		h.setLevel("f3");
		fireEvent.click(layersView.getByRole("button", { name: "回到初始视角" }));
		expect(h.focusOn).toHaveBeenLastCalledWith({ x: 880, y: 660 }, { scale: 0.75 });

		// 切回二楼清除二楼视角 -> 二楼变为自适应，LayersPanel 隐藏“回到初始视角”
		h.setLevel("f2");
		fireEvent.click(cfgView.getByRole("button", { name: "恢复自适应" }));
		await waitFor(() => expect(h.savedConfigs).toHaveLength(2));
		expect(cfgView.getByRole("status").textContent).toBe("自动适应整张地图");
		expect(layersView.queryByRole("button", { name: "回到初始视角" })).toBeNull();

		// 切回地面：地面仍保留兼容全局视角
		h.setLevel(null);
		fireEvent.click(layersView.getByRole("button", { name: "回到初始视角" }));
		expect(h.focusOn).toHaveBeenLastCalledWith({ x: 100, y: 100 }, { scale: 1 });
	});
});

describe("MapEngine 切层相机切换策略与独立预览楼层初始视角", () => {
	test("MapEngine 仅在实际切层且涉及楼层初始视角或画布尺寸变化时重置视角，配置回写不强制移动镜头", () => {
		const multiConfig = defaultMapConfig({
			canvas: { width: 2000, height: 1500 },
			baseInitialView: { x: 300, y: 250, scale: 1.2 },
			levels: [
				{ id: "f2", name: "二楼", bottom: 10, top: 20, initialView: { x: 1400, y: 900, scale: 1.8 } },
				{ id: "f3", name: "三楼", bottom: 20, top: 30 },
			],
		});
		let currentLevel: SceneLevelId = null;
		let appliedView = initialViewState(mapConfigForLevel(multiConfig, null), { width: 800, height: 600 });
		const fakeEngine = Object.create(MapEngine.prototype) as {
			destroyed: boolean;
			currentConfig: MapConfig;
			currentLevelId: SceneLevelId;
			canvasRect: { x: number; y: number; width: number; height: number };
			selection: readonly string[];
			targetIds: readonly string[];
			hoverId: string | null;
			mounted: Map<string, never>;
			scheduler: { invalidate: () => void };
			store: {
				getLevelId: () => SceneLevelId;
				getMapConfig: () => MapConfig;
				getDoc: () => undefined;
			};
			setVisionPerspective: () => void;
			setSelection: () => void;
			setTargets: () => void;
			setHover: () => void;
			getView: () => typeof appliedView;
			screenSize: () => { width: number; height: number };
			applyGeometry: (cfg: MapConfig) => void;
			applyView: (v: typeof appliedView) => void;
			scheduleViewEmit: () => void;
			onStoreChange: (change: SceneDocStoreChange) => void;
		};
		fakeEngine.destroyed = false;
		fakeEngine.currentConfig = mapConfigForLevel(multiConfig, null);
		fakeEngine.currentLevelId = null;
		fakeEngine.canvasRect = { x: -500, y: -375, width: 3000, height: 2250 };
		fakeEngine.selection = [];
		fakeEngine.targetIds = [];
		fakeEngine.hoverId = null;
		fakeEngine.mounted = new Map<string, never>();
		fakeEngine.scheduler = { invalidate: () => {} };
		fakeEngine.store = {
			getLevelId: () => currentLevel,
			getMapConfig: () => multiConfig,
			getDoc: () => undefined,
		};
		fakeEngine.setVisionPerspective = () => {};
		fakeEngine.setSelection = () => {};
		fakeEngine.setTargets = () => {};
		fakeEngine.setHover = () => {};
		fakeEngine.getView = () => appliedView;
		fakeEngine.screenSize = () => ({ width: 800, height: 600 });
		fakeEngine.applyGeometry = (cfg) => {
			fakeEngine.currentConfig = cfg;
		};
		fakeEngine.applyView = (next) => {
			appliedView = next;
		};
		fakeEngine.scheduleViewEmit = () => {};

		// 切到二楼：应用二楼独立初始视角
		currentLevel = "f2";
		fakeEngine.onStoreChange({ type: "reset", levelChanged: true });
		expect(appliedView.center.x).toBeCloseTo(1400, 4);
		expect(appliedView.center.y).toBeCloseTo(900, 4);
		expect(appliedView.scale).toBeCloseTo(1.8, 4);

		// 切到三楼（自适应）：不再停留在二楼视角，而是切到三楼自适应视角
		currentLevel = "f3";
		fakeEngine.onStoreChange({ type: "reset", levelChanged: true });
		expect(appliedView.center.x).toBeCloseTo(1000, 4);
		expect(appliedView.center.y).toBeCloseTo(750, 4);

		// 手动缩放后收到 config 更新（GM 保存了其他层或当前层设置）：绝不强制移动当前镜头
		appliedView = { center: { x: 420, y: 310 }, scale: 1.6 };
		fakeEngine.onStoreChange({ type: "config", config: multiConfig, previous: multiConfig });
		expect(appliedView.center.x).toBeCloseTo(420, 4);
		expect(appliedView.scale).toBeCloseTo(1.6, 4);

		// 删除其他无关楼层触发的 levelChanged 但当前楼层未变：不重置镜头
		fakeEngine.onStoreChange({ type: "reset", levelChanged: true });
		expect(appliedView.center.x).toBeCloseTo(420, 4);
		expect(appliedView.scale).toBeCloseTo(1.6, 4);
	});

	test("ScenePrivatePreviewDialog 独立预览的初始视角按钮随当前楼层切换取值", async () => {
		const mapConfig = defaultMapConfig({
			baseInitialView: { x: 200, y: 150, scale: 1.2 },
			levels: [
				{ id: "f2", name: "二楼", bottom: 10, top: 20, initialView: { x: 720, y: 480, scale: 1.75 } },
				{ id: "f3", name: "三楼", bottom: 20, top: 30, initialView: null },
			],
		});
		const setViewCalls: Array<{ center: { x: number; y: number }; scale: number }> = [];
		let previewLevelStore: LevelSceneDocStore | null = null;

		function FakePreviewCanvas({ environment, children, onSession }: MapCanvasProps) {
			useEffect(() => {
				if (!environment) return;
				let disposed = false;
				const events = new TypedEmitter<MapEngineEvents>();
				let currentView = { center: { x: 400, y: 300 }, scale: 1 };
				void (async () => {
					const raw = await environment.createStore();
					if (disposed) {
						raw.dispose();
						return;
					}
					previewLevelStore = new LevelSceneDocStore(raw);
					onSession?.({
						store: previewLevelStore,
						host: environment.host,
						engine: {
							events,
							getView: () => currentView,
							setView: (next: { center: { x: number; y: number }; scale: number }) => {
								currentView = next;
								setViewCalls.push(next);
							},
							fitScene: () => {},
						},
					} as unknown as MapSession);
				})();
				return () => {
					disposed = true;
					onSession?.(null);
					previewLevelStore?.dispose();
				};
			}, [environment, onSession]);
			return <div>{children}</div>;
		}

		const target: SceneOption = {
			id: "ss-preview",
			name: "多层古堡",
			kind: "map",
			source: "session",
			thumbnail: null,
			command: { sessionSceneId: "ss-preview" },
		};

		const view = render(
			<ScenePrivatePreviewDialog
				target={target}
				sessionId="sess-1"
				ruleId="coc7e"
				isGm
				activeSceneId="stage-1"
				activeSessionSceneId={null}
				activeSceneName="大厅"
				onClose={() => {}}
				MapCanvasComponent={FakePreviewCanvas}
				request={async () =>
					({
						sessionId: "sess-1",
						sceneId: "ss-preview",
						moduleSceneId: null,
						name: "多层古堡",
						map: mapConfig,
						docs: emptySceneDocs(),
					}) as never
				}
			/>,
		);

		// 地面层：点击初始视角按钮使用地面独立视角
		const initBtn = await view.findByRole("button", { name: "初始视角" });
		await waitFor(() => expect(initBtn.hasAttribute("disabled")).toBe(false));
		fireEvent.click(initBtn);
		expect(setViewCalls.at(-1)).toEqual({ center: { x: 200, y: 150 }, scale: 1.2 });

		// 切到二楼：点击初始视角按钮使用二楼独立视角
		act(() => {
			previewLevelStore?.setLevelId("f2");
		});
		fireEvent.click(view.getByRole("button", { name: "初始视角" }));
		expect(setViewCalls.at(-1)).toEqual({ center: { x: 720, y: 480 }, scale: 1.75 });

		// 切到三楼（显式自适应）：初始视角按钮隐藏
		act(() => {
			previewLevelStore?.setLevelId("f3");
		});
		expect(view.queryByRole("button", { name: "初始视角" })).toBeNull();
	});
});
