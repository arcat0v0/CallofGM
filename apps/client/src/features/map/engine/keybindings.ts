import { useSyncExternalStore } from "react";
import {
	readVoiceAudioSettings,
	type VoiceAudioSettings,
} from "@/features/voice/voice-audio-settings";

export const MAP_KEYBINDING_ACTIONS = [
	"toggleRuler",
	"addWaypoint",
	"undoWaypoint",
	"toggleTarget",
	"zoomIn",
	"zoomOut",
] as const;

export type MapKeybindingAction = (typeof MAP_KEYBINDING_ACTIONS)[number];
export type MapKeybindings = Record<MapKeybindingAction, string>;

export const DEFAULT_MAP_KEYBINDINGS: Readonly<MapKeybindings> = Object.freeze({
	toggleRuler: "r",
	addWaypoint: "f",
	undoWaypoint: "Backspace",
	toggleTarget: "t",
	zoomIn: "PageUp",
	zoomOut: "PageDown",
});

export const MAP_KEYBINDINGS_STORAGE_KEY = "cogm:map-keybindings:v1";
export const MAP_KEYBINDINGS_VERSION = 1;

const LETTER_KEYS = [
	"q", "w", "e", "r", "t", "y", "u", "i", "o", "p",
	"a", "s", "d", "f", "g", "j", "k", "l",
	"z", "x", "c", "v", "b", "n", "m",
] as const;

const DIGIT_KEYS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"] as const;

const SYMBOL_KEYS = ["-", "=", "[", "]", ";", "'", ",", ".", "/", "`", "\\"] as const;

const NAV_KEYS = ["PageUp", "PageDown", "Home", "End", "Insert"] as const;

const ALLOWED_NON_LETTER_TOKENS = new Set<string>([
	...DIGIT_KEYS,
	...SYMBOL_KEYS,
	...NAV_KEYS,
	"Backspace",
]);

const CODE_TO_SYMBOL: Record<string, string> = {
	Minus: "-",
	Equal: "=",
	BracketLeft: "[",
	BracketRight: "]",
	Semicolon: ";",
	Quote: "'",
	Comma: ",",
	Period: ".",
	Slash: "/",
	Backquote: "`",
	Backslash: "\\",
};

const MODIFIER_ONLY_KEYS = new Set([
	"Shift",
	"Control",
	"Alt",
	"Meta",
	"AltGraph",
]);

const BROWSER_RESERVED_KEYS = new Set([
	"Tab",
	"CapsLock",
	"NumLock",
	"ScrollLock",
	"PrintScreen",
	"ContextMenu",
	"Pause",
	"Help",
	"WakeUp",
	"F1",
	"F2",
	"F3",
	"F4",
	"F5",
	"F6",
	"F7",
	"F8",
	"F9",
	"F10",
	"F11",
	"F12",
]);

const ARROW_KEYS = new Set([
	"ArrowUp",
	"ArrowDown",
	"ArrowLeft",
	"ArrowRight",
]);

function isComposing(event: Pick<KeyboardEvent, "isComposing" | "keyCode" | "key">): boolean {
	return (
		Boolean(event.isComposing) ||
		event.keyCode === 229 ||
		event.key === "Process"
	);
}

/** 将原始键名归一化为受支持的单键 token；不合法或不受支持返回 null */
export function normalizeKeyToken(raw: string): string | null {
	if (typeof raw !== "string" || raw.length === 0 || raw.length > 32) {
		return null;
	}
	if (/^[a-zA-Z]$/.test(raw)) {
		return raw.toLowerCase();
	}
	if (ALLOWED_NON_LETTER_TOKENS.has(raw)) {
		return raw;
	}
	return null;
}

/** 从 KeyboardEvent 提取归一化单键 token（兼容 Shift 改变符号键及测试中无 code 的合成事件） */
export function eventKeyToken(
	event: Pick<KeyboardEvent, "key" | "code" | "isComposing" | "keyCode">,
): string | null {
	if (isComposing(event) || !event.key) {
		return null;
	}
	const direct = normalizeKeyToken(event.key);
	if (direct) {
		return direct;
	}
	const code = event.code;
	if (!code) {
		return null;
	}
	const keyMatch = /^Key([A-Z])$/.exec(code);
	if (keyMatch?.[1]) {
		return keyMatch[1].toLowerCase();
	}
	const digitMatch = /^Digit([0-9])$/.exec(code);
	if (digitMatch?.[1]) {
		return digitMatch[1];
	}
	return CODE_TO_SYMBOL[code] ?? null;
}

/** 将语音按键说话保存的 code（如 Space / KeyV / KeyB）转换为单键 token */
export function pttCodeToKeyToken(code: string): string | null {
	if (code === "Space" || code === " ") {
		return " ";
	}
	const keyMatch = /^Key([A-Z])$/.exec(code);
	if (keyMatch?.[1]) {
		return keyMatch[1].toLowerCase();
	}
	const digitMatch = /^Digit([0-9])$/.exec(code);
	if (digitMatch?.[1]) {
		return digitMatch[1];
	}
	return normalizeKeyToken(code);
}

/** 面向界面展示的键名 */
export function formatKeyLabel(token: string): string {
	if (/^[a-z]$/.test(token)) {
		return token.toUpperCase();
	}
	return token;
}

/** 供触屏 / 下拉选择器使用的候选键列表 */
export function selectableKeysForAction(
	action: MapKeybindingAction,
): readonly string[] {
	return action === "undoWaypoint"
		? ["Backspace", ...NAV_KEYS, ...LETTER_KEYS, ...DIGIT_KEYS, ...SYMBOL_KEYS]
		: [...NAV_KEYS, ...LETTER_KEYS, ...DIGIT_KEYS, ...SYMBOL_KEYS];
}

export type KeybindingConflict =
	| { kind: "composing" }
	| { kind: "modifierOnly" }
	| { kind: "modifierNotAllowed" }
	| { kind: "unsupported" }
	| {
			kind: "protected";
			reason: "escape" | "enter" | "delete" | "arrows" | "space" | "backspace";
	  }
	| { kind: "browserReserved" }
	| { kind: "appReserved"; reason: "history" }
	| { kind: "voicePtt"; keyLabel: string }
	| { kind: "duplicate"; conflictAction: MapKeybindingAction };

export type KeybindingValidationResult =
	| { ok: true; token: string }
	| { ok: false; conflict: KeybindingConflict };

export interface ValidateKeybindingOptions {
	voiceSettings?: Pick<VoiceAudioSettings, "pushToTalk" | "pushToTalkKey">;
}

export function validateKeybindingToken(
	action: MapKeybindingAction,
	rawKey: string,
	current: Readonly<MapKeybindings>,
	options: ValidateKeybindingOptions = {},
): KeybindingValidationResult {
	if (rawKey === "Escape") {
		return { ok: false, conflict: { kind: "protected", reason: "escape" } };
	}
	if (rawKey === "Enter") {
		return { ok: false, conflict: { kind: "protected", reason: "enter" } };
	}
	if (rawKey === "Delete") {
		return { ok: false, conflict: { kind: "protected", reason: "delete" } };
	}
	if (ARROW_KEYS.has(rawKey)) {
		return { ok: false, conflict: { kind: "protected", reason: "arrows" } };
	}
	if (rawKey === " " || rawKey === "Space") {
		return { ok: false, conflict: { kind: "protected", reason: "space" } };
	}
	if (MODIFIER_ONLY_KEYS.has(rawKey)) {
		return { ok: false, conflict: { kind: "modifierOnly" } };
	}
	if (BROWSER_RESERVED_KEYS.has(rawKey)) {
		return { ok: false, conflict: { kind: "browserReserved" } };
	}
	if (rawKey === "Backspace" && action !== "undoWaypoint") {
		return { ok: false, conflict: { kind: "protected", reason: "backspace" } };
	}
	const token = normalizeKeyToken(rawKey);
	if (!token) {
		return { ok: false, conflict: { kind: "unsupported" } };
	}
	if (token === "h") {
		return { ok: false, conflict: { kind: "appReserved", reason: "history" } };
	}
	const voice = options.voiceSettings ?? readVoiceAudioSettings();
	if (voice.pushToTalk) {
		const pttToken = pttCodeToKeyToken(voice.pushToTalkKey);
		if (pttToken !== null && pttToken === token) {
			return {
				ok: false,
				conflict: { kind: "voicePtt", keyLabel: formatKeyLabel(token) },
			};
		}
	}
	for (const other of MAP_KEYBINDING_ACTIONS) {
		if (other !== action && current[other] === token) {
			return {
				ok: false,
				conflict: { kind: "duplicate", conflictAction: other },
			};
		}
	}
	return { ok: true, token };
}

export function validateKeybindingEvent(
	action: MapKeybindingAction,
	event: Pick<
		KeyboardEvent,
		"key" | "code" | "ctrlKey" | "metaKey" | "altKey" | "isComposing" | "keyCode"
	>,
	current: Readonly<MapKeybindings>,
	options: ValidateKeybindingOptions = {},
): KeybindingValidationResult {
	if (
		isComposing(event) ||
		event.key === "Dead" ||
		event.key === "Unidentified"
	) {
		return { ok: false, conflict: { kind: "composing" } };
	}
	if (MODIFIER_ONLY_KEYS.has(event.key)) {
		return { ok: false, conflict: { kind: "modifierOnly" } };
	}
	if (event.ctrlKey || event.metaKey || event.altKey) {
		return { ok: false, conflict: { kind: "modifierNotAllowed" } };
	}
	// 先按原始 key 检查保护键与浏览器保留键，再回退到物理键位归一化
	if (
		event.key === "Escape" ||
		event.key === "Enter" ||
		event.key === "Delete" ||
		event.key === " " ||
		ARROW_KEYS.has(event.key) ||
		BROWSER_RESERVED_KEYS.has(event.key) ||
		event.key === "Backspace"
	) {
		return validateKeybindingToken(action, event.key, current, options);
	}
	const token = eventKeyToken(event);
	if (!token) {
		return { ok: false, conflict: { kind: "unsupported" } };
	}
	return validateKeybindingToken(action, token, current, options);
}

export interface MatchKeybindingOptions {
	allowShift?: boolean;
	allowChordMod?: boolean;
	allowRepeat?: boolean;
}

/** 判定键盘事件是否命中某条已绑定的单键快捷键 */
export function matchesKeybinding(
	event: KeyboardEvent,
	binding: string,
	options: MatchKeybindingOptions = {},
): boolean {
	if (isComposing(event) || event.altKey) {
		return false;
	}
	if (!options.allowChordMod && (event.ctrlKey || event.metaKey)) {
		return false;
	}
	if (!options.allowShift && event.shiftKey) {
		return false;
	}
	if (!options.allowRepeat && event.repeat) {
		return false;
	}
	return eventKeyToken(event) === binding;
}

/** 当前事件是否命中已开启的非空格语音按键说话键（确保语音优先不与地图单键争抢） */
export function isActiveVoicePttEvent(
	event: Pick<
		KeyboardEvent,
		"key" | "code" | "ctrlKey" | "metaKey" | "altKey" | "isComposing" | "keyCode"
	>,
	voiceSettings?: Pick<VoiceAudioSettings, "pushToTalk" | "pushToTalkKey">,
): boolean {
	if (event.ctrlKey || event.metaKey || event.altKey || isComposing(event)) {
		return false;
	}
	const voice = voiceSettings ?? readVoiceAudioSettings();
	if (!voice.pushToTalk) {
		return false;
	}
	const pttToken = pttCodeToKeyToken(voice.pushToTalkKey);
	if (!pttToken || pttToken === " ") {
		return false;
	}
	return eventKeyToken(event) === pttToken;
}

/** 兼容旧数据与损坏数据：过滤非法/保护/重复键，保证六项动作始终拥有互不冲突的有效键位 */
export function normalizeMapKeybindings(raw: unknown): MapKeybindings {
	const result: MapKeybindings = { ...DEFAULT_MAP_KEYBINDINGS };
	if (typeof raw !== "object" || raw === null) {
		return result;
	}
	const record =
		"bindings" in raw &&
		typeof (raw as { bindings?: unknown }).bindings === "object" &&
		(raw as { bindings?: unknown }).bindings !== null
			? ((raw as { bindings: Record<string, unknown> }).bindings)
			: (raw as Record<string, unknown>);

	const claimed = new Set<string>();
	const parsed = new Map<MapKeybindingAction, string>();
	for (const action of MAP_KEYBINDING_ACTIONS) {
		const candidate = record[action];
		if (typeof candidate !== "string") {
			continue;
		}
		const check = validateKeybindingToken(
			action,
			candidate,
			// 仅做合法性与保护键校验，去重由下方统一处理
			{
				toggleRuler: "",
				addWaypoint: "",
				undoWaypoint: "",
				toggleTarget: "",
				zoomIn: "",
				zoomOut: "",
			},
			{ voiceSettings: { pushToTalk: false, pushToTalkKey: "Space" } },
		);
		if (check.ok && !claimed.has(check.token)) {
			claimed.add(check.token);
			parsed.set(action, check.token);
		}
	}

	for (const action of MAP_KEYBINDING_ACTIONS) {
		const chosen = parsed.get(action);
		if (chosen) {
			result[action] = chosen;
			continue;
		}
		const fallback = DEFAULT_MAP_KEYBINDINGS[action];
		if (!claimed.has(fallback)) {
			claimed.add(fallback);
			result[action] = fallback;
			continue;
		}
		// 若其他动作占用了当前动作的默认键，优先保留已自定义项并为缺失项分配首个空闲候选键
		const free = selectableKeysForAction(action).find((key) => !claimed.has(key));
		result[action] = free ?? fallback;
		claimed.add(result[action]);
	}
	return result;
}

export function isDefaultMapKeybindings(
	bindings: Readonly<MapKeybindings>,
): boolean {
	return MAP_KEYBINDING_ACTIONS.every(
		(action) => bindings[action] === DEFAULT_MAP_KEYBINDINGS[action],
	);
}

function sameBindings(
	a: Readonly<MapKeybindings>,
	b: Readonly<MapKeybindings>,
): boolean {
	return MAP_KEYBINDING_ACTIONS.every((action) => a[action] === b[action]);
}

export function readMapKeybindings(
	storage: Pick<Storage, "getItem"> | undefined = typeof localStorage !== "undefined"
		? localStorage
		: undefined,
): MapKeybindings {
	if (!storage) {
		return { ...DEFAULT_MAP_KEYBINDINGS };
	}
	try {
		const raw = storage.getItem(MAP_KEYBINDINGS_STORAGE_KEY);
		return raw
			? normalizeMapKeybindings(JSON.parse(raw))
			: { ...DEFAULT_MAP_KEYBINDINGS };
	} catch {
		return { ...DEFAULT_MAP_KEYBINDINGS };
	}
}

export function writeMapKeybindings(
	bindings: Readonly<MapKeybindings>,
	storage: Pick<Storage, "setItem"> | undefined = typeof localStorage !== "undefined"
		? localStorage
		: undefined,
): void {
	if (!storage) {
		return;
	}
	try {
		storage.setItem(
			MAP_KEYBINDINGS_STORAGE_KEY,
			JSON.stringify({
				version: MAP_KEYBINDINGS_VERSION,
				bindings: normalizeMapKeybindings(bindings),
			}),
		);
	} catch {
		// 隐私模式或存储配额不足时保留内存态不报错
	}
}

// ---------- 本机共享状态（供引擎、工具与 React 面板实时同步） ----------

let currentBindings: MapKeybindings | null = null;
const listeners = new Set<() => void>();
let detachStorageListener: (() => void) | null = null;

function ensureLoaded(): MapKeybindings {
	if (!currentBindings) {
		currentBindings = Object.freeze(readMapKeybindings());
	}
	return currentBindings;
}

function notifyListeners(): void {
	for (const listener of [...listeners]) {
		listener();
	}
}

function commitBindings(next: MapKeybindings, persist = true): MapKeybindings {
	const normalized = Object.freeze(normalizeMapKeybindings(next));
	if (currentBindings && sameBindings(currentBindings, normalized)) {
		return currentBindings;
	}
	currentBindings = normalized;
	if (persist) {
		writeMapKeybindings(normalized);
	}
	notifyListeners();
	return normalized;
}

export function getMapKeybindings(): MapKeybindings {
	return ensureLoaded();
}

export function reloadMapKeybindings(): MapKeybindings {
	return commitBindings(readMapKeybindings(), false);
}

export function subscribeMapKeybindings(listener: () => void): () => void {
	listeners.add(listener);
	if (!detachStorageListener && typeof window !== "undefined") {
		const onStorage = (event: StorageEvent) => {
			if (event.key === MAP_KEYBINDINGS_STORAGE_KEY || event.key === null) {
				reloadMapKeybindings();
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

export type KeybindingUpdateResult =
	| { ok: true; bindings: MapKeybindings }
	| { ok: false; conflict: KeybindingConflict };

export function setMapKeybinding(
	action: MapKeybindingAction,
	rawKey: string,
	options?: ValidateKeybindingOptions,
): KeybindingUpdateResult {
	const current = ensureLoaded();
	const checked = validateKeybindingToken(action, rawKey, current, options);
	if (!checked.ok) {
		return checked;
	}
	const bindings = commitBindings({ ...current, [action]: checked.token });
	return { ok: true, bindings };
}

export function setMapKeybindingFromEvent(
	action: MapKeybindingAction,
	event: Pick<
		KeyboardEvent,
		"key" | "code" | "ctrlKey" | "metaKey" | "altKey" | "isComposing" | "keyCode"
	>,
	options?: ValidateKeybindingOptions,
): KeybindingUpdateResult {
	const current = ensureLoaded();
	const checked = validateKeybindingEvent(action, event, current, options);
	if (!checked.ok) {
		return checked;
	}
	const bindings = commitBindings({ ...current, [action]: checked.token });
	return { ok: true, bindings };
}

export function resetMapKeybinding(
	action: MapKeybindingAction,
	options?: ValidateKeybindingOptions,
): KeybindingUpdateResult {
	return setMapKeybinding(action, DEFAULT_MAP_KEYBINDINGS[action], options);
}

export function resetAllMapKeybindings(): MapKeybindings {
	return commitBindings({ ...DEFAULT_MAP_KEYBINDINGS });
}

export function useMapKeybindings(): MapKeybindings {
	return useSyncExternalStore(subscribeMapKeybindings, getMapKeybindings);
}
