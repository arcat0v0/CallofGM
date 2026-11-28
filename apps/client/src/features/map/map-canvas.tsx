import { ImageOff } from "lucide-react";
import { type DragEvent, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/shared/empty-state";
import { SchemeIsland } from "@/components/shared/scheme-island";
import { Spinner } from "@/components/ui/loading-indicator";
import { t, useI18nVersion } from "@/i18n";
import { errorText } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { getRuleComponent } from "@/rules/registry";
import { useMapQualityStore } from "@/stores/map-quality-store";
import { usePlayStore } from "@/stores/play-store";
import type { BackgroundStatus, MapEngine } from "./engine/map-engine";
import {
	readDeviceSignals,
	resolveQualityTier,
} from "./engine/quality";
import type { ViewState } from "./engine/view";
import { MeasureHudHost } from "./hud/measure-hud-host";
import { TokenHudHost } from "./hud/token-hud-host";
import { MapControls } from "./map-controls";
import { type MapSession, MapSessionProvider } from "./map-session";
import { NoteViewerHost } from "./notes/note-viewer-host";
import { createPlayStoreSceneToolsDeps } from "./scene-tools/play-bindings";
import { SceneToolDock } from "./scene-tools/scene-tool-dock";
import type { SceneDocStore } from "./store/scene-doc-store";
import { createPlayStoreCharacterSource } from "./tokens/character-source";
import {
	decodeTokenSource,
	placeToken,
	TOKEN_SOURCE_MIME,
} from "./tokens/placement-actions";

type CanvasStatus = {
	background: BackgroundStatus;
	failed: boolean;
};

const INITIAL_STATUS: CanvasStatus = { background: "idle", failed: false };

function isAbortError(error: unknown): boolean {
	return error instanceof DOMException && error.name === "AbortError";
}

/**
 * 团内地图画布：把 `MapEngine` 挂到一个宿主元素上。
 * PixiJS 与引擎代码按需动态加载，只有进入地图场景才会下载。
 *
 * 引擎创建是异步的：effect 清理时先中止，创建完成后再销毁，因此 StrictMode 的双挂载
 * 不会泄漏 WebGL 上下文。切换画质档会重建引擎，并沿用上次的视角。
 */
function MapCanvas({ className }: { className?: string }) {
	useI18nVersion();
	const hostRef = useRef<HTMLDivElement>(null);
	const lastView = useRef<ViewState | undefined>(undefined);
	const preference = useMapQualityStore((state) => state.preference);
	const tier = useMemo(
		() => resolveQualityTier(preference, readDeviceSignals()),
		[preference],
	);
	const [status, setStatus] = useState<CanvasStatus>(INITIAL_STATUS);
	const [session, setSession] = useState<MapSession | null>(null);

	useEffect(() => {
		const host = hostRef.current;
		if (!host) {
			return;
		}
		const controller = new AbortController();
		let engine: MapEngine | null = null;
		let store: SceneDocStore | null = null;
		let disposeTokens: (() => void) | null = null;
		let disposeMeasure: (() => void) | null = null;
		let disposeSceneTools: (() => void) | null = null;
		setStatus(INITIAL_STATUS);
		setSession(null);

		void (async () => {
			try {
				const [
					{ MapEngine },
					{ SessionSceneDocStore },
					{ createTokenFeature },
					{ createMeasureFeature },
					{ createSceneToolsFeature },
				] = await Promise.all([
					import("./engine/map-engine"),
					import("./store/session-scene-doc-store"),
					import("./tokens"),
					import("./measure"),
					import("./scene-tools"),
				]);
				if (controller.signal.aborted) {
					return;
				}
				store = new SessionSceneDocStore();
				const tokens = createTokenFeature({
					characters: createPlayStoreCharacterSource(usePlayStore),
					getRule: getRuleComponent,
					getSessionRule: () => getRuleComponent(usePlayStore.getState().ruleId),
				});
				disposeTokens = tokens.dispose;
				const measure = createMeasureFeature({
					store,
					getPolicy: () =>
						getRuleComponent(usePlayStore.getState().ruleId)?.measurementPolicy ??
						null,
					onError: (error) => toast.error(errorText(error, "map.template.failed")),
				});
				disposeMeasure = measure.dispose;
				const sceneTools = createSceneToolsFeature(
					createPlayStoreSceneToolsDeps(usePlayStore),
				);
				disposeSceneTools = sceneTools.dispose;
				const created = await MapEngine.create(host, {
					store,
					quality: tier,
					initialView: lastView.current,
					signal: controller.signal,
					renderers: [
						tokens.renderer,
						...measure.renderers,
						...sceneTools.renderers,
					],
					tools: [tokens.tool, ...measure.tools, ...sceneTools.tools],
				});
				if (controller.signal.aborted) {
					created.destroy();
					return;
				}
				engine = created;
				setSession({
					engine: created,
					store,
					selectSettings: tokens.settings,
					measure: measure.handle,
					sceneTools: sceneTools.settings,
				});
				setStatus((current) => ({
					...current,
					background: created.backgroundStatus,
				}));
				created.events.on("viewport", (info) => {
					lastView.current = info.view;
				});
				created.events.on("background", ({ status: background }) => {
					setStatus((current) => ({ ...current, background }));
					if (background === "error") {
						toast.error(t("map.backgroundFailed"));
					}
				});
				created.events.on("error", ({ fatal }) => {
					if (fatal) {
						setStatus((current) => ({ ...current, failed: true }));
					}
				});
			} catch (error) {
				if (!isAbortError(error) && !controller.signal.aborted) {
					setStatus((current) => ({ ...current, failed: true }));
				}
			}
		})();

		return () => {
			controller.abort();
			setSession(null);
			engine?.destroy();
			disposeMeasure?.();
			disposeTokens?.();
			disposeSceneTools?.();
			store?.dispose();
		};
	}, [tier]);

	/** 把资料库 / 团内人物条目拖到地图上放置（GM；Shift 放下时不吸附网格） */
	async function onDrop(event: DragEvent<HTMLDivElement>) {
		const raw = event.dataTransfer.getData(TOKEN_SOURCE_MIME);
		if (!session || !raw) {
			return;
		}
		event.preventDefault();
		const source = decodeTokenSource(raw);
		if (!source || !session.store.permissions.isGm) {
			return;
		}
		try {
			await placeToken(session, source, {
				point: session.engine.clientToScene(event.clientX, event.clientY),
				snap: !event.shiftKey,
			});
		} catch (error) {
			toast.error(errorText(error, "map.place.failed"));
		}
	}

	return (
		<SchemeIsland>
			<div
				className={cn("relative size-full overflow-hidden select-none", className)}
			>
				<div
					ref={hostRef}
					data-slot="map-canvas"
					className="absolute inset-0 touch-none [&>canvas]:block [&>canvas]:outline-none"
					onDragOver={(event) => {
						if (event.dataTransfer.types.includes(TOKEN_SOURCE_MIME)) {
							event.preventDefault();
							event.dataTransfer.dropEffect = "copy";
						}
					}}
					onDrop={(event) => void onDrop(event)}
				/>
				<MapSessionProvider value={session}>
					<div className="pointer-events-none absolute inset-0 overflow-hidden">
						<MapControls />
						<SceneToolDock />
						<TokenHudHost />
						<MeasureHudHost />
						<NoteViewerHost />
					</div>
				</MapSessionProvider>
				{status.background === "loading" && !status.failed ? (
					<div className="pointer-events-none absolute inset-0 grid place-items-center">
						<Spinner label={t("map.loading")} />
					</div>
				) : null}
				{status.failed ? (
					<div className="absolute inset-0 grid place-items-center p-6">
						<EmptyState
							icon={ImageOff}
							title={t("map.loadFailed")}
							description={t("map.loadFailedDescription")}
						/>
					</div>
				) : null}
			</div>
		</SchemeIsland>
	);
}

export { MapCanvas };
