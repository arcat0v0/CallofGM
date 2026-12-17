import { describe, expect, test } from "bun:test";
import {
	AmbientSoundData,
	defaultMapConfig,
	DrawingData,
	LightData,
	type MapConfig,
	NoteData,
	RegionData,
	type SceneDoc,
	type SceneDocCollection,
	TemplateData,
	TileData,
	TokenData,
	WallData,
} from "@cogm/shared";
import {
	collectPlaceables,
	filterPlaceables,
	isPlaceableKindHidden,
	locateFocusPoint,
	normalizePlaceableLevelFilter,
	panelOverlayInset,
	placeablePoint,
	type PlaceableFilterOptions,
	type PlaceableKindFilter,
	type PlaceableStore,
} from "../src/features/map/toolbar/placeable-search";
import type { SceneDocStore } from "../src/features/map/store/scene-doc-store";

function token(
	id: string,
	data: Partial<SceneDoc<"tokens">> = {},
): SceneDoc<"tokens"> {
	return {
		...TokenData.parse({ x: 100, y: 100 }),
		id,
		sort: 0,
		hidden: false,
		createdBy: null,
		levelId: null,
		...data,
	} as SceneDoc<"tokens">;
}

function tile(
	id: string,
	data: Partial<SceneDoc<"tiles">> = {},
): SceneDoc<"tiles"> {
	return {
		...TileData.parse({ x: 50, y: 60, width: 200, height: 100, img: "assets/rock.png" }),
		id,
		sort: 0,
		hidden: false,
		createdBy: null,
		levelId: null,
		...data,
	} as SceneDoc<"tiles">;
}

function note(
	id: string,
	data: Partial<SceneDoc<"notes">> = {},
): SceneDoc<"notes"> {
	return {
		...NoteData.parse({ x: 30, y: 40, label: "线索" }),
		id,
		sort: 0,
		hidden: false,
		createdBy: null,
		levelId: null,
		...data,
	} as SceneDoc<"notes">;
}

function light(
	id: string,
	data: Partial<SceneDoc<"lights">> = {},
): SceneDoc<"lights"> {
	return {
		...LightData.parse({ x: 70, y: 80, bright: 20, dim: 40 }),
		id,
		sort: 0,
		hidden: false,
		createdBy: null,
		levelId: null,
		...data,
	} as SceneDoc<"lights">;
}

function wall(
	id: string,
	data: Partial<SceneDoc<"walls">> = {},
): SceneDoc<"walls"> {
	return {
		...WallData.parse({ c: [0, 0, 100, 60], door: "door", ds: "locked" }),
		id,
		sort: 0,
		hidden: false,
		createdBy: null,
		levelId: null,
		...data,
	} as SceneDoc<"walls">;
}

function sound(
	id: string,
	data: Partial<SceneDoc<"ambientSounds">> = {},
): SceneDoc<"ambientSounds"> {
	return {
		...AmbientSoundData.parse({
			x: 15,
			y: 25,
			radius: 60,
			assetId: "assets/rain.ogg",
		}),
		id,
		sort: 0,
		hidden: false,
		createdBy: null,
		levelId: null,
		...data,
	} as SceneDoc<"ambientSounds">;
}

function region(
	id: string,
	data: Partial<SceneDoc<"regions">> = {},
): SceneDoc<"regions"> {
	return {
		...RegionData.parse({
			shapes: [
				{ type: "rect", x: 10, y: 20, width: 100, height: 50 },
				{ type: "ellipse", x: 200, y: 100, radiusX: 20, radiusY: 10 },
			],
			behaviors: [{ type: "difficultTerrain", multiplier: 2 }],
		}),
		id,
		sort: 0,
		hidden: false,
		createdBy: null,
		levelId: null,
		...data,
	} as SceneDoc<"regions">;
}

function drawing(
	id: string,
	data: Partial<SceneDoc<"drawings">> = {},
): SceneDoc<"drawings"> {
	return {
		...DrawingData.parse({
			type: "polygon",
			points: [0, 0, 100, 0, 100, 50],
		}),
		id,
		sort: 0,
		hidden: false,
		createdBy: null,
		levelId: null,
		...data,
	} as SceneDoc<"drawings">;
}

function template(
	id: string,
	data: Partial<SceneDoc<"templates">> = {},
): SceneDoc<"templates"> {
	return {
		...TemplateData.parse({
			shape: "cone",
			x: 200,
			y: 300,
			distance: 30,
		}),
		id,
		sort: 0,
		hidden: false,
		createdBy: null,
		levelId: null,
		...data,
	} as SceneDoc<"templates">;
}

function allDocs() {
	return {
		tokens: [token("t1", { x: 100, y: 200, width: 2, height: 1, name: "英雄" })],
		tiles: [tile("tile1")],
		notes: [note("n1", { hidden: true })],
		lights: [light("l1")],
		walls: [wall("w1")],
		ambientSounds: [sound("a1")],
		regions: [region("r1")],
		drawings: [drawing("d1")],
		templates: [template("p1")],
	} satisfies Partial<Record<SceneDocCollection, readonly SceneDoc[]>>;
}

function makeStore(
	docs: Partial<Record<SceneDocCollection, readonly SceneDoc[]>>,
	options: {
		isGm?: boolean;
		config?: MapConfig | null;
		levelId?: string | null;
	} = {},
) {
	const calls: SceneDocCollection[] = [];
	const getDocs = ((collection: SceneDocCollection) => {
		calls.push(collection);
		return docs[collection] ?? [];
	}) as SceneDocStore["getDocs"];
	const store: PlaceableStore = {
		permissions: { isGm: options.isGm ?? true },
		getMapConfig: () => (options.config === undefined ? defaultMapConfig() : options.config),
		getLevelId: () => options.levelId ?? null,
		getDocs,
	};
	return { store, calls };
}

describe("placeable geometry and titles", () => {
	test("collects every supported placeable kind with reliable geometry", () => {
		const { store } = makeStore(allDocs());
		const items = collectPlaceables(store, []);
		expect(items.map((item) => `${item.kind}:${item.id}`)).toEqual([
			"tokens:t1",
			"tiles:tile1",
			"notes:n1",
			"lights:l1",
			"walls:w1",
			"ambientSounds:a1",
			"regions:r1",
			"drawings:d1",
			"templates:p1",
		]);
		const byKey = new Map(items.map((item) => [item.key, item]));
		expect(byKey.get("tokens:t1")).toMatchObject({
			title: "英雄",
			detail: "(200, 250)",
			hidden: false,
			point: { x: 200, y: 250 },
		});
		expect(byKey.get("tiles:tile1")).toMatchObject({
			title: "rock",
			detail: "(150, 110)",
			point: { x: 150, y: 110 },
		});
		expect(byKey.get("notes:n1")).toMatchObject({
			title: "线索",
			detail: "(30, 40)",
			hidden: true,
			point: { x: 30, y: 40 },
		});
		expect(byKey.get("lights:l1")).toMatchObject({
			title: "光源",
			detail: "亮 20 / 暗 40 · (70, 80)",
			point: { x: 70, y: 80 },
		});
		expect(byKey.get("walls:w1")).toMatchObject({
			title: "门（上锁）",
			detail: "(50, 30)",
			point: { x: 50, y: 30 },
		});
		expect(byKey.get("ambientSounds:a1")).toMatchObject({
			title: "rain",
			detail: "半径 60 · (15, 25)",
			point: { x: 15, y: 25 },
		});
		expect(byKey.get("regions:r1")).toMatchObject({
			title: "困难地形",
			detail: "(115, 65)",
			point: { x: 115, y: 65 },
		});
		expect(byKey.get("drawings:d1")).toMatchObject({
			title: "多边形绘图",
			detail: "(50, 25)",
			point: { x: 50, y: 25 },
		});
		expect(byKey.get("templates:p1")).toMatchObject({
			title: "锥形模板",
			detail: "(200, 300)",
			point: { x: 200, y: 300 },
		});
	});

	test("derives recognizable titles and fallbacks from document content", () => {
		const docs = {
			tokens: [
				token("unnamed"),
				token("shadow", { name: "Shadow" }),
			],
			tiles: [
				tile("tile", { img: "maps/walls/brick.png" }),
				tile("empty", { img: "" }),
				tile("uuid", { img: "123e4567-e89b-12d3-a456-426614174000.png" }),
				tile("hex", { img: "a1b2c3d4e5f60718293a4b5c6d7e8f90" }),
			],
			notes: [note("textNote", { label: "", text: "第一行\n第二行" })],
			lights: [light("dark", { luminosity: -0.5 }), light("dim", { bright: 0, dim: 12.5 })],
			walls: [
				wall("plain", { door: "none" }),
				wall("secret", { door: "secret", ds: "open" }),
				wall("closed", { door: "door", ds: "closed" }),
			],
			drawings: [
				drawing("label", { type: "text", text: "地图标注\n说明", points: [10, 20], fontSize: 18 }),
				drawing("rect", { type: "rect", points: [0, 0, 40, 20] }),
			],
			regions: [
				region("trigger", {
					behaviors: [
						{ type: "trigger", events: ["enter"], action: { type: "teleport", levelId: null, x: 1, y: 2 }, once: false, playersOnly: false },
					],
					shapes: [{ type: "rect", x: 0, y: 0, width: 10, height: 10 }],
				}),
				region("shapes", {
					behaviors: [],
					shapes: [
						{ type: "rect", x: 0, y: 0, width: 10, height: 10 },
						{ type: "rect", x: 20, y: 20, width: 10, height: 10 },
					],
				}),
			],
		} satisfies Partial<Record<SceneDocCollection, readonly SceneDoc[]>>;
		const { store } = makeStore(docs);
		const items = collectPlaceables(store, []);
		const titles = new Map(items.map((item) => [item.key, item.title]));
		expect(titles.get("tokens:unnamed")).toBe("未命名棋子");
		expect(titles.get("tokens:shadow")).toBe("Shadow");
		expect(titles.get("tiles:tile")).toBe("brick");
		expect(titles.get("tiles:empty")).toBe("未命名贴图");
		expect(titles.get("tiles:uuid")).toBe("未命名贴图");
		expect(titles.get("tiles:hex")).toBe("未命名贴图");
		expect(titles.get("notes:textNote")).toBe("第一行");
		expect(titles.get("lights:dark")).toBe("黑暗源");
		expect(items.find((item) => item.key === "lights:dim")?.detail).toBe("亮 0 / 暗 12.5 · (70, 80)");
		expect(titles.get("walls:plain")).toBe("墙");
		expect(titles.get("walls:secret")).toBe("密门（打开）");
		expect(titles.get("walls:closed")).toBe("门（关闭）");
		expect(titles.get("drawings:label")).toBe("地图标注");
		expect(titles.get("drawings:rect")).toBe("矩形绘图");
		expect(titles.get("regions:trigger")).toBe("传送区域");
		expect(titles.get("regions:shapes")).toBe("2 个形状");
	});

	test("skips docs whose geometry is unreliable", () => {
		const docs = {
			tokens: [token("badToken", { x: Number.NaN }), token("zero", { width: 0 })],
			tiles: [tile("badTile", { width: Number.NaN })],
			lights: [light("badLight", { y: Number.POSITIVE_INFINITY })],
			walls: [wall("badWall", { c: [0, 0, Number.NaN, 60] })],
			drawings: [drawing("badDrawing", { points: [0, Number.NaN, 10, 10] }), drawing("shortRect", { type: "rect", points: [0, 0] })],
			regions: [region("badRegion", { shapes: [] as never })],
		} satisfies Partial<Record<SceneDocCollection, readonly SceneDoc[]>>;
		const { store } = makeStore(docs);
		expect(collectPlaceables(store, [])).toEqual([]);
	});
});

describe("placeable permissions, levels, layers and filters", () => {
	test("only GM enumerates and non-GM never reads documents", () => {
		const { store, calls } = makeStore(allDocs(), { isGm: false });
		expect(collectPlaceables(store, [])).toEqual([]);
		expect(calls).toEqual([]);
		const noConfig = makeStore(allDocs(), { config: null });
		expect(collectPlaceables(noConfig.store, [])).toEqual([]);
		expect(noConfig.calls).toEqual([]);
	});

	test("filters by the current floor only", () => {
		const config = defaultMapConfig({
			levels: [{ id: "upper", name: "二楼", bottom: 10, top: 20 }],
		});
		const docs = {
			tokens: [
				token("ground", { levelId: null, name: "地面" }),
				token("upper", { levelId: "upper", name: "二楼" }),
			],
		};
		const upper = makeStore(docs, { config, levelId: "upper" });
		expect(collectPlaceables(upper.store, []).map((item) => item.id)).toEqual(["upper"]);
		const ground = makeStore(docs, { config, levelId: null });
		expect(collectPlaceables(ground.store, []).map((item) => item.id)).toEqual(["ground"]);
	});

	test("respects locally hidden layers without touching documents", () => {
		const { store } = makeStore(allDocs());
		expect(collectPlaceables(store, ["tokens"]).map((item) => item.kind)).not.toContain("tokens");
		expect(collectPlaceables(store, ["tilesOverhead"]).map((item) => item.kind)).not.toContain("tiles");
		expect(collectPlaceables(store, ["notes"]).map((item) => item.kind)).not.toContain("notes");
		expect(collectPlaceables(store, ["lighting"]).map((item) => item.kind)).not.toContain("lights");
		expect(collectPlaceables(store, ["drawings"]).map((item) => item.kind)).not.toContain("drawings");
		expect(collectPlaceables(store, ["templates"]).map((item) => item.kind)).not.toContain("templates");
		const controlsHidden = collectPlaceables(store, ["controls"]).map((item) => item.kind);
		expect(controlsHidden).not.toContain("walls");
		expect(controlsHidden).not.toContain("ambientSounds");
		expect(controlsHidden).not.toContain("regions");
		expect(controlsHidden).toContain("tokens");
		expect(isPlaceableKindHidden("tiles", ["tilesBelow"])).toBe(true);
		expect(isPlaceableKindHidden("tokens", ["tilesBelow"])).toBe(false);
	});

	test("filters by name case-insensitively and by kind", () => {
		const { store } = makeStore({
			tokens: [token("a", { name: "Goblin 哥布林" })],
			walls: [wall("w", { door: "door", ds: "locked" })],
			notes: [note("n", { label: "秘密线索" })],
		});
		const items = collectPlaceables(store, []);
		expect(filterPlaceables(items, "  goblin ").map((item) => item.id)).toEqual(["a"]);
		expect(filterPlaceables(items, "线索").map((item) => item.id)).toEqual(["n"]);
		expect(filterPlaceables(items, "", "walls").map((item) => item.id)).toEqual(["w"]);
		expect(filterPlaceables(items, "线索", "walls")).toEqual([]);
		expect(filterPlaceables(items, "missing")).toEqual([]);
	});
});

describe("placeable floors and advanced filters", () => {
	test("reads raw documents for explicit or all floors through getDocsAcrossLevels", () => {
		const config = defaultMapConfig({
			levels: [{ id: "upper", name: "二楼", bottom: 10, top: 20 }],
		});
		const raw = {
			tokens: [
				token("ground", { name: "地面", levelId: null }),
				token("upper", { name: "二楼", levelId: "upper" }),
			],
			walls: [wall("wall-up", { levelId: "upper" })],
		};
		const calls: string[] = [];
		const store: PlaceableStore = {
			permissions: { isGm: true },
			getMapConfig: () => config,
			getLevelId: () => "upper",
			getDocs: (collection) => {
				calls.push(collection);
				return raw.tokens.filter((doc) => (doc.levelId ?? null) === "upper") as never;
			},
			getDocsAcrossLevels: ((collection: keyof typeof raw) => {
				return raw[collection] ?? [];
			}) as PlaceableStore["getDocs"],
		};
		expect(
			collectPlaceables(store, [], { level: "current" }).map((item) => item.key),
		).toEqual(["tokens:upper", "walls:wall-up"]);
		expect(
			collectPlaceables(store, [], { level: "ground" }).map((item) => item.key),
		).toEqual(["tokens:ground"]);
		expect(collectPlaceables(store, [], { level: "all" }).map((item) => item.key)).toEqual([
			"tokens:ground",
			"tokens:upper",
			"walls:wall-up",
		]);
		expect(
			collectPlaceables(store, [], { level: "level:upper" }).map((item) => item.key),
		).toEqual(["tokens:upper", "walls:wall-up"]);
		expect(
			collectPlaceables(store, [], { level: "level:missing" }).map((item) => item.key),
		).toEqual(["tokens:upper", "walls:wall-up"]);
		expect(calls).toEqual([]);
		expect(normalizePlaceableLevelFilter("level:upper", config.levels)).toBe("level:upper");
		expect(normalizePlaceableLevelFilter("level:missing", config.levels)).toBe("current");
		const player: PlaceableStore = {
			permissions: { isGm: false },
			getMapConfig: () => config,
			getDocs: () => {
				throw new Error("non-GM must not enumerate");
			},
		};
		expect(collectPlaceables(player, [], { level: "all" })).toEqual([]);
	});

	test("filters hidden, locked and kind-specific properties", () => {
		const docs = {
			tokens: [
				token("friendly", { name: "友方", x: 50, y: 50, disposition: "friendly" }),
				token("hostile", {
					name: "敌方",
					x: 900,
					y: 900,
					hidden: true,
					locked: true,
					disposition: "hostile",
					levelId: "upper",
				}),
			],
			lights: [
				light("lit", { luminosity: 0.5 }),
				light("dark", { luminosity: -0.2 }),
			],
			walls: [
				wall("door", { door: "door", ds: "locked" }),
				wall("plain", { door: "none", ds: "closed" }),
				wall("secret", { door: "secret", ds: "closed" }),
				wall("pass", { door: "none", ds: "closed", move: "none" }),
			],
			tiles: [
				tile("below"),
				tile("roof", { layer: "overhead", roof: true, img: "assets/roof.png" }),
			],
			ambientSounds: [
				sound("a1"),
				sound("open", { walls: false, easing: false, assetId: "assets/wind.ogg" }),
			],
			regions: [
				region("r1"),
				region("r2", {
					behaviors: [
						{
							type: "trigger",
							events: ["enter"],
							action: { type: "teleport", levelId: null, x: 1, y: 2 },
							once: false,
							playersOnly: false,
						},
					],
					shapes: [{ type: "rect", x: 0, y: 0, width: 10, height: 10 }],
				}),
				region("r3", {
					behaviors: [],
					shapes: [{ type: "rect", x: 0, y: 0, width: 10, height: 10 }],
				}),
			],
			notes: [
				note("linked", { handoutId: "h1" }),
				note("plain2", { handoutId: null }),
			],
			drawings: [
				drawing("label", { type: "text", text: "标注", points: [10, 20] }),
				drawing("rect", { type: "rect", points: [0, 0, 40, 20] }),
			],
			templates: [
				template("cone"),
				template("circle", { shape: "circle", x: 1, y: 1, distance: 10 }),
			],
		} satisfies Partial<Record<SceneDocCollection, readonly SceneDoc[]>>;
		const config = defaultMapConfig({
			levels: [{ id: "upper", name: "二楼", bottom: 10, top: 20 }],
		});
		const { store } = makeStore(docs, { config, levelId: "upper" });
		const items = collectPlaceables(store, [], { level: "all" });
		const keys = (
			query: string,
			kind: PlaceableKindFilter,
			options: PlaceableFilterOptions,
		) =>
			filterPlaceables(items, query, kind, options).map((item) => item.key);

		expect(keys("", "all", { hidden: "hidden" })).toEqual(["tokens:hostile"]);
		expect(keys("", "tokens", { hidden: "visible" })).toEqual(["tokens:friendly"]);
		expect(keys("", "all", { locked: "locked" })).toEqual(["tokens:hostile", "walls:door"]);
		expect(keys("", "all", { locked: "unlocked" })).not.toContain("tokens:hostile");
		expect(keys("", "lights", { property: "light:source" })).toEqual(["lights:lit"]);
		expect(keys("", "lights", { property: "light:darkness" })).toEqual(["lights:dark"]);
		expect(keys("", "walls", { property: "wall:door" })).toEqual(["walls:door"]);
		expect(keys("", "walls", { property: "wall:secret" })).toEqual(["walls:secret"]);
		expect(keys("", "walls", { property: "wall:none" })).toEqual(["walls:plain", "walls:pass"]);
		expect(keys("", "walls", { property: "wall:blocking" })).toEqual(["walls:door", "walls:plain", "walls:secret"]);
		expect(keys("", "walls", { property: "wall:passable" })).toEqual(["walls:pass"]);
		expect(keys("", "walls", { property: "light:darkness" })).toEqual([]);
		expect(keys("", "tiles", { property: "tile:below" })).toEqual(["tiles:below"]);
		expect(keys("", "tiles", { property: "tile:overhead" })).toEqual(["tiles:roof"]);
		expect(keys("", "tiles", { property: "tile:roof" })).toEqual(["tiles:roof"]);
		expect(keys("", "ambientSounds", { property: "sound:walled" })).toEqual(["ambientSounds:a1"]);
		expect(keys("", "ambientSounds", { property: "sound:open" })).toEqual(["ambientSounds:open"]);
		expect(keys("", "ambientSounds", { property: "sound:easing" })).toEqual(["ambientSounds:a1"]);
		expect(keys("", "ambientSounds", { property: "sound:flat" })).toEqual(["ambientSounds:open"]);
		expect(keys("", "regions", { property: "region:difficult" })).toEqual(["regions:r1"]);
		expect(keys("", "regions", { property: "region:trigger" })).toEqual(["regions:r2"]);
		expect(keys("", "regions", { property: "region:none" })).toEqual(["regions:r3"]);
		expect(keys("", "notes", { property: "note:handout" })).toEqual(["notes:linked"]);
		expect(keys("", "notes", { property: "note:plain" })).toEqual(["notes:plain2"]);
		expect(keys("", "drawings", { property: "drawing:text" })).toEqual(["drawings:label"]);
		expect(keys("", "drawings", { property: "drawing:rect" })).toEqual(["drawings:rect"]);
		expect(keys("", "templates", { property: "template:cone" })).toEqual(["templates:cone"]);
		expect(keys("", "templates", { property: "template:circle" })).toEqual(["templates:circle"]);
		expect(keys("", "tokens", { property: "token:hostile" })).toEqual(["tokens:hostile"]);
		expect(keys("", "tokens", { property: "token:friendly" })).toEqual(["tokens:friendly"]);

		expect(
			keys("", "tokens", { visibleRect: { x: 80, y: 80, width: 40, height: 40 } }),
		).toEqual(["tokens:friendly"]);
		expect(
			keys("", "tokens", { visibleRect: { x: 930, y: 930, width: 40, height: 40 } }),
		).toEqual(["tokens:hostile"]);
	});
});

describe("local locate geometry", () => {
	test("panel overlay insets account for side rail panels and bottom sheets", () => {
		const canvas = { left: 0, top: 0, right: 1000, bottom: 800, width: 1000, height: 800 };
		const side = { left: 88, top: 0, right: 408, bottom: 800, width: 320, height: 800 };
		expect(panelOverlayInset(side, canvas)).toEqual({ left: 408, bottom: 0 });
		const bottom = { left: 0, top: 300, right: 1000, bottom: 800, width: 1000, height: 500 };
		expect(panelOverlayInset(bottom, canvas)).toEqual({ left: 0, bottom: 500 });
		const detached = { left: 1200, top: 0, right: 1500, bottom: 800, width: 300, height: 800 };
		expect(panelOverlayInset(detached, canvas)).toEqual({ left: 0, bottom: 0 });
		const zero = { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
		expect(panelOverlayInset(zero, canvas)).toEqual({ left: 0, bottom: 0 });
	});

	test("focus point shifts the camera so the target stays clear of the panel", () => {
		expect(locateFocusPoint({ x: 500, y: 400 }, 0.5, { left: 400, bottom: 0 })).toEqual({
			x: 100,
			y: 400,
		});
		expect(locateFocusPoint({ x: 500, y: 400 }, 0.5, { left: 0, bottom: 200 })).toEqual({
			x: 500,
			y: 600,
		});
		expect(locateFocusPoint({ x: 500, y: 400 }, 0, { left: 0, bottom: 100 })).toEqual({
			x: 500,
			y: 450,
		});
		expect(placeablePoint("tokens", token("x", { x: 10, y: 20 }), 100)).toEqual({
			x: 60,
			y: 70,
		});
	});
});
