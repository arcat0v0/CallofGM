import { afterEach, expect, test } from "bun:test";
import { defaultMapConfig, TokenData, type VoiceState } from "@cogm/shared";
import { Container, EventBoundary, FederatedPointerEvent, Point, Ticker } from "pixi.js";
import { MapEngine } from "../src/features/map/engine/map-engine";
import { KEYBOARD_ZOOM_FACTOR } from "../src/features/map/engine/keyboard";
import { qualityProfile } from "../src/features/map/engine/quality";
import { MAX_VIEW_SCALE, zoomLimits } from "../src/features/map/engine/view";
import { RulerController } from "../src/features/map/measure/ruler-controller";
import { RulerTool } from "../src/features/map/measure/ruler-tool";
import { SelectTool, SelectToolSettings } from "../src/features/map/tokens/select-tool";
import { TokenInteraction } from "../src/features/map/tokens/token-interaction";
import { VoiceController } from "../src/features/voice/voice-controller";
import { VOICE_AUDIO_SETTINGS_KEY } from "../src/features/voice/voice-audio-settings";

let cleanup: (() => void) | undefined;
afterEach(() => cleanup?.());

/** 绕过 WebGL 初始化，使用真实的 Pixi 视口、插件和引擎事件分发。 */
function input() {
	const canvas = document.createElement("canvas");
	canvas.tabIndex = 0;
	document.body.appendChild(canvas);
	const ticker = new Ticker();
	const stage = new Container();
	const app = {
		screen: { width: 600, height: 400 },
		canvas, stage, ticker,
		renderer: {
			events: {
				domElement: canvas,
				mapPositionToPoint: (point: Point, x: number, y: number) => point.set(x, y),
			},
			scheduler: {},
		},
		destroy: () => ticker.destroy(),
	};
	const config = defaultMapConfig({ padding: 0 });
	const token = { id: "a", sort: 0, hidden: false, createdBy: null, ...TokenData.parse({ x: 100, y: 100 }) };
	const store = {
		getDocs: (collection: string) => collection === "tokens" ? [token] : [],
		kind: "session",
		permissions: { isGm: true, canCreate: () => true, canUpdate: () => true },
	};
	const engine: MapEngine = Reflect.construct(MapEngine, [
		document.body, app, { store }, qualityProfile("low"), 1, config,
	]);
	const viewport = engine["viewport"];
	stage.addChild(viewport);
	viewport.addChild(engine["sceneRoot"]);
	viewport.drag({ mouseButtons: "all", wheel: false }).pinch().wheel({ trackpadPinch: true });
	engine["bindInput"]();
	const interaction = new TokenInteraction();
	engine.registerTool({
		mode: "select",
		create: (ctx) => new SelectTool({
			...ctx, interaction, settings: new SelectToolSettings(), overlay: { show() {} },
		}),
	});
	cleanup = () => {
		engine.destroy();
		interaction.dispose();
		canvas.remove();
		stage.destroy();
	};
	const boundary = new EventBoundary(viewport);
	function pointer(type: "pointerdown" | "pointermove" | "pointerup", x: number, extra: Partial<FederatedPointerEvent> = {}) {
		const e = Object.assign(new FederatedPointerEvent(boundary), {
			target: viewport, global: new Point(x, 120),
			button: 0, pointerId: 1, pointerType: "mouse", isPrimary: true,
			...extra,
		});
		viewport.emit(type, e);
		if (type === "pointermove") viewport.emit("globalpointermove", e);
	}
	function drag(from: number, to: number, extra: Partial<FederatedPointerEvent> = {}) {
		pointer("pointerdown", from, extra);
		pointer("pointermove", to, extra);
		pointer("pointerup", to, extra);
	}
	return { engine, viewport, canvas, pointer, drag };
}

function space(target: EventTarget, type = "keydown", repeat = false) {
	return target.dispatchEvent(new KeyboardEvent(type, {
		key: " ", code: "Space", bubbles: true, cancelable: true, repeat,
	}));
}

function joinVoice() {
	const track = {
		kind: "audio", enabled: false,
		stop() {}, addEventListener() {}, removeEventListener() {},
	};
	const voice = new VoiceController({
		createPeer: () => { throw new Error("Unexpected remote peer"); },
		capture: async () => ({
			getAudioTracks: () => [track], getTracks: () => [track],
		}) as unknown as MediaStream,
	});
	const room: VoiceState = {
		enabled: true, available: true, limit: 8, maxLimit: 16, canManage: false,
		roomId: "00000000-0000-4000-8000-000000000010",
		selfId: null, members: [], memberCount: 0, iceServers: [],
	};
	const id = "00000000-0000-4000-8000-000000000001";
	const setPermission = (canSpeak: boolean) => voice.receive({
		protocolVersion: 1, type: "voice:state",
		payload: {
			...room, selfId: id, memberCount: 1,
			members: [{ id, name: "PC", role: "pc", muted: !canSpeak, canSpeak, speakGranted: false }],
		},
	});
	voice.connect(() => true);
	voice.receive({ protocolVersion: 1, type: "voice:state", payload: room });
	voice.join();
	setPermission(true);
	return { voice, track, setPermission };
}

for (const order of ["map first", "voice first"]) {
	test(`Space push-to-talk takes priority over map pan (${order})`, async () => {
		const first = order === "map first" ? input() : null;
		const { voice, track, setPermission } = joinVoice();
		try {
			const { canvas, viewport, pointer, drag } = first ?? input();
			await voice.updateAudioSettings({ pushToTalk: true, pushToTalkKey: "Space" });
			await voice.toggleMic();
			pointer("pointermove", 40);
			for (const tag of ["textarea", "button"]) {
				const control = document.createElement(tag);
				document.body.appendChild(control);
				expect(space(control)).toBe(true);
				control.remove();
				expect(track.enabled).toBe(false);
				drag(30, 60);
				expect(viewport.x).toBe(0);
			}
			for (const target of [document.body, canvas]) {
				expect(space(target)).toBe(false);
				expect(voice.getSnapshot().pushToTalkActive).toBe(true);
				expect(track.enabled).toBe(true);
				space(target, "keydown", true);
				drag(30, 60);
				expect(viewport.x).toBe(0);
				if (target === canvas) window.dispatchEvent(new Event("blur"));
				else space(canvas, "keyup");
				expect(track.enabled).toBe(false);
			}
			function expectSpacePan() {
				const before = viewport.x;
				expect(space(canvas)).toBe(false);
				expect(voice.getSnapshot().pushToTalkActive).toBe(false);
				drag(30, 60);
				expect(viewport.x).toBe(before + 30);
				space(canvas, "keyup");
			}
			await voice.updateAudioSettings({ pushToTalkKey: "KeyV" });
			expectSpacePan();
			await voice.updateAudioSettings({ pushToTalkKey: "Space", pushToTalk: false });
			expectSpacePan();
			await voice.updateAudioSettings({ pushToTalk: true });
			setPermission(false);
			expectSpacePan();
		} finally {
			voice.disconnect(false);
			localStorage.removeItem(VOICE_AUDIO_SETTINGS_KEY);
		}
	});
}

test("box selection pauses Pixi drag, then right and middle pans leave the selection intact", () => {
	const { engine, viewport, canvas, drag } = input();
	const opened: string[] = [];
	engine.events.on("token-open", ({ action }) => opened.push(action));
	drag(30, 220);
	expect(engine.getSelection()).toEqual(["a"]);
	expect(viewport.x).toBe(0);
	expect(canvas.dispatchEvent(new Event("contextmenu", { cancelable: true }))).toBe(false);
	drag(120, 125, { button: 2 });
	drag(125, 145, { button: 1 });
	expect(viewport.x).toBe(25);
	expect(opened).toEqual([]);
	expect(engine.getSelection()).toEqual(["a"]);
	drag(145, 145, { button: 2 });
	expect(opened).toEqual(["properties"]);
});

test("Space pans over a token, ignores controls, and resets on keyup or blur", () => {
	const { engine, viewport, canvas, pointer, drag } = input();
	pointer("pointermove", 120);
	for (const tag of ["button", "input"]) {
		const control = document.createElement(tag);
		document.body.appendChild(control);
		expect(space(control)).toBe(true);
		control.remove();
	}
	drag(30, 220);
	expect(viewport.x).toBe(0);
	expect(space(canvas)).toBe(false);
	drag(120, 170);
	expect(viewport.x).toBe(50);
	expect(engine.getSelection()).toEqual(["a"]);
	space(window, "keyup");
	drag(30, 250);
	expect(viewport.x).toBe(50);
	space(canvas);
	window.dispatchEvent(new Event("blur"));
	drag(30, 250);
	expect(viewport.x).toBe(50);
});

test("the wheel still zooms after a box selection", () => {
	const { canvas, viewport, drag } = input();
	drag(30, 220);
	const wheel = new WheelEvent("wheel", { clientX: 50, clientY: 50, deltaY: -100 });
	canvas.dispatchEvent(wheel);
	expect(viewport.scale.x).toBeGreaterThan(1);
});

test("pointer cancellation and losing focus both end active token drags", () => {
	const { engine, canvas, pointer } = input();
	const changes: boolean[] = [];
	engine.events.on("token-dragging", ({ active }) => changes.push(active));
	for (const name of ["blur", "pointercancel"]) {
		pointer("pointerdown", 120);
		pointer("pointermove", 180);
		canvas.dispatchEvent(new Event(name));
		pointer("pointerup", 180);
	}
	expect(changes).toEqual([true, false, true, false]);
});

test("touch pans on empty ground and a second finger turns a token drag into a pinch", () => {
	const { engine, viewport, pointer, drag } = input();
	const first = { pointerType: "touch" };
	const second = { pointerType: "touch", pointerId: 2, isPrimary: false };
	drag(30, 70, first);
	expect(viewport.x).toBe(40);
	const changes: boolean[] = [];
	engine.events.on("token-dragging", ({ active }) => changes.push(active));
	pointer("pointerdown", 160, first);
	pointer("pointermove", 200, first);
	pointer("pointerdown", 300, second);
	pointer("pointermove", 200, first);
	pointer("pointermove", 300, second);
	pointer("pointermove", 400, second);
	expect(changes).toEqual([true, false]);
	expect(viewport.scale.x).toBeGreaterThan(1);
});

test("adding a second finger during a pan cannot tap away the selection", () => {
	const { engine, pointer } = input();
	engine.setSelection(["a"]);
	const first = { pointerType: "touch" };
	const second = { pointerType: "touch", pointerId: 2, isPrimary: false };
	pointer("pointerdown", 20, first);
	pointer("pointermove", 40, first);
	pointer("pointerdown", 300, second);
	pointer("pointerup", 300, second);
	pointer("pointerup", 40, first);
	expect(engine.getSelection()).toEqual(["a"]);
});

test("Alt ping, Ctrl/Cmd temporary tools and interactive children bypass default selection", () => {
	const { engine, viewport, drag } = input();
	let pings = 0;
	let measures = 0;
	engine.events.on("alt-click", () => pings++);
	engine.registerTool({
		mode: "ruler",
		create: () => ({}),
		chord: {
			modifier: "ctrl", modes: ["select"],
			create: () => ({ onPointerDown: () => true, onPointerUp: () => { measures++; } }),
		},
	});
	engine.setSelection(["a"]);
	drag(30, 30, { target: new Container() });
	drag(30, 30, { altKey: true });
	drag(30, 60, { ctrlKey: true });
	drag(30, 60, { metaKey: true });
	expect(viewport.x).toBe(0);
	expect(pings).toBe(1);
	expect(measures).toBe(2);
	expect(engine.getSelection()).toEqual(["a"]);
	engine.setToolMode("ruler");
	expect(space(engine.canvas)).toBe(true);
	drag(30, 60);
	expect(viewport.x).toBe(30);
});

function pressKey(
	target: EventTarget,
	key: string,
	init: KeyboardEventInit = {},
) {
	return target.dispatchEvent(
		new KeyboardEvent("keydown", {
			key,
			bubbles: true,
			cancelable: true,
			...init,
		}),
	);
}

function registerRealRuler(engine: MapEngine) {
	const controller = new RulerController({
		broadcaster: null,
		canBroadcast: () => true,
	});
	engine.registerTool({
		mode: "ruler",
		create: ({ engine: toolEngine }) =>
			new RulerTool({ engine: toolEngine, controller }),
		chord: {
			modifier: "ctrl",
			modes: ["select"],
			create: ({ engine: toolEngine }) =>
				new RulerTool({ engine: toolEngine, controller, transient: true }),
		},
	});
	return controller;
}

test("R toggles between select and ruler on focused canvas only, rejecting repeat, modifiers, IME, forms and active drags", () => {
	const { engine, canvas, pointer } = input();
	// 未注册 ruler 时不切换
	canvas.focus();
	expect(pressKey(canvas, "r")).toBe(true);
	expect(engine.toolMode).toBe("select");

	registerRealRuler(engine);
	engine.registerTool({ mode: "drawing", create: () => ({}) });

	// 正常切换 select <-> ruler
	expect(pressKey(canvas, "r")).toBe(false);
	expect(engine.toolMode).toBe("ruler");
	// 长按重复拒绝误切
	expect(pressKey(canvas, "r", { repeat: true })).toBe(true);
	expect(engine.toolMode).toBe("ruler");
	expect(pressKey(canvas, "R")).toBe(false);
	expect(engine.toolMode).toBe("select");

	// 修饰键与输入法组合态不触发
	for (const mod of [
		{ ctrlKey: true },
		{ metaKey: true },
		{ altKey: true },
		{ shiftKey: true },
		{ isComposing: true },
	]) {
		expect(pressKey(canvas, "r", mod)).toBe(true);
		expect(engine.toolMode).toBe("select");
	}
	expect(pressKey(canvas, "Process", { code: "KeyR" })).toBe(true);
	expect(engine.toolMode).toBe("select");

	// 表单控件与非画布目标不抢键
	for (const tag of ["input", "textarea", "button"]) {
		const el = document.createElement(tag);
		document.body.appendChild(el);
		el.focus();
		expect(pressKey(el, "r")).toBe(true);
		expect(engine.toolMode).toBe("select");
		el.remove();
	}
	expect(pressKey(document.body, "r")).toBe(true);
	expect(engine.toolMode).toBe("select");

	// 其他模式（如 drawing）不触发 R 切换
	canvas.focus();
	engine.setToolMode("drawing");
	expect(pressKey(canvas, "r")).toBe(true);
	expect(engine.toolMode).toBe("drawing");
	engine.setToolMode("select");

	// 棋子拖动中、框选中、Ctrl 临时测距中、右键平移中、标尺拖动中都拒绝 R 误切
	pointer("pointerdown", 120);
	pointer("pointermove", 160);
	expect(pressKey(canvas, "r")).toBe(true);
	expect(engine.toolMode).toBe("select");
	pointer("pointerup", 160);

	pointer("pointerdown", 30, { ctrlKey: true });
	pointer("pointermove", 180, { ctrlKey: true });
	expect(pressKey(canvas, "r")).toBe(true);
	expect(engine.toolMode).toBe("select");
	pointer("pointerup", 180, { ctrlKey: true });

	pointer("pointerdown", 30, { button: 2 });
	pointer("pointermove", 60, { button: 2 });
	expect(pressKey(canvas, "r")).toBe(true);
	expect(engine.toolMode).toBe("select");
	pointer("pointerup", 60, { button: 2 });

	// 松手后恢复可切换；标尺拖动中拒绝，放下后可切回选择
	expect(pressKey(canvas, "r")).toBe(false);
	expect(engine.toolMode).toBe("ruler");
	pointer("pointerdown", 50);
	pointer("pointermove", 250);
	expect(pressKey(canvas, "r")).toBe(true);
	expect(engine.toolMode).toBe("ruler");
	pointer("pointerup", 250);
	expect(pressKey(canvas, "r")).toBe(false);
	expect(engine.toolMode).toBe("select");
});

test("ruler supports F waypoints, right-click step undo vs pan, Esc clear-then-exit, and Ctrl temp measure with F", () => {
	const { engine, viewport, canvas, pointer, drag } = input();
	const controller = registerRealRuler(engine);
	canvas.focus();

	// Ctrl 临时测距中按 F 加路点，松手清除且保持 select 模式
	pointer("pointerdown", 50, { ctrlKey: true });
	pointer("pointermove", 250, { ctrlKey: true });
	expect(pressKey(canvas, "f", { ctrlKey: true })).toBe(false);
	pointer("pointermove", 450, { ctrlKey: true });
	expect(controller.getSnapshot().state.waypoints).toHaveLength(2);
	expect(controller.getSnapshot().path).toHaveLength(3);
	pointer("pointerup", 450, { ctrlKey: true });
	expect(controller.getSnapshot().phase).toBe("idle");
	expect(engine.toolMode).toBe("select");

	// R 进入标尺模式，拖出第一段后按 F 连续加两个路点
	expect(pressKey(canvas, "r")).toBe(false);
	expect(engine.toolMode).toBe("ruler");
	pointer("pointerdown", 50);
	pointer("pointermove", 250);
	pointer("pointerup", 250);
	expect(controller.getSnapshot().phase).toBe("placed");
	expect(pressKey(canvas, "f")).toBe(false);
	expect(controller.getSnapshot().state.waypoints).toHaveLength(2);
	pointer("pointermove", 450, { buttons: 0 });
	expect(pressKey(canvas, "f")).toBe(false);
	expect(controller.getSnapshot().state.waypoints).toHaveLength(3);
	// 重复按键与 Ctrl+F 不误加
	expect(pressKey(canvas, "f", { repeat: true })).toBe(true);
	expect(pressKey(canvas, "f", { ctrlKey: true })).toBe(true);

	// 短距离右键平移（5px，小于 press slop 但触发 viewport drag-start）只平移不撤点
	const beforePanX = viewport.x;
	drag(200, 205, { button: 2, buttons: 2 });
	expect(viewport.x).toBe(beforePanX + 5);
	expect(controller.getSnapshot().state.waypoints).toHaveLength(3);

	// 右键点按逐点撤销，最后仅剩起点时清除
	drag(200, 200, { button: 2 });
	expect(controller.getSnapshot().state.waypoints).toHaveLength(2);
	expect(controller.getSnapshot().phase).toBe("placed");
	drag(200, 200, { button: 2 });
	expect(controller.getSnapshot().state.waypoints).toHaveLength(1);
	expect(controller.getSnapshot().phase).toBe("placed");
	drag(200, 200, { button: 2 });
	expect(controller.getSnapshot().phase).toBe("idle");
	expect(engine.toolMode).toBe("ruler");

	// Esc 先清除活动测量，重复按不连续退；再按一次 Esc 退出到 select
	pointer("pointerdown", 50);
	pointer("pointermove", 250);
	pointer("pointerup", 250);
	expect(controller.isActive).toBe(true);
	expect(pressKey(canvas, "Escape")).toBe(false);
	expect(controller.isActive).toBe(false);
	expect(engine.toolMode).toBe("ruler");
	expect(pressKey(canvas, "Escape", { repeat: true })).toBe(true);
	expect(engine.toolMode).toBe("ruler");
	expect(pressKey(canvas, "Escape")).toBe(false);
	expect(engine.toolMode).toBe("select");
});

for (const order of ["map first", "voice first"]) {
	test(`Space push-to-talk takes priority over active ruler waypoint (${order})`, async () => {
		const first = order === "map first" ? input() : null;
		const { voice, track } = joinVoice();
		try {
			const { engine, canvas, pointer } = first ?? input();
			const controller = registerRealRuler(engine);
			await voice.updateAudioSettings({ pushToTalk: true, pushToTalkKey: "Space" });
			await voice.toggleMic();
			canvas.focus();
			engine.setToolMode("ruler");
			pointer("pointerdown", 50);
			pointer("pointermove", 250);
			pointer("pointerup", 250);
			expect(controller.getSnapshot().state.waypoints).toHaveLength(1);

			// 语音按住空格说话优先：不加标尺路点
			expect(space(canvas)).toBe(false);
			expect(voice.getSnapshot().pushToTalkActive).toBe(true);
			expect(track.enabled).toBe(true);
			expect(controller.getSnapshot().state.waypoints).toHaveLength(1);
			// 长按空格重复触发也不能偷偷加路点
			space(canvas, "keydown", true);
			expect(controller.getSnapshot().state.waypoints).toHaveLength(1);
			space(canvas, "keyup");
			expect(track.enabled).toBe(false);

			// 关闭按键说话后，空格回到标尺加路点
			await voice.updateAudioSettings({ pushToTalk: false });
			expect(space(canvas)).toBe(false);
			expect(controller.getSnapshot().state.waypoints).toHaveLength(2);
		} finally {
			voice.disconnect(false);
			localStorage.removeItem(VOICE_AUDIO_SETTINGS_KEY);
		}
	});
}

test("PageUp and PageDown zoom canvas with clamping and never hijack form controls", () => {
	const { engine, viewport, canvas } = input();
	const limits = zoomLimits({ width: 600, height: 400 }, engine.canvasBounds);
	canvas.focus();

	const initialScale = viewport.scaled;
	expect(pressKey(canvas, "PageUp")).toBe(false);
	expect(viewport.scaled).toBeCloseTo(initialScale * KEYBOARD_ZOOM_FACTOR, 5);
	expect(pressKey(canvas, "PageDown")).toBe(false);
	expect(viewport.scaled).toBeCloseTo(initialScale, 5);

	// 连续放大夹取在上限
	for (let i = 0; i < 20; i += 1) {
		expect(pressKey(canvas, "PageUp")).toBe(false);
	}
	expect(viewport.scaled).toBeCloseTo(MAX_VIEW_SCALE, 5);

	// 连续缩小夹取在下限
	for (let i = 0; i < 30; i += 1) {
		expect(pressKey(canvas, "PageDown")).toBe(false);
	}
	expect(viewport.scaled).toBeCloseTo(limits.min, 5);

	// 修饰键（如 Ctrl+PageUp 切标签页）与输入法不拦截
	const clamped = viewport.scaled;
	expect(pressKey(canvas, "PageUp", { ctrlKey: true })).toBe(true);
	expect(pressKey(canvas, "PageUp", { shiftKey: true })).toBe(true);
	expect(pressKey(canvas, "PageUp", { altKey: true })).toBe(true);
	expect(pressKey(canvas, "PageUp", { metaKey: true })).toBe(true);
	expect(pressKey(canvas, "PageUp", { isComposing: true })).toBe(true);
	expect(viewport.scaled).toBeCloseTo(clamped, 5);

	// 表单控件、可编辑区与 body 上不抢占 PageUp/PageDown
	for (const tag of ["input", "textarea", "select", "button"]) {
		const el = document.createElement(tag);
		document.body.appendChild(el);
		el.focus();
		expect(pressKey(el, "PageUp")).toBe(true);
		expect(pressKey(el, "PageDown")).toBe(true);
		expect(viewport.scaled).toBeCloseTo(clamped, 5);
		el.remove();
	}
	const editable = document.createElement("div");
	editable.contentEditable = "true";
	document.body.appendChild(editable);
	editable.focus();
	expect(pressKey(editable, "PageUp")).toBe(true);
	expect(viewport.scaled).toBeCloseTo(clamped, 5);
	editable.remove();
	expect(pressKey(document.body, "PageUp")).toBe(true);
	expect(viewport.scaled).toBeCloseTo(clamped, 5);
});
