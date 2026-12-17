import { tokenCenter } from "@cogm/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePlayStore } from "@/stores/play-store";
import type { MapViewInfo } from "../engine/layers";
import { gridFromConfig } from "../engine/renderers/grid-lines";
import type { MapSession } from "../map-session";
import { tokenPixelSize } from "../tokens/token-geometry";
import { visibleTokens } from "../tokens/visible-tokens";
import {
	type LiveTokenSpeechEvent,
	subscribeLiveTokenSpeech,
} from "./live-speech-bus";
import {
	type ActiveSpeechBubble,
	findSpeechToken,
	formatSpeechBubbleText,
	placeSpeechBubble,
	prefersReducedMotion,
	shouldAutoFollowCamera,
	speechBubbleDurationMs,
	upsertSpeechBubble,
} from "./speech-model";
import {
	getMapSpeechSettings,
	useMapSpeechSettings,
} from "./speech-settings";

/**
 * 团内地图棋子发言气泡与可选镜头跟随宿主（挂载于 MapCanvas 内，仅实时团内地图启用）：
 * - 只监听实时公开角色演绎发言，绝不回放历史/快照/待审/私密消息；
 * - 按当前楼层可见棋子匹配，严格遵守视野、手动迷雾、隐形与隐藏图层；
 * - 气泡跟随视口平移缩放并避让边缘，自动超时清理；切图/切楼层/权限变化立即清理；
 * - 镜头跟随仅作用于本机，拖动/测量/编辑时不抢镜头，遵从减少动态效果偏好。
 */
export function TokenSpeechHost({ session }: { session: MapSession }) {
	const { engine, store, measure } = session;
	const isSession = session.host.kind === "session";
	const activeSessionId = usePlayStore((state) => state.sessionId);
	const settings = useMapSpeechSettings();
	const [bubbles, setBubbles] = useState<ActiveSpeechBubble[]>([]);
	const [viewInfo, setViewInfo] = useState<MapViewInfo | null>(null);
	const [, setVersion] = useState(0);

	const timersRef = useRef(new Map<string, ReturnType<typeof setTimeout>>());
	const draggingRef = useRef(false);
	const pointerActiveRef = useRef(false);

	const alive = !engine.isDestroyed;
	const enabled = alive && isSession && (settings.bubblesEnabled || settings.followCamera);
	const hasBubbles = alive && isSession && settings.bubblesEnabled && bubbles.length > 0;

	const clearAllTimers = useCallback(() => {
		for (const timer of timersRef.current.values()) {
			clearTimeout(timer);
		}
		timersRef.current.clear();
	}, []);

	const clearAllBubbles = useCallback(() => {
		clearAllTimers();
		setBubbles((current) => (current.length === 0 ? current : []));
	}, [clearAllTimers]);

	const pruneInvisibleBubbles = useCallback(() => {
		if (engine.isDestroyed) {
			clearAllBubbles();
			return;
		}
		const visibleIds = new Set(
			visibleTokens(engine, store).map((token) => token.id),
		);
		setBubbles((current) => {
			if (current.length === 0) {
				return current;
			}
			const next = current.filter((bubble) => visibleIds.has(bubble.tokenId));
			if (next.length === current.length) {
				return current;
			}
			for (const bubble of current) {
				if (!visibleIds.has(bubble.tokenId)) {
					const timer = timersRef.current.get(bubble.id);
					if (timer !== undefined) {
						clearTimeout(timer);
						timersRef.current.delete(bubble.id);
					}
				}
			}
			return next;
		});
	}, [engine, store, clearAllBubbles]);

	// 关闭气泡开关、切团、引擎销毁或切换地图会话时立即清除所有残留气泡与定时器
	useEffect(() => {
		if (!alive || !isSession || !settings.bubblesEnabled) {
			clearAllBubbles();
		}
	}, [alive, isSession, settings.bubblesEnabled, clearAllBubbles]);

	useEffect(() => {
		clearAllBubbles();
		setViewInfo(null);
	}, [session, activeSessionId, clearAllBubbles]);

	useEffect(() => clearAllTimers, [clearAllTimers]);

	// 仅在启用镜头跟随且引擎未销毁时注册交互保护监听，两项都关闭时零宿主监听
	useEffect(() => {
		if (!alive || !isSession || !settings.followCamera || engine.isDestroyed) {
			draggingRef.current = false;
			pointerActiveRef.current = false;
			return;
		}
		const offDragging = engine.events.on("token-dragging", ({ active }) => {
			draggingRef.current = active;
		});
		const canvas = engine.canvas;
		const onPointerDown = () => {
			pointerActiveRef.current = true;
		};
		const onPointerEnd = () => {
			pointerActiveRef.current = false;
		};
		canvas?.addEventListener("pointerdown", onPointerDown, { passive: true });
		window.addEventListener("pointerup", onPointerEnd, { passive: true });
		window.addEventListener("pointercancel", onPointerEnd, { passive: true });
		window.addEventListener("blur", onPointerEnd);

		return () => {
			offDragging();
			canvas?.removeEventListener("pointerdown", onPointerDown);
			window.removeEventListener("pointerup", onPointerEnd);
			window.removeEventListener("pointercancel", onPointerEnd);
			window.removeEventListener("blur", onPointerEnd);
			draggingRef.current = false;
			pointerActiveRef.current = false;
		};
	}, [engine, alive, isSession, settings.followCamera]);

	// 仅在有活跃气泡且引擎未销毁时跟踪视口、视野、图层与文档变化，避免空闲时读取视口或重算 visibleTokens
	useEffect(() => {
		if (!hasBubbles || engine.isDestroyed) {
			setViewInfo(null);
			return;
		}
		setViewInfo(engine.viewInfo());
		const offViewport = engine.events.on("viewport", (info) => {
			if (!engine.isDestroyed) {
				setViewInfo(info);
			}
		});
		const offVision = engine.events.on("vision", () => {
			pruneInvisibleBubbles();
		});
		const offLayers = engine.events.on("layers", () => {
			pruneInvisibleBubbles();
		});
		const offStore = store.subscribe((change) => {
			if (engine.isDestroyed) {
				clearAllBubbles();
				return;
			}
			if (change.type === "reset") {
				clearAllBubbles();
				return;
			}
			if (
				change.type === "access" ||
				(change.type === "docs" && change.collection === "fogReveals")
			) {
				pruneInvisibleBubbles();
				return;
			}
			if (change.type === "docs" && change.collection === "tokens") {
				pruneInvisibleBubbles();
				setVersion((v) => v + 1);
			}
		});

		return () => {
			offViewport();
			offVision();
			offLayers();
			offStore();
		};
	}, [engine, store, hasBubbles, clearAllBubbles, pruneInvisibleBubbles]);

	// 仅在至少开启一项能力且引擎未销毁时订阅团内实时公开演绎发言，并强制校验当前团 sessionId
	useEffect(() => {
		if (!enabled || engine.isDestroyed) {
			return;
		}
		const handleSpeech = (speech: LiveTokenSpeechEvent) => {
			if (engine.isDestroyed) {
				return;
			}
			const currentSessionId = usePlayStore.getState().sessionId;
			if (!currentSessionId || speech.sessionId !== currentSessionId) {
				return;
			}
			const liveSettings = getMapSpeechSettings();
			if (!liveSettings.bubblesEnabled && !liveSettings.followCamera) {
				return;
			}
			const visible = visibleTokens(engine, store);
			const token = findSpeechToken(visible, speech.characterId);
			if (!token) {
				return;
			}
			if (liveSettings.bubblesEnabled) {
				const text = formatSpeechBubbleText(speech.content);
				if (text.length > 0) {
					const now = Date.now();
					const duration = speechBubbleDurationMs(text);
					const nextBubble: ActiveSpeechBubble = {
						id: `${speech.id}:${speech.eventId}`,
						tokenId: token.id,
						characterId: speech.characterId,
						speakerName: speech.speakerName || token.name,
						text,
						createdAt: now,
						expiresAt: now + duration,
					};
					setViewInfo(engine.viewInfo());
					setBubbles((current) => {
						const next = upsertSpeechBubble(current, nextBubble);
						const keptIds = new Set(next.map((item) => item.id));
						for (const [id, timer] of [...timersRef.current.entries()]) {
							if (!keptIds.has(id)) {
								clearTimeout(timer);
								timersRef.current.delete(id);
							}
						}
						return next;
					});
					const existing = timersRef.current.get(nextBubble.id);
					if (existing !== undefined) {
						clearTimeout(existing);
					}
					const timer = setTimeout(() => {
						timersRef.current.delete(nextBubble.id);
						setBubbles((current) =>
							current.filter((item) => item.id !== nextBubble.id),
						);
					}, duration);
					timersRef.current.set(nextBubble.id, timer);
				}
			}
			if (
				!engine.isDestroyed &&
				shouldAutoFollowCamera({
					enabled: liveSettings.followCamera,
					toolMode: engine.toolMode,
					tokenDragging: draggingRef.current,
					pointerActive: pointerActiveRef.current,
					rulerActive: measure.ruler.getSnapshot().phase !== "idle",
				})
			) {
				const gridSize = gridFromConfig(engine.config.grid).size;
				engine.focusOn(tokenCenter(token, gridSize), {
					animate: !prefersReducedMotion(),
				});
			}
		};
		return subscribeLiveTokenSpeech(handleSpeech);
	}, [enabled, engine, store, measure]);

	if (!hasBubbles || engine.isDestroyed) {
		return null;
	}

	const activeViewInfo = viewInfo ?? engine.viewInfo();
	const gridSize = gridFromConfig(engine.config.grid).size;
	const visibleById = new Map(
		visibleTokens(engine, store).map((token) => [token.id, token]),
	);

	return (
		<div
			data-slot="token-speech-layer"
			aria-live="polite"
			className="pointer-events-none absolute inset-0 z-10 overflow-hidden"
		>
			{bubbles.map((bubble) => {
				const token = visibleById.get(bubble.tokenId);
				if (!token) {
					return null;
				}
				const size = tokenPixelSize(token, gridSize);
				const center = tokenCenter(token, gridSize);
				const layout = placeSpeechBubble({
					tokenCenter: center,
					tokenSize: size,
					view: activeViewInfo,
				});
				if (!layout.visible) {
					return null;
				}
				return (
					<div
						key={bubble.id}
						role="status"
						data-slot="token-speech-bubble"
						data-token-id={bubble.tokenId}
						data-side={layout.side}
						style={{
							left: `${layout.left}px`,
							top: `${layout.top}px`,
							width: `${layout.width}px`,
						}}
						className="stage-glass shadow-overlay border-md-outline-variant/40 text-md-on-surface animate-in fade-in pointer-events-none absolute rounded-xl border px-3 py-2 duration-200 motion-reduce:animate-none"
					>
						{bubble.speakerName ? (
							<p className="text-md-primary text-label-small-emph truncate">
								{bubble.speakerName}
							</p>
						) : null}
						<p className="text-body-small line-clamp-3 leading-snug break-words">
							{bubble.text}
						</p>
						<span
							aria-hidden
							style={{ left: `${layout.tailLeft}px` }}
							className={
								layout.side === "above"
									? "bg-md-surface-container-low border-md-outline-variant/40 absolute -bottom-1.5 size-3 -translate-x-1/2 rotate-45 border-r border-b"
									: "bg-md-surface-container-low border-md-outline-variant/40 absolute -top-1.5 size-3 -translate-x-1/2 rotate-45 border-t border-l"
							}
						/>
					</div>
				);
			})}
		</div>
	);
}
