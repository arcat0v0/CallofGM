import {
	type MapGrid,
	type MapPoint,
	regionContainsPoint,
	type SceneDoc,
} from "@cogm/shared";
import { pickTopDrawing } from "../drawings/shapes";
import { projectToWall } from "../edit/edit-model";
import type { MapLayerId } from "../engine/layers";
import type { MapToolMode } from "../engine/tools";
import { pointInPolygon } from "../geometry";
import { pickTemplateShape } from "../measure/template-geometry";
import { NOTE_RADIUS_PX, pickTopNote } from "../notes/note-geometry";
import type { SceneDocStore } from "../store/scene-doc-store";
import { pickTopTile } from "../tiles/tile-geometry";
import { pickTopToken, type TokenDoc } from "../tokens/token-geometry";

export const SELECTABLE_ELEMENT_COLLECTIONS = [
	"tokens",
	"templates",
	"tiles",
	"drawings",
	"notes",
	"walls",
	"lights",
	"ambientSounds",
	"regions",
	"fogReveals",
] as const;
export type SelectableElementCollection =
	(typeof SELECTABLE_ELEMENT_COLLECTIONS)[number];

export interface SelectableElement {
	collection: SelectableElementCollection;
	id: string;
}

export interface SelectableElements {
	pick(point: MapPoint): SelectableElement | null;
	select(element: SelectableElement): void;
	clear(): void;
}

export interface ElementSelectionEngine {
	setSelection(ids: readonly string[]): void;
	setToolMode(mode: MapToolMode): void;
}

const ELEMENT_TOOL_MODES: Partial<
	Record<SelectableElementCollection, MapToolMode>
> = {
	templates: "template",
	drawings: "drawing",
	tiles: "tile",
	notes: "note",
	walls: "wall",
	lights: "light",
	ambientSounds: "sound",
	regions: "region",
	fogReveals: "fog",
};

export function applyElementSelection(
	engine: ElementSelectionEngine,
	elements: Pick<SelectableElements, "select" | "clear">,
	element: SelectableElement,
): void {
	elements.clear();
	if (element.collection === "tokens") {
		engine.setSelection([element.id]);
		engine.setToolMode("select");
		return;
	}
	engine.setSelection([]);
	elements.select(element);
	const mode = ELEMENT_TOOL_MODES[element.collection];
	if (mode) {
		engine.setToolMode(mode);
	}
}

export interface SelectableElementContext {
	store: Pick<SceneDocStore, "getDocs" | "permissions">;
	grid: MapGrid;
	scale: number;
	hiddenLayers: readonly MapLayerId[];
	tokens: readonly TokenDoc[];
	point: MapPoint;
	includeControls?: boolean;
	fogEnabled?: boolean;
}

const DRAWING_PICK_RADIUS_PX = 10;
const NOTE_PICK_PADDING_PX = 4;
const SOURCE_PICK_RADIUS_PX = 14;
const WALL_PICK_RADIUS_PX = 14;

function pickPointSource<T extends { id: string; x: number; y: number }>(
	docs: readonly T[],
	point: MapPoint,
	reach: number,
): T | undefined {
	for (let index = docs.length - 1; index >= 0; index -= 1) {
		const doc = docs[index];
		if (doc && Math.hypot(doc.x - point.x, doc.y - point.y) <= reach) {
			return doc;
		}
	}
	return undefined;
}

export function pickFogRevealAt(
	docs: readonly SceneDoc<"fogReveals">[],
	point: MapPoint,
): SceneDoc<"fogReveals"> | undefined {
	for (let index = docs.length - 1; index >= 0; index -= 1) {
		const doc = docs[index];
		if (doc && pointInPolygon(point, doc.polygon)) {
			return doc;
		}
	}
	return undefined;
}

export function pickSelectableElement(
	context: SelectableElementContext,
): SelectableElement | null {
	const { store, grid, tokens, point } = context;
	const hidden = new Set(context.hiddenLayers);
	const px = (screenPixels: number) =>
		screenPixels / Math.max(context.scale, 0.0001);
	const permissions = store.permissions;
	const canPickTiles = permissions.canCreate("tiles");
	const controls = Boolean(context.includeControls) && permissions.isGm;

	if (controls) {
		const reach = px(SOURCE_PICK_RADIUS_PX);
		const light = pickPointSource(store.getDocs("lights"), point, reach);
		if (light) {
			return { collection: "lights", id: light.id };
		}
		const sound = pickPointSource(store.getDocs("ambientSounds"), point, reach);
		if (sound) {
			return { collection: "ambientSounds", id: sound.id };
		}
	}

	if (!hidden.has("notes") && permissions.canCreate("notes")) {
		const hit = pickTopNote(
			store.getDocs("notes"),
			point,
			px(NOTE_RADIUS_PX + NOTE_PICK_PADDING_PX),
		);
		if (hit) {
			return { collection: "notes", id: hit.id };
		}
	}

	if (canPickTiles && !hidden.has("tilesOverhead")) {
		const hit = pickTopTile(
			store.getDocs("tiles").filter((tile) => tile.layer === "overhead"),
			point,
		);
		if (hit) {
			return { collection: "tiles", id: hit.id };
		}
	}

	if (controls) {
		const reach = px(WALL_PICK_RADIUS_PX);
		let closest: { id: string; distance: number } | undefined;
		for (const wall of store.getDocs("walls")) {
			const projected = projectToWall(point, wall);
			const gap = Math.hypot(projected.x - point.x, projected.y - point.y);
			if (gap <= reach && (!closest || gap <= closest.distance)) {
				closest = { id: wall.id, distance: gap };
			}
		}
		if (closest) {
			return { collection: "walls", id: closest.id };
		}
	}

	if (!hidden.has("tokens")) {
		const hit = pickTopToken(tokens, grid.size, point);
		if (hit) {
			return { collection: "tokens", id: hit.id };
		}
	}

	if (!hidden.has("templates")) {
		const hit = pickTemplateShape(store.getDocs("templates"), grid, point);
		if (hit) {
			return { collection: "templates", id: hit.id };
		}
	}

	if (!hidden.has("drawings")) {
		const drawings = store
			.getDocs("drawings")
			.filter((drawing) => permissions.canDelete("drawings", drawing));
		const hit = pickTopDrawing(drawings, point, px(DRAWING_PICK_RADIUS_PX));
		if (hit) {
			return { collection: "drawings", id: hit.id };
		}
	}

	if (canPickTiles && !hidden.has("tilesBelow")) {
		const hit = pickTopTile(
			store.getDocs("tiles").filter((tile) => tile.layer === "below"),
			point,
		);
		if (hit) {
			return { collection: "tiles", id: hit.id };
		}
	}

	if (controls) {
		const regions = store.getDocs("regions");
		for (let index = regions.length - 1; index >= 0; index -= 1) {
			const region = regions[index];
			if (
				region &&
				region.shapes.some((shape) => regionContainsPoint(shape, point))
			) {
				return { collection: "regions", id: region.id };
			}
		}
		if (context.fogEnabled && !hidden.has("fog")) {
			const fog = pickFogRevealAt(store.getDocs("fogReveals"), point);
			if (fog) {
				return { collection: "fogReveals", id: fog.id };
			}
		}
	}

	return null;
}
