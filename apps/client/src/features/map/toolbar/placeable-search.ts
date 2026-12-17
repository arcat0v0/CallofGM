import {
	levelOfDoc,
	type MapConfig,
	type MapPoint,
	type SceneDoc,
	type SceneDocCollection,
	type SceneLevelId,
	sceneLevelExists,
	tokenCenter,
} from "@cogm/shared";
import { t } from "@/i18n";
import { drawingBounds } from "../drawings/shapes";
import type { MapLayerId } from "../engine/layers";
import { pointsBounds } from "../geometry";
import type { SceneDocStore } from "../store/scene-doc-store";

export const PLACEABLE_KINDS = [
	"tokens",
	"tiles",
	"notes",
	"lights",
	"walls",
	"ambientSounds",
	"regions",
	"drawings",
	"templates",
] as const satisfies readonly SceneDocCollection[];
export type PlaceableKind = (typeof PLACEABLE_KINDS)[number];
export type PlaceableKindFilter = PlaceableKind | "all";
export type PlaceableLevelFilter =
	| "current"
	| "all"
	| "ground"
	| `level:${string}`;
export type PlaceableHiddenFilter = "any" | "hidden" | "visible";
export type PlaceableLockedFilter = "any" | "locked" | "unlocked";

export interface PlaceableRect {
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
}

export interface PlaceableFilterOptions {
	readonly hidden?: PlaceableHiddenFilter;
	readonly locked?: PlaceableLockedFilter;
	readonly property?: string;
	readonly visibleRect?: PlaceableRect | null;
}

export interface CollectPlaceablesOptions {
	readonly level?: PlaceableLevelFilter;
}

export interface PlaceablePropertyOption {
	readonly value: string;
	readonly labelKey: string;
}

export const PLACEABLE_KIND_LAYERS: Record<PlaceableKind, readonly MapLayerId[]> = {
	tokens: ["tokens"],
	tiles: ["tilesBelow", "tilesOverhead"],
	notes: ["notes"],
	lights: ["lighting"],
	walls: ["controls"],
	ambientSounds: ["controls"],
	regions: ["controls"],
	drawings: ["drawings"],
	templates: ["templates"],
};

export interface PlaceableItem {
	key: string;
	id: string;
	kind: PlaceableKind;
	title: string;
	detail: string;
	hidden: boolean;
	point: MapPoint;
	levelId: SceneLevelId;
	locked: boolean;
	tokenDisposition?: SceneDoc<"tokens">["disposition"];
	lightDarkness?: boolean;
	lightAnimated?: boolean;
	wallDoor?: SceneDoc<"walls">["door"];
	wallDoorState?: SceneDoc<"walls">["ds"];
	wallMove?: SceneDoc<"walls">["move"];
	tileLayer?: SceneDoc<"tiles">["layer"];
	tileRoof?: boolean;
	soundWalls?: boolean;
	soundEasing?: boolean;
	regionBehaviors?: readonly string[];
	noteLinked?: boolean;
	drawingType?: SceneDoc<"drawings">["type"];
	templateShape?: SceneDoc<"templates">["shape"];
}

export interface PlaceableStore {
	readonly permissions: { readonly isGm: boolean };
	getMapConfig(): MapConfig | null;
	getLevelId?(): SceneLevelId;
	getDocs: SceneDocStore["getDocs"];
	getDocsAcrossLevels?: SceneDocStore["getDocsAcrossLevels"];
}

export const PLACEABLE_PROPERTY_OPTIONS: Record<
	PlaceableKind,
	readonly PlaceablePropertyOption[]
> = {
	tokens: [
		{ value: "token:friendly", labelKey: "map.placeables.property.friendly" },
		{ value: "token:neutral", labelKey: "map.placeables.property.neutral" },
		{ value: "token:hostile", labelKey: "map.placeables.property.hostile" },
		{ value: "token:secret", labelKey: "map.placeables.property.secretDisposition" },
	],
	lights: [
		{ value: "light:source", labelKey: "map.placeables.property.lightSource" },
		{ value: "light:darkness", labelKey: "map.placeables.property.lightDarkness" },
		{ value: "light:animated", labelKey: "map.placeables.property.lightAnimated" },
	],
	walls: [
		{ value: "wall:none", labelKey: "map.placeables.property.wallNone" },
		{ value: "wall:door", labelKey: "map.placeables.property.wallDoor" },
		{ value: "wall:secret", labelKey: "map.placeables.property.wallSecret" },
		{ value: "wall:blocking", labelKey: "map.placeables.property.wallBlocking" },
		{ value: "wall:passable", labelKey: "map.placeables.property.wallPassable" },
	],
	tiles: [
		{ value: "tile:below", labelKey: "map.placeables.property.tileBelow" },
		{ value: "tile:overhead", labelKey: "map.placeables.property.tileOverhead" },
		{ value: "tile:roof", labelKey: "map.placeables.property.tileRoof" },
	],
	ambientSounds: [
		{ value: "sound:walled", labelKey: "map.placeables.property.soundWalled" },
		{ value: "sound:open", labelKey: "map.placeables.property.soundOpen" },
		{ value: "sound:easing", labelKey: "map.placeables.property.soundEasing" },
		{ value: "sound:flat", labelKey: "map.placeables.property.soundFlat" },
	],
	regions: [
		{ value: "region:difficult", labelKey: "map.placeables.property.regionDifficult" },
		{ value: "region:trigger", labelKey: "map.placeables.property.regionTrigger" },
		{ value: "region:suppressWeather", labelKey: "map.placeables.property.regionSuppressWeather" },
		{ value: "region:changeLevel", labelKey: "map.placeables.property.regionChangeLevel" },
		{ value: "region:none", labelKey: "map.placeables.property.regionNone" },
	],
	notes: [
		{ value: "note:handout", labelKey: "map.placeables.property.noteHandout" },
		{ value: "note:plain", labelKey: "map.placeables.property.notePlain" },
	],
	drawings: [
		{ value: "drawing:freehand", labelKey: "map.placeables.drawing.freehand" },
		{ value: "drawing:rect", labelKey: "map.placeables.drawing.rect" },
		{ value: "drawing:ellipse", labelKey: "map.placeables.drawing.ellipse" },
		{ value: "drawing:polygon", labelKey: "map.placeables.drawing.polygon" },
		{ value: "drawing:text", labelKey: "map.placeables.drawing.text" },
	],
	templates: [
		{ value: "template:circle", labelKey: "map.placeables.shape.circle" },
		{ value: "template:cone", labelKey: "map.placeables.shape.cone" },
		{ value: "template:ray", labelKey: "map.placeables.shape.ray" },
		{ value: "template:rect", labelKey: "map.placeables.shape.rect" },
	],
};

export function normalizePlaceableLevelFilter(
	filter: PlaceableLevelFilter,
	levels: readonly { readonly id: string }[],
): PlaceableLevelFilter {
	if (filter === "current" || filter === "all" || filter === "ground") return filter;
	const id = filter.slice("level:".length);
	return levels.some((level) => level.id === id) ? filter : "current";
}

export interface MapBoxLike {
	readonly left: number;
	readonly top: number;
	readonly right: number;
	readonly bottom: number;
	readonly width: number;
	readonly height: number;
}

export interface PlaceableInset {
	readonly left: number;
	readonly bottom: number;
}

const ZERO_INSET: PlaceableInset = { left: 0, bottom: 0 };

export function isPlaceableKindHidden(
	kind: PlaceableKind,
	hidden: ReadonlySet<MapLayerId> | readonly MapLayerId[],
): boolean {
	const set = hidden instanceof Set ? hidden : new Set(hidden);
	return PLACEABLE_KIND_LAYERS[kind].some((layer) => set.has(layer));
}

function finitePoint(x: number, y: number): MapPoint | null {
	return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
}

function isFiniteRect(rect: { x: number; y: number; width: number; height: number }): boolean {
	return (
		Number.isFinite(rect.x) &&
		Number.isFinite(rect.y) &&
		Number.isFinite(rect.width) &&
		Number.isFinite(rect.height) &&
		rect.width >= 0 &&
		rect.height >= 0
	);
}

function rectCenter(rect: { x: number; y: number; width: number; height: number }): MapPoint | null {
	if (!isFiniteRect(rect)) return null;
	return finitePoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
}

function firstLine(value: string | null | undefined): string {
	const line = (value ?? "").trim().split(/\r?\n/, 1)[0]?.trim() ?? "";
	return Array.from(line).slice(0, 80).join("");
}

const OPAQUE_ASSET_ID =
	/^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{16,})$/i;

function assetLabel(assetId: string): string {
	const trimmed = assetId.trim();
	const segment = trimmed.split(/[\\/]/).pop() ?? trimmed;
	const label = segment.replace(/\.[A-Za-z0-9]{1,8}$/, "").trim();
	return !label || OPAQUE_ASSET_ID.test(label) || OPAQUE_ASSET_ID.test(segment)
		? ""
		: label;
}

export function formatPlaceableNumber(value: number): string {
	if (!Number.isFinite(value)) return "0";
	const rounded = Math.round(value * 10) / 10;
	return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function withCoords(detail: string, point: MapPoint): string {
	const x = Math.round(point.x);
	const y = Math.round(point.y);
	return detail
		? t("map.placeables.detailCoords", { detail, x, y })
		: t("map.placeables.coords", { x, y });
}

function unnamed(kind: PlaceableKind): string {
	return t("map.placeables.unnamedType", { type: t(`map.placeables.kind.${kind}`) });
}

function wallTitle(wall: SceneDoc<"walls">): string {
	if (wall.door === "none") return t("map.placeables.wall");
	const name =
		wall.door === "secret"
			? t("map.placeables.secretDoor")
			: t("map.placeables.door");
	const state =
		wall.ds === "open"
			? t("map.placeables.doorOpen")
			: wall.ds === "locked"
				? t("map.placeables.doorLocked")
				: t("map.placeables.doorClosed");
	return t("map.placeables.withState", { name, state });
}

function regionTitle(region: SceneDoc<"regions">): string {
	for (const behavior of region.behaviors) {
		if (behavior.type === "difficultTerrain") {
			return t("map.placeables.region.difficultTerrain");
		}
		if (behavior.type === "suppressWeather") {
			return t("map.placeables.region.suppressWeather");
		}
		if (behavior.type === "changeLevel") {
			return t("map.placeables.region.changeLevel");
		}
		const action = behavior.action;
		if (action.type === "teleport") return t("map.placeables.region.teleport");
		if (action.type === "changeLevel") return t("map.placeables.region.changeLevel");
		if (action.type === "switchScene") return t("map.placeables.region.switchScene");
		if (action.type === "showNote") return t("map.placeables.region.showNote");
		if (action.type === "damage") return t("map.placeables.region.damage");
		if (action.type === "status") return t("map.placeables.region.status");
		return t("map.placeables.region.ruleAction");
	}
	return t("map.placeables.region.shapes", { count: region.shapes.length });
}

function shapeBounds(
	shape: SceneDoc<"regions">["shapes"][number],
): { x: number; y: number; width: number; height: number } | null {
	if (shape.type === "rect") {
		const rect = { x: shape.x, y: shape.y, width: shape.width, height: shape.height };
		return isFiniteRect(rect) && rect.width > 0 && rect.height > 0 ? rect : null;
	}
	if (shape.type === "ellipse") {
		const rect = {
			x: shape.x - shape.radiusX,
			y: shape.y - shape.radiusY,
			width: shape.radiusX * 2,
			height: shape.radiusY * 2,
		};
		return isFiniteRect(rect) && rect.width > 0 && rect.height > 0 ? rect : null;
	}
	if (!shape.points.every((point) => Number.isFinite(point.x) && Number.isFinite(point.y))) {
		return null;
	}
	if (shape.points.length < 3) return null;
	const rect = pointsBounds(shape.points.flatMap((point) => [point.x, point.y]));
	return isFiniteRect(rect) && (rect.width > 0 || rect.height > 0) ? rect : null;
}

function regionBounds(region: SceneDoc<"regions">): {
	x: number;
	y: number;
	width: number;
	height: number;
} | null {
	let minX = Number.POSITIVE_INFINITY;
	let minY = Number.POSITIVE_INFINITY;
	let maxX = Number.NEGATIVE_INFINITY;
	let maxY = Number.NEGATIVE_INFINITY;
	let found = false;
	for (const shape of region.shapes) {
		const rect = shapeBounds(shape);
		if (!rect) continue;
		found = true;
		minX = Math.min(minX, rect.x);
		minY = Math.min(minY, rect.y);
		maxX = Math.max(maxX, rect.x + rect.width);
		maxY = Math.max(maxY, rect.y + rect.height);
	}
	if (!found) return null;
	const bounds = { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
	return isFiniteRect(bounds) ? bounds : null;
}

function drawingGeometry(drawing: SceneDoc<"drawings">): {
	x: number;
	y: number;
	width: number;
	height: number;
} | null {
	const points = drawing.points;
	if (!Array.isArray(points) || points.length < 2 || !points.every(Number.isFinite)) {
		return null;
	}
	if ((drawing.type === "rect" || drawing.type === "ellipse") && points.length < 4) {
		return null;
	}
	const bounds = drawingBounds(drawing);
	return isFiniteRect(bounds) ? bounds : null;
}

export function placeablePoint(
	kind: PlaceableKind,
	doc: SceneDoc,
	gridSize: number,
): MapPoint | null {
	if (kind === "tokens") {
		const token = doc as SceneDoc<"tokens">;
		if (
			!Number.isFinite(gridSize) ||
			gridSize <= 0 ||
			!Number.isFinite(token.width) ||
			!Number.isFinite(token.height) ||
			token.width <= 0 ||
			token.height <= 0
		) {
			return null;
		}
		const center = tokenCenter(token, gridSize);
		return finitePoint(center.x, center.y);
	}
	if (kind === "tiles") {
		const tile = doc as SceneDoc<"tiles">;
		if (!Number.isFinite(tile.width) || !Number.isFinite(tile.height) || tile.width <= 0 || tile.height <= 0) {
			return null;
		}
		return rectCenter({ x: tile.x, y: tile.y, width: tile.width, height: tile.height });
	}
	if (kind === "notes") {
		const note = doc as SceneDoc<"notes">;
		return finitePoint(note.x, note.y);
	}
	if (kind === "lights") {
		const light = doc as SceneDoc<"lights">;
		return finitePoint(light.x, light.y);
	}
	if (kind === "walls") {
		const wall = doc as SceneDoc<"walls">;
		const [x1, y1, x2, y2] = wall.c;
		if (![x1, y1, x2, y2].every(Number.isFinite)) return null;
		return finitePoint(((x1 as number) + (x2 as number)) / 2, ((y1 as number) + (y2 as number)) / 2);
	}
	if (kind === "ambientSounds") {
		const sound = doc as SceneDoc<"ambientSounds">;
		return finitePoint(sound.x, sound.y);
	}
	if (kind === "regions") {
		const bounds = regionBounds(doc as SceneDoc<"regions">);
		return bounds ? rectCenter(bounds) : null;
	}
	if (kind === "drawings") {
		const bounds = drawingGeometry(doc as SceneDoc<"drawings">);
		return bounds ? rectCenter(bounds) : null;
	}
	if (kind === "templates") {
		const template = doc as SceneDoc<"templates">;
		return finitePoint(template.x, template.y);
	}
	return null;
}

function itemFor(
	kind: PlaceableKind,
	doc: SceneDoc,
	gridSize: number,
	levelId: SceneLevelId,
): PlaceableItem | null {
	const point = placeablePoint(kind, doc, gridSize);
	if (!point) return null;
	let title: string;
	let detail = "";
	let locked = false;
	const traits: Partial<PlaceableItem> = {};
	if (kind === "tokens") {
		const token = doc as SceneDoc<"tokens">;
		title = firstLine(token.name) || unnamed(kind);
		locked = Boolean(token.locked);
		traits.tokenDisposition = token.disposition;
	} else if (kind === "tiles") {
		const tile = doc as SceneDoc<"tiles">;
		title = assetLabel(tile.img) || unnamed(kind);
		traits.tileLayer = tile.layer;
		traits.tileRoof = Boolean(tile.roof);
	} else if (kind === "notes") {
		const note = doc as SceneDoc<"notes">;
		title = firstLine(note.label) || firstLine(note.text) || unnamed(kind);
		traits.noteLinked = note.handoutId !== null;
	} else if (kind === "lights") {
		const light = doc as SceneDoc<"lights">;
		title =
			light.luminosity < 0
				? t("map.placeables.darknessSource")
				: t("map.placeables.lightSource");
		detail = t("map.placeables.lightDetail", {
			bright: formatPlaceableNumber(light.bright),
			dim: formatPlaceableNumber(light.dim),
		});
		traits.lightDarkness = light.luminosity < 0;
		traits.lightAnimated = light.animation.type !== "none";
	} else if (kind === "walls") {
		const wall = doc as SceneDoc<"walls">;
		title = wallTitle(wall);
		traits.wallDoor = wall.door;
		traits.wallDoorState = wall.ds;
		traits.wallMove = wall.move;
		locked = wall.door !== "none" && wall.ds === "locked";
	} else if (kind === "ambientSounds") {
		const sound = doc as SceneDoc<"ambientSounds">;
		title = assetLabel(sound.assetId) || unnamed(kind);
		detail = t("map.placeables.soundDetail", {
			radius: formatPlaceableNumber(sound.radius),
		});
		traits.soundWalls = Boolean(sound.walls);
		traits.soundEasing = Boolean(sound.easing);
	} else if (kind === "regions") {
		const region = doc as SceneDoc<"regions">;
		title = regionTitle(region);
		traits.regionBehaviors = region.behaviors.map((behavior) => behavior.type);
	} else if (kind === "drawings") {
		const drawing = doc as SceneDoc<"drawings">;
		const label = drawing.type === "text" ? firstLine(drawing.text) : "";
		title =
			label ||
			t("map.placeables.drawingTitle", {
				shape: t(`map.placeables.drawing.${drawing.type}`),
			});
		traits.drawingType = drawing.type;
	} else {
		const template = doc as SceneDoc<"templates">;
		title = t("map.placeables.templateTitle", {
			shape: t(`map.placeables.shape.${template.shape}`),
		});
		traits.templateShape = template.shape;
	}
	return {
		key: `${kind}:${doc.id}`,
		id: doc.id,
		kind,
		title,
		detail: withCoords(detail, point),
		hidden: Boolean(doc.hidden),
		point,
		levelId,
		locked,
		...traits,
	};
}

export function readPlaceableDocs<C extends PlaceableKind>(
	store: PlaceableStore,
	kind: C,
): readonly SceneDoc<C>[] {
	if (!store.permissions.isGm) return [];
	const docs = store.getDocsAcrossLevels
		? store.getDocsAcrossLevels(kind)
		: store.getDocs(kind);
	return docs as readonly SceneDoc<C>[];
}

export function collectPlaceables(
	store: PlaceableStore,
	hiddenLayers: ReadonlySet<MapLayerId> | readonly MapLayerId[],
	options: CollectPlaceablesOptions = {},
): PlaceableItem[] {
	if (!store.permissions.isGm) return [];
	const config = store.getMapConfig();
	if (!config) return [];
	const rawLevel = store.getLevelId?.() ?? null;
	const currentLevel = sceneLevelExists(config, rawLevel) ? rawLevel : null;
	const levelFilter = normalizePlaceableLevelFilter(
		options.level ?? "current",
		config.levels,
	);
	const targetLevel: SceneLevelId | "all" =
		levelFilter === "all"
			? "all"
			: levelFilter === "current"
				? currentLevel
				: levelFilter === "ground"
					? null
					: levelFilter.slice("level:".length);
	const hidden = hiddenLayers instanceof Set ? hiddenLayers : new Set(hiddenLayers);
	const gridSize = config.grid.size;
	const items: PlaceableItem[] = [];
	for (const kind of PLACEABLE_KINDS) {
		if (PLACEABLE_KIND_LAYERS[kind].some((layer) => hidden.has(layer))) continue;
		for (const doc of readPlaceableDocs(store, kind)) {
			const levelId = levelOfDoc(config, doc);
			if (targetLevel !== "all" && levelId !== targetLevel) continue;
			const item = itemFor(kind, doc, gridSize, levelId);
			if (item) items.push(item);
		}
	}
	return items;
}

function matchesPlaceableProperty(item: PlaceableItem, property: string): boolean {
	if (property === "any") return true;
	switch (item.kind) {
		case "tokens":
			return property === `token:${item.tokenDisposition ?? ""}`;
		case "lights":
			if (property === "light:source") return item.lightDarkness === false;
			if (property === "light:darkness") return item.lightDarkness === true;
			return property === "light:animated" && item.lightAnimated === true;
		case "walls":
			if (property === "wall:none") return item.wallDoor === "none";
			if (property === "wall:door") return item.wallDoor === "door";
			if (property === "wall:secret") return item.wallDoor === "secret";
			if (property === "wall:blocking") return item.wallMove === "normal";
			return property === "wall:passable" && item.wallMove === "none";
		case "tiles":
			if (property === "tile:below") return item.tileLayer === "below";
			if (property === "tile:overhead") return item.tileLayer === "overhead";
			return property === "tile:roof" && item.tileRoof === true;
		case "ambientSounds":
			if (property === "sound:walled") return item.soundWalls === true;
			if (property === "sound:open") return item.soundWalls === false;
			if (property === "sound:easing") return item.soundEasing === true;
			return property === "sound:flat" && item.soundEasing === false;
		case "regions":
			if (property === "region:none") return (item.regionBehaviors?.length ?? 0) === 0;
			if (property === "region:difficult") return item.regionBehaviors?.includes("difficultTerrain") === true;
			if (property === "region:trigger") return item.regionBehaviors?.includes("trigger") === true;
			if (property === "region:suppressWeather") return item.regionBehaviors?.includes("suppressWeather") === true;
			return property === "region:changeLevel" && item.regionBehaviors?.includes("changeLevel") === true;
		case "notes":
			if (property === "note:handout") return item.noteLinked === true;
			return property === "note:plain" && item.noteLinked === false;
		case "drawings":
			return property === `drawing:${item.drawingType ?? ""}`;
		case "templates":
			return property === `template:${item.templateShape ?? ""}`;
	}
}

function pointInRect(point: MapPoint, rect: PlaceableRect): boolean {
	if (
		!Number.isFinite(rect.x) ||
		!Number.isFinite(rect.y) ||
		!Number.isFinite(rect.width) ||
		!Number.isFinite(rect.height)
	) {
		return true;
	}
	return (
		point.x >= rect.x &&
		point.x <= rect.x + rect.width &&
		point.y >= rect.y &&
		point.y <= rect.y + rect.height
	);
}

export function filterPlaceables(
	items: readonly PlaceableItem[],
	query: string,
	kind: PlaceableKindFilter = "all",
	options: PlaceableFilterOptions = {},
): PlaceableItem[] {
	const needle = query.trim().toLowerCase();
	const hidden = options.hidden ?? "any";
	const locked = options.locked ?? "any";
	const property = options.property ?? "any";
	const visibleRect = options.visibleRect ?? null;
	return items.filter((item) => {
		if (kind !== "all" && item.kind !== kind) return false;
		if (needle.length > 0 && !item.title.toLowerCase().includes(needle)) return false;
		if (hidden === "hidden" && !item.hidden) return false;
		if (hidden === "visible" && item.hidden) return false;
		if (locked === "locked" && !item.locked) return false;
		if (locked === "unlocked" && item.locked) return false;
		if (property !== "any" && !matchesPlaceableProperty(item, property)) return false;
		if (visibleRect && !pointInRect(item.point, visibleRect)) return false;
		return true;
	});
}

export function panelOverlayInset(panel: MapBoxLike, canvas: MapBoxLike): PlaceableInset {
	if (
		!Number.isFinite(panel.width) ||
		!Number.isFinite(panel.height) ||
		!Number.isFinite(canvas.width) ||
		!Number.isFinite(canvas.height) ||
		panel.width <= 0 ||
		panel.height <= 0 ||
		canvas.width <= 0 ||
		canvas.height <= 0
	) {
		return ZERO_INSET;
	}
	const overlapWidth = Math.min(panel.right, canvas.right) - Math.max(panel.left, canvas.left);
	const overlapHeight = Math.min(panel.bottom, canvas.bottom) - Math.max(panel.top, canvas.top);
	if (overlapWidth <= 0 || overlapHeight <= 0) return ZERO_INSET;
	const panelCenterY = (panel.top + panel.bottom) / 2;
	const bottomAnchored =
		overlapWidth >= canvas.width * 0.6 && panelCenterY > canvas.top + canvas.height / 2;
	if (bottomAnchored) {
		return { left: 0, bottom: Math.max(0, canvas.bottom - panel.top) };
	}
	return { left: Math.max(0, Math.min(panel.right - canvas.left, canvas.width)), bottom: 0 };
}

export function locateFocusPoint(
	point: MapPoint,
	scale: number,
	inset: PlaceableInset,
): MapPoint {
	const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
	return {
		x: point.x - inset.left / (2 * safeScale),
		y: point.y + inset.bottom / (2 * safeScale),
	};
}
