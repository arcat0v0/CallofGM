import { afterEach, describe, expect, test } from "bun:test";
import {
	defaultMapConfig,
	type SceneActor,
	type SceneDoc,
	WallDoc,
} from "@cogm/shared";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { TypedEmitter } from "../src/features/map/engine/emitter";
import type { MapEngineEvents } from "../src/features/map/engine/map-engine";
import type { MapPointerEvent, MapToolMode } from "../src/features/map/engine/tools";
import type { MapSession } from "../src/features/map/map-session";
import { getTokenDragRuler } from "../src/features/map/measure/drag-ruler";
import { emptyTempState } from "../src/features/map/store/map-state";
import {
	createScenePermissions,
	type SceneDocPatch,
	type SceneDocStoreChange,
} from "../src/features/map/store/scene-doc-store";
import {
	canUseFreeMove,
	SelectTool,
	type SelectToolEngine,
	SelectToolSettings,
	type SelectToolStore,
} from "../src/features/map/tokens/select-tool";
import { DragPreviewScheduler } from "../src/features/map/tokens/token-drag";
import type { TokenDoc } from "../src/features/map/tokens/token-geometry";
import { TokenInteraction } from "../src/features/map/tokens/token-interaction";
import { MapToolbar } from "../src/features/map/toolbar/map-toolbar";
import { resolveToolbar } from "../src/features/map/toolbar/toolbar-model";
import { MapCommandError } from "../src/stores/play/slices/map-slice";

afterEach(cleanup);

const GM: SceneActor = {
	isGm: true,
	userId: "gm",
	seatRole: null,
	characterId: null,
};
const PLAYER: SceneActor = {
	isGm: false,
	userId: "u1",
	seatRole: "pc",
	characterId: "pc-1",
};
const OB: SceneActor = {
	isGm: false,
	userId: "u2",
	seatRole: "ob",
	characterId: null,
};
const POLICY = { allowPlayerDrawings: true };
const TEMPLATE_SNAPSHOT = { shape: "circle" } as const;
const RULER_SNAPSHOT = {
	waypoints: [],
	share: false,
	diagonals: "equidistant" as const,
};

function token(overrides: Partial<TokenDoc> & { id: string }): TokenDoc {
	return {
		levelId: null,
		sort: 0,
		hidden: false,
		createdBy: null,
		x: 100,
		y: 100,
		width: 1,
		height: 1,
		rotation: 0,
		elevation: 0,
		img: null,
		name: "棋子",
		displayName: "owner-hover",
		displayBars: "owner-hover",
		disposition: "neutral",
		characterId: null,
		linked: false,
		ownerUserIds: [],
		bars: [],
		statusIds: [],
		locked: false,
		...overrides,
	} as TokenDoc;
}

function ptr(
	x: number,
	y: number,
	extra: Partial<MapPointerEvent> = {},
): MapPointerEvent {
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

function createSelectHarness(options: {
	actor: SceneActor;
	kind?: "session" | "module";
	readOnlyPreview?: boolean;
	tokens?: TokenDoc[];
	walls?: SceneDoc<"walls">[];
}) {
	let actor = options.actor;
	const tokens = options.tokens ?? [
		token({ id: "t1", x: 100, y: 100, ownerUserIds: ["u1"] }),
	];
	const walls = options.walls ?? [WallDoc.parse({ id: "w1", c: [200, 0, 200, 300] })];
	let selection: readonly string[] = [];
	const listeners = new Set<(change: SceneDocStoreChange) => void>();
	const updates: Array<readonly SceneDocPatch<"tokens">[]> = [];
	const errors: unknown[] = [];

	const engine = {
		config: defaultMapConfig(),
		canvasBounds: { x: 0, y: 0, width: 1000, height: 800 },
		getHiddenLayers: () => [],
		getVisibleVision: () => null,
		canSeeWorld: () => true,
		isTokenConcealed: () => false,
		getSelection: () => selection,
		setSelection: (ids: readonly string[]) => {
			selection = ids;
		},
		getTargets: () => [],
		setTargets: () => {},
		toggleTarget: () => {},
		getHover: () => null,
		setHover: () => {},
		reportCommandError: (err: unknown) => errors.push(err),
		events: { emit: () => {} },
	} as unknown as SelectToolEngine;

	const store = {
		kind: options.kind ?? "session",
		getLevelId: () => null,
		getDocs: (collection: string) =>
			collection === "tokens" ? tokens : collection === "walls" ? walls : [],
		get permissions() {
			if (options.readOnlyPreview) {
				return {
					isGm: true,
					canCreate: () => false,
					canUpdate: () => false,
					canDelete: () => false,
					ownsToken: () => false,
				};
			}
			return createScenePermissions(actor, POLICY);
		},
		subscribe: (listener: (change: SceneDocStoreChange) => void) => {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		update: async (_col: string, patches: readonly SceneDocPatch<"tokens">[]) => {
			updates.push(patches);
		},
		remove: async () => {},
		temp: null,
	} as unknown as SelectToolStore;

	const settings = new SelectToolSettings();
	const interaction = new TokenInteraction({
		setTimeout: () => 0,
		clearTimeout: () => {},
	});
	const tool = new SelectTool({
		engine,
		store,
		interaction,
		settings,
		overlay: { show() {} },
		createScheduler: () =>
			new DragPreviewScheduler(
				{ send() {} },
				{ now: () => 0, setTimeout: () => 0, clearTimeout: () => {} },
				1_000_000,
			),
	});

	const notify = (change: SceneDocStoreChange) => {
		for (const listener of [...listeners]) listener(change);
	};

	return {
		tool,
		engine,
		store,
		settings,
		interaction,
		updates,
		errors,
		setActor(next: SceneActor) {
			actor = next;
			notify({ type: "access" });
		},
		switchScene() {
			notify({ type: "reset" });
		},
		switchLevel() {
			notify({ type: "reset", levelChanged: true });
		},
	};
}

function createToolbarSession(options: {
	actor: SceneActor;
	hostKind?: "session" | "module" | "preview";
	storeKind?: "session" | "module";
	temp?: boolean;
}) {
	let actor = options.actor;
	let toolMode: MapToolMode = "select";
	const events = new TypedEmitter<MapEngineEvents>();
	const storeListeners = new Set<(c: SceneDocStoreChange) => void>();
	const modeCalls: MapToolMode[] = [];
	const config = defaultMapConfig();
	const selectSettings = new SelectToolSettings();

	const session = {
		host: { kind: options.hostKind ?? "session", getRuleId: () => null },
		selectSettings,
		measure: {
			templates: {
				subscribe: () => () => {},
				getSnapshot: () => TEMPLATE_SNAPSHOT,
			},
			ruler: {
				subscribe: () => () => {},
				getSnapshot: () => RULER_SNAPSHOT,
			},
			context: {
				grid: () => defaultMapConfig().grid,
				policy: () => null,
				ruleId: () => null,
			},
		},
		sceneTools: {},
		store: {
			kind:
				options.storeKind ??
				((options.hostKind ?? "session") === "session" ? "session" : "module"),
			get permissions() {
				return createScenePermissions(actor, POLICY);
			},
			temp:
				options.temp === false || (options.hostKind ?? "session") !== "session"
					? null
					: {
							getState: () => emptyTempState(),
							subscribe: () => () => {},
						},
			subscribe: (listener: (c: SceneDocStoreChange) => void) => {
				storeListeners.add(listener);
				return () => storeListeners.delete(listener);
			},
			getMapConfig: () => config,
			getSceneId: () => "ss-1",
			getDocs: () => [],
		},
		engine: {
			events,
			canvas: document.createElement("canvas"),
			config,
			get toolMode() {
				return toolMode;
			},
			setToolMode: (next: MapToolMode) => {
				toolMode = next;
				modeCalls.push(next);
				events.emit("tool", { mode: next });
			},
			getSelection: () => [],
			setSelection: () => {},
			getTargets: () => [],
			setTargets: () => {},
			getHiddenLayers: () => [],
			setLayerVisible: () => {},
			fitScene: () => {},
			viewInfo: () => ({ screen: { width: 1024, height: 768 } }),
			colors: { resolveVar: () => ({ color: 0x336699, alpha: 1 }) },
		},
	} as unknown as MapSession;

	const emitStore = (change: SceneDocStoreChange) => {
		act(() => {
			for (const listener of [...storeListeners]) listener(change);
		});
	};

	return {
		session,
		selectSettings,
		modeCalls,
		setActor(next: SceneActor) {
			actor = next;
			emitStore({ type: "access" });
		},
		switchScene() {
			emitStore({ type: "reset" });
		},
		setToolMode(next: MapToolMode) {
			act(() => {
				toolMode = next;
				events.emit("tool", { mode: next });
			});
		},
	};
}

describe("GM 本机无约束移动（SelectTool 行为与权限边界）", () => {
	test("GM 默认关闭时拖棋受已知墙阻挡与拦截（Shift 仅去吸附、不能穿墙）；开启后同一路线可穿墙，且支持拖动中实时刷新", async () => {
		const h = createSelectHarness({ actor: GM, kind: "session" });
		expect(h.settings.freeMove).toBe(false);

		// 1. 默认关闭：按住 Shift 拖过墙体，仍展示阻挡预览并拒绝提交（绝不能用 Shift 穿墙）
		h.tool.onPointerDown(ptr(150, 150));
		h.tool.onPointerMove(ptr(342, 155, { shiftKey: true }));
		expect(getTokenDragRuler(h.engine)?.blockedSegments).toHaveLength(1);
		h.tool.onPointerUp(ptr(342, 155, { shiftKey: true }));
		await Promise.resolve();
		expect(h.updates).toHaveLength(0);
		expect(h.interaction.has("t1")).toBe(false);
		expect(h.errors[0]).toBeInstanceOf(MapCommandError);
		expect((h.errors[0] as MapCommandError).code).toBe("TOKEN_MOVEMENT_BLOCKED");

		// 2. 拖动中切换开关：预览阻挡状态实时清除，松手同一路线成功穿墙提交
		h.tool.onPointerDown(ptr(150, 150));
		h.tool.onPointerMove(ptr(350, 150));
		expect(getTokenDragRuler(h.engine)?.blockedSegments).toEqual([
			{ index: 0, hitPoint: { x: 200, y: 150 } },
		]);
		h.settings.setFreeMove(true);
		expect(getTokenDragRuler(h.engine)?.blockedSegments).toBeUndefined();
		h.tool.onPointerUp(ptr(350, 150));
		await Promise.resolve();
		expect(h.updates).toEqual([[{ id: "t1", x: 300, y: 100 }]]);

		// 3. 锁定棋子即使开启无约束移动也仍不可拖动
		const lockedHarness = createSelectHarness({
			actor: GM,
			kind: "session",
			tokens: [token({ id: "t-lock", x: 100, y: 100, locked: true })],
		});
		lockedHarness.settings.setFreeMove(true);
		lockedHarness.tool.onPointerDown(ptr(150, 150));
		lockedHarness.tool.onPointerMove(ptr(350, 150));
		lockedHarness.tool.onPointerUp(ptr(350, 150));
		await Promise.resolve();
		expect(lockedHarness.updates).toHaveLength(0);

		h.tool.destroy();
		lockedHarness.tool.destroy();
	});

	test("换图或失去 GM 权限后自动关闭无约束移动；玩家即使强设开关也绝不能穿墙且不做路径截短", async () => {
		const gm = createSelectHarness({ actor: GM, kind: "session" });
		gm.settings.setFreeMove(true);
		expect(gm.settings.freeMove).toBe(true);

		// 换图自动关闭
		gm.switchScene();
		expect(gm.settings.freeMove).toBe(false);

		// 失去 GM 权限自动关闭
		gm.settings.setFreeMove(true);
		gm.setActor(PLAYER);
		expect(gm.settings.freeMove).toBe(false);

		// 玩家试图强行开启：立刻被重置并继续走墙阻挡，失败不提交（不截短路径）
		gm.settings.setFreeMove(true);
		expect(gm.settings.freeMove).toBe(false);
		gm.tool.onPointerDown(ptr(150, 150));
		gm.tool.onPointerMove(ptr(350, 150));
		expect(getTokenDragRuler(gm.engine)?.blockedSegments).toEqual([
			{ index: 0, hitPoint: { x: 200, y: 150 } },
		]);
		gm.tool.onPointerUp(ptr(350, 150));
		await Promise.resolve();
		expect(gm.updates).toHaveLength(0);
		expect(gm.errors.at(-1)).toBeInstanceOf(MapCommandError);
		gm.tool.destroy();
	});

	test("模组编辑器保留原有 GM 自由编辑；预览宿主禁止开启无约束移动", async () => {
		const moduleEditor = createSelectHarness({ actor: GM, kind: "module" });
		expect(canUseFreeMove(moduleEditor.store)).toBe(false);
		expect(moduleEditor.settings.freeMove).toBe(false);
		// 模组编辑器无需打开开关即可自由穿墙摆放棋子
		moduleEditor.tool.onPointerDown(ptr(150, 150));
		moduleEditor.tool.onPointerMove(ptr(350, 150));
		expect(getTokenDragRuler(moduleEditor.engine)?.blockedSegments).toBeUndefined();
		moduleEditor.tool.onPointerUp(ptr(350, 150));
		await Promise.resolve();
		expect(moduleEditor.updates).toEqual([[{ id: "t1", x: 300, y: 100 }]]);
		moduleEditor.tool.destroy();

		// 预览宿主（只读 GM 权限）禁止开启
		const preview = createSelectHarness({
			actor: GM,
			kind: "module",
			readOnlyPreview: true,
		});
		expect(canUseFreeMove(preview.store)).toBe(false);
		preview.settings.setFreeMove(true);
		expect(preview.settings.freeMove).toBe(false);
		preview.tool.destroy();
	});

	test("团内 GM 开关关闭时计入其可见隐藏墙碰撞、开启时放行；玩家保持隐藏墙隔离且权限切换不串用缓存", async () => {
		const hiddenWall = WallDoc.parse({
			id: "w-hidden",
			c: [200, 0, 200, 300],
			hidden: true,
		});
		const sharedWalls = [hiddenWall];
		const h = createSelectHarness({
			actor: GM,
			kind: "session",
			walls: sharedWalls,
		});

		// 1. 团内 GM 开关默认关闭：隐藏墙计入本地碰撞预览与拦截
		h.tool.onPointerDown(ptr(150, 150));
		h.tool.onPointerMove(ptr(350, 150));
		expect(getTokenDragRuler(h.engine)?.blockedSegments).toEqual([
			{ index: 0, hitPoint: { x: 200, y: 150 } },
		]);
		h.tool.onPointerUp(ptr(350, 150));
		await Promise.resolve();
		expect(h.updates).toHaveLength(0);
		expect((h.errors[0] as MapCommandError).code).toBe("TOKEN_MOVEMENT_BLOCKED");

		// 2. GM 开启无约束移动：可穿过隐藏墙
		h.settings.setFreeMove(true);
		h.tool.onPointerDown(ptr(150, 150));
		h.tool.onPointerMove(ptr(350, 150));
		expect(getTokenDragRuler(h.engine)?.blockedSegments).toBeUndefined();
		h.tool.onPointerUp(ptr(350, 150));
		await Promise.resolve();
		expect(h.updates).toEqual([[{ id: "t1", x: 300, y: 100 }]]);

		// 3. 关闭开关后开始拖动越过隐藏墙，拖动中权限从 GM 降级为玩家（walls 数组引用不变）：
		//    必须重建墙体缓存且不能串用 GM 隐藏墙索引，保持玩家隐藏墙信息隔离
		h.interaction.clear(["t1"]);
		h.settings.setFreeMove(false);
		h.tool.onPointerDown(ptr(150, 150));
		h.tool.onPointerMove(ptr(350, 150));
		expect(getTokenDragRuler(h.engine)?.blockedSegments).toEqual([
			{ index: 0, hitPoint: { x: 200, y: 150 } },
		]);
		h.setActor(PLAYER);
		expect(getTokenDragRuler(h.engine)?.blockedSegments).toBeUndefined();

		// 4. 拖动中权限重新升回 GM（同一 walls 数组引用）：立刻重新计入隐藏墙阻挡
		h.setActor(GM);
		expect(getTokenDragRuler(h.engine)?.blockedSegments).toEqual([
			{ index: 0, hitPoint: { x: 200, y: 150 } },
		]);
		h.tool.onPointerCancel();

		// 5. 纯玩家视角（含同款隐藏墙对象）：客户端绝不暴露隐藏墙碰撞预览
		const player = createSelectHarness({
			actor: PLAYER,
			kind: "session",
			walls: sharedWalls,
		});
		player.tool.onPointerDown(ptr(150, 150));
		player.tool.onPointerMove(ptr(350, 150));
		expect(getTokenDragRuler(player.engine)?.blockedSegments).toBeUndefined();
		player.tool.onPointerCancel();

		h.tool.destroy();
		player.tool.destroy();
	});
});

describe("MapToolbar 桌面与窄屏「无约束移动」开关与生命周期", () => {
	test("团内 GM 在桌面竖条与窄屏抽屉的选择工具旁看到独立开关，开启/关闭状态清晰且保持选择工具", () => {
		for (const variant of ["rail", "drawer"] as const) {
			const h = createToolbarSession({ actor: GM, hostKind: "session" });
			const view = render(<MapToolbar session={h.session} variant={variant} />);

			const toggle = view.getByRole("button", { name: "无约束移动" });
			expect(toggle.getAttribute("aria-pressed")).toBe("false");
			expect(toggle.title).toContain("已关闭");
			expect(view.queryByRole("status")).toBeNull();

			// 从其他工具（目标模式）点击「无约束移动」：开启开关并切回选择工具
			h.setToolMode("target");
			fireEvent.click(toggle);
			expect(h.selectSettings.freeMove).toBe(true);
			expect(toggle.getAttribute("aria-pressed")).toBe("true");
			expect(toggle.title).toContain("已开启");
			expect(h.modeCalls.at(-1)).toBe("select");

			// 明确的开启状态提示条，并支持一键关闭
			const status = view.getByRole("status");
			expect(status.textContent).toContain("无约束移动已开启");
			fireEvent.click(view.getByRole("button", { name: "关闭无约束移动" }));
			expect(h.selectSettings.freeMove).toBe(false);
			expect(toggle.getAttribute("aria-pressed")).toBe("false");
			expect(view.queryByRole("status")).toBeNull();

			cleanup();
		}
	});

	test("即使当前不在选择工具，换图或失去 GM 权限后 MapToolbar 也会自动关闭无约束移动", () => {
		const h = createToolbarSession({ actor: GM, hostKind: "session" });
		const view = render(<MapToolbar session={h.session} variant="rail" />);

		fireEvent.click(view.getByRole("button", { name: "无约束移动" }));
		expect(h.selectSettings.freeMove).toBe(true);
		h.setToolMode("target");

		// 换图复位
		h.switchScene();
		expect(h.selectSettings.freeMove).toBe(false);

		// 再次开启后失去 GM 权限：立刻关闭并隐藏按钮
		fireEvent.click(view.getByRole("button", { name: "无约束移动" }));
		expect(h.selectSettings.freeMove).toBe(true);
		h.setActor(PLAYER);
		expect(h.selectSettings.freeMove).toBe(false);
		expect(view.queryByRole("button", { name: "无约束移动" })).toBeNull();
	});

	test("玩家、观战者、模组编辑器与独立预览绝不渲染「无约束移动」开关", () => {
		const cases = [
			{ actor: PLAYER, hostKind: "session" as const },
			{ actor: OB, hostKind: "session" as const },
			{ actor: GM, hostKind: "module" as const },
			{ actor: GM, hostKind: "preview" as const },
		];
		for (const item of cases) {
			const h = createToolbarSession(item);
			const view = render(<MapToolbar session={h.session} variant="rail" />);
			expect(view.queryByRole("button", { name: "无约束移动" })).toBeNull();
			cleanup();
		}

		expect(
			resolveToolbar({
				permissions: createScenePermissions(GM, POLICY),
				hasTempChannel: true,
				preview: true,
			}).freeMove,
		).toBe(false);
		expect(
			resolveToolbar({
				permissions: createScenePermissions(PLAYER, POLICY),
				hasTempChannel: true,
				supportsFreeMove: true,
			}).freeMove,
		).toBe(false);
	});
});
