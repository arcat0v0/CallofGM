import { describe, expect, test } from "bun:test";
import {
	coc7e,
	defaultMapConfig,
	dnd5r,
	type MapConfig,
	type MapPoint,
	type MeasurementPolicy,
	type SceneActor,
	type SceneDocPolicyContext,
	type TemplateGeometry,
} from "@cogm/shared";
import type { MapPointerEvent } from "../src/features/map/engine/tools";
import { createMeasureContext } from "../src/features/map/measure/measure-context";
import {
	confirmPendingTemplate,
	placeTemplate,
	removeTemplate,
	updateTemplate,
} from "../src/features/map/measure/template-actions";
import {
	aimTemplate,
	DIRECTION_STEP,
	directionBetween,
	normalizeDirection,
	pickTemplateOrigin,
	pickTemplateShape,
	rotateDirection,
	sceneDistanceBetween,
	snapDirection,
	snapTemplateDistance,
	snapTemplateOrigin,
	templateTip,
} from "../src/features/map/measure/template-geometry";
import {
	buildTemplateModel,
	buildTemplatePreview,
	coveredTokens,
	MAX_HIGHLIGHT_CELLS,
} from "../src/features/map/measure/template-model";
import {
	clampTemplateParams,
	colorToHex,
	defaultTemplateDistance,
	defaultTemplateWidth,
	paramsToGeometry,
	type TemplateParams,
	usesAngle,
	usesDirection,
	usesWidth,
} from "../src/features/map/measure/template-params";
import {
	canEditTemplate,
	canPlaceTemplate,
	canRemoveTemplate,
	type TemplateDoc,
} from "../src/features/map/measure/template-permissions";
import { TemplateSettings } from "../src/features/map/measure/template-settings";
import {
	TemplateTool,
	type TemplateToolEngine,
	type TemplateToolStore,
} from "../src/features/map/measure/template-tool";
import type { TemplatePreviewRequest } from "../src/features/map/measure/template-preview-overlay";
import { createScenePermissions } from "../src/features/map/store/scene-doc-store";

const GM: SceneActor = { isGm: true, userId: "gm", seatRole: null, characterId: null };
const PLAYER: SceneActor = { isGm: false, userId: "u1", seatRole: "pc", characterId: "pc-1" };
const OTHER: SceneActor = { isGm: false, userId: "u2", seatRole: "pc", characterId: "pc-2" };
const OBSERVER: SceneActor = { isGm: false, userId: "u3", seatRole: "ob", characterId: null };
const POLICY: SceneDocPolicyContext = { allowPlayerDrawings: true };

function config(grid: Partial<MapConfig["grid"]> = {}): MapConfig {
	return defaultMapConfig({
		grid: {
			type: "square",
			size: 100,
			distance: 5,
			units: "ft",
			color: "#000000",
			alpha: 0.4,
			offsetX: 0,
			offsetY: 0,
			...grid,
		},
		canvas: { width: 3000, height: 3000 },
		padding: 0,
	});
}

const p = (x: number, y: number): MapPoint => ({ x, y });

function ctxFor(
	grid: Partial<MapConfig["grid"]> = {},
	policy: MeasurementPolicy = dnd5r.dnd5rMeasurementPolicy,
) {
	return createMeasureContext(config(grid), policy);
}

function token(id: string, x: number, y: number, size = 1) {
	return { id, x, y, width: size, height: size };
}

function templateDoc(
	id: string,
	overrides: Partial<TemplateDoc> = {},
): TemplateDoc {
	return {
		id,
		sort: 0,
		hidden: false,
		createdBy: "u1",
		shape: "circle",
		x: 500,
		y: 500,
		distance: 15,
		angle: 90,
		direction: 0,
		width: 5,
		color: "#ff6b35",
		originTokenId: null,
		...overrides,
	} as TemplateDoc;
}

const circle = (x: number, y: number, distance: number): TemplateGeometry => ({
	shape: "circle",
	x,
	y,
	distance,
	direction: 0,
});

describe("template direction maths", () => {
	test("directionBetween measures clockwise from east in screen space", () => {
		expect(directionBetween(p(0, 0), p(10, 0))).toBe(0);
		expect(directionBetween(p(0, 0), p(0, 10))).toBe(90);
		expect(directionBetween(p(0, 0), p(-10, 0))).toBe(180);
		expect(directionBetween(p(0, 0), p(0, -10))).toBe(270);
		expect(directionBetween(p(5, 5), p(15, 15))).toBeCloseTo(45, 9);
	});

	test("normalizeDirection wraps into [0, 360)", () => {
		expect(normalizeDirection(360)).toBe(0);
		expect(normalizeDirection(-15)).toBe(345);
		expect(normalizeDirection(725)).toBe(5);
		expect(Object.is(normalizeDirection(-0), 0)).toBe(true);
	});

	test("snapDirection rounds to 15 degree steps, wrapping at the top", () => {
		expect(snapDirection(7.4)).toBe(0);
		expect(snapDirection(7.5)).toBe(15);
		expect(snapDirection(52)).toBe(45);
		expect(snapDirection(353)).toBe(0);
		expect(snapDirection(352)).toBe(345);
		expect(snapDirection(100, 30)).toBe(90);
	});

	test("wheel rotation steps 15 degrees, 1 degree with Shift, and aligns first", () => {
		expect(rotateDirection(0, 1, false)).toBe(15);
		expect(rotateDirection(0, -1, false)).toBe(345);
		expect(rotateDirection(15, -1, false)).toBe(0);
		expect(rotateDirection(345, 1, false)).toBe(0);
		// a free direction aligns to the grid of steps before turning
		expect(rotateDirection(7, 1, false)).toBe(15);
		expect(rotateDirection(7, -1, false)).toBe(0);
		expect(rotateDirection(0, 100, true)).toBe(1);
		expect(rotateDirection(0, -100, true)).toBe(359);
		expect(rotateDirection(10.5, 1, true)).toBe(11);
		expect(rotateDirection(42, 0, false)).toBe(42);
		expect(DIRECTION_STEP).toBe(15);
	});

	test("full wheel turns come back to the start", () => {
		let direction = 30;
		for (let step = 0; step < 24; step += 1) {
			direction = rotateDirection(direction, 1, false);
		}
		expect(direction).toBe(30);
	});
});

describe("template origin and length snapping", () => {
	const square = ctxFor().grid;

	test("origins snap to the nearest cell centre or vertex", () => {
		expect(snapTemplateOrigin(square, p(130, 170), true)).toEqual(p(150, 150));
		// closer to the vertex than to the centre
		expect(snapTemplateOrigin(square, p(110, 190), true)).toEqual(p(100, 200));
		expect(snapTemplateOrigin(square, p(110, 190), false)).toEqual(p(110, 190));
	});

	test("gridless origins are never snapped", () => {
		const gridless = ctxFor({ type: "gridless" }).grid;
		expect(snapTemplateOrigin(gridless, p(110.5, 190.5), true)).toEqual(p(110.5, 190.5));
	});

	test("hex origins snap to a centre or a corner of the hex", () => {
		const hex = ctxFor({ type: "hex-rows-odd" }).grid;
		const center = hex.getCenter({ i: 4, j: 4 });
		expect(snapTemplateOrigin(hex, p(center.x + 2, center.y - 3), true)).toEqual(center);
		const corner = hex.getVertices({ i: 4, j: 4 })[0]!;
		const snapped = snapTemplateOrigin(hex, p(corner.x + 1, corner.y + 1), true);
		expect(snapped.x).toBeCloseTo(corner.x, 6);
		expect(snapped.y).toBeCloseTo(corner.y, 6);
	});

	test("lengths snap to whole cells, at least one", () => {
		expect(sceneDistanceBetween(square, p(0, 0), p(300, 400))).toBe(25);
		expect(snapTemplateDistance(square, 16.4, true)).toBe(15);
		expect(snapTemplateDistance(square, 17.6, true)).toBe(20);
		expect(snapTemplateDistance(square, 0.4, true)).toBe(5);
		expect(snapTemplateDistance(square, 16.4, false)).toBe(16.4);
		expect(snapTemplateDistance(square, 1e9, false)).toBe(100_000);
	});

	test("gridless lengths are not rounded to cells", () => {
		const gridless = ctxFor({ type: "gridless" }).grid;
		expect(snapTemplateDistance(gridless, 16.4, true)).toBe(16.4);
	});

	test("default length is three cells and width one cell", () => {
		expect(defaultTemplateDistance(square)).toBe(15);
		expect(defaultTemplateWidth(square)).toBe(5);
		const metres = ctxFor({ distance: 1, units: "m" }).grid;
		expect(defaultTemplateDistance(metres)).toBe(3);
		expect(defaultTemplateWidth(metres)).toBe(1);
	});
});

describe("aiming a template by dragging", () => {
	const grid = ctxFor().grid;
	const base = (shape: TemplateParams["shape"]): TemplateParams => ({
		shape,
		distance: 15,
		angle: 60,
		direction: 0,
		width: 5,
		color: "#ff6b35",
	});

	test("a cone takes its direction from the pointer, in 15 degree steps", () => {
		const geometry = aimTemplate(grid, p(150, 150), p(480, 160), base("cone"), true);
		// 330px = 16.5ft rounds to 3 cells, 1.7 degrees rounds to 0
		expect(geometry).toMatchObject({ shape: "cone", distance: 15, direction: 0, angle: 60 });
		const down = aimTemplate(grid, p(150, 150), p(180, 560), base("cone"), true);
		expect(down.direction).toBe(90);
		expect(down.distance).toBe(20);
	});

	test("Shift (no snap) keeps the free direction and length", () => {
		const geometry = aimTemplate(grid, p(150, 150), p(480, 160), base("cone"), false);
		expect(geometry.direction).toBeCloseTo(1.7355, 3);
		expect(geometry.distance).toBeCloseTo(Math.hypot(330, 10) / 20, 9);
	});

	test("a circle only takes a radius", () => {
		const geometry = aimTemplate(
			grid,
			p(150, 150),
			p(150, 150 + 600),
			{ ...base("circle"), direction: 45 },
			true,
		);
		expect(geometry).toMatchObject({ shape: "circle", distance: 30, direction: 45 });
		expect(geometry.angle).toBeUndefined();
	});

	test("a ray keeps its width", () => {
		const geometry = aimTemplate(grid, p(150, 150), p(850, 150), base("ray"), true);
		expect(geometry).toMatchObject({ shape: "ray", distance: 35, direction: 0, width: 5 });
		expect(geometry.angle).toBeUndefined();
	});

	test("a rectangle's far corner snaps to the grid and lands under the pointer", () => {
		const geometry = aimTemplate(grid, p(100, 100), p(330, 290), base("rect"), true);
		expect(geometry.direction).toBeCloseTo(45, 9);
		expect(geometry.distance).toBeCloseTo(Math.hypot(200, 200) / 20, 9);
		const tip = templateTip(grid, geometry);
		expect(tip.x).toBeCloseTo(300, 6);
		expect(tip.y).toBeCloseTo(300, 6);
	});

	test("dragging nowhere keeps the panel parameters", () => {
		const geometry = aimTemplate(grid, p(150, 150), p(150, 150), base("cone"), true);
		expect(geometry).toMatchObject({ x: 150, y: 150, distance: 15, direction: 0, angle: 60 });
	});

	test("the touch handle sits at the far end of the shape", () => {
		expect(templateTip(grid, { shape: "cone", x: 150, y: 150, distance: 15, direction: 90, angle: 90 })).toEqual(
			expect.objectContaining({ x: expect.closeTo(150, 6), y: expect.closeTo(450, 6) }),
		);
		// circles always put it due east
		expect(templateTip(grid, { shape: "circle", x: 150, y: 150, distance: 10, direction: 90 })).toEqual(
			p(350, 150),
		);
	});

	test("params only carry the fields their shape uses", () => {
		const params = { ...base("cone"), distance: 20 };
		expect(paramsToGeometry(params, p(1, 2))).toEqual({
			shape: "cone",
			x: 1,
			y: 2,
			distance: 20,
			direction: 0,
			angle: 60,
		});
		expect(paramsToGeometry({ ...params, shape: "ray" }, p(1, 2)).width).toBe(5);
		expect(paramsToGeometry({ ...params, shape: "circle" }, p(1, 2))).not.toHaveProperty("angle");
		expect([usesAngle("cone"), usesAngle("ray")]).toEqual([true, false]);
		expect([usesWidth("ray"), usesWidth("rect")]).toEqual([true, false]);
		expect([usesDirection("circle"), usesDirection("rect")]).toEqual([false, true]);
	});

	test("parameters are clamped to the protocol ranges", () => {
		const clamped = clampTemplateParams({
			...base("cone"),
			distance: 1e9,
			angle: 1000,
			width: 0,
			direction: -90,
		});
		expect(clamped).toMatchObject({ distance: 100_000, angle: 360, direction: 270 });
		expect(clamped.width).toBeGreaterThan(0);
		expect(colorToHex(0xff6b35)).toBe("#ff6b35");
		expect(colorToHex(0x0000ff)).toBe("#0000ff");
	});
});

describe("covered cells and tokens", () => {
	test("a one-cell circle covers the centre cell and its four neighbours (boundary included)", () => {
		const ctx = ctxFor();
		const model = buildTemplateModel(ctx, circle(550, 550, 5));
		expect(model.cells).toHaveLength(5);
		expect(model.truncated).toBe(false);
		expect(model.outline.length).toBeGreaterThanOrEqual(3);
	});

	test("hex circles cover the centre and its six neighbours", () => {
		const ctx = ctxFor({ type: "hex-rows-odd" });
		const origin = ctx.grid.getCenter({ i: 6, j: 6 });
		const model = buildTemplateModel(ctx, circle(origin.x, origin.y, 5));
		expect(model.cells).toHaveLength(7);
		for (const vertices of model.cells) {
			expect(vertices).toHaveLength(6);
		}
	});

	test("touch coverage includes cells whose corner reaches into the shape", () => {
		const centre = ctxFor({}, dnd5r.dnd5rMeasurementPolicy);
		const touching = ctxFor({}, { ...dnd5r.dnd5rMeasurementPolicy, templateCoverage: "touch" });
		const shape = circle(550, 550, 5);
		expect(buildTemplateModel(touching, shape).cells.length).toBeGreaterThan(
			buildTemplateModel(centre, shape).cells.length,
		);
	});

	test("gridless scenes have no cells but still cover tokens", () => {
		const ctx = ctxFor({ type: "gridless" });
		const shape = circle(500, 500, 10);
		expect(buildTemplateModel(ctx, shape).cells).toEqual([]);
		expect(coveredTokens(ctx, shape, [token("in", 550, 450)]).map((t) => t.id)).toEqual(["in"]);
	});

	test("huge templates skip per-cell highlighting", () => {
		const ctx = ctxFor();
		const model = buildTemplateModel(ctx, circle(1500, 1500, 5000));
		expect(model.cells).toEqual([]);
		expect(model.truncated).toBe(true);
		const wide = buildTemplateModel(ctx, circle(1500, 1500, 120));
		expect(wide.cells.length === 0 || wide.cells.length <= MAX_HIGHLIGHT_CELLS).toBe(true);
	});

	test("token coverage uses the token centre and includes the boundary", () => {
		const ctx = ctxFor();
		const shape = circle(500, 500, 10); // radius 200px
		const tokens = [
			token("inside", 600, 450), // centre (650, 500), 150px away
			token("edge", 650, 450), // centre (700, 500), exactly 200px away
			token("outside", 750, 450), // centre (800, 500)
			token("diagonal", 600, 600), // centre (650, 650), ~212px away
		];
		expect(coveredTokens(ctx, shape, tokens).map((t) => t.id)).toEqual(["inside", "edge"]);
	});

	test("large tokens are judged by their centre", () => {
		const ctx = ctxFor();
		const shape = circle(500, 500, 5);
		// a 2x2 token whose centre (800, 500) is outside but whose edge reaches the shape
		expect(coveredTokens(ctx, shape, [token("big", 600, 400, 2)])).toEqual([]);
		expect(coveredTokens(ctx, shape, [token("big", 400, 400, 2)]).map((t) => t.id)).toEqual(["big"]);
	});

	test("touch coverage also counts a token corner inside the shape", () => {
		const shape = circle(500, 500, 10);
		const nearMiss = token("near", 690, 480); // centre (740, 530) is out, corner (690, 480) is in
		expect(coveredTokens(ctxFor(), shape, [nearMiss])).toEqual([]);
		const touching = ctxFor({}, { ...dnd5r.dnd5rMeasurementPolicy, templateCoverage: "touch" });
		expect(coveredTokens(touching, shape, [nearMiss]).map((t) => t.id)).toEqual(["near"]);
	});

	test("cones include the angular boundary and exclude what is behind the origin", () => {
		const ctx = ctxFor();
		const cone: TemplateGeometry = {
			shape: "cone",
			x: 500,
			y: 500,
			distance: 15,
			angle: 90,
			direction: 0,
		};
		const tokens = [
			token("ahead", 750, 450), // centre (800, 500)
			token("inside37", 650, 600), // centre (700, 650): dx=200, dy=150 -> 37 degrees
			token("exact45", 650, 650), // centre (700, 700): dx=200, dy=200 -> 45 degrees
			token("beyond", 650, 700), // centre (700, 750): dx=200, dy=250 -> 51 degrees
			token("behind", 350, 450), // centre (400, 500)
			token("far", 1000, 450), // centre (1050, 500): beyond 300px
		];
		expect(coveredTokens(ctx, cone, tokens).map((t) => t.id)).toEqual([
			"ahead",
			"inside37",
			"exact45",
		]);
	});

	test("rays honour their width and length, rects their corner", () => {
		const ctx = ctxFor();
		const ray: TemplateGeometry = {
			shape: "ray",
			x: 500,
			y: 500,
			distance: 20,
			direction: 0,
			width: 10, // 200px wide: +-100px
		};
		const rayTokens = [
			token("on", 750, 450), // centre (800, 500)
			token("side", 750, 350), // centre (800, 400): 100px off the axis, on the edge
			token("wide", 750, 300), // centre (800, 350): 150px off
			token("past", 850, 450), // centre (900, 500): exactly the length (400px)
			token("beyond", 1050, 450), // centre (1100, 500)
		];
		expect(coveredTokens(ctx, ray, rayTokens).map((t) => t.id)).toEqual(["on", "side", "past"]);

		const rect: TemplateGeometry = {
			shape: "rect",
			x: 500,
			y: 500,
			distance: Math.hypot(300, 300) / 20,
			direction: 45,
		};
		const rectTokens = [
			token("corner", 750, 750), // centre (800, 800): the far corner
			token("inside", 600, 600),
			token("out", 800, 600), // centre (850, 650)
		];
		expect(coveredTokens(ctx, rect, rectTokens).map((t) => t.id)).toEqual(["corner", "inside"]);
	});

	test("the preview bundles outline, cells, covered token bounds and label", () => {
		const ctx = ctxFor();
		const preview = buildTemplatePreview(
			ctx,
			circle(550, 550, 10),
			[token("a", 600, 500), token("b", 1500, 1500)],
			{ handle: true },
		);
		expect(preview.label).toBe("10 ft");
		expect(preview.covered).toEqual([
			{ id: "a", bounds: { x: 600, y: 500, width: 100, height: 100 } },
		]);
		expect(preview.cells.length).toBeGreaterThan(5);
		expect(preview.handle).toEqual(p(750, 550));
		expect(buildTemplatePreview(ctx, circle(550, 550, 10), [], { handle: false }).handle).toBeNull();
	});

	test("the policy is the only source of the coverage rule", () => {
		const metres = createMeasureContext(
			config({ distance: 1, units: "m" }),
			coc7e.coc7eMeasurementPolicy,
		);
		// 3 m radius circle on a 1 m grid: centre + cells within 3 cells
		const cells = buildTemplateModel(metres, circle(550, 550, 3)).cells;
		expect(cells.length).toBeGreaterThan(20);
		expect(buildTemplatePreview(metres, circle(550, 550, 3), [], { handle: false }).label).toBe("3 m");
	});
});

describe("template permissions", () => {
	const mine = templateDoc("mine", { createdBy: "u1" });
	const theirs = templateDoc("theirs", { createdBy: "u2" });

	test("the GM may do everything", () => {
		const permissions = createScenePermissions(GM, POLICY);
		expect(canPlaceTemplate(permissions)).toBe(true);
		expect(canEditTemplate(permissions, mine)).toBe(true);
		expect(canEditTemplate(permissions, theirs)).toBe(true);
		expect(canRemoveTemplate(permissions, theirs)).toBe(true);
	});

	test("players place freely but only change their own", () => {
		const permissions = createScenePermissions(PLAYER, POLICY);
		expect(canPlaceTemplate(permissions)).toBe(true);
		expect(canEditTemplate(permissions, mine)).toBe(true);
		expect(canRemoveTemplate(permissions, mine)).toBe(true);
		expect(canEditTemplate(permissions, theirs)).toBe(false);
		expect(canRemoveTemplate(permissions, theirs)).toBe(false);
		expect(canRemoveTemplate(createScenePermissions(OTHER, POLICY), theirs)).toBe(true);
	});

	test("observers can only look", () => {
		const permissions = createScenePermissions(OBSERVER, POLICY);
		expect(canPlaceTemplate(permissions)).toBe(false);
		expect(canEditTemplate(permissions, mine)).toBe(false);
		expect(canRemoveTemplate(permissions, mine)).toBe(false);
	});

	test("a hidden template is the GM's alone", () => {
		const hidden = templateDoc("hidden", { createdBy: "u1", hidden: true });
		expect(canEditTemplate(createScenePermissions(PLAYER, POLICY), hidden)).toBe(false);
		expect(canRemoveTemplate(createScenePermissions(PLAYER, POLICY), hidden)).toBe(false);
	});
});

describe("template origin picking", () => {
	const docs = [
		templateDoc("a", { x: 500, y: 500, sort: 1 }),
		templateDoc("b", { x: 510, y: 500, sort: 2 }),
		templateDoc("far", { x: 900, y: 900, sort: 3 }),
	];

	test("picks the template whose handle is under the pointer, topmost first", () => {
		expect(pickTemplateOrigin(docs, p(505, 502), 14)?.id).toBe("b");
		expect(pickTemplateOrigin(docs, p(492, 500), 14)?.id).toBe("a");
		expect(pickTemplateOrigin(docs, p(700, 700), 14)).toBeUndefined();
	});
});

describe("template shape picking", () => {
	const docs = [
		templateDoc("a", { x: 500, y: 500, distance: 15, sort: 1 }),
		templateDoc("b", { x: 700, y: 500, distance: 15, sort: 2 }),
	];

	test("picks the topmost template shape containing the point", () => {
		const grid = ctxFor().grid;
		expect(pickTemplateShape(docs, grid, p(250, 500))?.id).toBe("a");
		expect(pickTemplateShape(docs, grid, p(650, 500))?.id).toBe("b");
		expect(pickTemplateShape(docs, grid, p(1200, 1200))).toBeUndefined();
	});
});

// ---------- 工具 ----------

type TokenLike = ReturnType<typeof token>;

function event(
	x: number,
	y: number,
	extra: Partial<MapPointerEvent> = {},
): MapPointerEvent {
	return {
		world: p(x, y),
		screen: p(x, y),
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

function key(name: string): KeyboardEvent {
	return { key: name } as KeyboardEvent;
}

function harness(
	options: {
		actor?: SceneActor;
		tokens?: TokenLike[];
		templates?: TemplateDoc[];
		grid?: Partial<MapConfig["grid"]>;
		policy?: MeasurementPolicy;
		failCreate?: boolean;
	} = {},
) {
	const mapConfig = config(options.grid);
	const settings = new TemplateSettings();
	const tokens = options.tokens ?? [];
	let templates = options.templates ?? [];
	const created: unknown[][] = [];
	const updated: unknown[][] = [];
	const removed: string[][] = [];
	const errors: unknown[] = [];
	let targets: readonly string[] = [];
	const previews: Array<TemplatePreviewRequest | null> = [];
	const pointerListeners = new Set<(payload: { world: MapPoint | null }) => void>();
	const storeListeners = new Set<(change: unknown) => void>();
	const wheelHost = document.createElement("div");

	const engine = {
		config: mapConfig,
		getView: () => ({ center: p(0, 0), scale: 1 }),
		setTargets: (ids: readonly string[]) => {
			targets = ids;
		},
		events: {
			on: (name: string, listener: (payload: { world: MapPoint | null }) => void) => {
				if (name === "pointer") {
					pointerListeners.add(listener);
				}
				return () => pointerListeners.delete(listener);
			},
		},
	} as unknown as TemplateToolEngine;

	const store = {
		getDocs: (collection: string) => (collection === "tokens" ? tokens : templates),
		getDoc: (collection: string, id: string) =>
			(collection === "templates" ? templates : tokens).find((doc) => doc.id === id),
		subscribe: (listener: (change: unknown) => void) => {
			storeListeners.add(listener);
			return () => storeListeners.delete(listener);
		},
		permissions: createScenePermissions(options.actor ?? GM, POLICY),
		create: async (_collection: string, docs: unknown[]) => {
			created.push(docs);
			if (options.failCreate) {
				throw new Error("rejected");
			}
			return ["new-template"];
		},
		update: async (_collection: string, patches: unknown[]) => {
			updated.push(patches);
		},
		remove: async (_collection: string, ids: string[]) => {
			removed.push(ids);
		},
	} as unknown as TemplateToolStore;

	const tool = new TemplateTool({
		engine,
		store,
		settings,
		getPolicy: () => options.policy ?? dnd5r.dnd5rMeasurementPolicy,
		preview: { show: (request) => previews.push(request) },
		fallbackColor: () => "#abcdef",
		onError: (error) => errors.push(error),
		wheelHost,
	});
	tool.activate();
	const flush = async () => {
		for (let index = 0; index < 5; index += 1) {
			await Promise.resolve();
		}
	};
	return {
		tool,
		settings,
		created,
		updated,
		removed,
		errors,
		previews,
		wheelHost,
		flush,
		targets: () => targets,
		lastPreview: () => previews.at(-1) ?? null,
		setTemplates: (next: TemplateDoc[]) => {
			templates = next;
		},
		leavePointer: () => {
			for (const listener of pointerListeners) {
				listener({ world: null });
			}
		},
		notifyStore: (change: unknown) => {
			for (const listener of storeListeners) {
				listener(change);
			}
		},
	};
}

function wheel(host: HTMLElement, init: WheelEventInit): WheelEvent {
	const wheelEvent = new WheelEvent("wheel", { cancelable: true, bubbles: true, ...init });
	// happy-dom 的 WheelEvent 不带修饰键 / deltaX，按初始化参数补上
	for (const name of ["ctrlKey", "shiftKey", "metaKey", "deltaX", "deltaY"] as const) {
		const wanted = init[name];
		if (wanted !== undefined && wheelEvent[name] !== wanted) {
			Object.defineProperty(wheelEvent, name, { value: wanted });
		}
	}
	host.dispatchEvent(wheelEvent);
	return wheelEvent;
}

describe("template tool on the mouse", () => {
	test("hovering previews at the snapped origin with the panel parameters", () => {
		const h = harness({ tokens: [token("t1", 600, 500)] });
		h.tool.onPointerMove(event(130, 170, { buttons: 0 }));
		const preview = h.lastPreview();
		expect(preview?.model.geometry).toMatchObject({
			shape: "circle",
			x: 150,
			y: 150,
			distance: 15,
		});
		expect(preview?.color).toBe("#abcdef");
		expect(preview?.model.cells.length).toBeGreaterThan(0);
		expect(preview?.model.covered.map((entry) => entry.id)).toEqual([]);
	});

	test("the preview highlights covered tokens", () => {
		const h = harness({ tokens: [token("t1", 200, 100), token("t2", 1500, 1500)] });
		h.tool.onPointerMove(event(130, 170, { buttons: 0 }));
		expect(h.lastPreview()?.model.covered.map((entry) => entry.id)).toEqual(["t1"]);
	});

	test("Shift turns snapping off for the preview origin", () => {
		const h = harness();
		h.tool.onPointerMove(event(130, 170, { buttons: 0, shiftKey: true }));
		expect(h.lastPreview()?.model.geometry).toMatchObject({ x: 130, y: 170 });
	});

	test("leaving the canvas hides the preview", () => {
		const h = harness();
		h.tool.onPointerMove(event(130, 170, { buttons: 0 }));
		h.leavePointer();
		expect(h.lastPreview()).toBeNull();
	});

	test("a click places the template and targets what it covers", async () => {
		const h = harness({ tokens: [token("near", 200, 100), token("far", 1500, 1500)] });
		expect(h.tool.onPointerDown(event(130, 170))).toBe(true);
		h.tool.onPointerUp(event(130, 170));
		await h.flush();
		expect(h.created).toHaveLength(1);
		expect(h.created[0]).toEqual([
			{
				shape: "circle",
				x: 150,
				y: 150,
				distance: 15,
				direction: 0,
				angle: 90,
				width: 5,
				color: "#abcdef",
			},
		]);
		expect(h.targets()).toEqual(["near"]);
	});

	test("placing over empty ground clears the previous targets (FVTT behaviour)", async () => {
		const h = harness({ tokens: [token("far", 1500, 1500)] });
		h.tool.onPointerDown(event(130, 170));
		h.tool.onPointerUp(event(130, 170));
		await h.flush();
		expect(h.targets()).toEqual([]);
	});

	test("dragging a cone sets its direction and length", async () => {
		const h = harness();
		h.settings.patch({ shape: "cone", angle: 60 });
		h.tool.onPointerDown(event(150, 150));
		h.tool.onPointerMove(event(300, 160));
		h.tool.onPointerMove(event(180, 560));
		expect(h.lastPreview()?.model.geometry).toMatchObject({
			shape: "cone",
			direction: 90,
			distance: 20,
			angle: 60,
		});
		h.tool.onPointerUp(event(180, 560));
		await h.flush();
		expect(h.created[0]).toEqual([
			expect.objectContaining({ shape: "cone", x: 150, y: 150, direction: 90, distance: 20, angle: 60 }),
		]);
		// the aimed direction and length are remembered for the next placement
		expect(h.settings.getSnapshot()).toMatchObject({ direction: 90, distance: 20 });
	});

	test("a failed creation is reported and leaves the targets alone", async () => {
		const h = harness({ tokens: [token("near", 200, 100)], failCreate: true });
		h.tool.onPointerDown(event(130, 170));
		h.tool.onPointerUp(event(130, 170));
		await h.flush();
		expect(h.errors).toHaveLength(1);
		expect(h.targets()).toEqual([]);
	});

	test("the wheel rotates the preview direction and swallows the zoom", () => {
		const h = harness();
		h.settings.patch({ shape: "cone" });
		const turned = wheel(h.wheelHost, { deltaY: 100 });
		expect(turned.defaultPrevented).toBe(true);
		expect(h.settings.getSnapshot().direction).toBe(15);
		wheel(h.wheelHost, { deltaY: -100 });
		wheel(h.wheelHost, { deltaY: -100 });
		expect(h.settings.getSnapshot().direction).toBe(345);
		// Shift+wheel arrives as a horizontal delta in most browsers
		wheel(h.wheelHost, { deltaX: 100, shiftKey: true });
		expect(h.settings.getSnapshot().direction).toBe(346);
	});

	test("Ctrl+wheel and circle templates leave the wheel to the viewport", () => {
		const h = harness();
		h.settings.patch({ shape: "cone" });
		const zoom = wheel(h.wheelHost, { deltaY: 100, ctrlKey: true });
		expect(zoom.defaultPrevented).toBe(false);
		expect(h.settings.getSnapshot().direction).toBe(0);
		h.settings.patch({ shape: "circle" });
		const circleWheel = wheel(h.wheelHost, { deltaY: 100 });
		expect(circleWheel.defaultPrevented).toBe(false);
		expect(h.settings.getSnapshot().direction).toBe(0);
	});

	test("deactivating stops listening and hides the preview", () => {
		const h = harness();
		h.settings.patch({ shape: "cone" });
		h.tool.onPointerMove(event(130, 170, { buttons: 0 }));
		h.tool.deactivate();
		expect(h.lastPreview()).toBeNull();
		wheel(h.wheelHost, { deltaY: 100 });
		expect(h.settings.getSnapshot().direction).toBe(0);
	});

	test("changing the panel parameters refreshes the preview", () => {
		const h = harness();
		h.tool.onPointerMove(event(130, 170, { buttons: 0 }));
		h.settings.patch({ shape: "ray", distance: 30, width: 10 });
		expect(h.lastPreview()?.model.geometry).toMatchObject({
			shape: "ray",
			distance: 30,
			width: 10,
		});
	});

	test("moving tokens updates the covered set under a stationary pointer", () => {
		const tokens: TokenLike[] = [];
		const h = harness({ tokens });
		h.tool.onPointerMove(event(130, 170, { buttons: 0 }));
		expect(h.lastPreview()?.model.covered).toEqual([]);
		tokens.push(token("arrived", 200, 100));
		h.notifyStore({ type: "docs", collection: "tokens", added: [], updated: [], removedIds: [] });
		expect(h.lastPreview()?.model.covered.map((entry) => entry.id)).toEqual(["arrived"]);
	});
});

describe("template tool and permissions", () => {
	test("observers cannot place: no preview, no capture", () => {
		const h = harness({ actor: OBSERVER });
		h.tool.onPointerMove(event(130, 170, { buttons: 0 }));
		expect(h.lastPreview()).toBeNull();
		expect(h.tool.onPointerDown(event(130, 170))).toBe(false);
		expect(h.tool.getCursor()).toBe("not-allowed");
	});

	test("clicking a template handle selects it and drags it when editable", async () => {
		const own = templateDoc("mine", { createdBy: "u1", x: 500, y: 500 });
		const h = harness({ actor: PLAYER, templates: [own] });
		expect(h.tool.onPointerDown(event(505, 505))).toBe(true);
		expect(h.settings.getSnapshot().selectedId).toBe("mine");
		h.tool.onPointerMove(event(700, 505));
		h.tool.onPointerUp(event(700, 505));
		await h.flush();
		expect(h.updated).toEqual([[{ id: "mine", x: 700, y: 500 }]]);
		expect(h.created).toEqual([]);
	});

	test("another player's template can be selected but not moved", async () => {
		const theirs = templateDoc("theirs", { createdBy: "u2", x: 500, y: 500 });
		const h = harness({ actor: PLAYER, templates: [theirs] });
		expect(h.tool.onPointerDown(event(505, 505))).toBe(false);
		expect(h.settings.getSnapshot().selectedId).toBe("theirs");
		await h.flush();
		expect(h.updated).toEqual([]);
	});

	test("the GM can move anyone's template", async () => {
		const theirs = templateDoc("theirs", { createdBy: "u2", x: 500, y: 500 });
		const h = harness({ actor: GM, templates: [theirs] });
		expect(h.tool.onPointerDown(event(505, 505))).toBe(true);
		h.tool.onPointerMove(event(900, 505));
		h.tool.onPointerUp(event(900, 505));
		await h.flush();
		expect(h.updated).toHaveLength(1);
	});

	test("Delete removes the selected template only if allowed", async () => {
		const own = templateDoc("mine", { createdBy: "u1" });
		const theirs = templateDoc("theirs", { createdBy: "u2", x: 900, y: 900 });
		const h = harness({ actor: PLAYER, templates: [own, theirs] });
		h.settings.select("theirs");
		expect(h.tool.onKeyDown(key("Delete"))).toBe(false);
		h.settings.select("mine");
		expect(h.tool.onKeyDown(key("Delete"))).toBe(true);
		await h.flush();
		expect(h.removed).toEqual([["mine"]]);
		expect(h.settings.getSnapshot().selectedId).toBeNull();
	});

	test("Escape drops the pending placement, then the selection", () => {
		const h = harness({ templates: [templateDoc("a")] });
		h.settings.setPending(p(150, 150));
		h.settings.select("a");
		expect(h.tool.onKeyDown(key("Escape"))).toBe(true);
		expect(h.settings.getSnapshot().pending).toBeNull();
		expect(h.settings.getSnapshot().selectedId).toBe("a");
		expect(h.tool.onKeyDown(key("Escape"))).toBe(true);
		expect(h.settings.getSnapshot().selectedId).toBeNull();
		expect(h.tool.onKeyDown(key("Escape"))).toBe(false);
	});

	test("clicking inside a template shape selects it without placing a new template", async () => {
		const own = templateDoc("mine", { x: 500, y: 500, distance: 15 });
		const h = harness({ actor: GM, templates: [own] });
		expect(h.tool.onPointerDown(event(650, 500))).toBe(true);
		expect(h.settings.getSnapshot().selectedId).toBe("mine");
		h.tool.onPointerUp(event(650, 500));
		await h.flush();
		expect(h.created).toEqual([]);
		expect(h.updated).toEqual([]);
	});

	test("dragging a template body moves it while keeping the grabbed offset", async () => {
		const own = templateDoc("mine", { x: 500, y: 500, distance: 15 });
		const h = harness({ actor: GM, templates: [own] });
		expect(h.tool.onPointerDown(event(600, 500))).toBe(true);
		h.tool.onPointerMove(event(700, 500));
		h.tool.onPointerUp(event(700, 500));
		await h.flush();
		expect(h.updated).toEqual([[{ id: "mine", x: 600, y: 500 }]]);
	});

	test("hovering a template body shows the pointer cursor and hides the placement preview", () => {
		const own = templateDoc("mine", { x: 500, y: 500, distance: 15 });
		const h = harness({ templates: [own] });
		h.tool.onPointerMove(event(650, 500, { buttons: 0 }));
		expect(h.tool.getCursor()).toBe("pointer");
		expect(h.lastPreview()).toBeNull();
	});

	test("clicking outside every template shape still places a new template", () => {
		const own = templateDoc("mine", { x: 500, y: 500, distance: 3 });
		const h = harness({ templates: [own] });
		expect(h.tool.onPointerDown(event(100, 100))).toBe(true);
		expect(h.settings.getSnapshot().selectedId).toBeNull();
	});
});

describe("template tool on touch", () => {
	const touch = { pointerType: "touch" as const };

	test("a tap drops a pending preview with a handle; the panel confirms it", async () => {
		const h = harness({ tokens: [token("near", 200, 100)] });
		h.settings.patch({ shape: "cone", angle: 60 });
		expect(h.tool.onPointerDown(event(130, 170, touch))).toBe(false);
		h.tool.onTap(event(130, 170, touch));
		expect(h.settings.getSnapshot().pending).toEqual(p(150, 150));
		expect(h.lastPreview()?.model.handle).not.toBeNull();
		expect(h.created).toEqual([]);

		const engine = {
			config: config(),
			colors: { get: () => ({ color: 0xabcdef, alpha: 1 }) },
			setTargets: () => undefined,
		};
		await confirmPendingTemplate({
			engine: engine as never,
			store: {
				getDocs: () => [token("near", 200, 100)],
				create: async (_c: string, docs: unknown[]) => {
					h.created.push(docs);
					return ["x"];
				},
				permissions: createScenePermissions(GM, POLICY),
			} as never,
			onError: () => undefined,
			settings: h.settings,
			getPolicy: () => dnd5r.dnd5rMeasurementPolicy,
		});
		expect(h.created[0]).toEqual([
			expect.objectContaining({ shape: "cone", x: 150, y: 150, angle: 60 }),
		]);
		expect(h.settings.getSnapshot().pending).toBeNull();
	});

	test("dragging the handle rotates and stretches the pending preview", () => {
		const h = harness();
		h.settings.patch({ shape: "cone" });
		h.tool.onTap(event(150, 150, touch));
		// default 15ft cone points east: handle at (450, 150)
		expect(h.tool.onPointerDown(event(452, 152, touch))).toBe(true);
		h.tool.onPointerMove(event(160, 570, touch));
		expect(h.lastPreview()?.model.geometry).toMatchObject({ direction: 90, distance: 20 });
		h.tool.onPointerUp(event(160, 570, touch));
		expect(h.settings.getSnapshot()).toMatchObject({ direction: 90, distance: 20 });
		expect(h.settings.getSnapshot().pending).toEqual(p(150, 150));
	});

	test("pressing away from the handle leaves the gesture to panning", () => {
		const h = harness();
		h.tool.onTap(event(150, 150, touch));
		expect(h.tool.onPointerDown(event(900, 900, touch))).toBe(false);
	});

	test("observers' taps do nothing", () => {
		const h = harness({ actor: OBSERVER });
		h.tool.onTap(event(150, 150, touch));
		expect(h.settings.getSnapshot().pending).toBeNull();
	});

	test("a right-click tap drops the pending placement and selection", () => {
		const h = harness({ templates: [templateDoc("a")] });
		h.settings.setPending(p(150, 150));
		h.settings.select("a");
		h.tool.onTap(event(0, 0, { button: 2 }));
		expect(h.settings.getSnapshot()).toMatchObject({ pending: null, selectedId: null });
	});
});

describe("template actions", () => {
	function actions(actor: SceneActor, tokens: TokenLike[] = []) {
		const calls: Array<{ op: string; args: unknown[] }> = [];
		let targets: readonly string[] = ["old"];
		const errors: unknown[] = [];
		let fail = false;
		const deps = {
			engine: {
				setTargets: (ids: readonly string[]) => {
					targets = ids;
				},
			},
			store: {
				getDocs: () => tokens,
				create: async (...args: unknown[]) => {
					calls.push({ op: "create", args });
					if (fail) throw new Error("rejected");
					return ["id-1"];
				},
				update: async (...args: unknown[]) => {
					calls.push({ op: "update", args });
					if (fail) throw new Error("rejected");
				},
				remove: async (...args: unknown[]) => {
					calls.push({ op: "remove", args });
					if (fail) throw new Error("rejected");
				},
				permissions: createScenePermissions(actor, POLICY),
			},
			onError: (error: unknown) => errors.push(error),
		};
		return {
			deps: deps as never,
			calls,
			errors,
			targets: () => targets,
			setFail: (value: boolean) => {
				fail = value;
			},
		};
	}

	test("placing sets the new targets after the server accepts", async () => {
		const a = actions(PLAYER, [token("hit", 450, 450), token("miss", 2000, 2000)]);
		const id = await placeTemplate(a.deps, ctxFor(), circle(500, 500, 10), {
			color: "#112233",
		});
		expect(id).toBe("id-1");
		expect(a.targets()).toEqual(["hit"]);
		expect(a.calls[0]?.args[1]).toEqual([
			expect.objectContaining({ shape: "circle", x: 500, y: 500, distance: 10, color: "#112233" }),
		]);
	});

	test("a rejected placement keeps the old targets and reports the error", async () => {
		const a = actions(PLAYER, [token("hit", 450, 450)]);
		a.setFail(true);
		const id = await placeTemplate(a.deps, ctxFor(), circle(500, 500, 10), { color: "#112233" });
		expect(id).toBeNull();
		expect(a.targets()).toEqual(["old"]);
		expect(a.errors).toHaveLength(1);
	});

	test("observers never reach the server", async () => {
		const a = actions(OBSERVER);
		expect(await placeTemplate(a.deps, ctxFor(), circle(500, 500, 10), { color: "#112233" })).toBeNull();
		expect(a.calls).toEqual([]);
		expect(a.targets()).toEqual(["old"]);
	});

	test("updates and removals are gated by ownership", async () => {
		const a = actions(PLAYER);
		const own = templateDoc("own", { createdBy: "u1" });
		const foreign = templateDoc("foreign", { createdBy: "u2" });
		expect(await updateTemplate(a.deps, own, { distance: 20 })).toBe(true);
		expect(await updateTemplate(a.deps, foreign, { distance: 20 })).toBe(false);
		expect(await removeTemplate(a.deps, own)).toBe(true);
		expect(await removeTemplate(a.deps, foreign)).toBe(false);
		expect(a.calls.map((call) => call.op)).toEqual(["update", "remove"]);
		expect(a.calls[0]?.args[1]).toEqual([{ id: "own", distance: 20 }]);
	});

	test("update and remove failures are reported, not thrown", async () => {
		const a = actions(GM);
		a.setFail(true);
		const doc = templateDoc("x", { createdBy: "gm" });
		expect(await updateTemplate(a.deps, doc, { distance: 5 })).toBe(false);
		expect(await removeTemplate(a.deps, doc)).toBe(false);
		expect(a.errors).toHaveLength(2);
	});
});

describe("template settings", () => {
	test("defaults depend on the scene grid and parameters are clamped on resolve", () => {
		const settings = new TemplateSettings();
		const grid = ctxFor({ distance: 1, units: "m" }).grid;
		expect(settings.resolve(grid, "#abcdef")).toMatchObject({
			shape: "circle",
			distance: 3,
			width: 1,
			angle: 90,
			color: "#abcdef",
		});
		settings.patch({ distance: 1e9, color: "#010203", angle: 45 });
		expect(settings.resolve(grid, "#abcdef")).toMatchObject({
			distance: 100_000,
			color: "#010203",
			angle: 45,
		});
	});

	test("subscribers only hear about real changes", () => {
		const settings = new TemplateSettings();
		let count = 0;
		settings.subscribe(() => {
			count += 1;
		});
		settings.patch({ shape: "circle" });
		settings.setPending(p(1, 2));
		settings.setPending(p(1, 2));
		settings.setPending(p(3, 2));
		settings.select("a");
		settings.select("a");
		settings.setPending(null);
		expect(count).toBe(4);
	});
});
