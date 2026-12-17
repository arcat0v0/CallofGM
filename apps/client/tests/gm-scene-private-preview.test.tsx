import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { defaultMapConfig, emptySceneDocs, SceneDto } from "@cogm/shared";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { ScenePanel } from "../src/features/gm-console/scene-panel";
import {
	getActiveMapSession,
	setActiveMapSession,
} from "../src/features/map/active-session";
import { TypedEmitter } from "../src/features/map/engine/emitter";
import type { MapEngineEvents } from "../src/features/map/engine/map-engine";
import type { MapCanvasProps } from "../src/features/map/map-canvas";
import type { MapSession } from "../src/features/map/map-session";
import { LevelSceneDocStore } from "../src/features/map/store/level-scene-doc-store";
import { usePlayStore } from "../src/stores/play-store";

const sentCommands: Array<{ type: string; payload: unknown }> = [];
mock.module("@/lib/session-socket", () => ({
	sendSessionCommand: (type: string, payload: unknown) => {
		sentCommands.push({ type, payload });
		return `cmd-${sentCommands.length}`;
	},
}));

const activeStage = SceneDto.parse({
	id: "stage-active",
	moduleId: "mod-1",
	name: "当前大厅舞台",
	bgAssetId: "asset-hall",
	sortOrder: 0,
	createdAt: 1,
});

const otherStage = SceneDto.parse({
	id: "stage-other",
	moduleId: "mod-1",
	name: "阁楼舞台",
	bgAssetId: "asset-attic",
	sortOrder: 1,
	createdAt: 2,
});

const emptyStage = SceneDto.parse({
	id: "stage-empty",
	moduleId: "mod-1",
	name: "空白舞台",
	bgAssetId: null,
	sortOrder: 2,
	createdAt: 3,
});

const moduleMap = SceneDto.parse({
	id: "map-module",
	moduleId: "mod-1",
	name: "模组古堡",
	kind: "map",
	bgAssetId: null,
	map: defaultMapConfig({
		background: { assetId: "asset-castle", kind: "image", width: 1200, height: 900 },
		levels: [{ id: "tower", name: "塔楼", bottom: 6, top: 18 }],
	}),
	sortOrder: 3,
	createdAt: 4,
});

const sessionMapCopy = {
	id: "ss-copy",
	moduleSceneId: "map-instanced",
	name: "地下实验室（团内）",
};

const instancedModuleMap = SceneDto.parse({
	id: "map-instanced",
	moduleId: "mod-1",
	name: "地下实验室",
	kind: "map",
	bgAssetId: null,
	map: defaultMapConfig(),
	sortOrder: 4,
	createdAt: 5,
});

const standaloneSessionMap = {
	id: "ss-standalone",
	moduleSceneId: null,
	name: "临时遭遇战地图",
};

interface FakeCanvasTracker {
	mountedEnvs: Array<NonNullable<MapCanvasProps["environment"]>>;
	controlsProps: Array<boolean | undefined>;
	setViewCalls: Array<{ center: { x: number; y: number }; scale: number }>;
	fitCalls: number;
	levelStore: LevelSceneDocStore | null;
}

function createFakeMapCanvas(tracker: FakeCanvasTracker) {
	return function FakeMapCanvas({
		environment,
		controls,
		children,
		onSession,
	}: MapCanvasProps) {
		useEffect(() => {
			if (!environment) return;
			tracker.mountedEnvs.push(environment);
			tracker.controlsProps.push(controls);
			let disposed = false;
			let leveled: LevelSceneDocStore | null = null;
			const events = new TypedEmitter<MapEngineEvents>();
			let currentView = { center: { x: 400, y: 300 }, scale: 1 };

			void (async () => {
				const rawStore = await environment.createStore();
				if (disposed) {
					rawStore.dispose();
					return;
				}
				leveled = new LevelSceneDocStore(rawStore);
				tracker.levelStore = leveled;
				const fakeSession = {
					store: leveled,
					host: environment.host,
					engine: {
						events,
						getView: () => currentView,
						setView: (next: { center: { x: number; y: number }; scale: number }) => {
							currentView = next;
							tracker.setViewCalls.push(next);
							events.emit("viewport", {
								view: currentView,
								visible: { x: 0, y: 0, width: 800, height: 600 },
								screen: { width: 800, height: 600 },
								resolution: 1,
								quality: { tier: "high" } as never,
							});
						},
						fitScene: () => {
							tracker.fitCalls += 1;
						},
					},
				} as unknown as MapSession;
				onSession?.(fakeSession);
			})();

			return () => {
				disposed = true;
				onSession?.(null);
				leveled?.dispose();
			};
		}, [controls, environment, onSession]);

		return <div data-testid="fake-preview-map-canvas">{children}</div>;
	};
}

const activeSessionSentinel = {
	host: { kind: "session" },
} as unknown as MapSession;

beforeEach(() => {
	sentCommands.length = 0;
	setActiveMapSession(activeSessionSentinel);
	usePlayStore.setState({
		sessionId: "sess-1",
		status: "active",
		connected: true,
		ruleId: "coc7e",
		viewer: { ...usePlayStore.getState().viewer, isGm: true },
		catalogScenes: [
			activeStage,
			otherStage,
			emptyStage,
			moduleMap,
			instancedModuleMap,
		],
		sessionMaps: [standaloneSessionMap, sessionMapCopy],
		scene: activeStage,
		mapScene: null,
	});
});

afterEach(() => {
	cleanup();
	setActiveMapSession(null);
	usePlayStore.getState().reset();
});

describe("GM 控制台独立只读场景预览", () => {
	test("打开团内地图实例预览：支持缩放、适应画面、楼层切换与退出，绝不切全团或覆盖活动会话", async () => {
		const tracker: FakeCanvasTracker = {
			mountedEnvs: [],
			controlsProps: [],
			setViewCalls: [],
			fitCalls: 0,
			levelStore: null,
		};
		const requestedPaths: string[] = [];
		const previewRequest = async <T,>(path: string): Promise<T> => {
			requestedPaths.push(path);
			return {
				sessionId: "sess-1",
				sceneId: "ss-standalone",
				moduleSceneId: null,
				name: "临时遭遇战地图",
				map: defaultMapConfig({
					levels: [{ id: "f2", name: "二层平台", bottom: 4, top: 12 }],
					initialView: { x: 250, y: 180, scale: 1.5 },
				}),
				docs: {
					...emptySceneDocs(),
					tokens: [
						{
							id: "tok-1",
							sort: 0,
							hidden: false,
							createdBy: null,
							levelId: null,
							x: 100,
							y: 100,
							name: "一楼棋子",
						},
						{
							id: "tok-2",
							sort: 1,
							hidden: true,
							createdBy: null,
							levelId: "f2",
							x: 200,
							y: 200,
							name: "二楼潜行怪",
						},
					],
				},
			} as T;
		};

		const closePanel = mock(() => {});
		const view = render(
			<ScenePanel
				onClose={closePanel}
				previewRequest={previewRequest}
				PreviewMapCanvas={createFakeMapCanvas(tracker)}
			/>,
		);

		fireEvent.click(view.getByRole("button", { name: "独立查看「临时遭遇战地图」" }));

		await waitFor(() => {
			expect(view.getByTestId("fake-preview-map-canvas")).toBeTruthy();
			expect(view.getByText("100%")).toBeTruthy();
		});

		expect(requestedPaths).toEqual([
			"/gm/sessions/sess-1/scenes/ss-standalone/preview",
		]);
		expect(tracker.controlsProps).toEqual([false]);
		expect(tracker.mountedEnvs[0]?.host.kind).toBe("preview");
		expect(tracker.mountedEnvs[0]?.exploration).toBeUndefined();
		expect(view.getByText("仅主持人预览")).toBeTruthy();
		expect(view.getByText(/全团当前：当前大厅舞台/)).toBeTruthy();

		// 平移缩放按钮与初始视角
		fireEvent.click(view.getByRole("button", { name: "放大预览" }));
		expect(tracker.setViewCalls.at(-1)?.scale).toBeCloseTo(1.25, 4);
		fireEvent.click(view.getByRole("button", { name: "缩小预览" }));
		expect(tracker.setViewCalls.at(-1)?.scale).toBeCloseTo(1, 4);
		fireEvent.click(view.getByRole("button", { name: "适应画面" }));
		expect(tracker.fitCalls).toBe(1);
		fireEvent.click(view.getByRole("button", { name: "初始视角" }));
		expect(tracker.setViewCalls.at(-1)).toEqual({
			center: { x: 250, y: 180 },
			scale: 1.5,
		});

		// 楼层查看：从地面切到二层平台，验证 LevelSceneDocStore 过滤结果
		expect(tracker.levelStore?.getDocs("tokens").map((d) => d.id)).toEqual([
			"tok-1",
		]);
		await act(async () => {
			tracker.levelStore?.setLevelId("f2");
		});
		expect(tracker.levelStore?.getLevelId()).toBe("f2");
		expect(tracker.levelStore?.getDocs("tokens").map((d) => d.id)).toEqual([
			"tok-2",
		]);

		// 活动会话、WS 命令与 play store 完全不受污染
		expect(sentCommands).toHaveLength(0);
		expect(closePanel).not.toHaveBeenCalled();
		expect(usePlayStore.getState().scene?.id).toBe(activeStage.id);
		expect(usePlayStore.getState().mapScene).toBeNull();
		expect(getActiveMapSession()).toBe(activeSessionSentinel);

		// 退出预览
		fireEvent.click(view.getByRole("button", { name: "退出预览" }));
		await waitFor(() => {
			expect(view.queryByText("仅主持人预览")).toBeNull();
		});
		expect(getActiveMapSession()).toBe(activeSessionSentinel);
	});

	test("打开未实例化模组地图与舞台大图预览：不发 scene:switch，不建团内副本", async () => {
		const tracker: FakeCanvasTracker = {
			mountedEnvs: [],
			controlsProps: [],
			setViewCalls: [],
			fitCalls: 0,
			levelStore: null,
		};
		const requestedPaths: string[] = [];
		const previewRequest = async <T,>(path: string): Promise<T> => {
			requestedPaths.push(path);
			return { sceneId: "map-module", docs: emptySceneDocs() } as T;
		};

		const view = render(
			<ScenePanel
				onClose={() => {}}
				previewRequest={previewRequest}
				PreviewMapCanvas={createFakeMapCanvas(tracker)}
			/>,
		);

		// 1. 模组地图预览
		fireEvent.click(view.getByRole("button", { name: "独立查看「模组古堡」" }));
		await waitFor(() => {
			expect(view.getByTestId("fake-preview-map-canvas")).toBeTruthy();
			expect(view.getByText("100%")).toBeTruthy();
		});
		expect(requestedPaths).toEqual(["/gm/scenes/map-module/docs"]);
		expect(sentCommands).toHaveLength(0);
		fireEvent.click(view.getByRole("button", { name: "退出预览" }));

		// 2. 舞台大图预览（有背景图）
		fireEvent.click(view.getByRole("button", { name: "独立查看「阁楼舞台」" }));
		const stageImg = view.getByAltText("舞台「阁楼舞台」背景预览");
		expect(stageImg.getAttribute("src")).toBe("/api/v1/media/asset-attic");
		fireEvent.click(view.getByRole("button", { name: "退出预览" }));

		// 3. 舞台无背景图给出清晰占位提示
		fireEvent.click(view.getByRole("button", { name: "独立查看「空白舞台」" }));
		expect(view.getByText("此舞台暂未设置背景图")).toBeTruthy();
		expect(requestedPaths).toHaveLength(1);
		expect(sentCommands).toHaveLength(0);
	});

	test("实时切场不覆盖预览也不破坏活动会话；权限变化、换团、失败与中止安全清理", async () => {
		const tracker: FakeCanvasTracker = {
			mountedEnvs: [],
			controlsProps: [],
			setViewCalls: [],
			fitCalls: 0,
			levelStore: null,
		};
		let failFirst = true;
		let lastSignal: AbortSignal | undefined;
		const previewRequest = async <T,>(
			_path: string,
			init?: RequestInit,
		): Promise<T> => {
			lastSignal = init?.signal ?? undefined;
			if (failFirst) {
				failFirst = false;
				throw new Error("network down");
			}
			return {
				sessionId: "sess-1",
				sceneId: "ss-copy",
				moduleSceneId: "map-instanced",
				name: "地下实验室（团内）",
				map: defaultMapConfig(),
				docs: emptySceneDocs(),
			} as T;
		};

		const view = render(
			<ScenePanel
				onClose={() => {}}
				previewRequest={previewRequest}
				PreviewMapCanvas={createFakeMapCanvas(tracker)}
			/>,
		);

		// 首次拉取失败：展示错误与重试，不崩溃
		fireEvent.click(
			view.getByRole("button", { name: "独立查看「地下实验室（团内）」" }),
		);
		await waitFor(() => {
			expect(view.getByText("无法载入场景预览")).toBeTruthy();
		});
		// 点击重试后成功载入
		fireEvent.click(view.getByRole("button", { name: "重试" }));
		await waitFor(() => {
			expect(view.getByTestId("fake-preview-map-canvas")).toBeTruthy();
			expect(view.getByText("100%")).toBeTruthy();
		});

		// 实时收到全团切场到该场景：活动状态更新，预览弹窗提示仍保持只读快照，不覆盖活动会话
		act(() => {
			usePlayStore.getState().applyMessage({
				protocolVersion: 1,
				eventId: usePlayStore.getState().lastEventId + 1,
				type: "scene:changed",
				payload: {
					sceneId: "map-instanced",
					name: "地下实验室（团内）",
					bgAssetId: null,
					kind: "map",
					sessionSceneId: "ss-copy",
					map: defaultMapConfig(),
				},
			});
		});
		expect(
			view.getByText("此场景已切为全团当前场景，本窗口仍保持只读快照"),
		).toBeTruthy();
		expect(usePlayStore.getState().mapScene?.id).toBe("ss-copy");
		expect(getActiveMapSession()).toBe(activeSessionSentinel);

		// 权限变为非 GM 时立刻关闭预览并隐藏预览入口
		act(() => {
			usePlayStore.setState({
				viewer: { ...usePlayStore.getState().viewer, isGm: false },
			});
		});
		await waitFor(() => {
			expect(view.queryByText("仅主持人预览")).toBeNull();
		});
		expect(
			view.queryByRole("button", { name: "独立查看「阁楼舞台」" }),
		).toBeNull();
		expect(lastSignal?.aborted).toBe(true);
	});

	test("请求未完成时退出或切换团立即中止请求，迟到响应不会污染状态", async () => {
		const tracker: FakeCanvasTracker = {
			mountedEnvs: [],
			controlsProps: [],
			setViewCalls: [],
			fitCalls: 0,
			levelStore: null,
		};
		const deferred = Promise.withResolvers<unknown>();
		let capturedSignal: AbortSignal | undefined;
		const previewRequest = async <T,>(
			_path: string,
			init?: RequestInit,
		): Promise<T> => {
			capturedSignal = init?.signal ?? undefined;
			return (await deferred.promise) as T;
		};

		const view = render(
			<ScenePanel
				onClose={() => {}}
				previewRequest={previewRequest}
				PreviewMapCanvas={createFakeMapCanvas(tracker)}
			/>,
		);

		fireEvent.click(view.getByRole("button", { name: "独立查看「模组古堡」" }));
		expect(view.getByText("正在载入场景预览…")).toBeTruthy();
		expect(capturedSignal?.aborted).toBe(false);

		// 切到另一团：预览立刻关闭且请求中止
		act(() => {
			usePlayStore.setState({ sessionId: "sess-2" });
		});
		await waitFor(() => {
			expect(view.queryByText("仅主持人预览")).toBeNull();
		});
		expect(capturedSignal?.aborted).toBe(true);

		// 迟到响应到达也不重新打开或报错
		await act(async () => {
			deferred.resolve({ sceneId: "map-module", docs: emptySceneDocs() });
			await Promise.resolve();
		});
		expect(view.queryByText("仅主持人预览")).toBeNull();
	});
});
