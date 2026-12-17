import type { MapPoint } from "@cogm/shared";
import { Howl } from "howler";
import { Graphics } from "pixi.js";
import { mediaUrl } from "@/lib/api";
import { effectiveVolume } from "@/lib/local-volume";
import { usePlayStore } from "@/stores/play-store";
import type {
	MapLayerRenderer,
	MapLayerRendererRegistration,
	MapRenderContext,
} from "../engine/layers";
import { screenToScene } from "../engine/view";
import {
	activeAuditionPointer,
	ambientAudition,
	canAuditionAmbient,
} from "./ambient-audition";
import { type AmbientSoundHandle, AmbientMixer } from "./ambient-mixer";
import { AmbientField, resolveAmbientListeners } from "./ambient-model";

export interface AmbientAudioSettings {
	muted: boolean;
	localVolume: number;
	ambientVolume: number;
	bgmVolume: number;
}

export interface AmbientLayerRendererDeps {
	openSound?: (
		assetId: string,
		callbacks: { onPlayError(): void; onUnlock(): void; onPlay(): void },
	) => AmbientSoundHandle;
	getAudioSettings?: () => AmbientAudioSettings;
	subscribeAudioSettings?: (listener: () => void) => () => void;
	fadeMs?: number;
}

const NOOP_HANDLE: AmbientSoundHandle = {
	play: () => undefined,
	volume: () => 0,
	fade: () => undefined,
	unload: () => undefined,
};

function defaultOpenSound(
	assetId: string,
	callbacks: { onPlayError(): void; onUnlock(): void; onPlay(): void },
): AmbientSoundHandle {
	const src = mediaUrl(assetId);
	if (!src) {
		return NOOP_HANDLE;
	}
	const howl = new Howl({
		src: [src],
		format: ["mp3"],
		loop: true,
		volume: 0,
	});
	howl.on("play", () => callbacks.onPlay());
	howl.on("playerror", () => {
		callbacks.onPlayError();
		howl.once("unlock", () => {
			callbacks.onUnlock();
			howl.play();
		});
	});
	return howl;
}

function readPlayAudioSettings(): AmbientAudioSettings {
	const { muted, localVolume, ambientVolume, bgm } = usePlayStore.getState();
	return {
		muted,
		localVolume,
		ambientVolume,
		bgmVolume: bgm?.volume ?? 100,
	};
}

function subscribePlayAudioSettings(listener: () => void): () => void {
	return usePlayStore.subscribe((next, previous) => {
		if (
			next.bgm?.volume !== previous.bgm?.volume ||
			next.muted !== previous.muted ||
			next.localVolume !== previous.localVolume ||
			next.ambientVolume !== previous.ambientVolume
		) {
			listener();
		}
	});
}

export function createAmbientLayerRenderer(
	deps: AmbientLayerRendererDeps = {},
): MapLayerRenderer {
	const field = new AmbientField();
	let auditionStore: ReturnType<typeof ambientAudition> | null = null;
	const openSound = deps.openSound ?? defaultOpenSound;
	const mixer = new AmbientMixer(
		(assetId) =>
			openSound(assetId, {
				onPlayError: () => auditionStore?.setBlocked(true),
				onUnlock: () => auditionStore?.setUnlocked(true),
				onPlay: () => auditionStore?.setBlocked(false),
			}),
		deps.fadeMs,
	);
	const marker = new Graphics({ label: "ambient-audition-listener" });
	marker.eventMode = "none";
	let destroyed = false;
	let scheduled = false;
	let hasMarker = false;

	return {
		mount({ engine, store, layer, bag }: MapRenderContext) {
			if (store.kind !== "session" && store.kind !== "module") {
				return;
			}
			const audition = ambientAudition(engine);
			auditionStore = audition;
			layer.addChild(marker);

			const canvas = engine.canvas;
			let cachedRect: {
				left: number;
				top: number;
				width: number;
				height: number;
			} | null = null;
			let activeTouchPointerId: number | null = null;

			const readCanvasRect = () => {
				if (!canvas) {
					return null;
				}
				const rect = canvas.getBoundingClientRect();
				cachedRect = {
					left: rect.left,
					top: rect.top,
					width: rect.width,
					height: rect.height,
				};
				return cachedRect;
			};

			const invalidateCanvasRect = () => {
				cachedRect = null;
			};

			const clearAuditionPointer = () => {
				activeTouchPointerId = null;
				audition.setPointer(null);
			};

			const pointerToScene = (event: PointerEvent): MapPoint | null => {
				const rect = cachedRect ?? readCanvasRect();
				if (!rect || rect.width <= 0 || rect.height <= 0) {
					return null;
				}
				const x = event.clientX - rect.left;
				const y = event.clientY - rect.top;
				if (x < 0 || y < 0 || x > rect.width || y > rect.height) {
					return null;
				}
				const viewScreen =
					typeof engine.viewInfo === "function"
						? engine.viewInfo().screen
						: null;
				const screen =
					viewScreen && viewScreen.width > 0 && viewScreen.height > 0
						? viewScreen
						: { width: rect.width, height: rect.height };
				return screenToScene({ x, y }, engine.getView(), screen);
			};

			const getAudio = deps.getAudioSettings ?? readPlayAudioSettings;
			const subscribeAudio =
				deps.subscribeAudioSettings ?? subscribePlayAudioSettings;

			const paintMarker = (
				pointer: { x: number; y: number } | null,
				activeCount: number,
			) => {
				if (!pointer) {
					if (hasMarker) {
						marker.clear();
						hasMarker = false;
						engine.invalidate();
					}
					return;
				}
				const scale = Math.max(0.0001, engine.getView().scale);
				const unit = 1 / scale;
				const accent = activeCount > 0 ? 0x93d0ff : 0x9aa4b2;
				marker.clear();
				marker
					.circle(pointer.x, pointer.y, 14 * unit)
					.stroke({ width: 1.5 * unit, color: accent, alpha: 0.45 })
					.circle(pointer.x, pointer.y, 8 * unit)
					.stroke({ width: 2 * unit, color: accent, alpha: 0.9 })
					.circle(pointer.x, pointer.y, 3 * unit)
					.fill({ color: accent, alpha: 0.95 });
				hasMarker = true;
				engine.invalidate();
			};

			const reconcile = () => {
				if (destroyed) {
					return;
				}
				const { config } = engine;
				const gm = store.permissions.isGm;
				const mode = engine.toolMode;
				const state = audition.get();
				if (state.enabled && !canAuditionAmbient(gm, mode)) {
					audition.reset();
				}
				const currentState = audition.get();
				const pointer = activeAuditionPointer(currentState, gm, mode);
				const listeners = resolveAmbientListeners({
					tokens: store.getDocs("tokens"),
					selection: engine.getSelection(),
					owns: (token) => store.permissions.ownsToken(token),
					gm,
					center: engine.getView().center,
					gridSize: config.grid.size,
					auditionPointer: pointer,
					allowNormalPlayback: store.kind === "session",
				});
				const audio = getAudio();
				const broadcastVolume =
					store.kind === "session" ? audio.bgmVolume : 100;
				const mix =
					(effectiveVolume({
						broadcastVolume,
						localVolume: audio.localVolume,
						muted: audio.muted,
						isGm: gm,
					}) *
						audio.ambientVolume) /
					100;
				const sources =
					currentState.unlocked && mix > 0 && listeners.length > 0
						? field.gains(
								config,
								store.getDocs("ambientSounds"),
								store.getDocs("walls"),
								listeners,
								gm,
							)
						: [];
				mixer.update(sources, mix);
				paintMarker(pointer, sources.length);
			};

			const schedule = () => {
				if (scheduled || destroyed) {
					return;
				}
				scheduled = true;
				engine.nextFrame(() => {
					scheduled = false;
					if (!destroyed) {
						reconcile();
					}
				});
			};

			const gesture = () => {
				audition.setUnlocked(true);
				reconcile();
			};
			const events = ["pointerdown", "keydown"] as const;
			if (
				typeof navigator !== "undefined" &&
				navigator.userActivation?.hasBeenActive
			) {
				audition.setUnlocked(true);
			}
			for (const event of events) {
				window.addEventListener(event, gesture, { once: true });
			}
			bag.add(() => {
				for (const event of events) {
					window.removeEventListener(event, gesture);
				}
			});

			bag.add(
				audition.subscribe(() => {
					if (!audition.get().enabled) {
						activeTouchPointerId = null;
					}
					schedule();
				}),
			);

			// 仅以原生 canvas pointer 事件和 window blur/触控释放作为试听听者唯一写入源：
			// 不订阅 Pixi globalpointermove / engine "pointer"，避免鼠标移入浮动面板或移出浏览器后被再次写回；
			// 布局矩形仅在 pointerenter / pointerdown 或尺寸变更后懒读取，不在每次 pointermove 或每帧触发布局。
			const onCanvasPointerEnter = (event: PointerEvent) => {
				if (event.target !== canvas || !audition.get().enabled) {
					return;
				}
				if (!canAuditionAmbient(store.permissions.isGm, engine.toolMode)) {
					activeTouchPointerId = null;
					audition.reset();
					return;
				}
				readCanvasRect();
				if (event.pointerType === "mouse" && event.isPrimary) {
					audition.setPointer(pointerToScene(event));
				}
			};
			const onCanvasPointerDown = (event: PointerEvent) => {
				if (event.target !== canvas || !audition.get().enabled) {
					return;
				}
				if (!canAuditionAmbient(store.permissions.isGm, engine.toolMode)) {
					activeTouchPointerId = null;
					audition.reset();
					return;
				}
				if (!event.isPrimary) {
					clearAuditionPointer();
					return;
				}
				if (event.pointerType === "mouse" && event.button !== 0) {
					return;
				}
				readCanvasRect();
				audition.setUnlocked(true);
				if (event.pointerType === "touch") {
					activeTouchPointerId = event.pointerId;
				}
				audition.setPointer(pointerToScene(event));
			};
			const onCanvasPointerMove = (event: PointerEvent) => {
				if (!audition.get().enabled) {
					return;
				}
				if (!canAuditionAmbient(store.permissions.isGm, engine.toolMode)) {
					activeTouchPointerId = null;
					audition.reset();
					return;
				}
				if (event.target !== canvas) {
					clearAuditionPointer();
					return;
				}
				if (event.pointerType === "touch") {
					if (activeTouchPointerId !== event.pointerId) {
						return;
					}
					audition.setPointer(pointerToScene(event));
					return;
				}
				if (!event.isPrimary) {
					return;
				}
				audition.setPointer(pointerToScene(event));
			};
			const onCanvasPointerLeave = () => {
				clearAuditionPointer();
			};
			const onWindowPointerEnd = (event: PointerEvent) => {
				if (
					event.pointerType === "touch" ||
					(activeTouchPointerId !== null &&
						event.pointerId === activeTouchPointerId)
				) {
					clearAuditionPointer();
				}
			};
			const onWindowBlur = () => {
				clearAuditionPointer();
			};
			const onVisibilityChange = () => {
				if (document.hidden) {
					clearAuditionPointer();
				}
			};

			if (canvas) {
				canvas.addEventListener("pointerenter", onCanvasPointerEnter);
				canvas.addEventListener("pointerdown", onCanvasPointerDown);
				canvas.addEventListener("pointermove", onCanvasPointerMove);
				canvas.addEventListener("pointerleave", onCanvasPointerLeave);
				canvas.addEventListener("pointercancel", onCanvasPointerLeave);
				canvas.addEventListener("touchcancel", onCanvasPointerLeave);
				if (typeof ResizeObserver !== "undefined") {
					const observer = new ResizeObserver(invalidateCanvasRect);
					observer.observe(canvas);
					bag.add(() => observer.disconnect());
				}
				bag.add(() => {
					canvas.removeEventListener("pointerenter", onCanvasPointerEnter);
					canvas.removeEventListener("pointerdown", onCanvasPointerDown);
					canvas.removeEventListener("pointermove", onCanvasPointerMove);
					canvas.removeEventListener("pointerleave", onCanvasPointerLeave);
					canvas.removeEventListener("pointercancel", onCanvasPointerLeave);
					canvas.removeEventListener("touchcancel", onCanvasPointerLeave);
				});
			}
			window.addEventListener("pointerup", onWindowPointerEnd);
			window.addEventListener("pointercancel", onWindowPointerEnd);
			window.addEventListener("blur", onWindowBlur);
			window.addEventListener("resize", invalidateCanvasRect);
			document.addEventListener("visibilitychange", onVisibilityChange);
			bag.add(() => {
				window.removeEventListener("pointerup", onWindowPointerEnd);
				window.removeEventListener("pointercancel", onWindowPointerEnd);
				window.removeEventListener("blur", onWindowBlur);
				window.removeEventListener("resize", invalidateCanvasRect);
				document.removeEventListener("visibilitychange", onVisibilityChange);
			});

			bag.add(
				engine.events.on("tool", ({ mode }) => {
					if (mode !== "sound" && audition.get().enabled) {
						activeTouchPointerId = null;
						audition.reset();
					}
					schedule();
				}),
			);
			bag.add(
				store.subscribe((change) => {
					if (change.type === "reset") {
						activeTouchPointerId = null;
						if (change.levelChanged) {
							audition.setPointer(null);
						} else {
							audition.reset();
						}
						mixer.clear();
						schedule();
						return;
					}
					if (change.type === "access") {
						if (!store.permissions.isGm && audition.get().enabled) {
							activeTouchPointerId = null;
							audition.reset();
						}
						schedule();
						return;
					}
					if (
						change.type !== "docs" ||
						["tokens", "ambientSounds", "walls"].includes(change.collection)
					) {
						schedule();
					}
				}),
			);
			bag.add(engine.events.on("selection", schedule));
			bag.add(
				engine.events.on("viewport", () => {
					if (
						activeAuditionPointer(
							audition.get(),
							store.permissions.isGm,
							engine.toolMode,
						) ||
						(store.permissions.isGm && engine.getSelection().length === 0)
					) {
						schedule();
					}
				}),
			);
			bag.add(subscribeAudio(schedule));
			schedule();
		},
		destroy() {
			destroyed = true;
			auditionStore?.reset();
			auditionStore = null;
			mixer.clear();
			marker.destroy();
		},
	};
}

export const ambientRenderer: MapLayerRendererRegistration = {
	id: "ambient-sound",
	layer: "controls",
	create: () => createAmbientLayerRenderer(),
};
