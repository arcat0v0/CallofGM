import type { MapPoint } from "@cogm/shared";
import type { MapEngine } from "../engine/map-engine";
import type { WallPreset } from "./edit-model";

export interface EditState {
	preset: WallPreset;
	snap: "vertex" | "center";
	wallAction: "draw" | "select" | "split";
	selected: ReadonlySet<string>;
	sourceId: string | null;
	start: MapPoint | null;
	pointer: MapPoint | null;
	wallDragFrom: MapPoint | null;
	soundAssetId: string | null;
	doorMenu: string | null;
}

const initial: EditState = {
	preset: "normal", snap: "vertex", wallAction: "draw", selected: new Set(),
	sourceId: null, start: null, pointer: null, wallDragFrom: null, soundAssetId: null, doorMenu: null,
};

function editingState() {
	let value = initial;
	const listeners = new Set<() => void>();
	return {
		get: () => value,
		subscribe: (listener: () => void) => {
			listeners.add(listener);
			return () => { listeners.delete(listener); };
		},
		set: (patch: Partial<EditState>) => {
			value = { ...value, ...patch };
			for (const listener of listeners) listener();
		},
	};
}

const editors = new WeakMap<MapEngine, ReturnType<typeof editingState>>();
export function mapEditing(engine: MapEngine) {
	let state = editors.get(engine);
	if (!state) {
		state = editingState();
		editors.set(engine, state);
	}
	return state;
}
