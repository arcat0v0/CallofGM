import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import {
	defaultMapConfig,
	type SceneActor,
	type ServerMessage,
	TokenData,
} from "@cogm/shared";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { TypedEmitter } from "../src/features/map/engine/emitter";
import type { MapViewInfo } from "../src/features/map/engine/layers";
import type { MapEngineEvents } from "../src/features/map/engine/map-engine";
import { qualityProfile } from "../src/features/map/engine/quality";
import type { MapToolMode } from "../src/features/map/engine/tools";
import type { MapSession } from "../src/features/map/map-session";
import { RulerController } from "../src/features/map/measure/ruler-controller";
import {
	extractLiveTokenSpeech,
	publishLiveChatMessage,
	subscribeLiveTokenSpeech,
} from "../src/features/map/speech/live-speech-bus";
import {
	findSpeechToken,
	formatSpeechBubbleText,
	MAX_SPEECH_BUBBLE_CHARS,
	placeSpeechBubble,
	shouldAutoFollowCamera,
} from "../src/features/map/speech/speech-model";
import {
	DEFAULT_MAP_SPEECH_SETTINGS,
	getMapSpeechSettings,
	MAP_SPEECH_SETTINGS_STORAGE_KEY,
	reloadMapSpeechSettings,
	resetMapSpeechSettings,
	setMapSpeechSettings,
} from "../src/features/map/speech/speech-settings";
import { TokenSpeechHost } from "../src/features/map/speech/token-speech-host";
import {
	createScenePermissions,
	type SceneDocStoreChange,
} from "../src/features/map/store/scene-doc-store";
import { SelectToolSettings } from "../src/features/map/tokens/select-tool";
import type { TokenDoc } from "../src/features/map/tokens/token-geometry";
import { MapToolbar } from "../src/features/map/toolbar/map-toolbar";
import { usePlayStore } from "../src/stores/play-store";

const PLAYER: SceneActor = {
	isGm: false,
	userId: "u1",
	seatRole: "pc",
	characterId: "char-1",
};
const GM: SceneActor = {
	isGm: true,
	userId: "gm",
	seatRole: null,
	characterId: null,
};
const POLICY = { allowPlayerDrawings: true };

function tokenDoc(
	id: string,
	overrides: Partial<TokenDoc> = {},
): TokenDoc {
	return {
		...TokenData.parse({
			x: 300,
			y: 200,
			name: id,
			characterId: "char-1",
			linked: true,
		}),
		id,
		sort: 0,
		hidden: false,
		createdBy: null,
		...overrides,
	};
}

function chatMessageFrame(overrides: {
	id?: string;
	sessionId?: string;
	eventId?: number;
	dtoEventId?: number | null;
	replayed?: boolean;
	characterId?: string | null;
	characterName?: string | null;
	channel?: "roleplay" | "ooc";
	content?: string;
	senderType?: "gm" | "player";
} = {}): ServerMessage {
	const eventId = overrides.eventId ?? 11;
	const dtoEventId =
		overrides.dtoEventId !== undefined ? overrides.dtoEventId : eventId;
	return {
		type: "chat:message",
		eventId,
		...(overrides.replayed ? { replayed: true } : {}),
		occurredAt: 1_700_000_000_000,
		payload: {
			message: {
				id: overrides.id ?? `msg-${eventId}`,
				sessionId: overrides.sessionId ?? "sess-1",
				senderId: "u1",
				senderType: overrides.senderType ?? "player",
				characterId:
					overrides.characterId !== undefined ? overrides.characterId : "char-1",
				characterName:
					overrides.characterName !== undefined ? overrides.characterName : "阿葵",
				channel: overrides.channel ?? "roleplay",
				content: overrides.content ?? "前方有异响，小心！",
				expressionKey: null,
				queueOrder: 0,
				eventId: dtoEventId,
				presentedAt: 1_700_000_000_000,
				createdAt: 1_700_000_000_000,
			},
		},
	} as ServerMessage;
}

beforeEach(() => {
	localStorage.removeItem(MAP_SPEECH_SETTINGS_STORAGE_KEY);
	resetMapSpeechSettings();
	usePlayStore.getState().reset();
});

afterEach(() => {
	cleanup();
	localStorage.removeItem(MAP_SPEECH_SETTINGS_STORAGE_KEY);
	resetMapSpeechSettings();
	usePlayStore.getState().reset();
});

describe("map speech settings persistence and live chat bridge", () => {
	test("defaults to disabled, persists independent toggles, and recovers from corrupt storage", () => {
		expect(getMapSpeechSettings()).toEqual(DEFAULT_MAP_SPEECH_SETTINGS);
		expect(getMapSpeechSettings()).toEqual({
			bubblesEnabled: false,
			followCamera: false,
		});

		setMapSpeechSettings({ bubblesEnabled: true });
		expect(reloadMapSpeechSettings()).toEqual({
			bubblesEnabled: true,
			followCamera: false,
		});

		setMapSpeechSettings({ followCamera: true });
		expect(reloadMapSpeechSettings()).toEqual({
			bubblesEnabled: true,
			followCamera: true,
		});

		localStorage.setItem(MAP_SPEECH_SETTINGS_STORAGE_KEY, "{broken");
		expect(reloadMapSpeechSettings()).toEqual(DEFAULT_MAP_SPEECH_SETTINGS);
	});

	test("play-store bridge forwards only live public roleplay character chat and blocks snapshots, replays, OOC, pending, and history", () => {
		const received: string[] = [];
		const off = subscribeLiveTokenSpeech((speech) => received.push(speech.id));

		// Hydrate snapshot with existing roleplay message -> MUST NOT emit
		usePlayStore.setState({
			sessionId: "sess-1",
			snapshotReady: true,
			lastEventId: 10,
		});

		// Replayed event on reconnect -> blocked
		usePlayStore.getState().applyMessage(
			chatMessageFrame({ id: "replayed-1", eventId: 11, replayed: true }),
		);
		expect(received).toEqual([]);

		// Stale / duplicate eventId -> blocked
		usePlayStore.getState().applyMessage(
			chatMessageFrame({ id: "stale-1", eventId: 10 }),
		);
		expect(received).toEqual([]);

		// OOC channel -> blocked
		usePlayStore.getState().applyMessage(
			chatMessageFrame({ id: "ooc-1", eventId: 12, channel: "ooc" }),
		);
		expect(received).toEqual([]);

		// GM narration without characterId -> blocked
		usePlayStore.getState().applyMessage(
			chatMessageFrame({
				id: "narration-1",
				eventId: 13,
				senderType: "gm",
				characterId: null,
				characterName: null,
			}),
		);
		expect(received).toEqual([]);

		// Pending message (direct control message, no eventId) -> blocked
		usePlayStore.getState().applyMessage({
			type: "chat:pending",
			payload: {
				message: {
					id: "pending-1",
					sessionId: "sess-1",
					senderId: "u1",
					senderType: "player",
					characterId: "char-1",
					characterName: "阿葵",
					channel: "roleplay",
					content: "尚未审核",
					expressionKey: null,
					queueOrder: 1,
					eventId: null,
					presentedAt: null,
					createdAt: 1,
				},
			},
		} as ServerMessage);
		expect(received).toEqual([]);

		// Cross-session message or missing expectedSessionId -> blocked
		expect(
			extractLiveTokenSpeech(
				chatMessageFrame({ id: "other-sess", sessionId: "sess-2", eventId: 14 }),
				"sess-1",
			),
		).toBeNull();
		expect(
			extractLiveTokenSpeech(
				chatMessageFrame({ id: "no-sess", sessionId: "sess-1", eventId: 14 }),
				null,
			),
		).toBeNull();

		// Mismatched inner dto.eventId vs outer ServerMessage.eventId -> blocked
		expect(
			extractLiveTokenSpeech(
				chatMessageFrame({ id: "mismatch", eventId: 14, dtoEventId: 99 }),
				"sess-1",
			),
		).toBeNull();

		// Live public roleplay message with eventId > lastEventId -> emitted!
		usePlayStore.getState().applyMessage(
			chatMessageFrame({ id: "live-1", eventId: 15, content: "门开了。" }),
		);
		expect(received).toEqual(["live-1"]);

		// Real server broadcast / release where payload.message.eventId is null while outer ServerMessage.eventId is set -> emitted!
		usePlayStore.getState().applyMessage(
			chatMessageFrame({
				id: "live-null-inner-event",
				eventId: 16,
				dtoEventId: null,
				content: "放行的公开演绎发言。",
			}),
		);
		expect(received).toEqual(["live-1", "live-null-inner-event"]);

		off();
	});
});

describe("speech token matching, layout, and camera guards", () => {
	test("matches unique visible token, breaks ties via single linked token, and skips ambiguous duplicates", () => {
		const a = tokenDoc("a", { characterId: "c1", linked: true });
		const b = tokenDoc("b", { characterId: "c1", linked: false });
		const c = tokenDoc("c", { characterId: "c2", linked: false });
		const d = tokenDoc("d", { characterId: "c2", linked: false });
		expect(findSpeechToken([a], "c1")?.id).toBe("a");
		expect(findSpeechToken([a, b], "c1")?.id).toBe("a");
		expect(findSpeechToken([c, d], "c2")).toBeNull();
		expect(findSpeechToken([a], "missing")).toBeNull();
	});

	test("truncates long text, flips bubble near top edge, clamps in narrow viewport, and hides offscreen", () => {
		const longText = "啊".repeat(MAX_SPEECH_BUBBLE_CHARS + 20);
		const formatted = formatSpeechBubbleText(longText);
		expect([...formatted].length).toBe(MAX_SPEECH_BUBBLE_CHARS);
		expect(formatted.endsWith("…")).toBe(true);

		const narrowView = {
			view: { center: { x: 180, y: 320 }, scale: 1 },
			visible: { x: 0, y: 0, width: 360, height: 640 },
			screen: { width: 360, height: 640 },
		};
		// Near top-left edge: flips below and stays within [12, 348]
		const topLeft = placeSpeechBubble({
			tokenCenter: { x: 40, y: 40 },
			tokenSize: { width: 100, height: 100 },
			view: narrowView,
		});
		expect(topLeft.visible).toBe(true);
		expect(topLeft.side).toBe("below");
		expect(topLeft.left).toBeGreaterThanOrEqual(12);
		expect(topLeft.left + topLeft.width).toBeLessThanOrEqual(360 - 12);

		// Center token: sits above
		const centered = placeSpeechBubble({
			tokenCenter: { x: 180, y: 320 },
			tokenSize: { width: 100, height: 100 },
			view: narrowView,
		});
		expect(centered.visible).toBe(true);
		expect(centered.side).toBe("above");

		// Offscreen token: hidden
		const offscreen = placeSpeechBubble({
			tokenCenter: { x: 900, y: 900 },
			tokenSize: { width: 100, height: 100 },
			view: narrowView,
		});
		expect(offscreen.visible).toBe(false);
	});

	test("camera guard blocks auto-follow during dragging, pointer pan, measurement, and edit modes", () => {
		const idle = {
			enabled: true,
			toolMode: "select" as MapToolMode,
			tokenDragging: false,
			pointerActive: false,
			rulerActive: false,
		};
		expect(shouldAutoFollowCamera(idle)).toBe(true);
		expect(shouldAutoFollowCamera({ ...idle, toolMode: "target" })).toBe(true);
		expect(shouldAutoFollowCamera({ ...idle, enabled: false })).toBe(false);
		expect(shouldAutoFollowCamera({ ...idle, tokenDragging: true })).toBe(false);
		expect(shouldAutoFollowCamera({ ...idle, pointerActive: true })).toBe(false);
		expect(shouldAutoFollowCamera({ ...idle, rulerActive: true })).toBe(false);
		expect(shouldAutoFollowCamera({ ...idle, toolMode: "wall" })).toBe(false);
		expect(shouldAutoFollowCamera({ ...idle, toolMode: "ruler" })).toBe(false);
		expect(shouldAutoFollowCamera({ ...idle, toolMode: "drawing" })).toBe(false);
	});
});

describe("TokenSpeechHost and ViewPanel UI integration", () => {
	function makeSpeechSession(options: {
		actor?: SceneActor;
		tokens?: TokenDoc[];
		hostKind?: "session" | "module";
		destroyed?: boolean;
	} = {}) {
		const events = new TypedEmitter<MapEngineEvents>();
		const config = defaultMapConfig({
			grid: {
				type: "square",
				size: 100,
				distance: 5,
				units: "m",
				color: "#000000",
				alpha: 0.4,
				offsetX: 0,
				offsetY: 0,
			},
			canvas: { width: 1000, height: 800 },
			padding: 0,
		});
		let tokens = [...(options.tokens ?? [tokenDoc("tok-1", { x: 300, y: 200, characterId: "char-1", name: "阿葵" })])];
		let hiddenLayers: readonly string[] = [];
		let canSee = true;
		let concealed = false;
		let destroyed = options.destroyed ?? false;
		let toolMode: MapToolMode = "select";
		let viewInfo: MapViewInfo = {
			view: { center: { x: 500, y: 400 }, scale: 1 },
			visible: { x: 0, y: 0, width: 1000, height: 800 },
			screen: { width: 1000, height: 800 },
			resolution: 1,
			quality: qualityProfile("high"),
		};
		const viewInfoSpy = mock(() => {
			if (destroyed) {
				throw new TypeError("Cannot read properties of null (reading 'x')");
			}
			return viewInfo;
		});
		const focusOn = mock(() => {
			if (destroyed) {
				throw new TypeError("Cannot read properties of null (reading 'x')");
			}
		});
		const listeners = new Set<(change: SceneDocStoreChange) => void>();
		const canvas = document.createElement("canvas");
		const ruler = new RulerController({ broadcaster: null, canBroadcast: () => false });
		const emptyIds: readonly string[] = [];
		const templateSnapshot = { shape: "circle" as const };

		const engine = {
			events,
			canvas,
			config,
			get isDestroyed() {
				return destroyed;
			},
			get toolMode() {
				return toolMode;
			},
			setToolMode: (next: MapToolMode) => {
				toolMode = next;
				events.emit("tool", { mode: next });
			},
			viewInfo: viewInfoSpy,
			focusOn,
			getSelection: () => emptyIds,
			setSelection: () => undefined,
			getTargets: () => emptyIds,
			setTargets: () => undefined,
			getHiddenLayers: () => hiddenLayers,
			setLayerVisible: () => undefined,
			getVisibleVision: () => null,
			canSeeWorld: () => canSee,
			isTokenConcealed: () => concealed,
			getVisionPerspective: () => null,
			setVisionPerspective: () => undefined,
			fitScene: () => undefined,
		};
		const store = {
			kind: options.hostKind === "module" ? ("module" as const) : ("session" as const),
			permissions: createScenePermissions(options.actor ?? PLAYER, POLICY),
			temp: {},
			subscribe: (listener: (change: SceneDocStoreChange) => void) => {
				listeners.add(listener);
				return () => listeners.delete(listener);
			},
			getMapConfig: () => config,
			getSceneId: () => "map-1",
			getDocs: mock((collection: string) => (collection === "tokens" ? tokens : [])),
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
			host: { kind: options.hostKind ?? "session", getRuleId: () => null },
		} as unknown as MapSession;

		const notifyStore = (change: SceneDocStoreChange) =>
			act(() => {
				for (const listener of [...listeners]) listener(change);
			});

		return {
			session,
			events,
			store,
			storeListenerCount: () => listeners.size,
			viewInfoSpy,
			setDestroyed: (value: boolean) => {
				destroyed = value;
			},
			ruler,
			focusOn,
			canvas,
			setToolMode: (next: MapToolMode) => {
				toolMode = next;
			},
			setCanSee: (value: boolean) => {
				canSee = value;
				act(() => events.emit("vision", undefined));
			},
			setConcealed: (value: boolean) => {
				concealed = value;
				act(() => events.emit("vision", undefined));
			},
			setHiddenLayers: (layers: readonly string[]) => {
				hiddenLayers = layers;
				act(() => events.emit("layers", { hidden: layers as never }));
			},
			setTokens: (next: TokenDoc[]) => {
				tokens = next;
				notifyStore({
					type: "docs",
					collection: "tokens",
					added: [],
					updated: next,
					removedIds: [],
				});
			},
			emitViewport: (next: MapViewInfo) => {
				viewInfo = next;
				act(() => events.emit("viewport", next));
			},
			emitDragging: (active: boolean) =>
				act(() => events.emit("token-dragging", { active })),
			resetScene: () => notifyStore({ type: "reset" }),
		};
	}

	test("renders bubbles only when enabled, tracks pan/zoom, respects fog/vision/hidden, and cleans up on scene reset", () => {
		usePlayStore.setState({ sessionId: "sess-1" });
		const h = makeSpeechSession({ actor: PLAYER });
		const view = render(<TokenSpeechHost session={h.session} />);

		// Default disabled: registers ZERO host/engine/store listeners and ignores speech
		expect(h.events.listenerCount()).toBe(0);
		expect(h.storeListenerCount()).toBe(0);
		act(() => publishLiveChatMessage(chatMessageFrame({ eventId: 20 }), "sess-1"));
		expect(view.queryByRole("status")).toBeNull();
		expect(h.focusOn).not.toHaveBeenCalled();

		// Enable bubbles only: while zero bubbles are active, pan/zoom/vision/token updates do not register listeners or call visibleTokens
		act(() => setMapSpeechSettings({ bubblesEnabled: true }));
		expect(h.events.listenerCount("viewport")).toBe(0);
		expect(h.events.listenerCount("vision")).toBe(0);
		expect(h.events.listenerCount("layers")).toBe(0);
		expect(h.events.listenerCount("token-dragging")).toBe(0);
		expect(h.storeListenerCount()).toBe(0);
		const docsCallsBeforeIdlePan = h.store.getDocs.mock.calls.length;
		h.emitViewport({
			...h.session.engine.viewInfo(),
			visible: { x: 40, y: 0, width: 1000, height: 800 },
		});
		h.setCanSee(true);
		expect(h.store.getDocs.mock.calls.length).toBe(docsCallsBeforeIdlePan);

		// Live speech with payload.message.eventId === null shows bubble without moving camera
		act(() =>
			publishLiveChatMessage(
				chatMessageFrame({ eventId: 21, dtoEventId: null, content: "我听见脚步声了。" }),
				"sess-1",
			),
		);
		const bubble = view.getByRole("status");
		expect(bubble.textContent).toContain("阿葵");
		expect(bubble.textContent).toContain("我听见脚步声了。");
		expect(h.focusOn).not.toHaveBeenCalled();
		const initialLeft = bubble.style.left;

		// Viewport pan moves bubble smoothly
		h.emitViewport({
			...h.session.engine.viewInfo(),
			visible: { x: 100, y: 0, width: 1000, height: 800 },
		});
		expect(view.getByRole("status").style.left).not.toBe(initialLeft);

		// Hiding token behind vision immediately prunes its bubble and releases idle viewport/store listeners
		h.setCanSee(false);
		expect(view.queryByRole("status")).toBeNull();
		expect(h.events.listenerCount("viewport")).toBe(0);
		expect(h.storeListenerCount()).toBe(0);

		// Hidden token or concealed token never spawns a bubble or camera follow for player
		h.setCanSee(true);
		h.setConcealed(true);
		act(() => setMapSpeechSettings({ followCamera: true }));
		act(() =>
			publishLiveChatMessage(
				chatMessageFrame({ eventId: 22, content: "隐身中低语" }),
				"sess-1",
			),
		);
		expect(view.queryByRole("status")).toBeNull();
		expect(h.focusOn).not.toHaveBeenCalled();

		// Cross-session message never spawns bubble or moves camera
		h.setConcealed(false);
		act(() =>
			publishLiveChatMessage(
				chatMessageFrame({ eventId: 220, sessionId: "sess-other", content: "串团消息" }),
				"sess-other",
			),
		);
		expect(view.queryByRole("status")).toBeNull();
		expect(h.focusOn).not.toHaveBeenCalled();

		// Restoring visibility allows bubble + camera follow
		act(() =>
			publishLiveChatMessage(
				chatMessageFrame({ eventId: 23, content: "现身！" }),
				"sess-1",
			),
		);
		expect(view.getByRole("status").textContent).toContain("现身！");
		expect(h.focusOn).toHaveBeenCalledWith({ x: 350, y: 250 }, { animate: true });

		// Switching active session clears bubbles immediately
		act(() => usePlayStore.setState({ sessionId: "sess-2" }));
		expect(view.queryByRole("status")).toBeNull();

		// Re-show in sess-2 and verify scene / floor switch clears all bubbles immediately
		act(() =>
			publishLiveChatMessage(
				chatMessageFrame({ eventId: 24, sessionId: "sess-2", content: "切层前" }),
				"sess-2",
			),
		);
		expect(view.getByRole("status").textContent).toContain("切层前");
		h.resetScene();
		expect(view.queryByRole("status")).toBeNull();

		// Turning both toggles off releases ALL engine & store listeners
		act(() => setMapSpeechSettings({ bubblesEnabled: false, followCamera: false }));
		expect(h.events.listenerCount()).toBe(0);
		expect(h.storeListenerCount()).toBe(0);

		h.ruler.dispose();
	});

	test("camera follow respects dragging, measuring, editing, and prefers-reduced-motion", () => {
		usePlayStore.setState({ sessionId: "sess-1" });
		const h = makeSpeechSession({ actor: GM });
		render(<TokenSpeechHost session={h.session} />);
		act(() => setMapSpeechSettings({ bubblesEnabled: false, followCamera: true }));

		// During token drag -> does NOT steal camera
		h.emitDragging(true);
		act(() => publishLiveChatMessage(chatMessageFrame({ eventId: 30 }), "sess-1"));
		expect(h.focusOn).not.toHaveBeenCalled();
		h.emitDragging(false);

		// During active ruler measurement -> does NOT steal camera
		h.ruler.begin({ x: 0, y: 0 });
		act(() => publishLiveChatMessage(chatMessageFrame({ eventId: 31 }), "sess-1"));
		expect(h.focusOn).not.toHaveBeenCalled();
		h.ruler.clear();

		// During edit tool mode -> does NOT steal camera
		h.setToolMode("wall");
		act(() => publishLiveChatMessage(chatMessageFrame({ eventId: 32 }), "sess-1"));
		expect(h.focusOn).not.toHaveBeenCalled();
		h.setToolMode("select");

		// Reduced motion -> animate: false
		const originalMatchMedia = window.matchMedia;
		window.matchMedia = ((query: string) => ({
			matches: query.includes("prefers-reduced-motion"),
			media: query,
			onchange: null,
			addListener: () => {},
			removeListener: () => {},
			addEventListener: () => {},
			removeEventListener: () => {},
			dispatchEvent: () => false,
		})) as typeof window.matchMedia;
		try {
			act(() => publishLiveChatMessage(chatMessageFrame({ eventId: 33 }), "sess-1"));
			expect(h.focusOn).toHaveBeenCalledWith({ x: 350, y: 250 }, { animate: false });
		} finally {
			window.matchMedia = originalMatchMedia;
		}
		h.ruler.dispose();
	});

	test("ViewPanel mounts speech switches before MapQualityControl in session maps and omits them in module editor", () => {
		const sessionHarness = makeSpeechSession({ actor: GM, hostKind: "session" });
		const view = render(<MapToolbar session={sessionHarness.session} variant="rail" />);
		fireEvent.click(view.getByRole("button", { name: "更多工具" }));
		fireEvent.click(view.getByRole("button", { name: "显示与画质" }));

		const bubbleSwitch = view.getByRole("switch", { name: "棋子发言气泡" });
		const followSwitch = view.getByRole("switch", { name: "发言时镜头跟随" });
		const qualityGroup = view.getByRole("radiogroup", { name: "地图画质" });
		expect(bubbleSwitch.getAttribute("aria-checked")).toBe("false");
		expect(followSwitch.getAttribute("aria-checked")).toBe("false");
		// Speech control sits before MapQualityControl in DOM order
		expect(
			Boolean(
				bubbleSwitch.compareDocumentPosition(qualityGroup) &
					Node.DOCUMENT_POSITION_FOLLOWING,
			),
		).toBe(true);

		fireEvent.click(bubbleSwitch);
		expect(getMapSpeechSettings()).toEqual({
			bubblesEnabled: true,
			followCamera: false,
		});
		fireEvent.click(followSwitch);
		expect(getMapSpeechSettings()).toEqual({
			bubblesEnabled: true,
			followCamera: true,
		});
		view.unmount();
		sessionHarness.ruler.dispose();

		// Module editor does not show session speech toggles
		const moduleHarness = makeSpeechSession({ actor: GM, hostKind: "module" });
		const modView = render(<MapToolbar session={moduleHarness.session} variant="rail" />);
		fireEvent.click(modView.getByRole("button", { name: "更多工具" }));
		fireEvent.click(modView.getByRole("button", { name: "显示与画质" }));
		expect(modView.queryByRole("switch", { name: "棋子发言气泡" })).toBeNull();
		moduleHarness.ruler.dispose();
	});

	test("skips viewInfo when idle, guards destroyed engines on mount and mid-flight, and recovers on new session", () => {
		usePlayStore.setState({ sessionId: "sess-1" });
		setMapSpeechSettings({ bubblesEnabled: true, followCamera: true });

		// Destroyed engine on mount: never calls viewInfo, never registers listeners, ignores speech
		const destroyedHarness = makeSpeechSession({ actor: PLAYER, destroyed: true });
		const view = render(<TokenSpeechHost session={destroyedHarness.session} />);
		expect(view.queryByRole("status")).toBeNull();
		expect(destroyedHarness.viewInfoSpy).not.toHaveBeenCalled();
		expect(destroyedHarness.events.listenerCount()).toBe(0);
		expect(destroyedHarness.storeListenerCount()).toBe(0);
		act(() =>
			publishLiveChatMessage(
				chatMessageFrame({ eventId: 40, content: "旧引擎不应触发" }),
				"sess-1",
			),
		);
		expect(destroyedHarness.viewInfoSpy).not.toHaveBeenCalled();
		expect(destroyedHarness.focusOn).not.toHaveBeenCalled();

		// Switching to a fresh live session: still does NOT call viewInfo while zero bubbles are active
		const freshHarness = makeSpeechSession({ actor: PLAYER, destroyed: false });
		view.rerender(<TokenSpeechHost session={freshHarness.session} />);
		expect(freshHarness.viewInfoSpy).not.toHaveBeenCalled();

		// Live speech works normally on fresh session
		act(() =>
			publishLiveChatMessage(
				chatMessageFrame({ eventId: 41, content: "新会话正常！" }),
				"sess-1",
			),
		);
		expect(view.getByRole("status").textContent).toContain("新会话正常！");
		expect(freshHarness.focusOn).toHaveBeenCalledWith({ x: 350, y: 250 }, { animate: true });

		// Mid-flight destroy (e.g. Vite HMR): subsequent speech, viewport/vision events and rerender do not throw or move camera
		const viewInfoCallsBeforeDestroy = freshHarness.viewInfoSpy.mock.calls.length;
		const focusCallsBeforeDestroy = freshHarness.focusOn.mock.calls.length;
		freshHarness.setDestroyed(true);
		act(() =>
			publishLiveChatMessage(
				chatMessageFrame({ eventId: 42, content: "销毁后发言" }),
				"sess-1",
			),
		);
		act(() => freshHarness.events.emit("vision", undefined));
		view.rerender(<TokenSpeechHost session={freshHarness.session} />);
		expect(view.queryByRole("status")).toBeNull();
		expect(freshHarness.viewInfoSpy.mock.calls.length).toBe(viewInfoCallsBeforeDestroy);
		expect(freshHarness.focusOn.mock.calls.length).toBe(focusCallsBeforeDestroy);
		expect(freshHarness.events.listenerCount()).toBe(0);
		expect(freshHarness.storeListenerCount()).toBe(0);

		destroyedHarness.ruler.dispose();
		freshHarness.ruler.dispose();
	});
});
