import { describe, expect, test } from "bun:test";
import {
	defaultMapConfig,
	type MeasurementPolicy,
	RegionDoc,
	type SceneActor,
	type SceneDoc,
	type SceneDocPolicyContext,
	WallDoc,
} from "@cogm/shared";
import type { MapPointerEvent } from "../src/features/map/engine/tools";
import {
	getTokenDragRuler,
	publishTokenDragRuler,
	type TokenDragRuler,
} from "../src/features/map/measure/drag-ruler";
import {
	placeDragSegmentLabel,
	placeTokenLabel,
	rectsOverlap,
	screenRectCentered,
	tokenExclusionRect,
} from "../src/features/map/measure/label-pool";
import { createMeasureContext } from "../src/features/map/measure/measure-context";
import {
	dragSegmentLabelText,
	dragTotalLabelText,
	rulerLabels,
} from "../src/features/map/measure/ruler-labels";
import { EMPTY_RULER } from "../src/features/map/measure/ruler-model";
import {
	collectDrawRulers,
	isDragCellBlocked,
	splitDragSegment,
} from "../src/features/map/measure/ruler-renderer";
import {
	createScenePermissions,
	type SceneDocPatch,
	type SceneDocStoreChange,
} from "../src/features/map/store/scene-doc-store";
import { SessionSceneDocStore } from "../src/features/map/store/session-scene-doc-store";
import {
	matchMovePathKeyAction,
	SelectTool,
	type SelectToolEngine,
	SelectToolSettings,
	type SelectToolStore,
} from "../src/features/map/tokens/select-tool";
import { DragPreviewScheduler } from "../src/features/map/tokens/token-drag";
import type { TokenDoc } from "../src/features/map/tokens/token-geometry";
import { TokenInteraction } from "../src/features/map/tokens/token-interaction";
import { MapCommandError } from "../src/stores/play/slices/map-slice";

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
const POLICY: SceneDocPolicyContext = { allowPlayerDrawings: true };

const DND_POLICY: MeasurementPolicy = {
	diagonals: "alternating-1-2-1",
	selectableDiagonals: ["equidistant", "alternating-1-2-1"],
	defaultUnits: "ft",
	defaultDistance: 5,
	templateCoverage: "center",
	movementCost: ({ distance, terrainMultiplier }) =>
		distance * terrainMultiplier,
};

function token(overrides: Partial<TokenDoc> & { id: string }): TokenDoc {
	return {
		levelId: null,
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

function wall(
	id: string,
	c: [number, number, number, number],
	extra: Partial<SceneDoc<"walls">> = {},
): SceneDoc<"walls"> {
	return WallDoc.parse({ id, c, ...extra });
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
		repeat: false,
		isComposing: false,
		keyCode: 0,
		...extra,
	} as KeyboardEvent;
}

function harness(options: {
	actor?: SceneActor;
	tokens: TokenDoc[];
	walls?: SceneDoc<"walls">[];
	updateImpl?: (patches: readonly SceneDocPatch<"tokens">[]) => Promise<void>;
	resolveMovePathKeyAction?: (
		e: KeyboardEvent,
	) => "add-waypoint" | "remove-waypoint" | null;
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
	});
	let actor = options.actor ?? PLAYER;
	let tokens = [...options.tokens];
	let walls = [...(options.walls ?? [])];
	let selection: readonly string[] = [];
	const listeners = new Set<(change: SceneDocStoreChange) => void>();
	const emitted: Array<{ type: string; payload: unknown }> = [];
	const errors: unknown[] = [];
	const updates: Array<readonly SceneDocPatch<"tokens">[]> = [];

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
		getTargets: () => [],
		setTargets: () => undefined,
		toggleTarget: () => undefined,
		getHover: () => null,
		setHover: () => undefined,
		reportCommandError: (error: unknown) => errors.push(error),
		events: {
			emit: (type: string, payload: unknown) => emitted.push({ type, payload }),
		},
	} as unknown as SelectToolEngine;

	const store = {
		getDocs: (collection: string) =>
			collection === "tokens"
				? tokens
				: collection === "walls"
					? walls
					: [],
		get permissions() {
			return createScenePermissions(actor, POLICY);
		},
		subscribe: (listener: (change: SceneDocStoreChange) => void) => {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		update: (_collection: string, patches: readonly SceneDocPatch<"tokens">[]) => {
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
		overlay: { show() {} },
		resolveMovePathKeyAction: options.resolveMovePathKeyAction,
		createScheduler: () =>
			new DragPreviewScheduler(
				{ send() {} },
				{ now: () => 0, setTimeout: () => 0, clearTimeout: () => undefined },
				1_000_000,
			),
	});

	const notify = (change: SceneDocStoreChange) => {
		for (const listener of [...listeners]) listener(change);
	};

	return {
		tool,
		engine,
		interaction,
		settings,
		emitted,
		errors,
		updates,
		setActor: (next: SceneActor) => {
			actor = next;
			notify({ type: "access" });
		},
		setTokens: (next: TokenDoc[], removedIds: string[] = []) => {
			tokens = next;
			notify({
				type: "docs",
				collection: "tokens",
				added: [],
				updated: next,
				removedIds,
			});
		},
		setWalls: (next: SceneDoc<"walls">[]) => {
			walls = next;
			notify({
				type: "docs",
				collection: "walls",
				added: [],
				updated: next,
				removedIds: [],
			});
		},
		resetScene: () => notify({ type: "reset" }),
	};
}

describe("SelectTool multi-segment drag and wall preview", () => {
	test("F adds waypoints around a wall, Backspace removes them, Shift preserves unsnapped waypoints, and release submits movePath", async () => {
		const pc = token({ id: "t1", x: 100, y: 100, ownerUserIds: ["u1"] });
		const barrier = wall("w1", [200, 50, 200, 250]);
		const h = harness({ actor: PLAYER, tokens: [pc], walls: [barrier] });

		h.tool.onPointerDown(event(150, 150));
		// Drag down to (100, 300), add waypoint 1 with F
		h.tool.onPointerMove(event(150, 350));
		expect(getTokenDragRuler(h.engine)).toEqual({
			path: [
				{ x: 150, y: 150 },
				{ x: 150, y: 350 },
			],
			size: { width: 100, height: 100 },
		});
		expect(h.tool.onKeyDown(key("f"))).toBe(true);

		// Drag right with Shift held (unsnapped) and press Shift+F to lock an unsnapped waypoint
		h.tool.onPointerMove(event(337, 342, { shiftKey: true }));
		expect(h.tool.onKeyDown(key("F", { shiftKey: true }))).toBe(true);
		expect(getTokenDragRuler(h.engine)?.path).toEqual([
			{ x: 150, y: 150 },
			{ x: 150, y: 350 },
			{ x: 337, y: 342 },
		]);

		// Backspace removes the unsnapped waypoint without emitting delete-request
		expect(h.tool.onKeyDown(key("Backspace"))).toBe(true);
		expect(h.emitted.some((e) => e.type === "delete-request")).toBe(false);

		// Snap to (300, 300), press F, then finish at (300, 100)
		h.tool.onPointerMove(event(350, 350));
		expect(h.tool.onKeyDown(key("f"))).toBe(true);
		h.tool.onPointerMove(event(350, 150));
		expect(getTokenDragRuler(h.engine)).toEqual({
			path: [
				{ x: 150, y: 150 },
				{ x: 150, y: 350 },
				{ x: 350, y: 350 },
				{ x: 350, y: 150 },
			],
			size: { width: 100, height: 100 },
		});

		h.tool.onPointerUp(event(350, 150));
		await Promise.resolve();
		expect(getTokenDragRuler(h.engine)).toBeNull();
		expect(h.updates).toEqual([
			[
				{
					id: "t1",
					x: 300,
					y: 100,
					movePath: [
						{ x: 100, y: 300 },
						{ x: 300, y: 300 },
					],
				},
			],
		]);
		h.tool.destroy();
	});

	test("blocks waypoint placement and commit across known walls for players, but allows GM", async () => {
		const pc = token({ id: "t1", x: 100, y: 100, ownerUserIds: ["u1"] });
		const barrier = wall("w1", [200, 50, 200, 250]);
		const player = harness({ actor: PLAYER, tokens: [pc], walls: [barrier] });

		player.tool.onPointerDown(event(150, 150));
		player.tool.onPointerMove(event(350, 150));
		const blocked = getTokenDragRuler(player.engine);
		expect(blocked?.blockedSegments).toEqual([
			{ index: 0, hitPoint: { x: 200, y: 150 } },
		]);

		// Pressing F across a wall must NOT lock a waypoint
		expect(player.tool.onKeyDown(key("f"))).toBe(true);
		// Move down to a clear point — path must stay 2 points (waypoint was refused)
		player.tool.onPointerMove(event(150, 350));
		expect(getTokenDragRuler(player.engine)).toEqual({
			path: [
				{ x: 150, y: 150 },
				{ x: 150, y: 350 },
			],
			size: { width: 100, height: 100 },
		});

		// Drag back across the wall and release: locally blocked, no store.update, command-error reported
		player.tool.onPointerMove(event(350, 150));
		player.tool.onPointerUp(event(350, 150));
		await Promise.resolve();
		expect(player.updates).toHaveLength(0);
		expect(player.interaction.has("t1")).toBe(false);
		expect(player.errors[0]).toBeInstanceOf(MapCommandError);
		expect((player.errors[0] as MapCommandError).code).toBe(
			"TOKEN_MOVEMENT_BLOCKED",
		);
		player.tool.destroy();

		// GM 默认关闭无约束移动时同样受已知墙约束，开启后可自由放置路点并穿墙拖动
		const gm = harness({ actor: GM, tokens: [pc], walls: [barrier] });
		gm.tool.onPointerDown(event(150, 150));
		gm.tool.onPointerMove(event(350, 150));
		expect(getTokenDragRuler(gm.engine)?.blockedSegments).toEqual([
			{ index: 0, hitPoint: { x: 200, y: 150 } },
		]);
		gm.tool.onPointerUp(event(350, 150));
		await Promise.resolve();
		expect(gm.updates).toHaveLength(0);

		gm.settings.setFreeMove(true);
		gm.tool.onPointerDown(event(150, 150));
		gm.tool.onPointerMove(event(350, 150));
		expect(getTokenDragRuler(gm.engine)?.blockedSegments).toBeUndefined();
		gm.tool.onKeyDown(key("f"));
		gm.tool.onPointerMove(event(350, 350));
		gm.tool.onPointerUp(event(350, 350));
		await Promise.resolve();
		expect(gm.updates[0]).toEqual([
			{ id: "t1", x: 300, y: 300, movePath: [{ x: 300, y: 100 }] },
		]);
		gm.tool.destroy();
	});

	test("per-segment blocking updates live when a door closes mid-drag, and Esc cancels cleanly", () => {
		const pc = token({ id: "t1", x: 100, y: 100, ownerUserIds: ["u1"] });
		const door = wall("d1", [200, 50, 200, 250], { door: "door", ds: "open" });
		const h = harness({ actor: PLAYER, tokens: [pc], walls: [door] });

		h.tool.onPointerDown(event(150, 150));
		h.tool.onPointerMove(event(350, 150));
		expect(getTokenDragRuler(h.engine)?.blockedSegments).toBeUndefined();
		h.tool.onKeyDown(key("f"));
		h.tool.onPointerMove(event(350, 350));
		expect(getTokenDragRuler(h.engine)?.blockedSegments).toBeUndefined();

		// Door closes mid-drag -> segment 0 immediately shows blocked, segment 1 stays clear
		h.setWalls([wall("d1", [200, 50, 200, 250], { door: "door", ds: "closed" })]);
		expect(getTokenDragRuler(h.engine)?.blockedSegments).toEqual([
			{ index: 0, hitPoint: { x: 200, y: 150 } },
		]);

		// Esc cancels everything cleanly
		expect(h.tool.onKeyDown(key("Escape"))).toBe(true);
		expect(getTokenDragRuler(h.engine)).toBeNull();
		expect(h.interaction.has("t1")).toBe(false);
		expect(h.updates).toHaveLength(0);
		h.tool.destroy();
	});

	test("multi-select applies primary token uniform displacement across waypoints and checks companion walls", async () => {
		const a = token({ id: "a", x: 100, y: 100, ownerUserIds: ["u1"] });
		const b = token({ id: "b", x: 300, y: 100, ownerUserIds: ["u1"] });
		// Wall at x=400 y=250..450 blocks only companion token b on leg 2 if moving right at y=300
		const companionWall = wall("w-comp", [400, 250, 400, 450]);
		const h = harness({
			actor: PLAYER,
			tokens: [a, b],
			walls: [companionWall],
		});
		h.engine.setSelection(["a", "b"]);

		h.tool.onPointerDown(event(150, 150));
		h.tool.onPointerMove(event(150, 350));
		h.tool.onKeyDown(key("f"));
		// Moving right at y=300: primary a is clear, companion b crosses w-comp -> segment 1 blocked
		h.tool.onPointerMove(event(350, 350));
		expect(getTokenDragRuler(h.engine)?.blockedSegments).toEqual([
			{ index: 1, hitPoint: null },
		]);
		// Backspace removes waypoint (100, 300), detour further down to y=500 where both are clear
		h.tool.onKeyDown(key("Backspace"));
		h.tool.onPointerMove(event(150, 550));
		h.tool.onKeyDown(key("f"));
		h.tool.onPointerMove(event(350, 550));
		expect(getTokenDragRuler(h.engine)?.blockedSegments).toBeUndefined();

		h.tool.onPointerUp(event(350, 550));
		await Promise.resolve();
		expect(h.updates[0]).toEqual([
			{ id: "a", x: 300, y: 500, movePath: [{ x: 100, y: 500 }] },
			{ id: "b", x: 500, y: 500, movePath: [{ x: 300, y: 500 }] },
		]);
		h.tool.destroy();
	});

	test("scene reset, permission revocation, and token locking abort active multi-segment drag safely", () => {
		const pc = token({ id: "t1", x: 100, y: 100, ownerUserIds: ["u1"] });
		const h1 = harness({ actor: PLAYER, tokens: [pc] });
		h1.tool.onPointerDown(event(150, 150));
		h1.tool.onPointerMove(event(150, 350));
		h1.tool.onKeyDown(key("f"));
		h1.tool.onPointerMove(event(350, 350));
		h1.resetScene();
		expect(getTokenDragRuler(h1.engine)).toBeNull();
		expect(h1.interaction.has("t1")).toBe(false);
		expect(h1.emitted.at(-1)).toEqual({
			type: "token-dragging",
			payload: { active: false },
		});
		h1.tool.destroy();

		const h2 = harness({ actor: PLAYER, tokens: [pc] });
		h2.tool.onPointerDown(event(150, 150));
		h2.tool.onPointerMove(event(250, 150));
		h2.setTokens([{ ...pc, locked: true }]);
		expect(getTokenDragRuler(h2.engine)).toBeNull();
		expect(h2.interaction.has("t1")).toBe(false);
		h2.tool.destroy();

		const h3 = harness({ actor: PLAYER, tokens: [pc] });
		h3.tool.onPointerDown(event(150, 150));
		h3.tool.onPointerMove(event(250, 150));
		h3.setActor({ isGm: false, userId: "u1", seatRole: "ob", characterId: null });
		expect(getTokenDragRuler(h3.engine)).toBeNull();
		expect(h3.interaction.has("t1")).toBe(false);
		h3.tool.destroy();
	});

	test("supports custom shortcut remapping hook and direct waypoint API", async () => {
		const pc = token({ id: "t1", x: 100, y: 100, ownerUserIds: ["u1"] });
		expect(matchMovePathKeyAction(key("f"))).toBe("add-waypoint");
		expect(matchMovePathKeyAction(key("f", { repeat: true }))).toBeNull();
		expect(matchMovePathKeyAction(key("f", { ctrlKey: true }))).toBeNull();
		expect(matchMovePathKeyAction(key("Backspace"))).toBe("remove-waypoint");

		const h = harness({
			actor: PLAYER,
			tokens: [pc],
			resolveMovePathKeyAction: (e) =>
				e.key === "q"
					? "add-waypoint"
					: e.key === "z"
						? "remove-waypoint"
						: null,
		});
		h.tool.onPointerDown(event(150, 150));
		h.tool.onPointerMove(event(150, 350));
		expect(h.tool.onKeyDown(key("q"))).toBe(true);
		h.tool.onPointerMove(event(350, 350));
		expect(getTokenDragRuler(h.engine)?.path).toHaveLength(3);
		expect(h.tool.onKeyDown(key("z"))).toBe(true);
		expect(getTokenDragRuler(h.engine)?.path).toHaveLength(2);
		expect(h.tool.addDragWaypoint()).toBe(true);
		h.tool.onPointerMove(event(350, 150));
		h.tool.onPointerUp(event(350, 150));
		await Promise.resolve();
		expect(h.updates[0]).toEqual([
			{ id: "t1", x: 300, y: 100, movePath: [{ x: 300, y: 300 }] },
		]);
		h.tool.destroy();
	});
});

describe("multi-segment movement cost, blocked labels, and SessionSceneDocStore transport", () => {
	test("computes actual multi-segment movement cost with rule diagonals and difficult terrain", () => {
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
		});
		const swamp = RegionDoc.parse({
			id: "swamp",
			shapes: [{ type: "rect", x: 100, y: 200, width: 200, height: 100 }],
			elevation: { min: 10, max: 20 },
			behaviors: [{ type: "difficultTerrain", multiplier: 2 }],
		});
		const measure = createMeasureContext(config, DND_POLICY, [swamp]);
		// Seg 0: (50,50) -> (150,150) [1 diag = 5 ft]
		// Seg 1: (150,150) -> (250,250) [2nd diag under 1-2-1 = 10 ft, entering swamp cell (2,2) at elevation 10 -> 10*2 = 20 ft]
		const labels = rulerLabels(
			measure,
			[
				{ x: 50, y: 50 },
				{ x: 150, y: 150 },
				{ x: 250, y: 250 },
			],
			"movement",
			10,
		);
		expect(labels.segments).toHaveLength(2);
		expect(labels.segments[0]?.text).toBe("5 ft");
		expect(labels.segments[1]?.text).toBe("20 ft");
		expect(labels.total?.text).toBe("25 ft");
		expect(labels.total?.geometricText).toBe("15 ft");
		expect(dragTotalLabelText(labels.total!, true)).toBe(
			"25 ft · 距离 15 ft · 墙体阻挡",
		);
		expect(dragSegmentLabelText("15 ft", true)).toBe("15 ft · 阻挡");
		expect(dragSegmentLabelText("5 ft", false)).toBe("5 ft");
	});

	test("collectDrawRulers forwards multi-segment drag path and blockedSegments", () => {
		const engine = {};
		const drag: TokenDragRuler = {
			path: [
				{ x: 150, y: 150 },
				{ x: 150, y: 350 },
				{ x: 350, y: 350 },
			],
			size: { width: 100, height: 100 },
			blockedSegments: [{ index: 1, hitPoint: { x: 250, y: 350 } }],
		};
		publishTokenDragRuler(engine, drag);
		const rulers = collectDrawRulers({
			remote: undefined,
			local: {
				phase: "idle",
				state: EMPTY_RULER,
				path: [],
				snap: true,
				gmOnly: false,
			},
			drag: getTokenDragRuler(engine),
			selectionColor: 0x112233,
			resolveColor: () => 0x445566,
		});
		expect(rulers).toHaveLength(1);
		expect(rulers[0]).toMatchObject({
			key: "token-drag",
			kind: "drag",
			path: drag.path,
			blockedSegments: drag.blockedSegments,
		});
		publishTokenDragRuler(engine, null);
	});

	test("SessionSceneDocStore forwards movePath in scene-doc:update payload without altering local docs", async () => {
		const sent: Array<{ type: string; payload: unknown }> = [];
		const state = {
			mapScene: { id: "scene-1", name: "Map", config: defaultMapConfig() },
			mapDocs: {
				tokens: [],
				tiles: [],
				drawings: [],
				templates: [],
				notes: [],
				fogReveals: [],
				walls: [],
				lights: [],
				regions: [],
				ambientSounds: [],
			},
			mapTemp: { cursors: {}, pings: [], rulers: {}, dragPreviews: {} },
			viewer: {
				isGm: false,
				holderKind: "user" as const,
				holderId: "u1",
				seatRole: "pc" as const,
			},
			characters: [],
			settings: { allowPlayerDrawings: true },
			pruneMapTemp() {},
		};
		const store = new SessionSceneDocStore(
			{
				getState: () => state as never,
				subscribe: () => () => undefined,
			},
			{
				sendCommand: (type, payload) => {
					sent.push({ type, payload });
					return "cmd-1";
				},
				waitForCommand: async () => ({ ids: ["t1"] }),
				sendTemp: () => true,
				setInterval: () => 0,
				clearInterval: () => undefined,
				now: () => 0,
			},
		);

		await store.update("tokens", [
			{
				id: "t1",
				x: 300,
				y: 100,
				movePath: [
					{ x: 100, y: 300 },
					{ x: 300, y: 300 },
				],
			},
		]);
		expect(sent).toEqual([
			{
				type: "scene-doc:update",
				payload: {
					sceneId: "scene-1",
					collection: "tokens",
					docs: [
						{
							id: "t1",
							x: 300,
							y: 100,
							movePath: [
								{ x: 100, y: 300 },
								{ x: 300, y: 300 },
							],
						},
					],
				},
			},
		]);
		store.dispose();
	});

	test("drag segment label hides redundant 1-cell end leg overlapping token/nameplate while keeping clear legs and blocked feedback", () => {
		const visible = { x: 0, y: 0, width: 1000, height: 700 };
		const tokenSize = { width: 100, height: 100 };
		const totalCenter = { x: 450, y: 150 };
		const totalSize = { width: 48, height: 24 };
		const segSize = { width: 38, height: 20 };

		const totalPlaced = placeTokenLabel({
			center: totalCenter,
			tokenSize,
			labelSize: totalSize,
			viewScale: 1,
			visible,
		});
		const tokenRect = tokenExclusionRect({
			center: totalCenter,
			tokenSize,
			viewScale: 1,
			visible,
		});
		const totalRect = screenRectCentered(
			totalPlaced.at.x - visible.x,
			totalPlaced.at.y - visible.y,
			totalSize,
		);
		const avoid = [tokenRect, totalRect];

		// Matches /tmp/cogm-qa-detour.png: 1m down, 3m right, 1m up into token (450, 150)
		const leg0 = placeDragSegmentLabel({
			from: { x: 150, y: 150 },
			to: { x: 150, y: 250 },
			labelSize: segSize,
			viewScale: 1,
			visible,
			avoid,
		});
		expect(leg0).not.toBeNull();
		avoid.push(leg0!.rect);

		const leg1 = placeDragSegmentLabel({
			from: { x: 150, y: 250 },
			to: { x: 450, y: 250 },
			labelSize: segSize,
			viewScale: 1,
			visible,
			avoid,
		});
		expect(leg1).not.toBeNull();
		avoid.push(leg1!.rect);

		// Final 1-cell vertical leg from (450, 250) into token center (450, 150):
		// entirely covered by token body + nameplate -> hidden rather than overlapping!
		const leg2Short = placeDragSegmentLabel({
			from: { x: 450, y: 250 },
			to: { x: 450, y: 150 },
			labelSize: segSize,
			viewScale: 1,
			visible,
			avoid,
		});
		expect(leg2Short).toBeNull();

		// A 2-cell final leg (450, 350 -> 450, 150) slides into clear space below nameplate without overlap
		const leg2Long = placeDragSegmentLabel({
			from: { x: 450, y: 350 },
			to: { x: 450, y: 150 },
			labelSize: segSize,
			viewScale: 1,
			visible,
			avoid,
		});
		expect(leg2Long).not.toBeNull();
		expect(rectsOverlap(leg2Long!.rect, tokenRect, 4)).toBe(false);
		expect(rectsOverlap(leg2Long!.rect, totalRect, 4)).toBe(false);

		// A blocked short final leg tries wider lateral placement to preserve blocked feedback without overlapping token
		const leg2Blocked = placeDragSegmentLabel({
			from: { x: 450, y: 250 },
			to: { x: 450, y: 150 },
			labelSize: { width: 64, height: 20 },
			viewScale: 1,
			visible,
			avoid,
			blocked: true,
		});
		if (leg2Blocked) {
			expect(rectsOverlap(leg2Blocked.rect, tokenRect, 4)).toBe(false);
		}
	});
});

describe("按住左键拖棋右键撤路点与可行/受阻段区分显示", () => {
	test("按住左键拖动棋子期间，右键点按逐个撤掉 F 路点；不提前提交、不破坏左键手势，无路点时不删棋子也不打开 HUD，空闲右键仍开属性", async () => {
		const pc = token({ id: "t1", x: 100, y: 100, ownerUserIds: ["u1"] });
		const h = harness({ actor: PLAYER, tokens: [pc] });

		// 1. 左键拖起并按 F 添加 2 个路点
		h.tool.onPointerDown(event(150, 150, { button: 0, buttons: 1 }));
		h.tool.onPointerMove(event(150, 350, { button: -1, buttons: 1 }));
		expect(h.tool.onKeyDown(key("f"))).toBe(true);
		h.tool.onPointerMove(event(350, 350, { button: -1, buttons: 1 }));
		expect(h.tool.onKeyDown(key("f"))).toBe(true);
		h.tool.onPointerMove(event(350, 150, { button: -1, buttons: 1 }));
		expect(getTokenDragRuler(h.engine)?.path).toEqual([
			{ x: 150, y: 150 },
			{ x: 150, y: 350 },
			{ x: 350, y: 350 },
			{ x: 350, y: 150 },
		]);

		// 2. W3C 鼠标组合键：按住左键的同时点按右键（pointermove buttons: 3 -> 1），撤掉最后一个路点 (350, 350)
		h.tool.onPointerMove(event(350, 150, { button: 2, buttons: 3 }));
		// 持续按住右键移动不得重复撤点
		h.tool.onPointerMove(event(350, 150, { button: -1, buttons: 3 }));
		expect(getTokenDragRuler(h.engine)?.path).toEqual([
			{ x: 150, y: 150 },
			{ x: 150, y: 350 },
			{ x: 350, y: 150 },
		]);
		expect(h.updates).toHaveLength(0);
		// 松开右键（左键仍按住）
		h.tool.onPointerMove(event(350, 150, { button: 2, buttons: 1 }));
		expect(h.updates).toHaveLength(0);

		// 3. 合成/备用路径：onPointerDown(button: 2) + onPointerUp(button: 2, buttons: 1) 撤掉剩余路点 (150, 350)，不提前提交
		expect(
			h.tool.onPointerDown(event(350, 150, { button: 2, buttons: 3 })),
		).toBe(true);
		h.tool.onPointerUp(event(350, 150, { button: 2, buttons: 1 }));
		expect(getTokenDragRuler(h.engine)?.path).toEqual([
			{ x: 150, y: 150 },
			{ x: 350, y: 150 },
		]);
		expect(h.updates).toHaveLength(0);

		// 4. 已无路点时再次右键点按：不删除棋子、不打开 HUD、不中断或提前提交左键拖动
		h.tool.onPointerMove(event(350, 150, { button: 2, buttons: 3 }));
		h.tool.onPointerMove(event(350, 150, { button: 2, buttons: 1 }));
		expect(h.emitted.some((e) => e.type === "token-open")).toBe(false);
		expect(h.emitted.some((e) => e.type === "delete-request")).toBe(false);
		expect(h.updates).toHaveLength(0);
		expect(getTokenDragRuler(h.engine)?.path).toEqual([
			{ x: 150, y: 150 },
			{ x: 350, y: 150 },
		]);

		// 5. 松开左键：正常提交剩余直线移动
		h.tool.onPointerUp(event(350, 150, { button: 0, buttons: 0 }));
		await Promise.resolve();
		expect(h.updates).toEqual([[{ id: "t1", x: 300, y: 100 }]]);

		// 6. 空闲状态右键点按棋子：仍正常打开棋子属性（HUD）
		h.setTokens([token({ id: "t1", x: 300, y: 100, ownerUserIds: ["u1"] })]);
		expect(
			h.tool.onPointerDown(event(350, 150, { button: 2, buttons: 2 })),
		).toBe(false);
		h.tool.onTap(event(350, 150, { button: 2, buttons: 0 }));
		expect(h.emitted).toContainEqual({
			type: "token-open",
			payload: { tokenId: "t1", action: "properties" },
		});

		// 7. 空闲状态右键拖动（超过容差）：不打开属性，留给视口平移
		const openCount = h.emitted.filter((e) => e.type === "token-open").length;
		h.tool.onPointerDown(event(350, 150, { button: 2, buttons: 2 }));
		h.tool.onPointerMove(event(380, 150, { button: -1, buttons: 2 }));
		h.tool.onTap(event(380, 150, { button: 2, buttons: 0 }));
		expect(h.emitted.filter((e) => e.type === "token-open")).toHaveLength(
			openCount,
		);
		h.tool.destroy();
	});

	test("splitDragSegment 与 isDragCellBlocked 清晰区分墙前可行段与墙后受阻段，且阻挡拖动松手仍不提交并报错", async () => {
		// 单段撞墙：从 (50, 150) 到 (350, 150)，墙在 x=200
		const single = splitDragSegment(
			{ x: 50, y: 150 },
			{ x: 350, y: 150 },
			{ index: 0, hitPoint: { x: 200, y: 150 } },
			false,
		);
		expect(single.feasible).toEqual([
			{ x: 50, y: 150 },
			{ x: 200, y: 150 },
		]);
		expect(single.blocked).toEqual([
			{ x: 200, y: 150 },
			{ x: 350, y: 150 },
		]);
		expect(single.hitPoint).toEqual({ x: 200, y: 150 });
		// 墙前格 (150, 150) 属于可行，墙后格 (250, 150) 属于受阻
		expect(
			isDragCellBlocked(
				{ x: 50, y: 150 },
				{ x: 350, y: 150 },
				{ x: 150, y: 150 },
				single,
			),
		).toBe(false);
		expect(
			isDragCellBlocked(
				{ x: 50, y: 150 },
				{ x: 350, y: 150 },
				{ x: 250, y: 150 },
				single,
			),
		).toBe(true);

		// 多段：前序已撞墙（如中途关门）后，后续段整段标记受阻
		const trailing = splitDragSegment(
			{ x: 350, y: 150 },
			{ x: 350, y: 350 },
			undefined,
			true,
		);
		expect(trailing.feasible).toBeNull();
		expect(trailing.blocked).toEqual([
			{ x: 350, y: 150 },
			{ x: 350, y: 350 },
		]);

		// 多选随行棋子撞墙（hitPoint: null）：该段整段标记受阻
		const companion = splitDragSegment(
			{ x: 150, y: 350 },
			{ x: 350, y: 350 },
			{ index: 1, hitPoint: null },
			false,
		);
		expect(companion.feasible).toBeNull();
		expect(companion.blocked).toEqual([
			{ x: 150, y: 350 },
			{ x: 350, y: 350 },
		]);

		// 实际拖动越墙松手：仍保留 CoGM 阻挡不提交并报 TOKEN_MOVEMENT_BLOCKED
		const pc = token({ id: "t1", x: 100, y: 100, ownerUserIds: ["u1"] });
		const barrier = wall("w1", [200, 50, 200, 250]);
		const h = harness({ actor: PLAYER, tokens: [pc], walls: [barrier] });
		h.tool.onPointerDown(event(150, 150));
		h.tool.onPointerMove(event(350, 150));
		expect(getTokenDragRuler(h.engine)?.blockedSegments).toEqual([
			{ index: 0, hitPoint: { x: 200, y: 150 } },
		]);
		h.tool.onPointerUp(event(350, 150));
		await Promise.resolve();
		expect(h.updates).toHaveLength(0);
		expect((h.errors[0] as MapCommandError).code).toBe("TOKEN_MOVEMENT_BLOCKED");
		h.tool.destroy();
	});
});
