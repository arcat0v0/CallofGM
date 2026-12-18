import type { MapGrid, MapPoint } from "@cogm/shared";
import { pickTopDrawing } from "../drawings/shapes";
import type { MapLayerId } from "../engine/layers";
import type { MapToolMode } from "../engine/tools";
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
}

const DRAWING_PICK_RADIUS_PX = 10;
const NOTE_PICK_PADDING_PX = 4;

export function pickSelectableElement(
	context: SelectableElementContext,
): SelectableElement | null {
	const { store, grid, tokens, point } = context;
	const hidden = new Set(context.hiddenLayers);
	const px = (screenPixels: number) =>
		screenPixels / Math.max(context.scale, 0.0001);
	const permissions = store.permissions;
	const canPickTiles = permissions.canCreate("tiles");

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

	return null;
}
