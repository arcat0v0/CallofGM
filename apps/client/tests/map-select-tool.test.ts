import { describe, expect, test } from "bun:test";
import {
	defaultMapConfig,
	type SceneActor,
	type SceneDocPolicyContext,
} from "@cogm/shared";
import { gridFromConfig } from "../src/features/map/engine/renderers/grid-lines";
import type { MapPointerEvent } from "../src/features/map/engine/tools";
import {
	getTokenDragRuler,
	subscribeTokenDragRuler,
	type TokenDragRuler,
} from "../src/features/map/measure/drag-ruler";
import { createScenePermissions } from "../src/features/map/store/scene-doc-store";
import {
	DRAG_SLOP_MOUSE_PX,
	DRAG_SLOP_TOUCH_PX,
	SelectTool,
	type SelectToolEngine,
	SelectToolSettings,
	type SelectToolStore,
} from "../src/features/map/tokens/select-tool";
import { DragPreviewScheduler } from "../src/features/map/tokens/token-drag";
import type { TokenDoc } from "../src/features/map/tokens/token-geometry";
import { TokenInteraction } from "../src/features/map/tokens/token-interaction";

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
const OBSERVER: SceneActor = {
	isGm: false,
	userId: "u2",
	seatRole: "ob",
	characterId: null,
};
const POLICY: SceneDocPolicyContext = { allowPlayerDrawings: true };

function token(overrides: Partial<TokenDoc> & { id: string }): TokenDoc {
	return {
		sort: 0,
		hidden: false,
		createdBy: null,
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

type UpdateCall = Array<{ id: string; x?: number; y?: number }>;
type Emitted = { type: string; payload: unknown };

function harness(options: {
	actor?: SceneActor;
	tokens: TokenDoc[];
	updateImpl?: (patches: UpdateCall) => Promise<void>;
	gridType?: "square" | "hex-rows-odd" | "gridless";
}) {
	const config = defaultMapConfig({
		grid: {
			type: options.gridType ?? "square",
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
	});
	let selection: readonly string[] = [];
	let targets: readonly string[] = [];
	let hover: string | null = null;
	const emitted: Emitted[] = [];
	const openedWith: string[][] = [];
	const errors: unknown[] = [];
	const updates: UpdateCall[] = [];
	const previews: Array<{
		id: string;
		position: { x: number; y: number } | null;
		gmOnly: boolean;
	}> = [];
	const overlay: Array<unknown> = [];

	const engine = {
		config,
		canSeeWorld: () => true,
		isTokenConcealed: () => false,
		getHiddenLayers: () => [],
		canvasBounds: { x: 0, y: 0, width: 1000, height: 800 },
		getSelection: () => selection,
		setSelection: (ids: readonly string[]) => {
			selection = ids;
		},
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
		reportCommandError: (error: unknown) => errors.push(error),
		events: {
			emit: (type: string, payload: unknown) => {
				if (type === "token-open") openedWith.push([...selection]);
				emitted.push({ type, payload });
			},
		},
	} as unknown as SelectToolEngine;

	const store = {
		getDocs: (collection: string) =>
			collection === "tokens" ? options.tokens : [],
		permissions: createScenePermissions(options.actor ?? GM, POLICY),
		update: (_collection: string, patches: UpdateCall) => {
			updates.push(patches);
			return options.updateImpl
				? options.updateImpl(patches)
				: Promise.resolve();
		},
		remove: async () => undefined,
		temp: null,
	} as unknown as SelectToolStore;

	const interaction = new TokenInteraction({
		setTimeout: () => 0,
		clearTimeout: () => undefined,
	});
	const settings = new SelectToolSettings();
	const tool = new SelectTool({
		engine,
		store,
		interaction,
		settings,
		overlay: { show: (rect) => overlay.push(rect) },
		createScheduler: () =>
			new DragPreviewScheduler(
				{
					send: (id, position, opts) =>
						previews.push({ id, position, gmOnly: opts.gmOnly }),
				},
				{ now: () => 0, setTimeout: () => 0, clearTimeout: () => undefined },
				1_000_000,
			),
	});
	return {
		tool,
		interaction,
		settings,
		engine,
		emitted,
		openedWith,
		errors,
		updates,
		previews,
		overlay,
		selection: () => selection,
		targets: () => targets,
		hover: () => hover,
	};
}

describe("select tool: clicking", () => {
	const tokens = [
		token({ id: "a", x: 100, y: 100 }),
		token({ id: "b", x: 300, y: 100 }),
	];

	test("click selects, shift-click adds, empty tap clears", () => {
		const h = harness({ tokens });
		expect(h.tool.onPointerDown(event(150, 150))).toBe(true);
		h.tool.onPointerUp(event(150, 150));
		expect(h.selection()).toEqual(["a"]);

		h.tool.onPointerDown(event(350, 150, { shiftKey: true }));
		h.tool.onPointerUp(event(350, 150, { shiftKey: true }));
		expect(h.selection()).toEqual(["a", "b"]);

		// shift-click an already selected token removes it on release
		h.tool.onPointerDown(event(150, 150, { shiftKey: true }));
		h.tool.onPointerUp(event(150, 150, { shiftKey: true }));
		expect(h.selection()).toEqual(["b"]);

		h.tool.onTap(event(700, 700));
		expect(h.selection()).toEqual([]);
	});

	test("middle, right and empty single-finger drags leave the gesture to the viewport", () => {
		const h = harness({ tokens });
		expect(h.tool.onPointerDown(event(150, 150, { button: 2 }))).toBe(false);
		expect(h.tool.onPointerDown(event(150, 150, { button: 1 }))).toBe(false);
		expect(
			h.tool.onPointerDown(event(700, 700, { pointerType: "touch" })),
		).toBe(false);
		expect(h.selection()).toEqual([]);
	});

	test("hovering a token (mouse only) sets the engine hover", () => {
		const h = harness({ tokens });
		h.tool.onPointerMove(event(150, 150));
		expect(h.hover()).toBe("a");
		expect(h.tool.getCursor()).toBe("pointer");
		h.tool.onPointerMove(event(700, 700));
		expect(h.hover()).toBeNull();
		h.tool.onPointerMove(event(150, 150, { pointerType: "touch" }));
		expect(h.hover()).toBeNull();
	});
});

describe("select tool: desktop token actions", () => {
	const tokens = [
		token({ id: "a", x: 100, y: 100 }),
		token({ id: "b", x: 300, y: 100 }),
	];
	const right = { button: 2, buttons: 2 };

	function click(
		tool: SelectTool,
		x = 150,
		extra: Partial<MapPointerEvent> = {},
	) {
		const down = event(x, 150, extra);
		const up = { ...down, buttons: 0 };
		if (tool.onPointerDown(down)) tool.onPointerUp(up);
		else tool.onTap(up);
	}

	test("right-click selects only the hit before requesting properties, without the touch menu", () => {
		const h = harness({ tokens });
		h.engine.setSelection(["a", "b"]);
		click(h.tool, 350, right);
		expect(h.openedWith).toEqual([["b"]]);
		expect(h.emitted).toEqual([
			{ type: "token-open", payload: { tokenId: "b", action: "properties" } },
		]);
		expect(h.updates).toHaveLength(0);
	});

	test("right drag returning to its start, middle click and empty right click preserve selection", () => {
		const h = harness({ tokens });
		h.engine.setSelection(["b"]);
		const start = event(150, 150, right);
		expect(h.tool.onPointerDown(start)).toBe(false);
		expect(h.selection()).toEqual(["b"]);
		h.tool.onPointerMove(event(155, 150, right));
		h.tool.onPointerMove(start);
		h.tool.onTap(start);
		click(h.tool, 150, { button: 1 });
		click(h.tool, 650, right);
		expect(h.selection()).toEqual(["b"]);
		expect(h.emitted).toHaveLength(0);
		expect(h.updates).toHaveLength(0);
	});

	test("a quick second click on the same token selects it alone before requesting the sheet", () => {
		const h = harness({ tokens });
		click(h.tool);
		expect(h.emitted).toHaveLength(0);
		h.engine.setSelection(["b", "a"]);
		click(h.tool, 152);
		expect(h.openedWith).toEqual([["a"]]);
		expect(h.emitted).toEqual([
			{ type: "token-open", payload: { tokenId: "a", action: "sheet" } },
		]);
	});

	test("different tokens, distant clicks, slow clicks, touch and modified clicks never form a double click", () => {
		for (const extra of [
			{ shiftKey: true },
			{ ctrlKey: true },
			{ altKey: true },
			{ metaKey: true },
			{ pointerType: "touch" },
		] as const) {
			const h = harness({ tokens });
			click(h.tool);
			click(h.tool, 150, extra);
			click(h.tool);
			expect(h.openedWith).toEqual([]);
		}
		const h = harness({ tokens });
		click(h.tool);
		click(h.tool, 350);
		click(h.tool, 380);
		click(h.tool, 150, {
			original: { timeStamp: 1 } as MapPointerEvent["original"],
		});
		click(h.tool, 150, {
			original: { timeStamp: 1001 } as MapPointerEvent["original"],
		});
		expect(h.openedWith).toEqual([]);
	});

	test("a cancelled press or a drag out and back breaks double clicks, even on read-only tokens", () => {
		for (const actor of [GM, OBSERVER]) {
			const h = harness({ tokens, actor });
			click(h.tool);
			h.tool.onPointerDown(event(150, 150));
			h.tool.onPointerMove(event(170, 150));
			h.tool.onPointerMove(event(150, 150));
			h.tool.onPointerUp(event(150, 150));
			click(h.tool);
			h.tool.onPointerCancel();
			click(h.tool);
			expect(h.openedWith).toEqual([]);
			if (actor === OBSERVER) expect(h.emitted).toEqual([]);
		}
	});

	test("visibility is rechecked on release for both actions", () => {
		const h = harness({ tokens });
		click(h.tool);
		h.tool.onPointerDown(event(150, 150));
		h.engine.canSeeWorld = () => false;
		h.tool.onPointerUp(event(150, 150));
		h.engine.canSeeWorld = () => true;
		h.tool.onPointerDown(event(150, 150, right));
		h.engine.isTokenConcealed = (id) => id === "a";
		h.tool.onTap(event(150, 150, right));
		expect(h.openedWith).toEqual([]);
	});
});

describe("select tool: box select", () => {
	const tokens = [
		token({ id: "a", x: 100, y: 100 }),
		token({ id: "b", x: 300, y: 100 }),
		token({ id: "c", x: 700, y: 600 }),
	];

	test("plain mouse drag replaces the selection, a click clears it, Shift-click preserves it", () => {
		const h = harness({ tokens });
		h.engine.setSelection(["c"]);
		expect(h.tool.onPointerDown(event(450, 250))).toBe(true);
		h.tool.onPointerMove(event(50, 50));
		h.tool.onPointerUp(event(50, 50));
		expect(h.selection()).toEqual(["a", "b"]);
		h.tool.onPointerDown(event(50, 50, { shiftKey: true }));
		h.tool.onPointerUp(event(50, 50));
		expect(h.selection()).toEqual(["a", "b"]);
		h.tool.onPointerDown(event(50, 50));
		h.tool.onPointerUp(event(52, 50));
		expect(h.selection()).toEqual([]);
		expect(h.emitted).toEqual([]);
	});

	test("box selection excludes hidden, concealed and out-of-sight tokens", () => {
		const h = harness({
			actor: PLAYER,
			tokens: [...tokens, token({ id: "d", x: 500, y: 100, hidden: true })],
		});
		h.engine.isTokenConcealed = (id) => id === "b";
		h.engine.canSeeWorld = (point) => point.x < 700;
		h.tool.onPointerDown(event(50, 50));
		h.tool.onPointerMove(event(900, 750));
		h.tool.onPointerUp(event(900, 750));
		expect(h.selection()).toEqual(["a"]);
		h.engine.getHiddenLayers = () => ["tokens"];
		h.tool.onPointerDown(event(50, 50));
		h.tool.onPointerMove(event(900, 750));
		h.tool.onPointerUp(event(900, 750));
		expect(h.selection()).toEqual([]);
	});

	test("shift-drag on empty space box-selects, adding to the selection", () => {
		const h = harness({ tokens });
		h.engine.setSelection(["c"]);
		expect(h.tool.onPointerDown(event(50, 50, { shiftKey: true }))).toBe(true);
		h.tool.onPointerMove(event(450, 250, { shiftKey: true }));
		expect(h.overlay.at(-1)).toEqual({ x: 50, y: 50, width: 400, height: 200 });
		h.tool.onPointerUp(event(450, 250, { shiftKey: true }));
		expect(h.selection()).toEqual(["c", "a", "b"]);
		expect(h.overlay.at(-1)).toBeNull();
	});

	test("the box mode toggle makes a plain drag on empty space box-select (touch)", () => {
		const h = harness({ tokens });
		h.settings.setBoxMode(true);
		expect(h.tool.onPointerDown(event(50, 50, { pointerType: "touch" }))).toBe(
			true,
		);
		h.tool.onPointerMove(event(450, 250, { pointerType: "touch" }));
		h.tool.onPointerUp(event(450, 250, { pointerType: "touch" }));
		expect(h.selection()).toEqual(["a", "b"]);
	});

	test("a box that never moved selects nothing, clears a plain selection, and cancel hides it", () => {
		const h = harness({ tokens });
		h.settings.setBoxMode(true);
		h.engine.setSelection(["a"]);
		h.tool.onPointerDown(event(50, 50));
		h.tool.onPointerUp(event(50, 50));
		expect(h.selection()).toEqual([]);
		h.engine.setSelection(["a"]);
		h.tool.onPointerDown(event(50, 50, { shiftKey: true }));
		h.tool.onPointerUp(event(50, 50, { shiftKey: true }));
		expect(h.selection()).toEqual(["a"]);
		h.engine.setSelection([]);
		h.tool.onPointerDown(event(50, 50));
		h.tool.onPointerMove(event(400, 400));
		h.tool.onPointerCancel();
		expect(h.overlay.at(-1)).toBeNull();
		expect(h.selection()).toEqual([]);
	});
});

describe("select tool: dragging and committing", () => {
	const tokens = [
		token({ id: "a", x: 100, y: 100 }),
		token({ id: "b", x: 300, y: 100 }),
	];

	test("drag notifications pair once on release, cancel, Escape or teardown, before the commit resolves", () => {
		for (const finish of [
			"release",
			"cancel",
			"escape",
			"deactivate",
			"destroy",
		]) {
			const h = harness({ tokens });
			h.tool.onPointerDown(event(150, 150));
			h.tool.onPointerMove(event(152, 150));
			expect(h.emitted).toEqual([]);
			h.tool.onPointerMove(event(250, 150));
			h.tool.onPointerMove(event(260, 150));
			expect(h.emitted).toEqual([
				{ type: "token-dragging", payload: { active: true } },
			]);
			switch (finish) {
				case "release":
					h.tool.onPointerUp(event(260, 150));
					break;
				case "cancel":
					h.tool.onPointerCancel();
					break;
				case "escape":
					h.tool.onKeyDown(key("Escape"));
					break;
				case "deactivate":
					h.tool.deactivate();
					break;
				case "destroy":
					h.tool.destroy();
					break;
			}
			h.tool.destroy();
			expect(h.emitted).toEqual([
				{ type: "token-dragging", payload: { active: true } },
				{ type: "token-dragging", payload: { active: false } },
			]);
		}
	});

	test("a drag moves the token live, snaps, then commits one update on release", async () => {
		const h = harness({ tokens });
		h.tool.onPointerDown(event(150, 150));
		// below the slop: not a drag yet
		h.tool.onPointerMove(event(150 + DRAG_SLOP_MOUSE_PX, 150));
		expect(h.interaction.has("a")).toBe(false);
		h.tool.onPointerMove(event(293, 262));
		expect(h.interaction.get("a")).toEqual({ x: 200, y: 200 });
		expect(h.updates).toHaveLength(0);
		h.tool.onPointerUp(event(293, 262));
		await Promise.resolve();
		expect(h.updates).toEqual([[{ id: "a", x: 200, y: 200 }]]);
		// the override stays until the document catches up
		expect(h.interaction.get("a")).toEqual({ x: 200, y: 200 });
		expect(h.previews.at(-1)).toEqual({
			id: "a",
			position: null,
			gmOnly: false,
		});
	});

	test("shift while dragging turns snapping off", () => {
		const h = harness({ tokens });
		h.tool.onPointerDown(event(150, 150));
		h.tool.onPointerMove(event(293, 262, { shiftKey: true }));
		expect(h.interaction.get("a")).toEqual({ x: 243, y: 212 });
	});

	test("dragging a member of a multi-selection moves the whole group", async () => {
		const h = harness({ tokens });
		h.engine.setSelection(["a", "b"]);
		h.tool.onPointerDown(event(150, 150));
		h.tool.onPointerMove(event(250, 150));
		h.tool.onPointerUp(event(250, 150));
		await Promise.resolve();
		expect(h.updates[0]).toEqual([
			{ id: "a", x: 200, y: 100 },
			{ id: "b", x: 400, y: 100 },
		]);
		expect(h.selection()).toEqual(["a", "b"]);
	});

	test("a failed commit rolls the token back and reports the error", async () => {
		const failure = new Error("rejected");
		const h = harness({ tokens, updateImpl: () => Promise.reject(failure) });
		h.tool.onPointerDown(event(150, 150));
		h.tool.onPointerMove(event(350, 250));
		h.tool.onPointerUp(event(350, 250));
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(h.interaction.has("a")).toBe(false);
		expect(h.errors).toEqual([failure]);
	});

	test("dropping where it started sends nothing", async () => {
		const h = harness({ tokens });
		h.tool.onPointerDown(event(150, 150));
		h.tool.onPointerMove(event(190, 150));
		h.tool.onPointerUp(event(190, 150));
		await Promise.resolve();
		expect(h.updates).toHaveLength(0);
		expect(h.interaction.has("a")).toBe(false);
	});

	test("cancelling a drag (second finger, Esc) restores the token and clears previews", () => {
		const h = harness({ tokens });
		h.tool.onPointerDown(event(150, 150, { pointerType: "touch" }));
		h.tool.onPointerMove(event(450, 250, { pointerType: "touch" }));
		expect(h.interaction.has("a")).toBe(true);
		h.tool.onPointerCancel();
		expect(h.interaction.has("a")).toBe(false);
		expect(h.updates).toHaveLength(0);
		expect(h.previews.at(-1)?.position).toBeNull();
	});

	test("touch needs a larger movement before a drag starts", () => {
		const h = harness({ tokens });
		h.tool.onPointerDown(event(150, 150, { pointerType: "touch" }));
		h.tool.onPointerMove(
			event(150 + DRAG_SLOP_TOUCH_PX, 150, { pointerType: "touch" }),
		);
		expect(h.interaction.has("a")).toBe(false);
		h.tool.onPointerMove(
			event(150 + DRAG_SLOP_TOUCH_PX + 5, 150, { pointerType: "touch" }),
		);
		expect(h.interaction.has("a")).toBe(true);
	});

	test("dragging stays inside the canvas", () => {
		const h = harness({ tokens });
		h.tool.onPointerDown(event(150, 150));
		h.tool.onPointerMove(event(5000, 5000));
		expect(h.interaction.get("a")).toEqual({ x: 900, y: 700 });
	});

	test("hidden tokens preview only to the GM", () => {
		const hidden = [token({ id: "h", x: 100, y: 100, hidden: true })];
		const h = harness({ tokens: hidden });
		h.tool.onPointerDown(event(150, 150));
		h.tool.onPointerMove(event(450, 250));
		// 预览由调度器发出；这里只验证调度器收到了 gmOnly 标记
		h.tool.onPointerUp(event(450, 250));
		expect(h.previews.some((message) => message.gmOnly)).toBe(true);
	});
});

describe("select tool: permission gating", () => {
	const own = token({ id: "own", x: 100, y: 100, ownerUserIds: ["u1"] });
	const other = token({ id: "other", x: 300, y: 100, ownerUserIds: ["u9"] });
	const pcToken = token({ id: "pc", x: 500, y: 100, characterId: "pc-1" });
	const locked = token({
		id: "locked",
		x: 100,
		y: 300,
		ownerUserIds: ["u1"],
		locked: true,
	});

	test("a player drags their own token, found by owner id or claimed character", async () => {
		const h = harness({ actor: PLAYER, tokens: [own, other, pcToken] });
		h.tool.onPointerDown(event(150, 150));
		h.tool.onPointerMove(event(350, 150));
		h.tool.onPointerUp(event(350, 150));
		await Promise.resolve();
		expect(h.updates[0]?.[0]?.id).toBe("own");

		h.tool.onPointerDown(event(550, 150));
		h.tool.onPointerMove(event(550, 350));
		h.tool.onPointerUp(event(550, 350));
		await Promise.resolve();
		expect(h.updates[1]?.[0]?.id).toBe("pc");
	});

	test("a player can select but not move someone else's token", async () => {
		const h = harness({ actor: PLAYER, tokens: [own, other] });
		expect(h.tool.onPointerDown(event(350, 150))).toBe(true);
		h.tool.onPointerMove(event(550, 150));
		h.tool.onPointerUp(event(550, 150));
		await Promise.resolve();
		expect(h.selection()).toEqual(["other"]);
		expect(h.updates).toHaveLength(0);
		expect(h.interaction.has("other")).toBe(false);
	});

	test("observers cannot move any token", async () => {
		const h = harness({ actor: OBSERVER, tokens: [own] });
		h.tool.onPointerDown(event(150, 150));
		h.tool.onPointerMove(event(550, 150));
		h.tool.onPointerUp(event(550, 150));
		await Promise.resolve();
		expect(h.updates).toHaveLength(0);
	});

	test("locked tokens do not move, not even for the GM", async () => {
		for (const actor of [PLAYER, GM]) {
			const h = harness({ actor, tokens: [locked] });
			h.tool.onPointerDown(event(150, 350));
			h.tool.onPointerMove(event(550, 350));
			h.tool.onPointerUp(event(550, 350));
			await Promise.resolve();
			expect(h.updates).toHaveLength(0);
		}
	});

	test("in a mixed selection only movable tokens move", async () => {
		const h = harness({ actor: PLAYER, tokens: [own, other] });
		h.engine.setSelection(["own", "other"]);
		h.tool.onPointerDown(event(150, 150));
		h.tool.onPointerMove(event(250, 150));
		h.tool.onPointerUp(event(250, 150));
		await Promise.resolve();
		expect(h.updates[0]).toEqual([{ id: "own", x: 200, y: 100 }]);
	});

	test("Delete asks only for tokens the user may delete (GM only)", () => {
		const gm = harness({ actor: GM, tokens: [own, other] });
		gm.engine.setSelection(["own", "other"]);
		expect(gm.tool.onKeyDown(key("Delete"))).toBe(true);
		expect(gm.emitted).toEqual([
			{ type: "delete-request", payload: { ids: ["own", "other"] } },
		]);

		const player = harness({ actor: PLAYER, tokens: [own, other] });
		player.engine.setSelection(["own"]);
		expect(player.tool.onKeyDown(key("Delete"))).toBe(false);
		expect(player.emitted).toHaveLength(0);
	});
});

describe("select tool: keyboard", () => {
	const tokens = [
		token({ id: "a", x: 100, y: 100 }),
		token({ id: "b", x: 300, y: 100 }),
	];

	test("arrow keys nudge by one cell and commit", async () => {
		const h = harness({ tokens });
		h.engine.setSelection(["a"]);
		expect(h.tool.onKeyDown(key("ArrowRight"))).toBe(true);
		await Promise.resolve();
		expect(h.updates[0]).toEqual([{ id: "a", x: 200, y: 100 }]);
		// 连按：基于尚未确认的覆盖位置继续前进，不丢步
		expect(h.tool.onKeyDown(key("ArrowRight"))).toBe(true);
		expect(h.updates[1]).toEqual([{ id: "a", x: 300, y: 100 }]);
	});

	test("nudging stops at the canvas edge and sends nothing when blocked", () => {
		const edge = [token({ id: "e", x: 900, y: 100 })];
		const h = harness({ tokens: edge });
		h.engine.setSelection(["e"]);
		h.tool.onKeyDown(key("ArrowRight"));
		expect(h.updates).toHaveLength(0);
	});

	test("nudge needs a selection and respects permissions", () => {
		const h = harness({ actor: PLAYER, tokens });
		expect(h.tool.onKeyDown(key("ArrowLeft"))).toBe(false);
		h.engine.setSelection(["a"]);
		expect(h.tool.onKeyDown(key("ArrowLeft"))).toBe(true);
		expect(h.updates).toHaveLength(0);
	});

	test("T targets the hovered token exclusively; shift adds; again removes", () => {
		const h = harness({ tokens });
		h.engine.setHover("a");
		h.tool.onKeyDown(key("t"));
		expect(h.targets()).toEqual(["a"]);
		h.engine.setHover("b");
		h.tool.onKeyDown(key("t"));
		expect(h.targets()).toEqual(["b"]);
		h.engine.setHover("a");
		h.tool.onKeyDown(key("T", { shiftKey: true }));
		expect(h.targets()).toEqual(["b", "a"]);
		h.tool.onKeyDown(key("T", { shiftKey: true }));
		expect(h.targets()).toEqual(["b"]);
	});

	test("T and select-all exclude tokens behind manual fog even if hover is stale", () => {
		const h = harness({ actor: PLAYER, tokens });
		h.engine.config.fog.enabled = true;
		h.engine.setHover("a");
		expect(h.tool.onKeyDown(key("t"))).toBe(false);
		expect(h.targets()).toEqual([]);
		h.tool.onKeyDown(key("a", { ctrlKey: true }));
		expect(h.selection()).toEqual([]);
	});

	test("T without hover targets the selection", () => {
		const h = harness({ tokens });
		h.engine.setSelection(["a", "b"]);
		h.tool.onKeyDown(key("t"));
		expect(h.targets()).toEqual(["a", "b"]);
		h.tool.onKeyDown(key("t"));
		expect(h.targets()).toEqual([]);
		h.engine.setSelection([]);
		expect(h.tool.onKeyDown(key("t"))).toBe(false);
	});

	test("Escape cancels a drag first, then clears the selection; Ctrl+A selects all", () => {
		const h = harness({ tokens });
		h.tool.onPointerDown(event(150, 150));
		h.tool.onPointerMove(event(450, 250));
		expect(h.interaction.has("a")).toBe(true);
		h.tool.onKeyDown(key("Escape"));
		expect(h.interaction.has("a")).toBe(false);
		expect(h.selection()).toEqual(["a"]);
		h.tool.onKeyDown(key("Escape"));
		expect(h.selection()).toEqual([]);
		h.tool.onKeyDown(key("a", { ctrlKey: true }));
		expect(h.selection()).toEqual(["a", "b"]);
	});

	test("modifier shortcuts are not swallowed", () => {
		const h = harness({ tokens });
		h.engine.setSelection(["a"]);
		expect(h.tool.onKeyDown(key("ArrowRight", { ctrlKey: true }))).toBe(false);
		expect(h.tool.onKeyDown(key("t", { altKey: true }))).toBe(false);
	});
});

describe("select tool: long press", () => {
	const tokens = [token({ id: "a", x: 100, y: 100 })];

	test("touch long press on a token opens the ring menu and ignores the release", () => {
		const h = harness({ tokens });
		h.tool.onPointerDown(event(150, 150, { pointerType: "touch" }));
		expect(h.tool.onLongPress(event(150, 150, { pointerType: "touch" }))).toBe(
			true,
		);
		expect(h.emitted).toEqual([
			{
				type: "token-menu",
				payload: { tokenId: "a", screen: { x: 150, y: 150 } },
			},
		]);
		h.tool.onPointerMove(event(450, 450, { pointerType: "touch" }));
		h.tool.onPointerUp(event(450, 450, { pointerType: "touch" }));
		expect(h.interaction.has("a")).toBe(false);
		expect(h.updates).toHaveLength(0);
		expect(h.selection()).toEqual(["a"]);
	});

	test("touch long press on empty space is forwarded for ping (task 9)", () => {
		const h = harness({ tokens });
		expect(h.tool.onLongPress(event(700, 500, { pointerType: "touch" }))).toBe(
			true,
		);
		expect(h.emitted).toEqual([
			{
				type: "long-press",
				payload: {
					world: { x: 700, y: 500 },
					screen: { x: 700, y: 500 },
					pointerType: "touch",
				},
			},
		]);
	});

	test("a mouse never triggers the ring menu or the empty-space hook", () => {
		const h = harness({ tokens });
		h.tool.onPointerDown(event(150, 150));
		expect(h.tool.onLongPress(event(150, 150))).toBe(false);
		expect(h.tool.onLongPress(event(700, 500))).toBe(false);
		expect(h.emitted).toHaveLength(0);
	});
});

describe("select tool: drag measurement", () => {
	const tokens = [
		token({ id: "a", x: 100, y: 100 }),
		token({ id: "b", x: 300, y: 100 }),
	];

	test("square-grid drag publishes the primary token's snapped centre path locally", () => {
		const h = harness({ tokens });
		const observed: Array<TokenDragRuler | null> = [];
		const off = subscribeTokenDragRuler(h.engine, (ruler) =>
			observed.push(ruler),
		);
		h.tool.onPointerDown(event(150, 150));
		h.tool.onPointerMove(event(293, 262));
		expect(getTokenDragRuler(h.engine)).toEqual({
			path: [
				{ x: 150, y: 150 },
				{ x: 250, y: 250 },
			],
			size: { width: 100, height: 100 },
		});
		expect(observed.at(-1)).toEqual({
			path: [
				{ x: 150, y: 150 },
				{ x: 250, y: 250 },
			],
			size: { width: 100, height: 100 },
		});
		h.tool.onPointerUp(event(293, 262));
		expect(getTokenDragRuler(h.engine)).toBeNull();
		expect(observed.at(-1)).toBeNull();
		off();
	});

	test("shift disables snapping for the measured centre path", () => {
		const h = harness({ tokens });
		h.tool.onPointerDown(event(150, 150));
		h.tool.onPointerMove(event(293, 262, { shiftKey: true }));
		expect(getTokenDragRuler(h.engine)).toEqual({
			path: [
				{ x: 150, y: 150 },
				{ x: 293, y: 262 },
			],
			size: { width: 100, height: 100 },
		});
	});

	test("hex grids measure from the original centre to the snapped hex centre", () => {
		const geometry = defaultMapConfig({
			grid: {
				type: "hex-rows-odd",
				size: 100,
				distance: 5,
				units: "ft",
				color: "#000000",
				alpha: 0.4,
				offsetX: 0,
				offsetY: 0,
			},
		}).grid;
		const grid = gridFromConfig(geometry);
		const offset = { i: 2, j: 2 };
		const center = grid.getCenter(offset);
		const neighbor = grid.getCenter(grid.getNeighbors(offset)[0]!);
		const h = harness({
			tokens: [token({ id: "h", x: center.x - 50, y: center.y - 50 })],
			gridType: "hex-rows-odd",
		});
		h.tool.onPointerDown(event(center.x, center.y));
		h.tool.onPointerMove(event(neighbor.x, neighbor.y));
		expect(getTokenDragRuler(h.engine)).toEqual({
			path: [center, neighbor],
			size: { width: 100, height: 100 },
		});
	});

	test("gridless drag measures the exact original and dragged centres", () => {
		const h = harness({ tokens, gridType: "gridless" });
		h.tool.onPointerDown(event(150, 150));
		h.tool.onPointerMove(event(186, 150));
		expect(getTokenDragRuler(h.engine)).toEqual({
			path: [
				{ x: 150, y: 150 },
				{ x: 186, y: 150 },
			],
			size: { width: 100, height: 100 },
		});
	});

	test("group drag shows only the primary token line", () => {
		const first = harness({ tokens });
		first.engine.setSelection(["a", "b"]);
		first.tool.onPointerDown(event(150, 150));
		first.tool.onPointerMove(event(250, 150));
		expect(getTokenDragRuler(first.engine)).toEqual({
			path: [
				{ x: 150, y: 150 },
				{ x: 250, y: 150 },
			],
			size: { width: 100, height: 100 },
		});

		const second = harness({ tokens });
		second.engine.setSelection(["a", "b"]);
		second.tool.onPointerDown(event(350, 150));
		second.tool.onPointerMove(event(450, 150));
		expect(getTokenDragRuler(second.engine)).toEqual({
			path: [
				{ x: 350, y: 150 },
				{ x: 450, y: 150 },
			],
			size: { width: 100, height: 100 },
		});
	});

	test("a drag snapped back onto its original centre hides the ruler", () => {
		const h = harness({ tokens });
		h.tool.onPointerDown(event(150, 150));
		h.tool.onPointerMove(event(156, 150));
		expect(h.interaction.has("a")).toBe(true);
		expect(getTokenDragRuler(h.engine)).toBeNull();
	});

	test("release, cancel, Escape, tool switch and destroy clear the drag ruler", () => {
		for (const finish of [
			"release",
			"cancel",
			"escape",
			"deactivate",
			"destroy",
		] as const) {
			const h = harness({ tokens });
			h.tool.onPointerDown(event(150, 150));
			h.tool.onPointerMove(event(250, 150));
			expect(getTokenDragRuler(h.engine)).not.toBeNull();
			switch (finish) {
				case "release":
					h.tool.onPointerUp(event(250, 150));
					break;
				case "cancel":
					h.tool.onPointerCancel();
					break;
				case "escape":
					h.tool.onKeyDown(key("Escape"));
					break;
				case "deactivate":
					h.tool.deactivate();
					break;
				case "destroy":
					h.tool.destroy();
					break;
			}
			expect(getTokenDragRuler(h.engine)).toBeNull();
			h.tool.destroy();
		}
	});

	test("a player dragging from a non-movable member of a mixed selection moves nothing and shows no ruler", async () => {
		const owned = token({ id: "own", x: 100, y: 100, ownerUserIds: ["u1"] });
		const foreign = token({
			id: "foreign",
			x: 300,
			y: 100,
			ownerUserIds: ["u9"],
		});
		const h = harness({ actor: PLAYER, tokens: [owned, foreign] });
		h.engine.setSelection(["own", "foreign"]);
		h.tool.onPointerDown(event(350, 150));
		h.tool.onPointerMove(event(450, 150));
		expect(h.interaction.has("own")).toBe(false);
		expect(h.interaction.has("foreign")).toBe(false);
		expect(getTokenDragRuler(h.engine)).toBeNull();
		expect(h.emitted).toEqual([]);
		h.tool.onPointerUp(event(450, 150));
		expect(h.selection()).toEqual(["own", "foreign"]);
		await Promise.resolve();
		expect(h.updates).toHaveLength(0);
	});

	test("a player dragging from the movable member moves only it and measures it", async () => {
		const owned = token({ id: "own", x: 100, y: 100, ownerUserIds: ["u1"] });
		const foreign = token({
			id: "foreign",
			x: 300,
			y: 100,
			ownerUserIds: ["u9"],
		});
		const h = harness({ actor: PLAYER, tokens: [owned, foreign] });
		h.engine.setSelection(["own", "foreign"]);
		h.tool.onPointerDown(event(150, 150));
		h.tool.onPointerMove(event(250, 150));
		expect(h.interaction.get("own")).toEqual({ x: 200, y: 100 });
		expect(h.interaction.has("foreign")).toBe(false);
		expect(getTokenDragRuler(h.engine)).toEqual({
			path: [
				{ x: 150, y: 150 },
				{ x: 250, y: 150 },
			],
			size: { width: 100, height: 100 },
		});
		h.tool.onPointerUp(event(250, 150));
		await Promise.resolve();
		expect(h.updates[0]).toEqual([{ id: "own", x: 200, y: 100 }]);
	});

	test("observers and hidden tokens never expose a drag ruler to players", () => {
		const observer = harness({ actor: OBSERVER, tokens });
		observer.tool.onPointerDown(event(150, 150));
		observer.tool.onPointerMove(event(250, 150));
		expect(getTokenDragRuler(observer.engine)).toBeNull();

		const hidden = token({
			id: "h",
			x: 100,
			y: 100,
			hidden: true,
			ownerUserIds: ["u1"],
		});
		const player = harness({ actor: PLAYER, tokens: [hidden] });
		player.tool.onPointerDown(event(150, 150));
		player.tool.onPointerMove(event(250, 150));
		expect(getTokenDragRuler(player.engine)).toBeNull();
	});
});
