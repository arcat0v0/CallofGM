import { describe, expect, test } from "bun:test";
import { defaultMapConfig, emptySceneDocs } from "@cogm/shared";
import {
	createPrivatePreviewEnvironment,
	loadPrivateMapPreview,
	ReadOnlyPreviewDocStore,
} from "../src/features/map/host/private-preview-host";
import { LevelSceneDocStore } from "../src/features/map/store/level-scene-doc-store";

describe("GM 独立预览专用宿主与只读存储", () => {
	test("ReadOnlyPreviewDocStore 阻断一切写入、无临时通道、且允许 GM 楼层投影切换", async () => {
		const config = defaultMapConfig({
			levels: [{ id: "upper", name: "二楼", bottom: 5, top: 15 }],
		});
		const baseDocs = {
			...emptySceneDocs(),
			tokens: [
				{
					id: "t-ground",
					sort: 0,
					hidden: false,
					createdBy: null,
					levelId: null,
					x: 100,
					y: 100,
					name: "一楼守卫",
				},
				{
					id: "t-upper",
					sort: 1,
					hidden: true,
					createdBy: null,
					levelId: "upper",
					x: 200,
					y: 200,
					name: "二楼暗哨",
				},
			],
		};
		const store = new ReadOnlyPreviewDocStore({
			sceneId: "scene-1",
			name: "钟楼",
			config,
			docs: baseDocs,
		});

		expect(store.kind).toBe("module");
		expect(store.temp).toBeNull();
		expect(store.permissions.isGm).toBe(true);
		expect(store.permissions.canCreate("tokens")).toBe(false);
		expect(
			store.permissions.canUpdate(
				"tokens",
				store.getDocs("tokens")[0]!,
				["x", "y"],
			),
		).toBe(false);
		expect(
			store.permissions.canDelete("tokens", store.getDocs("tokens")[0]!),
		).toBe(false);
		expect(store.permissions.ownsToken(store.getDocs("tokens")[0]!)).toBe(false);

		await expect(store.create("tokens", [{ x: 1, y: 2 }])).rejects.toThrow(
			/Read-only/,
		);
		await expect(
			store.update("tokens", [{ id: "t-ground", x: 5 }]),
		).rejects.toThrow(/Read-only/);
		await expect(store.remove("tokens", ["t-ground"])).rejects.toThrow(
			/Read-only/,
		);
		await expect(store.toggleDoor()).rejects.toThrow(/Read-only/);

		// 经 LevelSceneDocStore 包装后，GM 可切换查看不同楼层文档
		const leveled = new LevelSceneDocStore(store);
		expect(leveled.getLevelId()).toBeNull();
		expect(leveled.getDocs("tokens").map((doc) => doc.id)).toEqual(["t-ground"]);

		leveled.setLevelId("upper");
		expect(leveled.getLevelId()).toBe("upper");
		expect(leveled.getDocs("tokens").map((doc) => doc.id)).toEqual(["t-upper"]);

		leveled.setLevelId("nonexistent");
		expect(leveled.getLevelId()).toBeNull();
		leveled.dispose();
	});

	test("loadPrivateMapPreview 分别读取团内地图实例与模组地图，禁缓存并校验返回归属", async () => {
		const calls: Array<{ path: string; init?: RequestInit }> = [];
		const config = defaultMapConfig({
			levels: [{ id: "cellar", name: "地窖", bottom: -5, top: 0 }],
		});

		const sessionPreview = await loadPrivateMapPreview(
			{
				kind: "session-map",
				sessionId: "sess-a",
				sessionSceneId: "ss-1",
			},
			{
				request: async <T>(path: string, init?: RequestInit) => {
					calls.push({ path, init });
					return {
						sessionId: "sess-a",
						sceneId: "ss-1",
						moduleSceneId: "mod-1",
						name: "地窖实况",
						map: config,
						docs: emptySceneDocs(),
					} as T;
				},
			},
		);
		expect(calls[0]?.path).toBe("/gm/sessions/sess-a/scenes/ss-1/preview");
		expect(calls[0]?.init?.cache).toBe("no-store");
		expect(sessionPreview.sourceKind).toBe("session-map");
		expect(sessionPreview.name).toBe("地窖实况");
		expect(sessionPreview.config.levels).toHaveLength(1);

		// 跨团或错位 sceneId 的异常响应被客户端二次拒收
		await expect(
			loadPrivateMapPreview(
				{
					kind: "session-map",
					sessionId: "sess-a",
					sessionSceneId: "ss-1",
				},
				{
					request: async <T>() =>
						({
							sessionId: "sess-other",
							sceneId: "ss-1",
							moduleSceneId: null,
							name: "错误团",
							map: config,
							docs: emptySceneDocs(),
						}) as T,
				},
			),
		).rejects.toThrow(/does not match/);

		// 模组地图复用 /gm/scenes/:id/docs，缺省 map 回退为默认 MapConfig
		const modulePreview = await loadPrivateMapPreview(
			{
				kind: "module-map",
				sceneId: "mod-2",
				name: "旧模组图",
				map: null,
			},
			{
				request: async <T>(path: string, init?: RequestInit) => {
					calls.push({ path, init });
					return { sceneId: "mod-2", docs: emptySceneDocs() } as T;
				},
			},
		);
		expect(calls[1]?.path).toBe("/gm/scenes/mod-2/docs");
		expect(calls[1]?.init?.cache).toBe("no-store");
		expect(modulePreview.sourceKind).toBe("module-map");
		expect(modulePreview.config.levels).toEqual([]);
	});

	test("createPrivatePreviewEnvironment 保持 preview 宿主隔离：不绑定探索、不共享光标、不可保存配置", async () => {
		const config = defaultMapConfig();
		const env = createPrivatePreviewEnvironment({
			data: {
				sceneId: "ss-1",
				name: "港口",
				config,
				docs: emptySceneDocs(),
				sourceKind: "session-map",
			},
			ruleId: "coc7e",
		});

		expect(env.host.kind).toBe("preview");
		expect(env.host.getRuleId()).toBe("coc7e");
		expect(env.exploration).toBeUndefined();
		expect(env.sceneTools.shareCursors()).toBe(false);
		expect(env.sceneTools.ownHolderKey()).toBeNull();
		const store = await env.createStore();
		await expect(env.host.config.save(store, config)).rejects.toThrow(
			/cannot be saved/,
		);
		store.dispose();
	});
});
