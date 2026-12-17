import { afterEach, describe, expect, mock, test } from "bun:test";
import {
	AmbientSoundDoc,
	defaultMapConfig,
	type SceneDoc,
	TokenData,
	WallDoc,
} from "@cogm/shared";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { Container } from "pixi.js";
import { ambientAudition } from "../src/features/map/ambient/ambient-audition";
import { resolveAmbientListeners } from "../src/features/map/ambient/ambient-model";
import {
	type AmbientAudioSettings,
	createAmbientLayerRenderer,
} from "../src/features/map/ambient/ambient-renderer";
import { EditPanel } from "../src/features/map/edit/edit-panel";
import { editingTools } from "../src/features/map/edit/edit-tool";
import { DisposableBag, TypedEmitter } from "../src/features/map/engine/emitter";
import type { MapRenderContext } from "../src/features/map/engine/layers";
import type { MapEngineEvents } from "../src/features/map/engine/map-engine";
import type {
	MapPointerEvent,
	MapToolContext,
	MapToolMode,
} from "../src/features/map/engine/tools";
import { sceneToScreen } from "../src/features/map/engine/view";
import type { MapSession } from "../src/features/map/map-session";
import { LevelSceneDocStore } from "../src/features/map/store/level-scene-doc-store";
import {
	createScenePermissions,
	type SceneDocStore,
	type SceneDocStoreChange,
} from "../src/features/map/store/scene-doc-store";
import { usePlayStore } from "../src/stores/play-store";

afterEach(() => {
	cleanup();
	usePlayStore.setState({
		muted: false,
		localVolume: 100,
		ambientVolume: 100,
		bgm: null,
	});
});

interface FakeVoice {
	assetId: string;
	volume: number;
	fades: number[];
	unloaded: boolean;
	callbacks: { onPlayError(): void; onUnlock(): void; onPlay(): void };
}

function makePointerEvent(
	type: string,
	init: {
		clientX?: number;
		clientY?: number;
		pointerType?: string;
		pointerId?: number;
		isPrimary?: boolean;
		button?: number;
		bubbles?: boolean;
	} = {},
): PointerEvent {
	const event = new Event(type, {
		bubbles:
			init.bubbles ?? (type !== "pointerleave" && type !== "pointerenter"),
		cancelable: true,
	});
	Object.defineProperties(event, {
		clientX: { value: init.clientX ?? 0 },
		clientY: { value: init.clientY ?? 0 },
		pointerType: { value: init.pointerType ?? "mouse" },
		pointerId: { value: init.pointerId ?? 1 },
		isPrimary: { value: init.isPrimary ?? true },
		button: { value: init.button ?? 0 },
	});
	return event as PointerEvent;
}

function createHarness(
	options: {
		kind?: "session" | "module";
		isGm?: boolean;
		toolMode?: MapToolMode;
		cameraCenter?: { x: number; y: number };
	} = {},
) {
	const events = new TypedEmitter<MapEngineEvents>();
	const sourceListeners = new Set<(c: SceneDocStoreChange) => void>();
	const audioListeners = new Set<() => void>();
	const pendingFrames: Array<() => void> = [];
	const flushFrames = () => {
		while (pendingFrames.length > 0) {
			pendingFrames.shift()!();
		}
	};

	const host = document.createElement("div");
	const canvas = document.createElement("canvas");
	const floatingPanel = document.createElement("div");
	host.appendChild(canvas);
	host.appendChild(floatingPanel);
	document.body.appendChild(host);

	const screen = { width: 800, height: 600 };
	const canvasOffset = { left: 100, top: 40 };
	let layoutReads = 0;
	canvas.getBoundingClientRect = () => {
		layoutReads += 1;
		return {
			left: canvasOffset.left,
			top: canvasOffset.top,
			right: canvasOffset.left + screen.width,
			bottom: canvasOffset.top + screen.height,
			width: screen.width,
			height: screen.height,
			x: canvasOffset.left,
			y: canvasOffset.top,
			toJSON: () => ({}),
		} as DOMRect;
	};

	const config = defaultMapConfig({
		darkness: 0.2,
		grid: {
			size: 100,
			distance: 5,
			units: "ft",
			color: "#000000",
			alpha: 0.35,
			offsetX: 0,
			offsetY: 0,
			type: "square",
		},
		levels: [{ id: "f2", name: "二楼", bottom: 10, top: 20 }],
	});
	let isGm = options.isGm ?? true;
	let mode: MapToolMode = options.toolMode ?? "sound";
	let cameraCenter = options.cameraCenter ?? { x: 400, y: 300 };
	let audioSettings: AmbientAudioSettings = {
		muted: false,
		localVolume: 100,
		ambientVolume: 100,
		bgmVolume: 100,
	};

	const sounds: SceneDoc<"ambientSounds">[] = [
		AmbientSoundDoc.parse({
			id: "s-ground",
			x: 100,
			y: 100,
			radius: 10, // 200px
			volume: 1,
			easing: true,
			walls: true,
			assetId: "asset-rain",
		}),
		AmbientSoundDoc.parse({
			id: "s-upper",
			x: 100,
			y: 100,
			radius: 10,
			volume: 0.8,
			easing: false,
			walls: false,
			assetId: "asset-wind",
			levelId: "f2",
		}),
	];
	// 位于 x=150 的阻声墙，挡住 (100,100) 到 (180,100)
	const walls: SceneDoc<"walls">[] = [
		WallDoc.parse({ id: "w1", c: [150, 0, 150, 300], sound: "normal" }),
	];
	const tokens: SceneDoc<"tokens">[] = [
		{
			...TokenData.parse({ x: 80, y: 80 }),
			id: "pc-tok",
			sort: 0,
			hidden: false,
			createdBy: null,
			characterId: "c1",
		},
	];

	const createSpy = mock(async () => ["created-id"]);
	const updateSpy = mock(async () => {});
	const removeSpy = mock(async () => {});

	const rawStore: SceneDocStore = {
		kind: options.kind ?? "session",
		temp: null,
		get permissions() {
			return createScenePermissions(
				{
					isGm,
					userId: "u1",
					seatRole: isGm ? null : "pc",
					characterId: isGm ? null : "c1",
				},
				{ allowPlayerDrawings: true },
			);
		},
		getSceneId: () => "scene-1",
		getSceneName: () => "测试场景",
		getMapConfig: () => config,
		getDocs: (collection) => {
			if (collection === "ambientSounds") return sounds as never;
			if (collection === "walls") return walls as never;
			if (collection === "tokens") return tokens as never;
			return [] as never;
		},
		getDoc: (collection, id) =>
			(rawStore.getDocs(collection) as readonly { id: string }[]).find(
				(d) => d.id === id,
			) as never,
		subscribe: (listener) => {
			sourceListeners.add(listener);
			return () => sourceListeners.delete(listener);
		},
		create: createSpy as never,
		update: updateSpy as never,
		remove: removeSpy as never,
		dispose: () => {},
	};

	const store = new LevelSceneDocStore(rawStore);
	const voices: FakeVoice[] = [];
	const openSound = (
		assetId: string,
		callbacks: { onPlayError(): void; onUnlock(): void; onPlay(): void },
	) => {
		const voice: FakeVoice = {
			assetId,
			volume: 0,
			fades: [],
			unloaded: false,
			callbacks,
		};
		voices.push(voice);
		return {
			play: () => undefined,
			volume: () => voice.volume,
			fade: (_from: number, to: number) => {
				voice.volume = to;
				voice.fades.push(to);
			},
			unload: () => {
				voice.unloaded = true;
			},
		};
	};

	let invalidates = 0;
	const engine = {
		canvas,
		config,
		events,
		get toolMode() {
			return mode;
		},
		pixi: { viewport: { scaled: 1 } },
		getSelection: () => [] as readonly string[],
		getView: () => ({ center: cameraCenter, scale: 1 }),
		viewInfo: () => ({
			view: { center: cameraCenter, scale: 1 },
			visible: {
				x: cameraCenter.x - screen.width / 2,
				y: cameraCenter.y - screen.height / 2,
				width: screen.width,
				height: screen.height,
			},
			screen,
			resolution: 1,
			quality: { tier: "high" } as never,
		}),
		nextFrame: (fn: () => void) => {
			pendingFrames.push(fn);
		},
		invalidate: () => {
			invalidates += 1;
		},
	};

	const layer = new Container();
	const bag = new DisposableBag();
	const renderer = createAmbientLayerRenderer({
		openSound,
		getAudioSettings: () => audioSettings,
		subscribeAudioSettings: (listener) => {
			audioListeners.add(listener);
			return () => audioListeners.delete(listener);
		},
		fadeMs: 1,
	});

	renderer.mount({
		engine: engine as never,
		store,
		layer,
		bag,
	} as unknown as MapRenderContext);

	const worldToClient = (world: { x: number; y: number }) => {
		const pos = sceneToScreen(world, engine.getView(), screen);
		return {
			clientX: canvasOffset.left + pos.x,
			clientY: canvasOffset.top + pos.y,
		};
	};

	return {
		canvas,
		floatingPanel,
		engine,
		store,
		layer,
		bag,
		renderer,
		voices,
		createSpy,
		updateSpy,
		removeSpy,
		flushFrames,
		layoutReads: () => layoutReads,
		resetLayoutReads: () => {
			layoutReads = 0;
		},
		invalidates: () => invalidates,
		worldToClient,
		setAudio(patch: Partial<AmbientAudioSettings>) {
			audioSettings = { ...audioSettings, ...patch };
			for (const listener of audioListeners) listener();
			flushFrames();
		},
		setToolMode(next: MapToolMode) {
			mode = next;
			events.emit("tool", { mode: next });
			flushFrames();
		},
		setIsGm(next: boolean) {
			isGm = next;
			for (const listener of sourceListeners) listener({ type: "access" });
			flushFrames();
		},
		switchScene() {
			for (const listener of sourceListeners) listener({ type: "reset" });
			flushFrames();
		},
		moveCanvasMouse(world: { x: number; y: number }) {
			const { clientX, clientY } = worldToClient(world);
			canvas.dispatchEvent(
				makePointerEvent("pointermove", {
					clientX,
					clientY,
					pointerType: "mouse",
					pointerId: 1,
					isPrimary: true,
				}),
			);
			flushFrames();
		},
		leaveCanvas() {
			canvas.dispatchEvent(
				makePointerEvent("pointerleave", {
					pointerType: "mouse",
					bubbles: false,
				}),
			);
			flushFrames();
		},
		setCameraCenter(center: { x: number; y: number }) {
			cameraCenter = center;
			events.emit("viewport", engine.viewInfo());
			flushFrames();
		},
		cleanup() {
			bag.dispose();
			renderer.destroy();
			store.dispose();
			host.remove();
		},
	};
}

describe("环境音光标试听：距离、衰减、墙体、楼层、静音与复原", () => {
	test("resolveAmbientListeners 仅 GM 且有试听坐标时覆盖听者，非 GM 绝不生效", () => {
		const token = {
			...TokenData.parse({ x: 0, y: 0 }),
			id: "t1",
			sort: 0,
			hidden: false,
			createdBy: null,
		};
		const owns = () => true;
		expect(
			resolveAmbientListeners({
				tokens: [token],
				selection: [],
				owns,
				gm: true,
				center: { x: 900, y: 900 },
				gridSize: 100,
				auditionPointer: { x: 120, y: 130 },
				allowNormalPlayback: true,
			}),
		).toEqual([{ x: 120, y: 130 }]);
		expect(
			resolveAmbientListeners({
				tokens: [token],
				selection: [],
				owns,
				gm: false,
				center: { x: 900, y: 900 },
				gridSize: 100,
				auditionPointer: { x: 120, y: 130 },
				allowNormalPlayback: true,
			}),
		).toEqual([{ x: 50, y: 50 }]);
		expect(
			resolveAmbientListeners({
				tokens: [token],
				selection: [],
				owns,
				gm: true,
				center: { x: 900, y: 900 },
				gridSize: 100,
				auditionPointer: null,
				allowNormalPlayback: false,
			}),
		).toEqual([]);
	});

	test("开启光标试听遵循距离衰减、墙体阻挡、楼层复位与隔离、静音与自动播放权限，且在移出/切模式/换场/失权时完整复原", () => {
		// 相机中心 (400, 300) 距声源 (100, 100) 为 360px > 半径 200px，同时声源仍在 800x600 画布内
		const h = createHarness({
			kind: "session",
			isGm: true,
			toolMode: "sound",
			cameraCenter: { x: 400, y: 300 },
		});
		const audition = ambientAudition(h.engine);
		audition.setUnlocked(true);
		h.flushFrames();

		// 初始关闭试听：移动鼠标不触发试听
		expect(h.voices).toHaveLength(0);
		h.moveCanvasMouse({ x: 100, y: 100 });
		expect(h.voices).toHaveLength(0);

		// 1. 开启试听并将鼠标移到声源正中 (100, 100)：全音量播放地面雨声
		audition.setEnabled(true);
		h.moveCanvasMouse({ x: 100, y: 100 });
		expect(h.voices).toHaveLength(1);
		expect(h.voices[0]?.assetId).toBe("asset-rain");
		expect(h.voices[0]?.volume).toBeCloseTo(1, 4);

		// 2. 移到距声源 100px（半径 200px 的一半），二次方衰减 -> 0.25
		h.moveCanvasMouse({ x: 100, y: 200 });
		expect(h.voices[0]?.volume).toBeCloseTo(0.25, 4);

		// 3. 移到墙体另一侧 (180, 100)：被 x=150 阻声墙挡住 -> 淡出到 0
		h.moveCanvasMouse({ x: 180, y: 100 });
		expect(h.voices[0]?.volume).toBe(0);

		// 4. 移回墙内并静音 -> 遵循本地静音降为 0；取消静音恢复
		h.moveCanvasMouse({ x: 100, y: 100 });
		expect(h.voices[0]?.volume).toBeCloseTo(1, 4);
		h.setAudio({ muted: true });
		expect(h.voices[0]?.volume).toBe(0);
		h.setAudio({ muted: false });
		expect(h.voices[0]?.volume).toBeCloseTo(1, 4);

		// 5. 浏览器 autoplay 拦截（playerror）-> 标记 blocked，unlock 后恢复
		h.voices[0]!.callbacks.onPlayError();
		expect(audition.get().blocked).toBe(true);
		h.voices[0]!.callbacks.onUnlock();
		expect(audition.get().blocked).toBe(false);

		// 6. 切到二楼：切层立刻复位 pointer 为 null 并清空地面声源，不会把旧楼层坐标残留到新楼层
		h.store.setLevelId("f2");
		h.flushFrames();
		expect(audition.get().pointer).toBeNull();
		expect(h.voices[0]?.unloaded).toBe(true);
		// 在二楼画布上重新移动鼠标后才按二楼声源（风声 0.8）试听
		h.moveCanvasMouse({ x: 100, y: 100 });
		const upperVoice = h.voices.at(-1);
		expect(upperVoice?.assetId).toBe("asset-wind");
		expect(upperVoice?.volume).toBeCloseTo(0.8, 4);

		// 7. 指针移出画布（原生 pointerleave）：立刻复位并恢复常规听者（相机在远处 -> 音量 0）
		h.leaveCanvas();
		expect(audition.get().pointer).toBeNull();
		expect(upperVoice?.volume).toBe(0);

		// 8. 切回地面并再次试听，然后切离环境音模式（select）：自动关闭试听并复原
		h.store.setLevelId(null);
		h.flushFrames();
		h.moveCanvasMouse({ x: 100, y: 100 });
		expect(h.voices.at(-1)?.volume).toBeCloseTo(1, 4);
		h.setToolMode("select");
		expect(audition.get().enabled).toBe(false);
		expect(audition.get().pointer).toBeNull();
		expect(h.voices.at(-1)?.volume).toBe(0);

		// 9. 重新进入 sound 并开启试听，随后切换场景：关闭试听并清空混音器
		h.setToolMode("sound");
		audition.setEnabled(true);
		h.moveCanvasMouse({ x: 100, y: 100 });
		const preResetVoice = h.voices.at(-1);
		expect(preResetVoice?.volume).toBeCloseTo(1, 4);
		h.switchScene();
		expect(audition.get().enabled).toBe(false);
		expect(preResetVoice?.unloaded).toBe(true);

		// 10. 失去 GM 权限：立即退出试听
		audition.setEnabled(true);
		h.moveCanvasMouse({ x: 100, y: 200 });
		h.setIsGm(false);
		expect(audition.get().enabled).toBe(false);
		expect(audition.get().pointer).toBeNull();

		// 全程绝不写入场景文档
		expect(h.createSpy).not.toHaveBeenCalled();
		expect(h.updateSpy).not.toHaveBeenCalled();
		expect(h.removeSpy).not.toHaveBeenCalled();

		h.cleanup();
	});

	test("真实 DOM 面板覆盖、Pixi globalpointermove 滞后写回、移出浏览器与窗口失焦均不残留试听位置，且不每帧读布局", () => {
		const h = createHarness({
			kind: "session",
			isGm: true,
			toolMode: "sound",
			cameraCenter: { x: 400, y: 300 },
		});
		const audition = ambientAudition(h.engine);
		const soundTool = editingTools
			.find((item) => item.mode === "sound")!
			.create({
				engine: h.engine as never,
				store: h.store,
			} as MapToolContext);

		audition.setEnabled(true);
		h.resetLayoutReads();

		// 在画布内连续移动 20 次鼠标：只在首次缓存布局，绝不在每次移动或每帧读 getBoundingClientRect
		for (let i = 0; i < 20; i += 1) {
			h.moveCanvasMouse({ x: 100 + i, y: 100 });
		}
		expect(h.layoutReads()).toBe(1);
		expect(audition.get().pointer).toEqual({ x: 119, y: 100 });
		expect(h.voices.at(-1)?.volume).toBeGreaterThan(0.5);

		// 模拟真实浏览器：鼠标从画布移入浮动环境音面板 (215, 65)
		// 1) canvas 触发原生 pointerleave
		h.leaveCanvas();
		expect(audition.get().pointer).toBeNull();
		expect(h.voices.at(-1)?.volume).toBe(0);

		// 2) 浮动面板收到原生 pointermove，且 Pixi globalpointermove 在 pointerleave 后滞后发射 engine "pointer" 与 tool.onPointerMove
		const panelClient = h.worldToClient({ x: 215, y: 65 });
		h.floatingPanel.dispatchEvent(
			makePointerEvent("pointermove", {
				clientX: panelClient.clientX,
				clientY: panelClient.clientY,
				pointerType: "mouse",
			}),
		);
		h.engine.events.emit("pointer", {
			world: { x: 215, y: 65 },
			screen: { x: 215, y: 65 },
		});
		soundTool.onPointerMove?.({
			world: { x: 215, y: 65 },
			screen: { x: 215, y: 65 },
			button: 0,
			buttons: 0,
			pointerId: 1,
			pointerType: "mouse",
			isPrimary: true,
			shiftKey: false,
			ctrlKey: false,
			altKey: false,
			metaKey: false,
		} as unknown as MapPointerEvent);
		h.flushFrames();

		// 必须保持 null，绝不能被面板位置 (215, 65) 再次写回
		expect(audition.get().pointer).toBeNull();
		expect(h.voices.at(-1)?.volume).toBe(0);

		// 3) 鼠标回到画布后移出浏览器 / 切换窗口（window blur）：立即清空并恢复音量
		h.moveCanvasMouse({ x: 100, y: 100 });
		expect(audition.get().pointer).toEqual({ x: 100, y: 100 });
		expect(h.voices.at(-1)?.volume).toBeCloseTo(1, 4);
		window.dispatchEvent(new Event("blur"));
		h.flushFrames();
		expect(audition.get().pointer).toBeNull();
		expect(h.voices.at(-1)?.volume).toBe(0);

		// 4) 画布外坐标的 pointermove（例如捕获或边缘越界）也必须复位为 null
		h.moveCanvasMouse({ x: 100, y: 100 });
		expect(audition.get().pointer).toEqual({ x: 100, y: 100 });
		h.canvas.dispatchEvent(
			makePointerEvent("pointermove", {
				clientX: 10, // < canvasOffset.left (100)
				clientY: 10,
				pointerType: "mouse",
			}),
		);
		h.flushFrames();
		expect(audition.get().pointer).toBeNull();
		expect(h.voices.at(-1)?.volume).toBe(0);

		soundTool.deactivate?.();
		h.cleanup();
	});

	test("模组编辑器中默认静音，仅 GM 开启试听且指针在画布内时播放", () => {
		const h = createHarness({
			kind: "module",
			isGm: true,
			toolMode: "sound",
			cameraCenter: { x: 100, y: 100 },
		});
		const audition = ambientAudition(h.engine);
		audition.setUnlocked(true);
		h.setCameraCenter({ x: 100, y: 100 });
		expect(h.voices).toHaveLength(0);

		audition.setEnabled(true);
		h.moveCanvasMouse({ x: 100, y: 100 });
		expect(h.voices).toHaveLength(1);
		expect(h.voices[0]?.volume).toBeCloseTo(1, 4);

		h.leaveCanvas();
		expect(h.voices[0]?.volume).toBe(0);
		h.cleanup();
	});

	test("触控按下拖动与释放：原生 canvas 追踪临时听者、松手/多指/取消立刻复位，EditTool 绝不放置或修改声源", () => {
		const h = createHarness({
			kind: "session",
			isGm: true,
			toolMode: "sound",
			cameraCenter: { x: 400, y: 300 },
		});
		const audition = ambientAudition(h.engine);
		const soundTool = editingTools
			.find((item) => item.mode === "sound")!
			.create({
				engine: h.engine as never,
				store: h.store,
			} as MapToolContext);

		audition.setEnabled(true);

		const startClient = h.worldToClient({ x: 100, y: 100 });
		h.canvas.dispatchEvent(
			makePointerEvent("pointerdown", {
				...startClient,
				pointerType: "touch",
				pointerId: 7,
				isPrimary: true,
			}),
		);
		expect(
			soundTool.onPointerDown?.({
				world: { x: 100, y: 100 },
				screen: { x: 100, y: 100 },
				button: 0,
				buttons: 1,
				pointerId: 7,
				pointerType: "touch",
				isPrimary: true,
				shiftKey: false,
				ctrlKey: false,
				altKey: false,
				metaKey: false,
			} as unknown as MapPointerEvent),
		).toBe(true);
		h.flushFrames();
		expect(audition.get().pointer).toEqual({ x: 100, y: 100 });
		expect(h.voices.at(-1)?.volume).toBeCloseTo(1, 4);

		const moveClient = h.worldToClient({ x: 100, y: 200 });
		h.canvas.dispatchEvent(
			makePointerEvent("pointermove", {
				...moveClient,
				pointerType: "touch",
				pointerId: 7,
				isPrimary: true,
			}),
		);
		h.flushFrames();
		expect(audition.get().pointer).toEqual({ x: 100, y: 200 });
		expect(h.voices.at(-1)?.volume).toBeCloseTo(0.25, 4);

		// 触控在 window 释放：立即复位听者并恢复音量
		window.dispatchEvent(
			makePointerEvent("pointerup", {
				...moveClient,
				pointerType: "touch",
				pointerId: 7,
				isPrimary: true,
			}),
		);
		soundTool.onPointerUp?.({
			world: { x: 100, y: 200 },
			screen: { x: 100, y: 200 },
			button: 0,
			buttons: 0,
			pointerId: 7,
			pointerType: "touch",
			isPrimary: true,
			shiftKey: false,
			ctrlKey: false,
			altKey: false,
			metaKey: false,
		} as unknown as MapPointerEvent);
		h.flushFrames();
		expect(audition.get().pointer).toBeNull();
		expect(h.voices.at(-1)?.volume).toBe(0);

		// 多指捏合（isPrimary: false）打断触控试听
		h.canvas.dispatchEvent(
			makePointerEvent("pointerdown", {
				...startClient,
				pointerType: "touch",
				pointerId: 8,
				isPrimary: true,
			}),
		);
		h.flushFrames();
		expect(audition.get().pointer).toEqual({ x: 100, y: 100 });
		h.canvas.dispatchEvent(
			makePointerEvent("pointerdown", {
				...moveClient,
				pointerType: "touch",
				pointerId: 9,
				isPrimary: false,
			}),
		);
		h.flushFrames();
		expect(audition.get().pointer).toBeNull();

		expect(h.createSpy).not.toHaveBeenCalled();
		expect(h.updateSpy).not.toHaveBeenCalled();
		expect(h.removeSpy).not.toHaveBeenCalled();

		soundTool.deactivate?.();
		expect(audition.get().enabled).toBe(false);
		h.cleanup();
	});

	test("EditPanel 环境音面板提供 GM 试听开关与静音/拦截状态反馈，非 GM 不可见", () => {
		const h = createHarness({ kind: "session", isGm: true, toolMode: "sound" });
		const session = {
			engine: h.engine,
			store: h.store,
		} as unknown as MapSession;

		const view = render(<EditPanel session={session} mode="sound" />);
		const toggle = view.getByRole("button", { name: "光标试听" });
		expect(toggle.getAttribute("aria-pressed")).toBe("false");

		fireEvent.click(toggle);
		expect(toggle.getAttribute("aria-pressed")).toBe("true");
		expect(ambientAudition(h.engine).get().enabled).toBe(true);
		expect(view.getByRole("status").textContent).toContain("移动鼠标");

		act(() => {
			h.moveCanvasMouse({ x: 100, y: 100 });
		});
		expect(view.getByRole("status").textContent).toContain("正在试听指针位置");

		act(() => {
			usePlayStore.setState({ muted: true });
		});
		expect(view.getByRole("status").textContent).toContain("静音");

		fireEvent.click(toggle);
		expect(toggle.getAttribute("aria-pressed")).toBe("false");
		expect(ambientAudition(h.engine).get().enabled).toBe(false);

		cleanup();
		h.setIsGm(false);
		const playerView = render(<EditPanel session={session} mode="sound" />);
		expect(playerView.container.textContent).toBe("");
		h.cleanup();
	});
});
