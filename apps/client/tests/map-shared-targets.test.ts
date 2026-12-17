import { describe, expect, test } from "bun:test";
import {
	defaultMapConfig,
	emptySceneDocs,
	MAP_TARGETS_HZ,
	MAX_SHARED_TARGETS,
	type MapTempClientMessage,
} from "@cogm/shared";
import { CanvasTextMetrics, Container } from "pixi.js";
import { DisposableBag, TypedEmitter } from "../src/features/map/engine/emitter";
import type { MapEngineEvents } from "../src/features/map/engine/map-engine";
import type { MapLayerId, MapRenderContext } from "../src/features/map/engine/layers";
import {
	applyMapTempMessage,
	applySceneChanged,
	applySceneDocsDeleted,
	emptyMapSceneState,
	emptyTempState,
	isTempEmpty,
	MAP_TEMP_TTL_MS,
	pruneTempState,
	type SceneTempState,
	stateFromSnapshot,
} from "../src/features/map/store/map-state";
import {
	createScenePermissions,
	type SceneDocStoreChange,
} from "../src/features/map/store/scene-doc-store";
import { SessionSceneDocStore } from "../src/features/map/store/session-scene-doc-store";
import { SharedTargetLayerRenderer } from "../src/features/map/tokens/shared-target-renderer";
import {
	canShareTargets,
	resolveVisibleSharedTargets,
	SharedTargetController,
	SharedTargetSettings,
} from "../src/features/map/tokens/shared-targets";
import type { TokenDoc } from "../src/features/map/tokens/token-geometry";

const SCENE = "ss-1";

function token(id: string, overrides: Partial<TokenDoc> = {}): TokenDoc {
	return {
		id,
		sort: 0,
		hidden: false,
		createdBy: null,
		levelId: null,
		x: 100,
		y: 100,
		width: 1,
		height: 1,
		rotation: 0,
		elevation: 0,
		movementMode: "walk",
		img: null,
		name: id,
		displayName: "always",
		displayBars: "none",
		disposition: "hostile",
		characterId: null,
		linked: false,
		ownerUserIds: [],
		bars: [],
		statusIds: [],
		locked: false,
		sight: {
			enabled: false,
			range: 0,
			angle: 360,
			visionMode: "basic",
			brightness: 0,
			saturation: 0,
			contrast: 0,
		},
		detectionModes: [],
		light: {
			angle: 360,
			bright: 0,
			dim: 0,
			color: null,
			alpha: 0.5,
			luminosity: 0.5,
			animation: { type: "none", speed: 5, intensity: 5 },
			darkness: { min: 0, max: 1 },
			walls: true,
		},
		...overrides,
	};
}

describe("map-state sharedTargets reducer & cleanup", () => {
	test("按 sceneId 归约多用户目标、清空、删棋子裁剪、重连清空与 TTL 过期", () => {
		const initial = stateFromSnapshot(
			emptyMapSceneState(),
			{
				kind: "map",
				sessionSceneId: SCENE,
				name: "大厅",
				map: defaultMapConfig(),
			},
			{ sceneId: SCENE, docs: emptySceneDocs() },
		);

		const withA = applyMapTempMessage(
			initial,
			{
				from: { holderKey: "user:a", name: "甲", isGm: false, color: "#ff8844" },
				message: { type: "map:targets", sceneId: SCENE, tokenIds: ["t1", "t2", "t1"] },
			},
			1_000,
		);
		expect(withA.mapTemp.sharedTargets?.["user:a"]?.tokenIds).toEqual(["t1", "t2"]);
		expect(isTempEmpty(withA.mapTemp)).toBe(false);

		// 跨场消息忽略
		const crossScene = applyMapTempMessage(
			withA,
			{
				from: { holderKey: "user:b", name: "乙", isGm: false, color: "#44ddaa" },
				message: { type: "map:targets", sceneId: "other-scene", tokenIds: ["t1"] },
			},
			1_100,
		);
		expect(crossScene).toBe(withA);

		// 删除/隐藏棋子（客户端收到 scene-doc:deleted）时同步剔除陈旧目标
		const afterDelete = applySceneDocsDeleted(withA, {
			sceneId: SCENE,
			collection: "tokens",
			ids: ["t1"],
		});
		expect(afterDelete.mapTemp.sharedTargets?.["user:a"]?.tokenIds).toEqual(["t2"]);

		// 重连快照（即使是同一场景）必须清空陈旧 sharedTargets
		const afterReconnect = stateFromSnapshot(
			afterDelete,
			{
				kind: "map",
				sessionSceneId: SCENE,
				name: "大厅",
				map: defaultMapConfig(),
			},
			{ sceneId: SCENE, docs: emptySceneDocs() },
		);
		expect(afterReconnect.mapTemp.sharedTargets).toEqual({});

		// 显式清空与切场清空
		const cleared = applyMapTempMessage(
			withA,
			{
				from: { holderKey: "user:a", name: "甲", isGm: false, color: "#ff8844" },
				message: { type: "map:targets", sceneId: SCENE, tokenIds: [] },
			},
			2_000,
		);
		expect(cleared.mapTemp.sharedTargets).toEqual({});

		const switched = applySceneChanged(withA, {
			sceneId: "other-stage",
			name: "舞台",
			bgAssetId: null,
			kind: "stage",
		});
		expect(switched.mapTemp.sharedTargets).toEqual({});

		// TTL 超时自动清理
		const pruned = pruneTempState(
			withA.mapTemp,
			1_000 + MAP_TEMP_TTL_MS.sharedTargets + 1,
		);
		expect(pruned.sharedTargets).toEqual({});
	});
});

describe("SessionSceneDocStore.temp.sendTargets 节流与上限", () => {
	test("去重、截断到上限、非空限频且空数组立刻 flush", async () => {
		const sent: MapTempClientMessage[] = [];
		const state = {
			mapScene: { id: SCENE, name: "地图", config: defaultMapConfig() },
			mapDocs: emptySceneDocs(),
			mapTemp: emptyMapSceneState().mapTemp,
			viewer: { isGm: false, seatRole: "pc" as const, holderKind: "user" as const, holderId: "u1" },
			characters: [],
			settings: { allowPlayerDrawings: true },
			pruneMapTemp: () => {},
		};
		const store = new SessionSceneDocStore(
			{
				getState: () => state as never,
				subscribe: () => () => {},
			},
			{
				sendCommand: () => null,
				waitForCommand: async () => ({}),
				sendTemp: (message) => {
					sent.push(message);
					return true;
				},
				setInterval: () => 1,
				clearInterval: () => {},
				now: () => 0,
			},
		);

		const over = Array.from(
			{ length: MAX_SHARED_TARGETS + 5 },
			(_, i) => `t-${i}`,
		);
		store.temp.sendTargets?.([...over, "t-0"]);
		expect(sent).toHaveLength(1);
		expect(sent[0]).toEqual({
			type: "map:targets",
			sceneId: SCENE,
			tokenIds: over.slice(0, MAX_SHARED_TARGETS),
		});

		// 窗口内非空发送被节流暂存，紧接着传 [] 立刻 flush 且取消待发
		store.temp.sendTargets?.(["t-1"]);
		expect(sent).toHaveLength(1);
		store.temp.sendTargets?.([]);
		expect(sent).toHaveLength(2);
		expect(sent[1]).toEqual({ type: "map:targets", sceneId: SCENE, tokenIds: [] });

		await Bun.sleep(Math.ceil(1000 / MAP_TARGETS_HZ) + 40);
		expect(sent).toHaveLength(2);
		store.dispose();
	});
});

describe("SharedTargetController 同步、权限与过滤", () => {
	function makeHarness(role: "gm" | "pc" | "ob") {
		const events = new TypedEmitter<MapEngineEvents>();
		const storeListeners = new Set<(change: SceneDocStoreChange) => void>();
		const sentTargets: Array<readonly string[]> = [];
		let targets: readonly string[] = ["t-pub", "t-hidden"];
		let tokens: TokenDoc[] = [
			token("t-pub", { x: 100, y: 100, hidden: false }),
			token("t-hidden", { x: 200, y: 200, hidden: true }),
		];
		let permissions = createScenePermissions(
			{
				isGm: role === "gm",
				userId: "u1",
				seatRole: role === "gm" ? null : role,
				characterId: role === "pc" ? "c1" : null,
			},
			{ allowPlayerDrawings: true },
		);
		let intervalFn: (() => void) | null = null;
		const settings = new SharedTargetSettings(() =>
			role === "gm" ? "gm:u1" : "user:u1",
		);
		const engine = {
			events,
			config: defaultMapConfig(),
			getHiddenLayers: () => [] as readonly MapLayerId[],
			getVisibleVision: () => null,
			isTokenConcealed: () => false,
			canSeeWorld: () => true,
			getTargets: () => targets,
		};
		const store = {
			kind: "session" as const,
			get permissions() {
				return permissions;
			},
			getSceneId: () => SCENE,
			getLevelId: () => null,
			getDocs: (collection: string) =>
				(collection === "tokens" ? tokens : []) as never,
			subscribe: (listener: (change: SceneDocStoreChange) => void) => {
				storeListeners.add(listener);
				return () => storeListeners.delete(listener);
			},
			temp: {
				getState: () => emptyMapSceneState().mapTemp,
				subscribe: () => () => {},
				sendCursor: () => {},
				sendPing: () => {},
				sendRuler: () => {},
				sendDragPreview: () => {},
				sendTargets: (ids: readonly string[]) => sentTargets.push([...ids]),
			},
		};
		const controller = new SharedTargetController({
			engine,
			store,
			settings,
			setInterval: (fn) => {
				intervalFn = fn;
				return 1;
			},
			clearInterval: () => {
				intervalFn = null;
			},
		});
		controller.start();
		return {
			settings,
			sentTargets,
			controller,
			setTargets(next: readonly string[]) {
				targets = next;
				events.emit("targets", { ids: next });
			},
			demoteToOb() {
				permissions = createScenePermissions(
					{ isGm: false, userId: "u1", seatRole: "ob", characterId: null },
					{ allowPlayerDrawings: true },
				);
				for (const listener of storeListeners) {
					listener({ type: "access" });
				}
			},
			switchScene() {
				targets = [];
				for (const listener of storeListeners) {
					listener({ type: "reset" });
				}
			},
			tickHeartbeat() {
				intervalFn?.();
			},
			setTokens(next: TokenDoc[]) {
				tokens = next;
				for (const listener of storeListeners) {
					listener({
						type: "docs",
						collection: "tokens",
						added: [],
						updated: next,
						removedIds: [],
					});
				}
			},
		};
	}

	test("默认关闭不发消息；GM 开启后仅发公开目标、关闭立刻清空；心跳保活与切场安全", () => {
		const h = makeHarness("gm");
		expect(h.settings.shareOwn).toBe(false);
		h.setTargets(["t-pub"]);
		expect(h.sentTargets).toEqual([]);

		// 主动开启：只共享 t-pub，自动剔除隐藏棋子 t-hidden
		h.setTargets(["t-pub", "t-hidden"]);
		h.settings.setShareOwn(true);
		expect(h.sentTargets).toEqual([["t-pub"]]);

		// 心跳刷新
		h.tickHeartbeat();
		expect(h.sentTargets).toEqual([["t-pub"], ["t-pub"]]);

		// 明确关闭并清空
		h.settings.setShareOwn(false);
		expect(h.sentTargets).toEqual([["t-pub"], ["t-pub"], []]);
		h.controller.dispose();
	});

	test("OB 不可开启共享；PC 权限被撤回为 OB 时立刻清空并关闭共享", () => {
		const ob = makeHarness("ob");
		expect(canShareTargets(createScenePermissions({ isGm: false, userId: "u1", seatRole: "ob", characterId: null }, { allowPlayerDrawings: true }))).toBe(false);
		ob.settings.setShareOwn(true);
		expect(ob.settings.shareOwn).toBe(false);
		expect(ob.sentTargets).toEqual([]);
		ob.controller.dispose();

		const pc = makeHarness("pc");
		pc.settings.setShareOwn(true);
		expect(pc.sentTargets).toEqual([["t-pub"]]);
		pc.demoteToOb();
		expect(pc.settings.shareOwn).toBe(false);
		expect(pc.sentTargets).toEqual([["t-pub"], []]);
		pc.controller.dispose();
	});
});

describe("resolveVisibleSharedTargets 客户端可见性过滤", () => {
	test("按关闭显示、本人排除、过期、隐藏棋子、图层/楼层/迷雾/视野严格过滤", () => {
		const visiblePub = token("t1", { hidden: false });
		const hiddenDoc = token("t-hidden", { hidden: true });
		const sharedTargets = {
			"user:self": {
				holderKey: "user:self",
				name: "自己",
				color: "#111111",
				isGm: false,
				tokenIds: ["t1"],
				updatedAt: 35_000,
			},
			"user:ally1": {
				holderKey: "user:ally1",
				name: "队友A",
				color: "#ff6633",
				isGm: false,
				tokenIds: ["t1", "t-hidden", "t-in-fog"],
				updatedAt: 35_000,
			},
			"user:ally2": {
				holderKey: "user:ally2",
				name: "队友B",
				color: "#33ccaa",
				isGm: false,
				tokenIds: ["t1"],
				updatedAt: 35_000,
			},
			"user:expired": {
				holderKey: "user:expired",
				name: "超时者",
				color: "#999999",
				isGm: false,
				tokenIds: ["t1"],
				updatedAt: 0,
			},
		};

		// 正常展示：仅保留非本人、未过期且在 visibleTokenList 中的非隐藏棋子 t1
		const shown = resolveVisibleSharedTargets({
			showRemote: true,
			ownHolderKey: "user:self",
			sharedTargets,
			visibleTokenList: [visiblePub, hiddenDoc],
			now: 40_000,
		});
		expect(shown).toHaveLength(1);
		expect(shown[0]?.tokenId).toBe("t1");
		expect(shown[0]?.peers.map((p) => p.holderKey)).toEqual([
			"user:ally1",
			"user:ally2",
		]);

		// 接收方关闭显示：全部隐藏
		expect(
			resolveVisibleSharedTargets({
				showRemote: false,
				ownHolderKey: "user:self",
				sharedTargets,
				visibleTokenList: [visiblePub],
				now: 40_000,
			}),
		).toEqual([]);

		// 若图层隐藏 / 楼层不匹配 / 视野迷雾遮挡（visibleTokenList 为空）：不渲染任何标记
		expect(
			resolveVisibleSharedTargets({
				showRemote: true,
				ownHolderKey: "user:self",
				sharedTargets,
				visibleTokenList: [],
				now: 40_000,
			}),
		).toEqual([]);
	});
});

describe("SharedTargetLayerRenderer 重绘隔离与最后目标移除刷新", () => {
	test("他人光标移动不触发重绘或销毁 Text；无人共享/关闭显示跳过棋子遍历；移除最后目标必须刷新画布", () => {
		const originalMeasureText = CanvasTextMetrics.measureText;
		CanvasTextMetrics.measureText = ((text: string) =>
			({
				text,
				width: Math.max(12, text.length * 8),
				height: 14,
				lines: [text],
				lineWidths: [Math.max(12, text.length * 8)],
				lineHeight: 14,
				maxLineWidth: Math.max(12, text.length * 8),
				fontProperties: { ascent: 10, descent: 3, fontSize: 11 },
			}) as never) as typeof CanvasTextMetrics.measureText;
		try {
		const events = new TypedEmitter<MapEngineEvents>();
		const tempListeners = new Set<() => void>();
		const storeListeners = new Set<(c: SceneDocStoreChange) => void>();
		const pendingFrames: Array<() => void> = [];
		const flushFrames = () => {
			while (pendingFrames.length > 0) {
				pendingFrames.shift()!();
			}
		};

		let now = 5_000;
		let tempState: SceneTempState = emptyTempState();
		let tokenReads = 0;
		let invalidates = 0;
		const pubToken = token("t1", { x: 100, y: 120 });

		const settings = new SharedTargetSettings(() => "user:me");
		const renderer = new SharedTargetLayerRenderer({
			settings,
			ownHolderKey: () => "user:me",
			now: () => now,
		});
		const layer = new Container();
		const bag = new DisposableBag();
		const canvas = document.createElement("canvas");

		const ctx = {
			engine: {
				canvas,
				config: defaultMapConfig(),
				resolution: 1,
				events,
				colors: {
					onChange: () => () => {},
					resolveValue: () => ({ color: 0xff8844, alpha: 1 }),
					get: () => ({ color: 0x172332, alpha: 1 }),
				},
				getView: () => ({ center: { x: 400, y: 300 }, scale: 1 }),
				getHiddenLayers: () => [] as readonly MapLayerId[],
				getVisibleVision: () => null,
				isTokenConcealed: () => false,
				canSeeWorld: () => true,
				getTargets: () => [] as readonly string[],
				nextFrame: (fn: () => void) => {
					pendingFrames.push(fn);
				},
				invalidate: () => {
					invalidates += 1;
				},
			},
			store: {
				kind: "session" as const,
				permissions: createScenePermissions(
					{ isGm: false, userId: "me", seatRole: "pc", characterId: "c1" },
					{ allowPlayerDrawings: true },
				),
				getSceneId: () => SCENE,
				getLevelId: () => null,
				getDocs: (collection: string) => {
					if (collection === "tokens") {
						tokenReads += 1;
						return [pubToken];
					}
					return [];
				},
				subscribe: (listener: (c: SceneDocStoreChange) => void) => {
					storeListeners.add(listener);
					return () => storeListeners.delete(listener);
				},
				temp: {
					getState: () => tempState,
					subscribe: (listener: () => void) => {
						tempListeners.add(listener);
						return () => tempListeners.delete(listener);
					},
					sendTargets: () => {},
				},
			},
			layer,
			bag,
		} as unknown as MapRenderContext;

		const emitTemp = (next: SceneTempState) => {
			tempState = next;
			for (const listener of tempListeners) listener();
		};

		renderer.mount(ctx);
		flushFrames();
		// 初始无人共享：不遍历棋子，也不无谓刷新
		expect(tokenReads).toBe(0);
		expect(invalidates).toBe(0);

		// 1. 收到队友目标：绘制标记并刷新
		const sharedRef = {
			"user:ally": {
				holderKey: "user:ally",
				name: "甲",
				color: "#ff8844",
				isGm: false,
				tokenIds: ["t1"],
				updatedAt: now,
			},
		};
		emitTemp({ ...tempState, sharedTargets: sharedRef });
		flushFrames();
		const root = layer.children[0] as Container;
		expect(root.children).toHaveLength(1);
		const firstGroup = root.children[0];
		expect(tokenReads).toBe(1);
		expect(invalidates).toBe(1);

		// 2. 其他用户光标连续移动（sharedTargets 引用不变）：绝不重绘、不销毁重建 Text、不遍历棋子
		for (let i = 0; i < 10; i += 1) {
			emitTemp({
				...tempState,
				cursors: {
					"user:other": {
						holderKey: "user:other",
						name: "乙",
						color: "#44ddaa",
						isGm: false,
						position: { x: i * 10, y: i * 5 },
						updatedAt: now + i,
					},
				},
			});
		}
		expect(pendingFrames).toHaveLength(0);
		expect(root.children[0]).toBe(firstGroup);
		expect(tokenReads).toBe(1);
		expect(invalidates).toBe(1);

		// 3. 心跳刷新（updatedAt 变动但目标与队友完全一致）：不销毁重建现有显示对象
		now += 15_000;
		emitTemp({
			...tempState,
			sharedTargets: {
				"user:ally": { ...sharedRef["user:ally"], updatedAt: now },
			},
		});
		flushFrames();
		expect(root.children[0]).toBe(firstGroup);
		expect(invalidates).toBe(1);

		// 4. 移除最后一个共享目标：必须清空图层并调用 engine.invalidate() 触发显示刷新
		emitTemp({ ...tempState, sharedTargets: {} });
		flushFrames();
		expect(root.children).toHaveLength(0);
		expect(invalidates).toBe(2);
		const tokenReadsBeforeHide = tokenReads;

		// 5. 关闭显示后即使队友重新共享目标，也不遍历棋子
		settings.setShowRemote(false);
		flushFrames();
		emitTemp({
			...tempState,
			sharedTargets: {
				"user:ally": { ...sharedRef["user:ally"], updatedAt: now },
			},
		});
		flushFrames();
		expect(tokenReads).toBe(tokenReadsBeforeHide);
		expect(root.children).toHaveLength(0);

		// 恢复显示 -> 绘制 -> 再关闭显示：移除最后视觉并刷新画布
		settings.setShowRemote(true);
		flushFrames();
		expect(root.children).toHaveLength(1);
		expect(invalidates).toBe(3);

		settings.setShowRemote(false);
		flushFrames();
		expect(root.children).toHaveLength(0);
		expect(invalidates).toBe(4);

		bag.dispose();
		renderer.destroy();
		} finally {
			CanvasTextMetrics.measureText = originalMeasureText;
		}
	});
});
