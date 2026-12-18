import { describe, expect, test } from "bun:test";
import {
	defaultMapConfig,
	type MapPoint,
	type SceneActor,
	type SceneDocCollection,
} from "@cogm/shared";
import type { MapLayerId } from "../src/features/map/engine/layers";
import { gridFromConfig } from "../src/features/map/engine/renderers/grid-lines";
import { pickSelectableElement } from "../src/features/map/selection/element-picker";
import { createScenePermissions } from "../src/features/map/store/scene-doc-store";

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

const config = defaultMapConfig({
	canvas: { width: 1200, height: 800 },
	padding: 0,
});
const grid = gridFromConfig(config.grid);
const center: MapPoint = { x: 500, y: 500 };

const tile = (id: string, layer: "below" | "overhead") => ({
	id,
	sort: 1,
	hidden: false,
	createdBy: "gm",
	levelId: null,
	x: 450,
	y: 450,
	width: 100,
	height: 100,
	rotation: 0,
	img: "asset",
	z: 0,
	layer,
	roof: false,
	occlusionAlpha: 0.2,
	alpha: 1,
});

const drawing = (id: string, createdBy = "gm") => ({
	id,
	sort: 1,
	hidden: false,
	createdBy,
	levelId: null,
	type: "rect" as const,
	points: [450, 450, 550, 550],
	stroke: { color: "#ffffff", width: 4, alpha: 1 },
	fill: { color: "#ffffff", alpha: 0.5 },
	fontSize: 48,
});

const template = (id: string) => ({
	id,
	sort: 1,
	hidden: false,
	createdBy: "gm",
	levelId: null,
	shape: "circle" as const,
	x: 500,
	y: 500,
	distance: 5,
	angle: 90,
	direction: 0,
	width: 1,
	color: "#f0c11c",
	originTokenId: null,
});

const token = (id: string) => ({
	id,
	sort: 1,
	hidden: false,
	createdBy: null,
	levelId: null,
	x: 450,
	y: 450,
	width: 1,
	height: 1,
	rotation: 0,
	elevation: 0,
	img: null,
	name: "",
	displayName: "owner-hover" as const,
	displayBars: "owner-hover" as const,
	disposition: "neutral" as const,
	characterId: null,
	linked: false,
	ownerUserIds: [],
	bars: [],
	statusIds: [],
	locked: false,
	movementMode: "walk" as const,
	sight: {},
	detectionModes: [],
	light: {},
});

const note = (id: string) => ({
	id,
	sort: 1,
	hidden: false,
	createdBy: "gm",
	levelId: null,
	x: 500,
	y: 500,
	icon: "pin" as const,
	label: "",
	text: "",
	handoutId: null,
});

const wall = (id: string) => ({
	id,
	sort: 1,
	hidden: false,
	createdBy: "gm",
	levelId: null,
	c: [400, 500, 600, 500],
	move: "normal",
	sight: "normal",
	light: "normal",
	sound: "normal",
	direction: "both",
	door: "none",
	ds: "closed",
	threshold: 0,
});

const light = (id: string) => ({
	id,
	sort: 1,
	hidden: false,
	createdBy: "gm",
	levelId: null,
	x: 500,
	y: 500,
});

const ambientSound = (id: string) => ({
	id,
	sort: 1,
	hidden: false,
	createdBy: "gm",
	levelId: null,
	x: 500,
	y: 500,
});

const region = (id: string) => ({
	id,
	sort: 1,
	hidden: false,
	createdBy: "gm",
	levelId: null,
	shapes: [{ type: "rect" as const, x: 400, y: 400, width: 200, height: 200 }],
	behaviors: [],
	elevation: { min: null, max: null },
});

const fog = (id: string, mode: "reveal" | "hide" = "reveal") => ({
	id,
	sort: 1,
	hidden: false,
	createdBy: "gm",
	levelId: null,
	mode,
	polygon: [400, 400, 600, 400, 600, 600, 400, 600],
});

function pick(
	docs: Partial<Record<SceneDocCollection, readonly unknown[]>>,
	options: {
		actor?: SceneActor;
		hiddenLayers?: readonly MapLayerId[];
		includeControls?: boolean;
		fogEnabled?: boolean;
	} = {},
) {
	return pickSelectableElement({
		store: {
			getDocs: (collection: SceneDocCollection) =>
				(docs[collection] ?? []) as never,
			permissions: createScenePermissions(options.actor ?? GM, {
				allowPlayerDrawings: true,
			}),
		},
		grid,
		scale: 1,
		hiddenLayers: options.hiddenLayers ?? [],
		tokens: (docs.tokens ?? []) as never,
		point: center,
		includeControls: options.includeControls,
		fogEnabled: options.fogEnabled,
	});
}

describe("selectable element picking", () => {
	test("picks the topmost rendered collection in layer order", () => {
		const all = {
			tiles: [tile("overhead", "overhead"), tile("below", "below")],
			drawings: [drawing("drawing")],
			templates: [template("template")],
			tokens: [token("token")],
			notes: [note("note")],
		};
		expect(pick(all)).toEqual({ collection: "notes", id: "note" });
		expect(pick(all, { hiddenLayers: ["notes"] })).toEqual({
			collection: "tiles",
			id: "overhead",
		});
		expect(pick(all, { hiddenLayers: ["notes", "tilesOverhead"] })).toEqual({
			collection: "tokens",
			id: "token",
		});
		expect(
			pick(
				{ ...all, tokens: [] },
				{ hiddenLayers: ["notes", "tilesOverhead"] },
			),
		).toEqual({ collection: "templates", id: "template" });
		expect(
			pick(
				{ ...all, templates: [], tokens: [] },
				{ hiddenLayers: ["notes", "tilesOverhead"] },
			),
		).toEqual({ collection: "drawings", id: "drawing" });
		expect(
			pick(
				{ ...all, templates: [], tokens: [] },
				{ hiddenLayers: ["notes", "tilesOverhead", "drawings"] },
			),
		).toEqual({ collection: "tiles", id: "below" });
	});

	test("hidden layers are not hit-tested", () => {
		const docs = {
			tiles: [tile("tile", "below")],
			drawings: [drawing("drawing")],
			templates: [template("template")],
			tokens: [token("token")],
			notes: [note("note")],
		};
		expect(
			pick(docs, {
				hiddenLayers: [
					"notes",
					"tilesBelow",
					"tilesOverhead",
					"drawings",
					"templates",
					"tokens",
				],
			}),
		).toBeNull();
	});

	test("only GM picks tiles and notes; players pick deletable drawings and templates", () => {
		const mine = drawing("mine", "u1");
		const theirs = drawing("theirs", "u9");
		expect(
			pick(
				{ tiles: [tile("tile", "below")], notes: [note("note")] },
				{ actor: PLAYER },
			),
		).toBeNull();
		expect(pick({ drawings: [theirs] }, { actor: PLAYER })).toBeNull();
		expect(pick({ drawings: [mine] }, { actor: PLAYER })).toEqual({
			collection: "drawings",
			id: "mine",
		});
		expect(
			pick({ templates: [template("template")] }, { actor: PLAYER }),
		).toEqual({
			collection: "templates",
			id: "template",
		});
	});

	test("control elements are picked only for GM when controls are visible", () => {
		const controls = {
			walls: [wall("wall")],
			lights: [light("light")],
			ambientSounds: [ambientSound("sound")],
			regions: [region("region")],
		};
		expect(pick(controls)).toBeNull();
		expect(pick(controls, { includeControls: true, actor: PLAYER })).toBeNull();
		expect(pick(controls, { includeControls: true })).toEqual({
			collection: "lights",
			id: "light",
		});
		expect(
			pick({ ...controls, lights: [] }, { includeControls: true }),
		).toEqual({ collection: "ambientSounds", id: "sound" });
		expect(
			pick(
				{ ...controls, lights: [], ambientSounds: [] },
				{ includeControls: true },
			),
		).toEqual({ collection: "walls", id: "wall" });
		expect(
			pick(
				{ ...controls, lights: [], ambientSounds: [], walls: [] },
				{ includeControls: true },
			),
		).toEqual({ collection: "regions", id: "region" });
	});

	test("small source markers and walls win over tokens while large regions stay behind", () => {
		const controls = {
			walls: [wall("wall")],
			lights: [light("light")],
			regions: [region("region")],
		};
		expect(
			pick(
				{ ...controls, tokens: [token("token")] },
				{ includeControls: true },
			),
		).toEqual({ collection: "lights", id: "light" });
		expect(
			pick(
				{ ...controls, lights: [], tokens: [token("token")] },
				{ includeControls: true },
			),
		).toEqual({ collection: "walls", id: "wall" });
		expect(
			pick(
				{
					...controls,
					walls: [],
					lights: [],
					tokens: [token("token")],
				},
				{ includeControls: true },
			),
		).toEqual({ collection: "tokens", id: "token" });
	});

	test("GM selects fog operations only when fog is visible and below other elements", () => {
		const docs = { fogReveals: [fog("a"), fog("b", "hide")] };
		expect(pick(docs, { includeControls: true, fogEnabled: true })).toEqual({
			collection: "fogReveals",
			id: "b",
		});
		expect(pick(docs, { includeControls: true })).toBeNull();
		expect(
			pick(docs, {
				includeControls: true,
				fogEnabled: true,
				hiddenLayers: ["fog"],
			}),
		).toBeNull();
		expect(
			pick(docs, { includeControls: true, fogEnabled: true, actor: PLAYER }),
		).toBeNull();
		expect(pick(docs, { fogEnabled: true })).toBeNull();
		expect(
			pick(
				{ regions: [region("region")], fogReveals: [fog("fog")] },
				{ includeControls: true, fogEnabled: true },
			),
		).toEqual({ collection: "regions", id: "region" });
	});

	test("returns null when a point is outside every element", () => {
		expect(
			pickSelectableElement({
				store: {
					getDocs: () => [] as never,
					permissions: createScenePermissions(GM, {
						allowPlayerDrawings: true,
					}),
				},
				grid,
				scale: 1,
				hiddenLayers: [],
				tokens: [],
				point: { x: 999, y: 999 },
			}),
		).toBeNull();
	});
});
