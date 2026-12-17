import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { defaultMapConfig, type SceneActor, TokenData } from "@cogm/shared";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { TypedEmitter } from "../src/features/map/engine/emitter";
import { resolveEngineShortcut } from "../src/features/map/engine/keyboard";
import {
	DEFAULT_MAP_KEYBINDINGS,
	getMapKeybindings,
	isActiveVoicePttEvent,
	MAP_KEYBINDINGS_STORAGE_KEY,
	normalizeMapKeybindings,
	reloadMapKeybindings,
	resetAllMapKeybindings,
	resetMapKeybinding,
	setMapKeybinding,
	subscribeMapKeybindings,
	validateKeybindingEvent,
	validateKeybindingToken,
} from "../src/features/map/engine/keybindings";
import type { MapEngineEvents } from "../src/features/map/engine/map-engine";
import type { MapPointerEvent, MapToolMode } from "../src/features/map/engine/tools";
import { RulerPanel } from "../src/features/map/hud/ruler-panel";
import type { MapSession } from "../src/features/map/map-session";
import { getTokenDragRuler } from "../src/features/map/measure/drag-ruler";
import { RulerController } from "../src/features/map/measure/ruler-controller";
import { RulerTool } from "../src/features/map/measure/ruler-tool";
import { createScenePermissions } from "../src/features/map/store/scene-doc-store";
import {
	SelectTool,
	type SelectToolEngine,
	SelectToolSettings,
	type SelectToolStore,
} from "../src/features/map/tokens/select-tool";
import { TargetTool, type TargetToolEngine, type TargetToolStore } from "../src/features/map/tokens/target-tool";
import { DragPreviewScheduler } from "../src/features/map/tokens/token-drag";
import type { TokenDoc } from "../src/features/map/tokens/token-geometry";
import { TokenInteraction } from "../src/features/map/tokens/token-interaction";
import { MapToolbar } from "../src/features/map/toolbar/map-toolbar";
import {
	VOICE_AUDIO_SETTINGS_KEY,
	writeVoiceAudioSettings,
	DEFAULT_VOICE_AUDIO_SETTINGS,
} from "../src/features/voice/voice-audio-settings";

const GM: SceneActor = { isGm: true, userId: "gm", seatRole: null, characterId: null };
const POLICY = { allowPlayerDrawings: true };

function keyEvent(key: string, extra: Partial<KeyboardEvent> = {}): KeyboardEvent {
	return {
		key,
		code: "",
		ctrlKey: false,
		metaKey: false,
		altKey: false,
		shiftKey: false,
		repeat: false,
		defaultPrevented: false,
		isComposing: false,
		keyCode: 0,
		...extra,
	} as KeyboardEvent;
}

function pointerEvent(x: number, y: number, extra: Partial<MapPointerEvent> = {}): MapPointerEvent {
	return {
		world: { x, y },
		screen: { x, y },
		button: 0,
		buttons: 1,
		pointerId: 1,
		pointerType: "mouse",
		isPrimary: true,
		shiftKey: false,
		ctrlKey: false,
		altKey: false,
		metaKey: false,
		original: undefined as never,
		...extra,
	};
}

function tokenDoc(id: string, x: number, y: number): TokenDoc {
	return {
		...TokenData.parse({ x, y, name: id }),
		id,
		sort: 0,
		hidden: false,
		createdBy: null,
	};
}

beforeEach(() => {
	localStorage.removeItem(MAP_KEYBINDINGS_STORAGE_KEY);
	localStorage.removeItem(VOICE_AUDIO_SETTINGS_KEY);
	resetAllMapKeybindings();
});

afterEach(() => {
	cleanup();
	localStorage.removeItem(MAP_KEYBINDINGS_STORAGE_KEY);
	localStorage.removeItem(VOICE_AUDIO_SETTINGS_KEY);
	resetAllMapKeybindings();
});

describe("map keybindings persistence and conflict validation", () => {
	test("persists custom keybindings and safely recovers from corrupt or colliding stored data", () => {
		const res = setMapKeybinding("toggleRuler", "q");
		expect(res.ok).toBe(true);
		expect(localStorage.getItem(MAP_KEYBINDINGS_STORAGE_KEY)).toContain('"toggleRuler":"q"');
		expect(reloadMapKeybindings().toggleRuler).toBe("q");

		// Corrupt JSON falls back cleanly to defaults
		localStorage.setItem(MAP_KEYBINDINGS_STORAGE_KEY, "{broken json");
		expect(reloadMapKeybindings()).toEqual(DEFAULT_MAP_KEYBINDINGS);

		// Invalid, protected and duplicate stored keys are normalized to valid distinct keys
		const normalized = normalizeMapKeybindings({
			version: 1,
			bindings: {
				toggleRuler: "Escape",
				addWaypoint: "q",
				undoWaypoint: "q",
				toggleTarget: "F5",
				zoomIn: "h",
				zoomOut: "m",
			},
		});
		expect(normalized.toggleRuler).toBe("r");
		expect(normalized.addWaypoint).toBe("q");
		expect(normalized.undoWaypoint).toBe("Backspace");
		expect(normalized.toggleTarget).toBe("t");
		expect(normalized.zoomIn).toBe("PageUp");
		expect(normalized.zoomOut).toBe("m");
		expect(new Set(Object.values(normalized)).size).toBe(6);
	});

	test("blocks protected keys, browser reserved keys, modifiers, IME, history H, voice PTT and duplicates", () => {
		const current = getMapKeybindings();

		// Protected keys
		expect(validateKeybindingToken("toggleRuler", "Escape", current)).toEqual({
			ok: false,
			conflict: { kind: "protected", reason: "escape" },
		});
		expect(validateKeybindingToken("toggleRuler", "Enter", current)).toEqual({
			ok: false,
			conflict: { kind: "protected", reason: "enter" },
		});
		expect(validateKeybindingToken("toggleRuler", "Delete", current)).toEqual({
			ok: false,
			conflict: { kind: "protected", reason: "delete" },
		});
		expect(validateKeybindingToken("toggleRuler", "ArrowUp", current)).toEqual({
			ok: false,
			conflict: { kind: "protected", reason: "arrows" },
		});
		expect(validateKeybindingToken("toggleRuler", " ", current)).toEqual({
			ok: false,
			conflict: { kind: "protected", reason: "space" },
		});
		// Backspace is allowed for undoWaypoint, rejected for other actions to prevent delete mis-trigger
		expect(validateKeybindingToken("toggleRuler", "Backspace", current)).toEqual({
			ok: false,
			conflict: { kind: "protected", reason: "backspace" },
		});
		expect(validateKeybindingToken("undoWaypoint", "Backspace", current)).toEqual({
			ok: true,
			token: "Backspace",
		});

		// Browser reserved & global history key
		expect(validateKeybindingToken("toggleRuler", "F5", current)).toEqual({
			ok: false,
			conflict: { kind: "browserReserved" },
		});
		expect(validateKeybindingToken("toggleRuler", "Tab", current)).toEqual({
			ok: false,
			conflict: { kind: "browserReserved" },
		});
		expect(validateKeybindingToken("toggleRuler", "h", current)).toEqual({
			ok: false,
			conflict: { kind: "appReserved", reason: "history" },
		});

		// Modifiers & IME
		expect(
			validateKeybindingEvent("toggleRuler", keyEvent("z", { ctrlKey: true }), current),
		).toEqual({
			ok: false,
			conflict: { kind: "modifierNotAllowed" },
		});
		expect(
			validateKeybindingEvent("toggleRuler", keyEvent("y", { metaKey: true }), current),
		).toEqual({
			ok: false,
			conflict: { kind: "modifierNotAllowed" },
		});
		expect(
			validateKeybindingEvent("toggleRuler", keyEvent("q", { isComposing: true }), current),
		).toEqual({
			ok: false,
			conflict: { kind: "composing" },
		});

		// Duplicate with another map shortcut
		expect(validateKeybindingToken("toggleRuler", "f", current)).toEqual({
			ok: false,
			conflict: { kind: "duplicate", conflictAction: "addWaypoint" },
		});

		// Voice push-to-talk conflict when PTT is enabled
		expect(
			validateKeybindingToken("toggleRuler", "v", current, {
				voiceSettings: { pushToTalk: true, pushToTalkKey: "KeyV" },
			}),
		).toEqual({
			ok: false,
			conflict: { kind: "voicePtt", keyLabel: "V" },
		});
		expect(
			validateKeybindingToken("toggleRuler", "v", current, {
				voiceSettings: { pushToTalk: false, pushToTalkKey: "KeyV" },
			}),
		).toEqual({ ok: true, token: "v" });

		// Active non-Space PTT key yields to voice
		writeVoiceAudioSettings({
			...DEFAULT_VOICE_AUDIO_SETTINGS,
			pushToTalk: true,
			pushToTalkKey: "KeyV",
		});
		expect(isActiveVoicePttEvent(keyEvent("v"))).toBe(true);
		expect(isActiveVoicePttEvent(keyEvent("r"))).toBe(false);
	});
});

describe("custom keybindings runtime behavior across engine and tools", () => {
	test("rebinding R and PageUp/PageDown disables old keys, activates new keys, and reset restores defaults", () => {
		const state = {
			isCanvasFocused: true,
			mode: "select" as const,
			hasSelect: true,
			hasRuler: true,
			isDragging: false,
			hasChord: false,
		};
		expect(resolveEngineShortcut(keyEvent("r"), state)).toEqual({ kind: "toggle-ruler" });
		expect(resolveEngineShortcut(keyEvent("PageUp"), state)?.kind).toBe("zoom");

		expect(setMapKeybinding("toggleRuler", "q").ok).toBe(true);
		expect(setMapKeybinding("zoomIn", "]").ok).toBe(true);
		expect(setMapKeybinding("zoomOut", "[").ok).toBe(true);

		// Old keys no longer trigger
		expect(resolveEngineShortcut(keyEvent("r"), state)).toBeNull();
		expect(resolveEngineShortcut(keyEvent("PageUp"), state)).toBeNull();
		expect(resolveEngineShortcut(keyEvent("PageDown"), state)).toBeNull();
		// New keys trigger
		expect(resolveEngineShortcut(keyEvent("q"), state)).toEqual({ kind: "toggle-ruler" });
		expect(resolveEngineShortcut(keyEvent("]"), state)).toEqual({ kind: "zoom", factor: 1.25 });
		expect(resolveEngineShortcut(keyEvent("["), state)).toEqual({ kind: "zoom", factor: 0.8 });
		// Fixed Escape still exits non-select modes
		expect(resolveEngineShortcut(keyEvent("Escape"), { ...state, mode: "ruler" })).toEqual({
			kind: "exit-to-select",
		});

		// Reset restores defaults
		expect(resetMapKeybinding("toggleRuler").ok).toBe(true);
		expect(resolveEngineShortcut(keyEvent("q"), state)).toBeNull();
		expect(resolveEngineShortcut(keyEvent("r"), state)).toEqual({ kind: "toggle-ruler" });
	});

	test("rebinding addWaypoint, undoWaypoint and toggleTarget updates SelectTool, TargetTool and RulerTool cleanly", () => {
		expect(setMapKeybinding("addWaypoint", "e").ok).toBe(true);
		expect(setMapKeybinding("undoWaypoint", "q").ok).toBe(true);
		expect(setMapKeybinding("toggleTarget", "g").ok).toBe(true);

		// 1. SelectTool: drag waypoints + target toggle
		const config = defaultMapConfig({
			grid: {
				type: "square",
				size: 100,
				distance: 5,
				units: "ft",
				color: "#000000",
				alpha: 0.4,
				offsetX: 0,
				offsetY: 0,
			},
			canvas: { width: 1000, height: 800 },
			padding: 0,
		});
		const tokens = [tokenDoc("t1", 100, 100)];
		let selection: readonly string[] = ["t1"];
		let targets: readonly string[] = [];
		let hover: string | null = "t1";
		const selectEngine = {
			config,
			canSeeWorld: () => true,
			isTokenConcealed: () => false,
			getHiddenLayers: () => [],
			canvasBounds: { x: 0, y: 0, width: 1000, height: 800 },
			getSelection: () => selection,
			setSelection: (ids: readonly string[]) => {
				selection = ids;
			},
			getTargets: () => targets,
			setTargets: (ids: readonly string[]) => {
				targets = ids;
			},
			toggleTarget: (id: string, exclusive = false) => {
				targets = exclusive ? (targets.includes(id) && targets.length === 1 ? [] : [id]) : [...targets, id];
			},
			getHover: () => hover,
			setHover: (id: string | null) => {
				hover = id;
			},
			reportCommandError: () => undefined,
			events: { emit: () => undefined },
		} as unknown as SelectToolEngine;
		const selectStore = {
			getDocs: (col: string) => (col === "tokens" ? tokens : []),
			permissions: createScenePermissions(GM, POLICY),
			update: async () => undefined,
			remove: async () => undefined,
			temp: null,
		} as unknown as SelectToolStore;
		const selectTool = new SelectTool({
			engine: selectEngine,
			store: selectStore,
			interaction: new TokenInteraction({ setTimeout: () => 0, clearTimeout: () => undefined }),
			settings: new SelectToolSettings(),
			overlay: { show() {} },
			createScheduler: () =>
				new DragPreviewScheduler(
					{ send() {} },
					{ now: () => 0, setTimeout: () => 0, clearTimeout: () => undefined },
					1_000_000,
				),
		});

		// Old target key T does nothing; new key G toggles target
		expect(selectTool.onKeyDown(keyEvent("t"))).toBe(false);
		expect(targets).toEqual([]);
		expect(selectTool.onKeyDown(keyEvent("g"))).toBe(true);
		expect(targets).toEqual(["t1"]);

		// Dragging token: old F/Backspace do not add/undo waypoints; new E/Q do
		selectTool.onPointerDown(pointerEvent(150, 150));
		selectTool.onPointerMove(pointerEvent(150, 350));
		expect(selectTool.onKeyDown(keyEvent("f"))).toBe(false);
		expect(selectTool.onKeyDown(keyEvent("e"))).toBe(true);
		selectTool.onPointerMove(pointerEvent(350, 350));
		expect(getTokenDragRuler(selectEngine)?.path).toHaveLength(3);
		// Backspace during drag does not undo (it was rebound to Q) and does not delete
		expect(selectTool.onKeyDown(keyEvent("Backspace"))).toBe(true);
		expect(getTokenDragRuler(selectEngine)?.path).toHaveLength(3);
		// New undo key Q removes the waypoint
		expect(selectTool.onKeyDown(keyEvent("q"))).toBe(true);
		expect(getTokenDragRuler(selectEngine)?.path).toHaveLength(2);
		// Fixed Esc cancels drag
		expect(selectTool.onKeyDown(keyEvent("Escape"))).toBe(true);
		expect(getTokenDragRuler(selectEngine)).toBeNull();
		selectTool.destroy();

		// 2. TargetTool respects rebound toggleTarget
		targets = [];
		const targetTool = new TargetTool({
			engine: selectEngine as unknown as TargetToolEngine,
			store: selectStore as unknown as TargetToolStore,
			settings: new SelectToolSettings(),
			overlay: { show() {} },
		});
		expect(targetTool.onKeyDown(keyEvent("t"))).toBe(false);
		expect(targetTool.onKeyDown(keyEvent("g"))).toBe(true);
		expect(targets).toEqual(["t1"]);
		targetTool.destroy();

		// 3. RulerTool respects rebound addWaypoint/undoWaypoint
		const ruler = new RulerController({ broadcaster: null, canBroadcast: () => false });
		const rulerTool = new RulerTool({ engine: { config }, controller: ruler });
		ruler.begin({ x: 50, y: 50 });
		ruler.moveEnd({ x: 250, y: 50 });
		expect(rulerTool.onKeyDown(keyEvent("f"))).toBe(false);
		expect(ruler.getSnapshot().state.waypoints).toHaveLength(1);
		expect(rulerTool.onKeyDown(keyEvent("e"))).toBe(true);
		expect(ruler.getSnapshot().state.waypoints).toHaveLength(2);
		expect(rulerTool.onKeyDown(keyEvent("Backspace"))).toBe(false);
		expect(ruler.getSnapshot().state.waypoints).toHaveLength(2);
		expect(rulerTool.onKeyDown(keyEvent("q"))).toBe(true);
		expect(ruler.getSnapshot().state.waypoints).toHaveLength(1);
		rulerTool.destroy();
		ruler.dispose();
	});

	test("subscription cleans up window storage listener when all subscribers leave", () => {
		const calls: number[] = [];
		const off = subscribeMapKeybindings(() => calls.push(1));
		localStorage.setItem(
			MAP_KEYBINDINGS_STORAGE_KEY,
			JSON.stringify({ version: 1, bindings: { ...DEFAULT_MAP_KEYBINDINGS, toggleRuler: "k" } }),
		);
		window.dispatchEvent(
			new StorageEvent("storage", { key: MAP_KEYBINDINGS_STORAGE_KEY }),
		);
		expect(getMapKeybindings().toggleRuler).toBe("k");
		expect(calls).toHaveLength(1);
		off();
		// After unsubscribe, storage events no longer call removed listener
		window.dispatchEvent(
			new StorageEvent("storage", { key: MAP_KEYBINDINGS_STORAGE_KEY }),
		);
		expect(calls).toHaveLength(1);
	});
});

describe("ViewPanel keybindings UI and dynamic hint sync", () => {
	function makeSession() {
		const events = new TypedEmitter<MapEngineEvents>();
		const config = defaultMapConfig();
		const ruler = new RulerController({ broadcaster: null, canBroadcast: () => false });
		const emptyIds: readonly string[] = [];
		const templateSnapshot = { shape: "circle" as const };
		const viewInfo = { screen: { width: 1024, height: 768 } };
		const engine = {
			events,
			toolMode: "select" as MapToolMode,
			setToolMode: () => undefined,
			getSelection: () => emptyIds,
			setSelection: () => undefined,
			getTargets: () => emptyIds,
			setTargets: () => undefined,
			getHiddenLayers: () => emptyIds,
			setLayerVisible: () => undefined,
			getVisionPerspective: () => null,
			setVisionPerspective: () => undefined,
			fitScene: () => undefined,
			viewInfo: () => viewInfo,
			config,
			canvas: document.createElement("canvas"),
		};
		const store = {
			kind: "session" as const,
			permissions: createScenePermissions(GM, POLICY),
			temp: {},
			subscribe: () => () => undefined,
			getMapConfig: () => config,
			getSceneId: () => "map-1",
			getDocs: () => [],
		};
		const session = {
			engine,
			store,
			selectSettings: new SelectToolSettings(),
			measure: {
				ruler,
				getPolicy: () => null,
				templates: {
					subscribe: () => () => undefined,
					getSnapshot: () => templateSnapshot,
				},
			},
			sceneTools: {},
			host: { kind: "session" as const, getRuleId: () => null },
		} as unknown as MapSession;
		return { session, ruler };
	}

	test("ViewPanel exposes keybindings, records keys, rejects conflicts, preserves Esc cancel, and syncs hints across toolbar and RulerPanel", () => {
		const { session, ruler } = makeSession();
		const toolbar = render(<MapToolbar session={session} variant="rail" />);
		const rulerView = render(<RulerPanel session={session} />);

		// Open 更多工具 -> 显示与画质
		fireEvent.click(toolbar.getByRole("button", { name: "更多工具" }));
		fireEvent.click(toolbar.getByRole("button", { name: "显示与画质" }));

		// Discoverable drag-path & fixed protected keys explanations are visible
		expect(toolbar.container.textContent).toContain("地图快捷键");
		expect(toolbar.container.textContent).toContain("墙体阻挡");
		expect(toolbar.container.textContent).toContain("Ctrl/Cmd+Z/Y");
		expect(toolbar.container.textContent).toContain("Esc");

		// Record toggleRuler -> Escape cancels recording WITHOUT closing ViewPanel
		const rulerBtn = toolbar.getByRole("button", { name: /设置「切换标尺」快捷键/ });
		fireEvent.click(rulerBtn);
		expect(rulerBtn.getAttribute("aria-pressed")).toBe("true");
		fireEvent.keyDown(rulerBtn, { key: "Escape" });
		expect(rulerBtn.getAttribute("aria-pressed")).toBe("false");
		expect(toolbar.container.textContent).toContain("地图快捷键");

		// Record conflicting key (F5 browser reserved, then F duplicate) -> shows alert
		fireEvent.click(rulerBtn);
		fireEvent.keyDown(rulerBtn, { key: "F5" });
		expect(toolbar.getByRole("alert").textContent).toContain("保留键");
		fireEvent.keyDown(rulerBtn, { key: "f" });
		expect(toolbar.getByRole("alert").textContent).toContain("标尺与拖棋加路点");

		// Record valid key Q for toggleRuler and E for addWaypoint -> hints sync dynamically
		fireEvent.keyDown(rulerBtn, { key: "q" });
		expect(getMapKeybindings().toggleRuler).toBe("q");

		const addBtn = toolbar.getByRole("button", { name: /设置「标尺与拖棋加路点」快捷键/ });
		fireEvent.click(addBtn);
		fireEvent.keyDown(addBtn, { key: "e" });
		expect(getMapKeybindings().addWaypoint).toBe("e");

		// Both drag-path guide, toolbar button tooltip, and RulerPanel shortcuts updated dynamically
		expect(toolbar.container.textContent).toContain("拖动棋子时按 E 加路点");
		const rulerDockButton = toolbar.getByRole("button", { name: "标尺" });
		expect(rulerDockButton.getAttribute("aria-description")).toContain("测量距离（Q）");
		expect(rulerDockButton.getAttribute("aria-description")).toContain("E 加路点");
		expect(rulerView.container.textContent).toContain("E / 空格 / Enter 加路点");
		expect(rulerView.container.textContent).toContain("Q 切换标尺");

		// Reset all restores defaults across panel and RulerPanel
		fireEvent.click(toolbar.getByRole("button", { name: "恢复默认" }));
		expect(getMapKeybindings()).toEqual(DEFAULT_MAP_KEYBINDINGS);
		expect(rulerView.container.textContent).toContain("F / 空格 / Enter 加路点");
		expect(rulerView.container.textContent).toContain("R 切换标尺");

		ruler.dispose();
	});
});
