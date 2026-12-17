import { useSyncExternalStore } from "react";

export interface MapSpeechSettings {
	/** 是否在棋子上方显示实时演绎发言气泡（本机设置，默认关闭） */
	bubblesEnabled: boolean;
	/** 角色演绎发言时是否将本机镜头平移到对应棋子（本机设置，默认关闭） */
	followCamera: boolean;
}

export const DEFAULT_MAP_SPEECH_SETTINGS: Readonly<MapSpeechSettings> =
	Object.freeze({
		bubblesEnabled: false,
		followCamera: false,
	});

export const MAP_SPEECH_SETTINGS_STORAGE_KEY = "cogm:map-speech:v1";
export const MAP_SPEECH_SETTINGS_VERSION = 1;

export function normalizeMapSpeechSettings(raw: unknown): MapSpeechSettings {
	if (typeof raw !== "object" || raw === null) {
		return { ...DEFAULT_MAP_SPEECH_SETTINGS };
	}
	const record =
		"settings" in raw &&
		typeof (raw as { settings?: unknown }).settings === "object" &&
		(raw as { settings?: unknown }).settings !== null
			? (raw as { settings: Record<string, unknown> }).settings
			: (raw as Record<string, unknown>);
	return {
		bubblesEnabled:
			typeof record.bubblesEnabled === "boolean"
				? record.bubblesEnabled
				: DEFAULT_MAP_SPEECH_SETTINGS.bubblesEnabled,
		followCamera:
			typeof record.followCamera === "boolean"
				? record.followCamera
				: DEFAULT_MAP_SPEECH_SETTINGS.followCamera,
	};
}

export function readMapSpeechSettings(
	storage: Pick<Storage, "getItem"> | undefined = typeof localStorage !==
	"undefined"
		? localStorage
		: undefined,
): MapSpeechSettings {
	if (!storage) {
		return { ...DEFAULT_MAP_SPEECH_SETTINGS };
	}
	try {
		const raw = storage.getItem(MAP_SPEECH_SETTINGS_STORAGE_KEY);
		return raw
			? normalizeMapSpeechSettings(JSON.parse(raw))
			: { ...DEFAULT_MAP_SPEECH_SETTINGS };
	} catch {
		return { ...DEFAULT_MAP_SPEECH_SETTINGS };
	}
}

export function writeMapSpeechSettings(
	settings: Readonly<MapSpeechSettings>,
	storage: Pick<Storage, "setItem"> | undefined = typeof localStorage !==
	"undefined"
		? localStorage
		: undefined,
): void {
	if (!storage) {
		return;
	}
	try {
		storage.setItem(
			MAP_SPEECH_SETTINGS_STORAGE_KEY,
			JSON.stringify({
				version: MAP_SPEECH_SETTINGS_VERSION,
				settings: normalizeMapSpeechSettings(settings),
			}),
		);
	} catch {
		// 隐私模式或存储受限时降级为内存态
	}
}

let currentSettings: MapSpeechSettings | null = null;
const listeners = new Set<() => void>();
let detachStorageListener: (() => void) | null = null;

function ensureLoaded(): MapSpeechSettings {
	if (!currentSettings) {
		currentSettings = Object.freeze(readMapSpeechSettings());
	}
	return currentSettings;
}

function sameSettings(
	a: Readonly<MapSpeechSettings>,
	b: Readonly<MapSpeechSettings>,
): boolean {
	return (
		a.bubblesEnabled === b.bubblesEnabled && a.followCamera === b.followCamera
	);
}

function notify(): void {
	for (const listener of [...listeners]) {
		listener();
	}
}

function commit(next: MapSpeechSettings, persist = true): MapSpeechSettings {
	const normalized = Object.freeze(normalizeMapSpeechSettings(next));
	if (currentSettings && sameSettings(currentSettings, normalized)) {
		return currentSettings;
	}
	currentSettings = normalized;
	if (persist) {
		writeMapSpeechSettings(normalized);
	}
	notify();
	return normalized;
}

export function getMapSpeechSettings(): MapSpeechSettings {
	return ensureLoaded();
}

export function reloadMapSpeechSettings(): MapSpeechSettings {
	return commit(readMapSpeechSettings(), false);
}

export function setMapSpeechSettings(
	patch: Partial<MapSpeechSettings>,
): MapSpeechSettings {
	const current = ensureLoaded();
	return commit({ ...current, ...patch });
}

export function resetMapSpeechSettings(): MapSpeechSettings {
	return commit({ ...DEFAULT_MAP_SPEECH_SETTINGS });
}

export function subscribeMapSpeechSettings(listener: () => void): () => void {
	listeners.add(listener);
	if (!detachStorageListener && typeof window !== "undefined") {
		const onStorage = (event: StorageEvent) => {
			if (event.key === MAP_SPEECH_SETTINGS_STORAGE_KEY || event.key === null) {
				reloadMapSpeechSettings();
			}
		};
		window.addEventListener("storage", onStorage);
		detachStorageListener = () => {
			window.removeEventListener("storage", onStorage);
			detachStorageListener = null;
		};
	}
	return () => {
		listeners.delete(listener);
		if (listeners.size === 0) {
			detachStorageListener?.();
		}
	};
}

export function useMapSpeechSettings(): MapSpeechSettings {
	return useSyncExternalStore(subscribeMapSpeechSettings, getMapSpeechSettings);
}
