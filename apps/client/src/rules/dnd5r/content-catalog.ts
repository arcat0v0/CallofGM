import { dnd5r, ContentEntryListResponse } from "@cogm/shared";
import { useEffect, useSyncExternalStore } from "react";
import { api } from "@/lib/api";

type CatalogState = {
	catalog: dnd5r.DndCatalog;
	status: "loading" | "ready" | "error";
};

let state: CatalogState = { catalog: dnd5r.emptyCatalog, status: "loading" };
let pending: Promise<void> | undefined;
const listeners = new Set<() => void>();

function publish(next: CatalogState) {
	state = next;
	for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

function snapshot() {
	return state;
}

export function getDndCatalog() {
	return state.catalog;
}

export function loadDndCatalog(): Promise<void> {
	if (state.status === "ready") return Promise.resolve();
	if (pending) return pending;
	publish({ ...state, status: "loading" });
	pending = api<unknown>("/content/packs/" + dnd5r.SRD_PACK_ID + "/entries")
		.then((raw) => {
			const { items } = ContentEntryListResponse.parse(raw);
			publish({ catalog: dnd5r.createCatalog(items), status: "ready" });
		})
		.catch(() => publish({ ...state, status: "error" }))
		.finally(() => {
			pending = undefined;
		});
	return pending;
}

export function useDndCatalog() {
	const current = useSyncExternalStore(subscribe, snapshot);
	useEffect(() => {
		void loadDndCatalog();
	}, []);
	return current;
}
