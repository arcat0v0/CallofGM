import { dnd5r, ContentEntryListResponse } from "@cogm/shared";
import { useEffect, useSyncExternalStore } from "react";
import { readContentOriginal, useContentOriginal } from "@/features/preferences/content-language";
import { getActiveLocale, useI18nVersion } from "@/i18n";
import { api } from "@/lib/api";

type CatalogState = {
	catalog: dnd5r.DndCatalog;
	original: dnd5r.DndCatalog;
	status: "loading" | "ready" | "error";
};

let state: CatalogState = { catalog: dnd5r.emptyCatalog, original: dnd5r.emptyCatalog, status: "loading" };
let loadedLocale: string | undefined;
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
	return readContentOriginal() ? state.original : state.catalog;
}

export function loadDndCatalog(): Promise<void> {
	const language = getActiveLocale();
	if (state.status === "ready" && loadedLocale === language) return Promise.resolve();
	if (pending) return pending;
	publish({ ...state, status: "loading" });
	const path = "/content/packs/" + dnd5r.SRD_PACK_ID + "/entries";
	const fetchRows = (url: string) => api<unknown>(url).then((raw) => ContentEntryListResponse.parse(raw).items);
	pending = Promise.all([fetchRows(path), fetchRows(path + "?lang=" + encodeURIComponent(language)).catch(() => null)])
		.then(([original, localized]) => {
			const translated = new Map(localized?.map((row) => [row.entryId, row]));
			const originals = original.map((row) => {
				const translation = translated.get(row.entryId)?.name;
				return translation && translation !== row.name ? { ...row, nameAlt: translation } : row;
			});
			loadedLocale = language;
			publish({
				catalog: dnd5r.createCatalog(localized ?? original, original),
				original: dnd5r.createCatalog(originals, original),
				status: "ready",
			});
		})
		.catch(() => publish({ ...state, status: "error" }))
		.finally(() => {
			pending = undefined;
		});
	return pending;
}

export function useDndCatalog() {
	const original = useContentOriginal();
	const version = useI18nVersion();
	const current = useSyncExternalStore(subscribe, snapshot);
	useEffect(() => {
		void loadDndCatalog();
	}, [version]);
	return original ? { ...current, catalog: current.original } : current;
}

export function catalogNameAlt(catalog: dnd5r.DndCatalog, field: Parameters<typeof dnd5r.catalogRef>[0], id: string) {
	const ref = dnd5r.catalogRef(field, id);
	return "packId" in ref ? catalog.entries.get(dnd5r.entryKey(ref))?.nameAlt : undefined;
}
