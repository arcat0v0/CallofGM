import { useCallback, useEffect, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { t, translateOr, useI18nVersion } from "@/i18n";
import { errorText } from "@/lib/errors";
import { mapEditing } from "../edit/edit-state";
import { isCanvasKeyTarget, isEditableElement } from "../engine/keyboard";
import type { MapSession } from "../map-session";
import { regionSettings } from "../regions/region-tool";
import {
	EMPTY_MAP_HISTORY_SNAPSHOT,
	getMapHistory,
	type MapHistory,
	type MapHistoryResult,
	type MapHistorySnapshot,
} from "../store/map-history";
import {
	attachMapHistoryShortcuts,
	type MapHistoryShortcut,
} from "../store/map-history-shortcuts";

export interface MapHistoryControls {
	history: MapHistory;
	snapshot: MapHistorySnapshot;
	undo(): void;
	redo(): void;
}

export function hasActiveMapDraft(session: MapSession): boolean {
	const { engine, sceneTools, measure } = session;
	if (engine.isPointerBusy?.() === true) {
		return true;
	}
	if ((sceneTools?.drawing?.pendingVertices ?? 0) > 0) {
		return true;
	}
	if ((sceneTools?.fog?.pendingVertices ?? 0) > 0) {
		return true;
	}
	const edit = mapEditing(engine).get();
	if (
		edit.start !== null ||
		edit.wallDragFrom !== null ||
		edit.pointer !== null
	) {
		return true;
	}
	if (regionSettings(engine).get().points.length > 0) {
		return true;
	}
	const template = measure?.templates?.getSnapshot?.();
	return Boolean(template?.pending);
}

function historyFailureMessage(result: MapHistoryResult): string | null {
	if (result.ok) {
		return null;
	}
	switch (result.reason) {
		case "conflict":
			return t("map.history.conflict");
		case "permission":
			return t("map.history.permission");
		case "stale":
			return t("map.history.stale");
		case "failed": {
			const error = result.error;
			if (
				error !== null &&
				typeof error === "object" &&
				"code" in error &&
				typeof error.code === "string"
			) {
				return translateOr(`error.${error.code}`, t("map.history.failed"));
			}
			return errorText(error, "map.history.failed");
		}
		default:
			return null;
	}
}

async function runHistoryShortcut(
	history: MapHistory,
	action: MapHistoryShortcut,
): Promise<void> {
	const result =
		action === "undo" ? await history.undo() : await history.redo();
	const message = historyFailureMessage(result);
	if (message) {
		toast.error(message);
	}
}

export function useMapHistory(session: MapSession): MapHistoryControls | null {
	useI18nVersion();
	const history = getMapHistory(session.store);
	const subscribe = useCallback(
		(listener: () => void) =>
			history ? history.subscribe(listener) : () => undefined,
		[history],
	);
	const getSnapshot = useCallback(
		() => history?.getSnapshot() ?? EMPTY_MAP_HISTORY_SNAPSHOT,
		[history],
	);
	const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
	const isGm = session.store.permissions.isGm;
	const isPreview = session.host.kind === "preview";

	useEffect(() => {
		if (!history || !isGm || isPreview) {
			return;
		}
		return attachMapHistoryShortcuts({
			getContext: (event) => {
				const canvas = session.engine.canvas;
				const active =
					typeof document !== "undefined" ? document.activeElement : null;
				const live = history.getSnapshot();
				const permissions = session.store.permissions;
				return {
					isGm: permissions.isGm,
					canvasFocused: Boolean(canvas) && isCanvasKeyTarget(event, canvas),
					editable:
						isEditableElement(event.target) || isEditableElement(active),
					draftActive: hasActiveMapDraft(session),
					busy: live.busy,
					canUndo: live.canUndo,
					canRedo: live.canRedo,
				};
			},
			onShortcut: (action) => {
				void runHistoryShortcut(history, action);
			},
		});
	}, [history, isGm, isPreview, session]);

	if (!history || !isGm || isPreview) {
		return null;
	}
	return {
		history,
		snapshot,
		undo: () => {
			void runHistoryShortcut(history, "undo");
		},
		redo: () => {
			void runHistoryShortcut(history, "redo");
		},
	};
}
