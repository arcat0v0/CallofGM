import { describe, expect, test } from "bun:test";
import { defaultMapConfig, type MapConfig, type MapPoint } from "@cogm/shared";
import {
	hasModifierKey,
	isCanvasKeyTarget,
	isComposingKey,
	isEditableElement,
	KEYBOARD_ZOOM_FACTOR,
	resolveEngineShortcut,
	type EngineShortcutState,
} from "../src/features/map/engine/keyboard";
import type { MapPointerEvent } from "../src/features/map/engine/tools";
import { RulerBroadcaster } from "../src/features/map/measure/ruler-broadcaster";
import { RulerController } from "../src/features/map/measure/ruler-controller";
import { RulerTool } from "../src/features/map/measure/ruler-tool";

const p = (x: number, y: number): MapPoint => ({ x, y });

function mapConfig(grid: Partial<MapConfig["grid"]> = {}): MapConfig {
	return defaultMapConfig({
		grid: {
			type: "square",
			size: 100,
			distance: 5,
			units: "ft",
			color: "#000000",
			alpha: 0.4,
			offsetX: 0,
			offsetY: 0,
			...grid,
		},
		canvas: { width: 2000, height: 2000 },
		padding: 0,
	});
}

function pointerEvent(
	x: number,
	y: number,
	extra: Partial<MapPointerEvent> = {},
): MapPointerEvent {
	return {
		world: p(x, y),
		screen: p(x, y),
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

function keyEvent(key: string, extra: Partial<KeyboardEvent> = {}): KeyboardEvent {
	return {
		key,
		code: "",
		repeat: false,
		isComposing: false,
		ctrlKey: false,
		metaKey: false,
		altKey: false,
		shiftKey: false,
		defaultPrevented: false,
		...extra,
	} as KeyboardEvent;
}

function createHarness(transient = false) {
	const sent: Array<{ path: readonly MapPoint[]; gmOnly: boolean }> = [];
	const clock = {
		setTimeout: () => 1,
		clearTimeout: () => {},
	};
	const controller = new RulerController({
		broadcaster: new RulerBroadcaster(
			(path, options) => sent.push({ path, gmOnly: options.gmOnly }),
			clock,
		),
		canBroadcast: () => true,
	});
	const tool = new RulerTool({
		engine: { config: mapConfig() },
		controller,
		transient,
	});
	return {
		tool,
		controller,
		sent,
		path: () => controller.getSnapshot().path,
		waypoints: () => controller.getSnapshot().state.waypoints,
	};
}

describe("map keyboard helper", () => {
	const base: EngineShortcutState = {
		isCanvasFocused: true,
		mode: "select",
		hasSelect: true,
		hasRuler: true,
		isDragging: false,
		hasChord: false,
	};

	test("detects IME composition and modifier keys", () => {
		expect(isComposingKey(keyEvent("r", { isComposing: true }))).toBe(true);
		expect(isComposingKey(keyEvent("r", { keyCode: 229 }))).toBe(true);
		expect(isComposingKey(keyEvent("Process"))).toBe(true);
		expect(isComposingKey(keyEvent("r"))).toBe(false);

		expect(hasModifierKey(keyEvent("r", { ctrlKey: true }))).toBe(true);
		expect(hasModifierKey(keyEvent("r", { metaKey: true }))).toBe(true);
		expect(hasModifierKey(keyEvent("r", { altKey: true }))).toBe(true);
		expect(hasModifierKey(keyEvent("r", { shiftKey: true }))).toBe(true);
		expect(hasModifierKey(keyEvent("r"))).toBe(false);
	});

	test("resolves R, Escape and PageUp/PageDown with strict guards", () => {
		expect(resolveEngineShortcut(keyEvent("r"), base)).toEqual({ kind: "toggle-ruler" });
		expect(resolveEngineShortcut(keyEvent("R"), { ...base, mode: "ruler" })).toEqual({
			kind: "toggle-ruler",
		});
		expect(resolveEngineShortcut(keyEvent("r", { repeat: true }), base)).toBeNull();
		expect(resolveEngineShortcut(keyEvent("r"), { ...base, isDragging: true })).toBeNull();
		expect(resolveEngineShortcut(keyEvent("r"), { ...base, hasChord: true })).toBeNull();
		expect(resolveEngineShortcut(keyEvent("r"), { ...base, mode: "drawing" })).toBeNull();
		expect(resolveEngineShortcut(keyEvent("r"), { ...base, hasRuler: false })).toBeNull();
		expect(resolveEngineShortcut(keyEvent("r"), { ...base, isCanvasFocused: false })).toBeNull();

		expect(resolveEngineShortcut(keyEvent("Escape"), base)).toBeNull();
		expect(resolveEngineShortcut(keyEvent("Escape"), { ...base, mode: "ruler" })).toEqual({
			kind: "exit-to-select",
		});
		expect(
			resolveEngineShortcut(keyEvent("Escape", { repeat: true }), { ...base, mode: "ruler" }),
		).toBeNull();
		expect(resolveEngineShortcut(keyEvent("Escape"), { ...base, mode: "align" })).toBeNull();

		expect(resolveEngineShortcut(keyEvent("PageUp"), base)).toEqual({
			kind: "zoom",
			factor: KEYBOARD_ZOOM_FACTOR,
		});
		expect(resolveEngineShortcut(keyEvent("PageDown"), base)).toEqual({
			kind: "zoom",
			factor: 1 / KEYBOARD_ZOOM_FACTOR,
		});
		expect(resolveEngineShortcut(keyEvent("PageUp", { repeat: true }), base)).toEqual({
			kind: "zoom",
			factor: KEYBOARD_ZOOM_FACTOR,
		});
		expect(resolveEngineShortcut(keyEvent("PageUp", { ctrlKey: true }), base)).toBeNull();
	});

	test("recognizes editable elements and canvas key targets", () => {
		const canvas = document.createElement("canvas");
		const input = document.createElement("input");
		const wrapper = document.createElement("div");
		wrapper.contentEditable = "true";
		const child = document.createElement("span");
		wrapper.appendChild(child);
		document.body.append(canvas, input, wrapper);
		try {
			expect(isEditableElement(input)).toBe(true);
			expect(isEditableElement(child)).toBe(true);
			expect(isEditableElement(canvas)).toBe(false);

			canvas.focus();
			expect(isCanvasKeyTarget({ target: canvas } as unknown as KeyboardEvent, canvas)).toBe(true);
			expect(isCanvasKeyTarget({ target: input } as unknown as KeyboardEvent, canvas)).toBe(false);

			input.focus();
			expect(isCanvasKeyTarget({ target: canvas } as unknown as KeyboardEvent, canvas)).toBe(false);
		} finally {
			canvas.remove();
			input.remove();
			wrapper.remove();
		}
	});
});

describe("ruler tool V14 shortcuts and undo path", () => {
	test("F adds waypoints during placed hover and drag, ignoring idle, repeat, IME and Ctrl/Alt", () => {
		const h = createHarness();
		expect(h.tool.onKeyDown(keyEvent("f"))).toBe(false);

		h.tool.onPointerDown(pointerEvent(150, 150));
		h.tool.onPointerMove(pointerEvent(350, 150));
		expect(h.tool.onKeyDown(keyEvent("f"))).toBe(true);
		expect(h.waypoints()).toEqual([p(150, 150), p(350, 150)]);
		h.tool.onPointerUp(pointerEvent(350, 150));

		h.tool.onPointerMove(pointerEvent(350, 350, { buttons: 0 }));
		expect(h.tool.onKeyDown(keyEvent("f", { repeat: true }))).toBe(false);
		expect(h.tool.onKeyDown(keyEvent("f", { isComposing: true }))).toBe(false);
		expect(h.tool.onKeyDown(keyEvent("f", { ctrlKey: true }))).toBe(false);
		expect(h.tool.onKeyDown(keyEvent("f", { metaKey: true }))).toBe(false);
		expect(h.tool.onKeyDown(keyEvent("f", { altKey: true }))).toBe(false);
		expect(h.waypoints()).toHaveLength(2);

		// 按住 Shift 取消吸附测量时仍可用 F 落点
		expect(h.tool.onKeyDown(keyEvent("F", { shiftKey: true }))).toBe(true);
		expect(h.waypoints()).toEqual([p(150, 150), p(350, 150), p(350, 350)]);
	});

	test("transient Ctrl-drag allows F while Ctrl is still held", () => {
		const h = createHarness(true);
		h.tool.onPointerDown(pointerEvent(150, 150, { ctrlKey: true }));
		h.tool.onPointerMove(pointerEvent(350, 150, { ctrlKey: true }));
		expect(h.tool.onKeyDown(keyEvent("f", { ctrlKey: true }))).toBe(true);
		h.tool.onPointerMove(pointerEvent(350, 450, { ctrlKey: true }));
		expect(h.path()).toEqual([p(150, 150), p(350, 150), p(350, 450)]);
		h.tool.onPointerUp(pointerEvent(350, 450, { ctrlKey: true }));
		expect(h.controller.getSnapshot().phase).toBe("idle");
	});

	test("right-click tap undoes waypoints one by one and clears only when origin remains", () => {
		const h = createHarness();
		h.tool.onPointerDown(pointerEvent(150, 150));
		h.tool.onPointerUp(pointerEvent(150, 150));
		h.tool.onPointerDown(pointerEvent(350, 150));
		h.tool.onPointerUp(pointerEvent(350, 150));
		h.tool.onPointerDown(pointerEvent(350, 350));
		h.tool.onPointerUp(pointerEvent(350, 350));
		h.tool.onPointerMove(pointerEvent(550, 350, { buttons: 0 }));
		expect(h.waypoints()).toEqual([p(150, 150), p(350, 150), p(350, 350)]);

		h.tool.onTap(pointerEvent(550, 350, { button: 2 }));
		expect(h.waypoints()).toEqual([p(150, 150), p(350, 150)]);
		expect(h.path()).toEqual([p(150, 150), p(350, 150), p(550, 350)]);
		expect(h.controller.getSnapshot().phase).toBe("placed");

		h.tool.onTap(pointerEvent(550, 350, { button: 2 }));
		expect(h.waypoints()).toEqual([p(150, 150)]);
		expect(h.path()).toEqual([p(150, 150), p(550, 350)]);
		expect(h.controller.getSnapshot().phase).toBe("placed");

		h.tool.onTap(pointerEvent(550, 350, { button: 2 }));
		expect(h.controller.getSnapshot().phase).toBe("idle");
		expect(h.path()).toEqual([]);
		expect(h.sent.at(-1)?.path).toEqual([]);
	});

	test("right-button drag move does not jitter the placed ruler endpoint", () => {
		const h = createHarness();
		h.tool.onPointerDown(pointerEvent(150, 150));
		h.tool.onPointerMove(pointerEvent(350, 150));
		h.tool.onPointerUp(pointerEvent(350, 150));
		expect(h.path()).toEqual([p(150, 150), p(350, 150)]);

		h.tool.onPointerMove(pointerEvent(550, 450, { buttons: 2 }));
		expect(h.path()).toEqual([p(150, 150), p(350, 150)]);
		h.tool.onPointerMove(pointerEvent(550, 450, { buttons: 4 }));
		expect(h.path()).toEqual([p(150, 150), p(350, 150)]);
	});

	test("Escape clears active ruler once and returns false once idle", () => {
		const h = createHarness();
		h.tool.onPointerDown(pointerEvent(150, 150));
		h.tool.onPointerMove(pointerEvent(350, 150));
		h.tool.onPointerUp(pointerEvent(350, 150));

		expect(h.tool.onKeyDown(keyEvent("Escape", { shiftKey: true }))).toBe(false);
		expect(h.tool.onKeyDown(keyEvent("Escape", { isComposing: true }))).toBe(false);
		expect(h.controller.isActive).toBe(true);

		expect(h.tool.onKeyDown(keyEvent("Escape"))).toBe(true);
		expect(h.controller.isActive).toBe(false);
		expect(h.tool.onKeyDown(keyEvent("Escape"))).toBe(false);
	});
});
