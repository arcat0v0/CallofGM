import { describe, expect, test } from "bun:test";
import {
	defaultMapConfig,
	type MapConfig,
	type SceneActor,
	type SceneDoc,
	type SceneDocPolicyContext,
	type SceneLevelId,
} from "@cogm/shared";
import type { MapPointerEvent } from "../src/features/map/engine/tools";
import { createScenePermissions } from "../src/features/map/store/scene-doc-store";
import {
	DRAG_SLOP_MOUSE_PX,
	DRAG_SLOP_TOUCH_PX,
	SelectToolSettings,
} from "../src/features/map/tokens/select-tool";
import {
	canUseTargetTool,
	TargetTool,
	type TargetToolEngine,
	type TargetToolStore,
} from "../src/features/map/tokens/target-tool";
import type { TokenDoc } from "../src/features/map/tokens/token-geometry";

const GM: SceneActor = { isGm: true, userId: "gm", seatRole: null, characterId: null };
const PLAYER: SceneActor = { isGm: false, userId: "u1", seatRole: "pc", characterId: "pc-1" };
const OBSERVER: SceneActor = { isGm: false, userId: "u2", seatRole: "ob", characterId: null };
const POLICY: SceneDocPolicyContext = { allowPlayerDrawings: true };

function token(overrides: Partial<TokenDoc> & { id: string }): TokenDoc {
	return {
		sort: 0,
		hidden: false,
		createdBy: null,
		levelId: null,
		x: 0,
		y: 0,
		width: 1,
		height: 1,
		rotation: 0,
		elevation: 0,
		img: null,
		name: "",
		displayName: "owner-hover",
		displayBars: "owner-hover",
		disposition: "hostile",
		characterId: null,
		linked: false,
		ownerUserIds: [],
		bars: [],
		statusIds: [],
		locked: false,
		...overrides,
	} as TokenDoc;
}

function fogDoc(
	id: string,
	mode: "reveal" | "hide",
	polygon: number[],
	levelId: SceneLevelId = null,
): SceneDoc<"fogReveals"> {
	return {
		id,
		sort: 0,
		hidden: false,
		createdBy: null,
		levelId,
		mode,
		polygon,
	} as SceneDoc<"fogReveals">;
}

function event(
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

function key(name: string, extra: Partial<KeyboardEvent> = {}): KeyboardEvent {
	return {
		key: name,
		ctrlKey: false,
		metaKey: false,
		altKey: false,
		shiftKey: false,
		...extra,
	} as KeyboardEvent;
}

function harness(options: {
	actor?: SceneActor;
	tokens: TokenDoc[];
	fog?: SceneDoc<"fogReveals">[];
	config?: Partial<MapConfig>;
	levelId?: SceneLevelId;
}) {
	const config = defaultMapConfig({
		grid: {
			type: "square",
			size: 100,
			distance: 5,
			units: "ft",
			color: "#000000",
			alpha: 0.4,
			offsetX: 0,
			offsetY: 0,
		},
		canvas: { width: 1000, height: 800 },
		padding: 0,
		...options.config,
	});
	let targets: readonly string[] = [];
	let selection: readonly string[] = ["keep-selected"];
	let perspective: string | null = "keep-perspective";
	let hover: string | null = null;
	let levelId: SceneLevelId = options.levelId ?? null;
	let hiddenLayers: string[] = [];
	let concealed = new Set<string>();
	let canSee: (point: { x: number; y: number }) => boolean = () => true;
	const overlay: Array<unknown> = [];
	const forbiddenCalls: string[] = [];

	const engine = {
		config,
		getHiddenLayers: () => hiddenLayers,
		getVisibleVision: () => null,
		canSeeWorld: (point: { x: number; y: number }) => canSee(point),
		isTokenConcealed: (id: string) => concealed.has(id),
		getTargets: () => targets,
		setTargets: (ids: readonly string[]) => {
			targets = ids;
		},
		toggleTarget: (id: string, exclusive = false) => {
			const present = targets.includes(id);
			targets = exclusive
				? present && targets.length === 1
					? []
					: [id]
				: present
					? targets.filter((current) => current !== id)
					: [...targets, id];
		},
		getHover: () => hover,
		setHover: (id: string | null) => {
			hover = id;
		},
		// 哨兵：若目标工具误调用任何选择、视野或面板事件则立刻记录
		getSelection: () => selection,
		setSelection: (ids: readonly string[]) => {
			selection = ids;
			forbiddenCalls.push("setSelection");
		},
		getVisionPerspective: () => perspective,
		setVisionPerspective: (id: string | null) => {
			perspective = id;
			forbiddenCalls.push("setVisionPerspective");
		},
		events: {
			emit: (type: string) => {
				forbiddenCalls.push(`emit:${type}`);
			},
		},
	} as unknown as TargetToolEngine;

	const store = {
		getDocs: (collection: string) =>
			collection === "fogReveals" ? (options.fog ?? []) : options.tokens,
		getLevelId: () => levelId,
		permissions: createScenePermissions(options.actor ?? PLAYER, POLICY),
		update: async () => {
			forbiddenCalls.push("store.update");
		},
		remove: async () => {
			forbiddenCalls.push("store.remove");
		},
	} as unknown as TargetToolStore;

	const settings = new SelectToolSettings();
	const tool = new TargetTool({
		engine,
		store,
		settings,
		overlay: { show: (rect) => overlay.push(rect) },
	});

	return {
		tool,
		engine,
		settings,
		overlay,
		forbiddenCalls,
		targets: () => targets,
		selection: () => selection,
		perspective: () => perspective,
		hover: () => hover,
		setLevelId: (next: SceneLevelId) => {
			levelId = next;
		},
		setHiddenLayers: (next: string[]) => {
			hiddenLayers = next;
		},
		setConcealed: (ids: string[]) => {
			concealed = new Set(ids);
		},
		setCanSee: (fn: (point: { x: number; y: number }) => boolean) => {
			canSee = fn;
		},
	};
}

function mouseClick(
	tool: TargetTool,
	x: number,
	y: number,
	extra: Partial<MapPointerEvent> = {},
) {
	const down = event(x, y, extra);
	const up = { ...down, buttons: 0 };
	if (tool.onPointerDown(down)) {
		tool.onPointerUp(up);
	} else {
		tool.onTap(up);
	}
}

describe("target tool: click, shift toggle, empty clear", () => {
	const tokens = [
		token({ id: "a", x: 100, y: 100, locked: true }),
		token({ id: "b", x: 300, y: 100, ownerUserIds: ["other-user"] }),
	];

	test("player cannot target a token before the first vision calculation", () => {
		const h = harness({ actor: PLAYER, tokens, config: { tokenVision: true } });
		mouseClick(h.tool, 150, 150);
		expect(h.targets()).toEqual([]);
		const gm = harness({ actor: GM, tokens, config: { tokenVision: true } });
		mouseClick(gm.tool, 150, 150);
		expect(gm.targets()).toEqual(["a"]);
	});

	test("click replaces target, clicking sole target again untargets, Shift toggles, empty click clears", () => {
		const h = harness({ actor: PLAYER, tokens });
		expect(h.tool.getCursor()).toBe("crosshair");

		// 点击 a：指定为唯一目标（不要求拥有权，也不受锁定限制）
		mouseClick(h.tool, 150, 150);
		expect(h.targets()).toEqual(["a"]);

		// 点击 b：替换为 b
		mouseClick(h.tool, 350, 150);
		expect(h.targets()).toEqual(["b"]);

		// 再点 b：取消目标
		mouseClick(h.tool, 350, 150);
		expect(h.targets()).toEqual([]);

		// Shift+点击切换增减
		mouseClick(h.tool, 150, 150);
		mouseClick(h.tool, 350, 150, { shiftKey: true });
		expect(h.targets()).toEqual(["a", "b"]);
		mouseClick(h.tool, 150, 150, { shiftKey: true });
		expect(h.targets()).toEqual(["b"]);

		// 多目标状态下普通点击其中一个：收束为仅该目标
		mouseClick(h.tool, 150, 150, { shiftKey: true });
		expect(h.targets()).toEqual(["b", "a"]);
		mouseClick(h.tool, 150, 150);
		expect(h.targets()).toEqual(["a"]);

		// Shift+点空白保留目标；普通点空白清空
		mouseClick(h.tool, 700, 700, { shiftKey: true });
		expect(h.targets()).toEqual(["a"]);
		mouseClick(h.tool, 700, 700);
		expect(h.targets()).toEqual([]);

		// 全程不改变移动选择、本机视野，也不触发属性卡/修改
		expect(h.selection()).toEqual(["keep-selected"]);
		expect(h.perspective()).toBe("keep-perspective");
		expect(h.forbiddenCalls).toEqual([]);
	});

	test("mouse hover updates engine hover and deactivate clears it", () => {
		const h = harness({ actor: PLAYER, tokens });
		h.tool.onPointerMove(event(150, 150));
		expect(h.hover()).toBe("a");
		h.tool.onPointerMove(event(700, 700));
		expect(h.hover()).toBeNull();
		h.tool.onPointerMove(event(150, 150));
		expect(h.hover()).toBe("a");
		h.tool.deactivate();
		expect(h.hover()).toBeNull();
	});
});

describe("target tool: box select and cancel semantics", () => {
	const tokens = [
		token({ id: "a", x: 100, y: 100 }),
		token({ id: "b", x: 300, y: 100 }),
		token({ id: "c", x: 700, y: 600 }),
	];

	test("dragging box replaces targets; Shift+drag appends without duplicates; starting on a token also boxes without moving", () => {
		const h = harness({ actor: PLAYER, tokens });
		h.engine.setTargets(["c"]);

		// 从空白起拖替换
		expect(h.tool.onPointerDown(event(50, 50))).toBe(true);
		// 按下期间未提交
		expect(h.targets()).toEqual(["c"]);
		h.tool.onPointerMove(event(50 + DRAG_SLOP_MOUSE_PX, 50));
		expect(h.overlay).toHaveLength(0);
		h.tool.onPointerMove(event(450, 250));
		expect(h.overlay.at(-1)).toEqual({ x: 50, y: 50, width: 400, height: 200 });
		expect(h.targets()).toEqual(["c"]);
		h.tool.onPointerUp(event(450, 250));
		expect(h.targets()).toEqual(["a", "b"]);
		expect(h.overlay.at(-1)).toBeNull();

		// Shift+拖框追加 c（保留原目标并去重）
		expect(h.tool.onPointerDown(event(650, 550, { shiftKey: true }))).toBe(true);
		h.tool.onPointerMove(event(850, 750, { shiftKey: true }));
		h.tool.onPointerUp(event(850, 750, { shiftKey: true }));
		expect(h.targets()).toEqual(["a", "b", "c"]);

		// 从棋子 a 上起拖：框选而非移动棋子
		expect(h.tool.onPointerDown(event(150, 150))).toBe(true);
		h.tool.onPointerMove(event(350, 150));
		h.tool.onPointerUp(event(350, 150));
		expect(h.targets()).toEqual(["a", "b"]);
		expect(h.forbiddenCalls).toEqual([]);
	});

	test("cancel, Escape, deactivate and destroy abort pending click or box without committing", () => {
		for (const finish of ["cancel", "escape", "deactivate", "destroy"] as const) {
			const h = harness({ actor: PLAYER, tokens });
			h.engine.setTargets(["c"]);
			h.tool.onPointerDown(event(50, 50));
			h.tool.onPointerMove(event(450, 250));
			expect(h.overlay.at(-1)).toEqual({ x: 50, y: 50, width: 400, height: 200 });

			if (finish === "cancel") h.tool.onPointerCancel();
			if (finish === "escape") expect(h.tool.onKeyDown(key("Escape"))).toBe(true);
			if (finish === "deactivate") h.tool.deactivate();
			if (finish === "destroy") h.tool.destroy();

			expect(h.overlay.at(-1)).toBeNull();
			expect(h.targets()).toEqual(["c"]);
			// 取消后的抬起不会补提交
			h.tool.onPointerUp(event(450, 250));
			expect(h.targets()).toEqual(["c"]);
		}

		// 点下棋子未松手即取消：不提交
		const h = harness({ actor: PLAYER, tokens });
		h.engine.setTargets(["c"]);
		h.tool.onPointerDown(event(150, 150));
		h.tool.onPointerCancel();
		h.tool.onPointerUp(event(150, 150));
		expect(h.targets()).toEqual(["c"]);
	});
});

describe("target tool: visibility, floor, fog and permissions", () => {
	test("filters out hidden layer, other floors, hidden tokens (PC), concealed, out-of-sight and manual fog", () => {
		const levels = [{ id: "up", name: "二楼", bottom: 10, top: 20 }];
		const tokens = [
			token({ id: "visible", x: 100, y: 100, levelId: null }),
			token({ id: "hidden", x: 250, y: 100, hidden: true, levelId: null }),
			token({ id: "concealed", x: 400, y: 100, levelId: null }),
			token({ id: "outOfSight", x: 550, y: 100, levelId: null }),
			token({ id: "upper", x: 100, y: 250, levelId: "up" }),
			token({ id: "fogged", x: 250, y: 250, levelId: null }),
		];
		const revealVisible = fogDoc("f1", "reveal", [0, 0, 700, 220, 700, 220, 0, 220]);
		const h = harness({
			actor: PLAYER,
			tokens,
			fog: [revealVisible],
			config: { levels, fog: { enabled: true } },
			levelId: null,
		});
		h.setConcealed(["concealed"]);
		h.setCanSee((point) => point.x < 500);

		// 玩家全图框选只命中当前楼层可见棋子 visible
		h.tool.onPointerDown(event(0, 0));
		h.tool.onPointerMove(event(900, 700));
		h.tool.onPointerUp(event(900, 700));
		expect(h.targets()).toEqual(["visible"]);

		// 切到二楼后只命中二楼（且须满足迷雾/视野）
		h.setLevelId("up");
		h.tool.onPointerDown(event(0, 0));
		h.tool.onPointerMove(event(900, 700));
		h.tool.onPointerUp(event(900, 700));
		expect(h.targets()).toEqual([]);

		// 隐藏 tokens 图层时任何点击和框选都不命中
		h.setLevelId(null);
		h.setHiddenLayers(["tokens"]);
		mouseClick(h.tool, 150, 150);
		expect(h.targets()).toEqual([]);

		// GM 在地面层可看到隐藏棋子与半透明迷雾下的棋子，仍受楼层与隐身/视野过滤
		const gm = harness({
			actor: GM,
			tokens,
			fog: [revealVisible],
			config: { levels, fog: { enabled: true } },
			levelId: null,
		});
		gm.setConcealed(["concealed"]);
		gm.setCanSee((point) => point.x < 500);
		gm.tool.onPointerDown(event(0, 0));
		gm.tool.onPointerMove(event(900, 700));
		gm.tool.onPointerUp(event(900, 700));
		expect(gm.targets()).toEqual(["visible", "hidden", "fogged"]);
	});

	test("visibility is rechecked on pointer release", () => {
		const h = harness({ actor: PLAYER, tokens: [token({ id: "a", x: 100, y: 100 })] });
		h.tool.onPointerDown(event(150, 150));
		h.setConcealed(["a"]);
		h.tool.onPointerUp(event(150, 150));
		expect(h.targets()).toEqual([]);
	});

	test("observer cannot target via click, box, tap or keyboard", () => {
		const h = harness({ actor: OBSERVER, tokens: [token({ id: "a", x: 100, y: 100 })] });
		expect(canUseTargetTool(createScenePermissions(OBSERVER, POLICY))).toBe(false);
		expect(h.tool.getCursor()).toBe("");
		expect(h.tool.onPointerDown(event(150, 150))).toBe(false);
		h.tool.onTap(event(150, 150));
		h.engine.setHover("a");
		expect(h.tool.onKeyDown(key("t"))).toBe(false);
		expect(h.targets()).toEqual([]);
	});
});

describe("target tool: touch gestures and misclick prevention", () => {
	const tokens = [
		token({ id: "a", x: 100, y: 100 }),
		token({ id: "b", x: 300, y: 100 }),
	];

	test("touch single-finger leaves drag to viewport pan, taps target/clear, and pinch cancel never commits", () => {
		const h = harness({ actor: PLAYER, tokens });

		// 默认 boxMode=false：单指按下不抢占视口平移
		expect(h.tool.onPointerDown(event(150, 150, { pointerType: "touch" }))).toBe(false);
		// 短按抬起（引擎派发 onTap）：指定 a
		h.tool.onTap(event(150, 150, { pointerType: "touch" }));
		expect(h.targets()).toEqual(["a"]);

		// 再轻点 a：取消目标
		expect(h.tool.onPointerDown(event(150, 150, { pointerType: "touch" }))).toBe(false);
		h.tool.onTap(event(150, 150, { pointerType: "touch" }));
		expect(h.targets()).toEqual([]);

		// 单指轻点 b，再轻点空白清空
		h.tool.onTap(event(350, 150, { pointerType: "touch" }));
		expect(h.targets()).toEqual(["b"]);
		h.tool.onTap(event(700, 700, { pointerType: "touch" }));
		expect(h.targets()).toEqual([]);

		// 单指从棋子拖动平移超过触屏阈值：即使收到 onTap 也不误触目标
		h.tool.onPointerDown(event(150, 150, { pointerType: "touch" }));
		h.tool.onPointerMove(event(150 + DRAG_SLOP_TOUCH_PX + 5, 150, { pointerType: "touch" }));
		h.tool.onTap(event(150 + DRAG_SLOP_TOUCH_PX + 5, 150, { pointerType: "touch" }));
		expect(h.targets()).toEqual([]);

		// 双指落下触发 cancel：不误触目标
		h.tool.onPointerDown(event(150, 150, { pointerType: "touch" }));
		h.tool.onPointerCancel();
		h.tool.onTap(event(150, 150, { pointerType: "touch" }));
		expect(h.targets()).toEqual([]);
	});

	test("touch boxMode captures single-finger drag to box-target and cancels cleanly on second finger", () => {
		const h = harness({ actor: PLAYER, tokens });
		h.settings.setBoxMode(true);

		expect(h.tool.onPointerDown(event(50, 50, { pointerType: "touch" }))).toBe(true);
		// 未超触屏阈值不画框
		h.tool.onPointerMove(event(50 + DRAG_SLOP_TOUCH_PX, 50, { pointerType: "touch" }));
		expect(h.overlay).toHaveLength(0);
		h.tool.onPointerMove(event(450, 250, { pointerType: "touch" }));
		expect(h.overlay.at(-1)).toEqual({ x: 50, y: 50, width: 400, height: 200 });
		h.tool.onPointerUp(event(450, 250, { pointerType: "touch" }));
		expect(h.targets()).toEqual(["a", "b"]);

		// 双指捏合中断框选：隐藏框并保留原目标
		h.tool.onPointerDown(event(600, 600, { pointerType: "touch" }));
		h.tool.onPointerMove(event(800, 700, { pointerType: "touch" }));
		h.tool.onPointerCancel();
		expect(h.overlay.at(-1)).toBeNull();
		expect(h.targets()).toEqual(["a", "b"]);
	});

	test("double-click, right-click, middle-click, long-press, modifiers and edit keys never open properties/sheet or mutate tokens", () => {
		const h = harness({ actor: GM, tokens });

		// 双击只切换目标，绝不打开人物卡
		mouseClick(h.tool, 150, 150);
		mouseClick(h.tool, 150, 150);
		expect(h.targets()).toEqual([]);

		// 右键、中键与 Alt/Ctrl 组合不接管也不误改目标
		h.engine.setTargets(["a"]);
		expect(h.tool.onPointerDown(event(150, 150, { button: 2 }))).toBe(false);
		h.tool.onTap(event(150, 150, { button: 2 }));
		expect(h.tool.onPointerDown(event(150, 150, { button: 1 }))).toBe(false);
		h.tool.onTap(event(150, 150, { button: 1 }));
		expect(h.tool.onPointerDown(event(150, 150, { altKey: true }))).toBe(false);
		expect(h.tool.onPointerDown(event(150, 150, { ctrlKey: true }))).toBe(false);
		expect(h.targets()).toEqual(["a"]);

		// 触屏长按不弹环形菜单且阻止后续 tap
		h.tool.onPointerDown(event(350, 150, { pointerType: "touch" }));
		expect(h.tool.onLongPress(event(350, 150, { pointerType: "touch" }))).toBe(false);
		h.tool.onTap(event(350, 150, { pointerType: "touch" }));
		expect(h.targets()).toEqual(["a"]);

		// 方向键、Delete、Backspace、Ctrl+A 均不处理
		expect(h.tool.onKeyDown(key("ArrowRight"))).toBe(false);
		expect(h.tool.onKeyDown(key("Delete"))).toBe(false);
		expect(h.tool.onKeyDown(key("Backspace"))).toBe(false);
		expect(h.tool.onKeyDown(key("a", { ctrlKey: true }))).toBe(false);
		expect(h.forbiddenCalls).toEqual([]);
	});

	test("mouse and pen slow press past long-press threshold still allow box dragging and clicking", () => {
		for (const pointerType of ["mouse", "pen"] as const) {
			const h = harness({ actor: PLAYER, tokens });
			// 鼠标 / 触控笔静按超过 450ms 后再拖动框选：不中止手势，正常画框并提交
			expect(h.tool.onPointerDown(event(50, 50, { pointerType }))).toBe(true);
			expect(h.tool.onLongPress(event(50, 50, { pointerType }))).toBe(false);
			h.tool.onPointerMove(event(450, 250, { pointerType }));
			expect(h.overlay.at(-1)).toEqual({ x: 50, y: 50, width: 400, height: 200 });
			h.tool.onPointerUp(event(450, 250, { pointerType }));
			expect(h.targets()).toEqual(["a", "b"]);

			// 静按棋子超过 450ms 后松手仍正常切换目标
			expect(h.tool.onPointerDown(event(150, 150, { pointerType }))).toBe(true);
			expect(h.tool.onLongPress(event(150, 150, { pointerType }))).toBe(false);
			h.tool.onPointerUp(event(150, 150, { pointerType }));
			expect(h.targets()).toEqual(["a"]);
		}

		// 触屏框选模式下未移动的长按安全中止，不误提交
		const touch = harness({ actor: PLAYER, tokens });
		touch.settings.setBoxMode(true);
		expect(touch.tool.onPointerDown(event(150, 150, { pointerType: "touch" }))).toBe(true);
		expect(touch.tool.onLongPress(event(150, 150, { pointerType: "touch" }))).toBe(false);
		touch.tool.onPointerUp(event(150, 150, { pointerType: "touch" }));
		expect(touch.targets()).toEqual([]);
	});

	test("targetAdditive lets touch toggle non-adjacent targets and appends box targets; exiting resets it while keeping boxMode", () => {
		const spread = [
			token({ id: "a", x: 100, y: 100 }),
			token({ id: "b", x: 300, y: 100 }),
			token({ id: "c", x: 700, y: 600 }),
		];
		const h = harness({ actor: PLAYER, tokens: spread });
		let notifications = 0;
		h.settings.subscribe(() => {
			notifications += 1;
		});
		h.settings.setTargetAdditive(true);
		expect(h.settings.targetAdditive).toBe(true);
		expect(notifications).toBe(1);

		// 触屏单指：仍保留空白拖动平移，轻点逐枚追加/移除不相邻目标 a 和 c，点空白不误清
		expect(h.tool.onPointerDown(event(150, 150, { pointerType: "touch" }))).toBe(false);
		h.tool.onTap(event(150, 150, { pointerType: "touch" }));
		expect(h.targets()).toEqual(["a"]);

		expect(h.tool.onPointerDown(event(750, 650, { pointerType: "touch" }))).toBe(false);
		h.tool.onTap(event(750, 650, { pointerType: "touch" }));
		expect(h.targets()).toEqual(["a", "c"]);

		// 点空白保留已累计目标
		h.tool.onTap(event(500, 500, { pointerType: "touch" }));
		expect(h.targets()).toEqual(["a", "c"]);

		// 再次轻点 a 移除 a，保留 c
		h.tool.onTap(event(150, 150, { pointerType: "touch" }));
		expect(h.targets()).toEqual(["c"]);

		// 开启框选配合追加开关：单指拖框把 a、b 追加进已有目标 c
		h.settings.setBoxMode(true);
		expect(h.tool.onPointerDown(event(50, 50, { pointerType: "touch" }))).toBe(true);
		h.tool.onPointerMove(event(450, 250, { pointerType: "touch" }));
		h.tool.onPointerUp(event(450, 250, { pointerType: "touch" }));
		expect(h.targets()).toEqual(["c", "a", "b"]);

		// 退出工具重置 targetAdditive，同时保留共享的 boxMode
		h.tool.deactivate();
		expect(h.settings.targetAdditive).toBe(false);
		expect(h.settings.boxMode).toBe(true);

		// destroy 同样重置 targetAdditive
		h.settings.setTargetAdditive(true);
		h.tool.destroy();
		expect(h.settings.targetAdditive).toBe(false);
	});

	test("T and Shift+T keep working on hovered visible tokens; Escape clears targets when idle", () => {
		const h = harness({ actor: PLAYER, tokens });
		h.engine.setHover("a");
		expect(h.tool.onKeyDown(key("t"))).toBe(true);
		expect(h.targets()).toEqual(["a"]);
		h.engine.setHover("b");
		expect(h.tool.onKeyDown(key("T", { shiftKey: true }))).toBe(true);
		expect(h.targets()).toEqual(["a", "b"]);
		expect(h.tool.onKeyDown(key("t", { altKey: true }))).toBe(false);

		// 悬停棋子被隐身后 T 不生效
		h.setConcealed(["b"]);
		expect(h.tool.onKeyDown(key("t"))).toBe(false);

		// 空闲按 Esc 清空目标，再按 Esc 返回 false
		expect(h.tool.onKeyDown(key("Escape"))).toBe(true);
		expect(h.targets()).toEqual([]);
		expect(h.tool.onKeyDown(key("Escape"))).toBe(false);
	});
});
