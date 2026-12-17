import { isComposingKey } from "../engine/keyboard";

export type MapHistoryShortcut = "undo" | "redo";

export function parseMapHistoryShortcut(
	event: KeyboardEvent,
): MapHistoryShortcut | null {
	if (
		event.defaultPrevented ||
		event.repeat ||
		isComposingKey(event) ||
		event.altKey ||
		!(event.ctrlKey || event.metaKey)
	) {
		return null;
	}
	const key = event.key.toLowerCase();
	if (key === "z") {
		return event.shiftKey ? "redo" : "undo";
	}
	if (key === "y" && !event.shiftKey) {
		return "redo";
	}
	return null;
}

export interface MapHistoryShortcutContext {
	isGm: boolean;
	canvasFocused: boolean;
	editable: boolean;
	draftActive: boolean;
	busy: boolean;
	canUndo: boolean;
	canRedo: boolean;
}

export function resolveMapHistoryShortcut(
	event: KeyboardEvent,
	context: MapHistoryShortcutContext,
): MapHistoryShortcut | null {
	const action = parseMapHistoryShortcut(event);
	if (!action) {
		return null;
	}
	if (
		!context.isGm ||
		!context.canvasFocused ||
		context.editable ||
		context.draftActive ||
		context.busy
	) {
		return null;
	}
	if (action === "undo" && !context.canUndo) {
		return null;
	}
	if (action === "redo" && !context.canRedo) {
		return null;
	}
	return action;
}

export interface AttachMapHistoryShortcutsOptions {
	target?: Pick<Window, "addEventListener" | "removeEventListener">;
	getContext(event: KeyboardEvent): MapHistoryShortcutContext;
	onShortcut(action: MapHistoryShortcut, event: KeyboardEvent): void;
}

export function attachMapHistoryShortcuts(
	options: AttachMapHistoryShortcutsOptions,
): () => void {
	const target = options.target ?? window;
	const handler = (event: KeyboardEvent) => {
		const action = resolveMapHistoryShortcut(event, options.getContext(event));
		if (!action) {
			return;
		}
		event.preventDefault();
		options.onShortcut(action, event);
	};
	target.addEventListener("keydown", handler);
	return () => {
		target.removeEventListener("keydown", handler);
	};
}
