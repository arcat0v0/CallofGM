import { LevelSceneDocStore } from "./store/level-scene-doc-store";
import { ImageOff } from "lucide-react";
import {
	type ReactNode,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/shared/empty-state";
import { SchemeIsland } from "@/components/shared/scheme-island";
import { Spinner } from "@/components/ui/loading-indicator";
import { t, useI18nVersion } from "@/i18n";
import { errorText } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { getRuleComponent } from "@/rules/registry";
import { useMapQualityStore } from "@/stores/map-quality-store";
import { setActiveMapSession } from "./active-session";
import type { MapLayerId } from "./engine/layers";
import type { BackgroundStatus, MapEngine } from "./engine/map-engine";
import {
	readDeviceSignals,
	resolveQualityTier,
} from "./engine/quality";
import { gridFromConfig } from "./engine/renderers/grid-lines";
import type { ViewState } from "./engine/view";
import { createSessionEnvironment } from "./host/session-host";
import type { MapEnvironment } from "./host/types";
import { TokenHudHost } from "./hud/token-hud-host";
import type { MapToolbarVariant } from "./layout/map-layout";
import { type MapSession, MapSessionProvider } from "./map-session";
import { NoteViewerHost } from "./notes/note-viewer-host";
import {
	pickSelectableElement,
	type SelectableElement,
	type SelectableElements,
} from "./selection/element-picker";
import { TokenSpeechHost } from "./speech/token-speech-host";
import type { SceneDocStore } from "./store/scene-doc-store";
import { MapToolbar } from "./toolbar/map-toolbar";
import type { MapToolbarCapabilities } from "./toolbar/toolbar-model";
import { SharedTargetViewerPill } from "./tokens/shared-target-pill";
import { useTurnHighlightSync } from "./turn/turn-sync";
import { visibleTokens } from "./tokens/visible-tokens";
import { tokenDropHandlers } from "./placement/token-drag";

type CanvasStatus = {
	background: BackgroundStatus;
	failed: boolean;
};

const INITIAL_STATUS: CanvasStatus = { background: "idle", failed: false };

function isAbortError(error: unknown): boolean {
	return error instanceof DOMException && error.name === "AbortError";
}

export interface MapCanvasProps {
	className?: string;
	/** 工具栏形态：竖条（桌面，缺省）/ 底部抽屉（手机竖屏） */
	variant?: MapToolbarVariant;
	/** 工具栏能力配置；缺省按权限给出全部 */
	capabilities?: MapToolbarCapabilities;
	/** 铺在画布之上、HUD 之下的内容（立绘等）；不拦截指针 */
	portraits?: ReactNode;
	/** 浮在地图底部的内容（演绎发言的浮动对话框），由工具栏负责避让 */
	dialogue?: ReactNode;
	/**
	 * 数据存储、规则与面板适配器；缺省为团内环境（play store）。
	 * 模组编辑器与向导预览传入自己的环境；同一个环境对象在画布存活期间要保持稳定。
	 */
	environment?: MapEnvironment;
	/** 是否显示工具栏 / token HUD / 笔记查看器（向导预览只要地图本身） */
	controls?: boolean;
	/** 画布覆盖层里的额外内容（在 `MapSession` 上下文内渲染） */
	children?: ReactNode;
	/** 引擎就绪 / 销毁时通知（供画布之外的面板拿到 `MapSession`） */
	onSession?: (session: MapSession | null) => void;
}

/**
 * 地图画布：把 `MapEngine` 挂到一个宿主元素上（团内与模组编辑器共用，差异全在 `environment`）。
 * PixiJS 与引擎代码按需动态加载，只有进入地图场景才会下载。
 *
 * 引擎创建是异步的：effect 清理时先中止，创建完成后再销毁，因此 StrictMode 的双挂载
 * 不会泄漏 WebGL 上下文。切换画质档会重建引擎，并沿用上次的视角。
 */
function MapCanvas({
	className,
	variant = "rail",
	capabilities,
	portraits,
	dialogue,
	environment,
	controls = true,
	children,
	onSession,
}: MapCanvasProps) {
	useI18nVersion();
	const env = useMemo(
		() => environment ?? createSessionEnvironment(),
		[environment],
	);
	const isSession = env.host.kind === "session";
	const isPreview = env.host.kind === "preview";
	const onSessionRef = useRef(onSession);
	onSessionRef.current = onSession;
	const hostRef = useRef<HTMLDivElement>(null);
	const lastView = useRef<ViewState | undefined>(undefined);
	const lastHiddenLayers = useRef<readonly MapLayerId[]>([]);
	const preference = useMapQualityStore((state) => state.preference);
	const tier = useMemo(
		() => resolveQualityTier(preference, readDeviceSignals()),
		[preference],
	);
	const [status, setStatus] = useState<CanvasStatus>(INITIAL_STATUS);
	const [session, setSession] = useState<MapSession | null>(null);
	// 回合追踪与「当前地图会话」只属于团内；模组编辑器没有回合，也不该占用全局的活动会话
	useTurnHighlightSync(isSession ? session : null);

	// 回合追踪器等画布之外的面板经它拿到引擎（点击参战者平移）
	useEffect(() => {
		if (!isSession) {
			return;
		}
		setActiveMapSession(session);
		return () => setActiveMapSession(null);
	}, [session, isSession]);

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
		onSessionRef.current?.(null);

		void (async () => {
			try {
				const [
					{ MapEngine },
					{ createTokenFeature },
					{ createMeasureFeature },
					{ createSceneToolsFeature },
					{ visionRenderer },
					{ lightingRenderer },
					{ editingRenderer },
					{ ambientRenderer },
					{ createEditingTools },
					{ mapEditing },
					{ RegionTool, regionSettings },
				] = await Promise.all([
					import("./engine/map-engine"),
					import("./tokens"),
					import("./measure"),
					import("./scene-tools"),
					import("./vision/vision-renderer"),
					import("./lighting/light-renderer"),
					import("./edit/edit-renderer"),
					import("./ambient/ambient-renderer"),
					import("./edit/edit-tool"),
					import("./edit/edit-state"),
					import("./regions/region-tool"),
				]);
				if (controller.signal.aborted) {
					return;
				}
				const createdStore = new LevelSceneDocStore(await env.createStore());
				store = createdStore;
				if (controller.signal.aborted) {
					return;
				}
				let clearElementSelections = () => {};
				let selectElement = (_element: SelectableElement) => {};
				const elements: SelectableElements = {
					pick: (point) => {
						if (!engine) {
							return null;
						}
						const config = createdStore.getMapConfig();
						if (!config) {
							return null;
						}
						return pickSelectableElement({
							store: createdStore,
							grid: gridFromConfig(config.grid),
							scale: engine.getView().scale,
							hiddenLayers: engine.getHiddenLayers(),
							tokens: visibleTokens(engine, createdStore),
							point,
							includeControls: engine.toolMode === "select",
							fogEnabled: config.fog.enabled,
						});
					},
					clear: () => clearElementSelections(),
					select: (element) => selectElement(element),
				};
				const measure = createMeasureFeature({
					store: createdStore,
					getPolicy: () =>
						getRuleComponent(env.host.getRuleId())?.measurementPolicy ?? null,
					onError: (error) => toast.error(errorText(error, "map.template.failed")),
					elements,
				});
				disposeMeasure = measure.dispose;
				const sceneTools = createSceneToolsFeature({
					...env.sceneTools,
					elements,
				});
				disposeSceneTools = sceneTools.dispose;
				clearElementSelections = () => {
					const templateSnapshot = measure.handle.templates.getSnapshot();
					if (templateSnapshot.pending !== null) {
						measure.handle.templates.setPending(null);
					}
					if (templateSnapshot.selectedId !== null) {
						measure.handle.templates.select(null);
					}
					if (sceneTools.settings.drawing.selectedId !== null) {
						sceneTools.settings.drawing.update({ selectedId: null });
					}
					if (sceneTools.settings.tile.selectedId !== null) {
						sceneTools.settings.tile.update({ selectedId: null });
					}
					if (sceneTools.settings.note.selectedId !== null) {
						sceneTools.settings.note.update({ selectedId: null });
					}
					if (sceneTools.settings.fog.selectedId !== null) {
						sceneTools.settings.fog.update({ selectedId: null });
					}
					if (engine) {
						const editing = mapEditing(engine);
						const editingState = editing.get();
						if (
							editingState.selected.size > 0 ||
							editingState.sourceId !== null ||
							editingState.start !== null ||
							editingState.pointer !== null
						) {
							editing.set({
								selected: new Set(),
								sourceId: null,
								start: null,
								pointer: null,
							});
						}
						const regions = regionSettings(engine);
						const regionState = regions.get();
						if (regionState.selected !== null || regionState.points.length > 0) {
							regions.set({ selected: null, points: [] });
						}
					}
				};
				selectElement = (element) => {
					clearElementSelections();
					switch (element.collection) {
						case "templates":
							measure.handle.templates.select(element.id);
							break;
						case "drawings":
							sceneTools.settings.drawing.update({
								shape: "select",
								selectedId: element.id,
							});
							break;
						case "tiles":
							sceneTools.settings.tile.update({ selectedId: element.id });
							break;
						case "notes":
							sceneTools.settings.note.update({ selectedId: element.id });
							sceneTools.settings.note.requestOpen(element.id);
							break;
						case "walls":
							if (engine) {
								mapEditing(engine).set({
									wallAction: "select",
									selected: new Set([element.id]),
									sourceId: null,
									start: null,
									pointer: null,
									wallDragFrom: null,
								});
							}
							break;
						case "lights":
						case "ambientSounds":
							if (engine) {
								mapEditing(engine).set({
									sourceId: element.id,
									selected: new Set(),
									start: null,
									pointer: null,
									wallDragFrom: null,
								});
							}
							break;
						case "regions":
							if (engine) {
								regionSettings(engine).set({
									mode: "select",
									selected: element.id,
									points: [],
								});
							}
							break;
						case "fogReveals":
							sceneTools.settings.fog.update({ selectedId: element.id });
							break;
						case "tokens":
							break;
					}
				};
				const tokens = createTokenFeature({
					characters: env.characters,
					getRule: getRuleComponent,
					getSessionRule: () => getRuleComponent(env.host.getRuleId()),
					ownHolderKey: env.sceneTools.ownHolderKey,
					elements,
				});
				disposeTokens = tokens.dispose;
				const created = await MapEngine.create(host, {
					store: createdStore,
					quality: tier,
					initialView: lastView.current,
					hiddenLayers: lastHiddenLayers.current,
					signal: controller.signal,
					renderers: [
						tokens.renderer,
						...(isSession && !isPreview ? [tokens.sharedTargetRenderer] : []),
						...measure.renderers,
						...sceneTools.renderers,
						visionRenderer(isPreview ? undefined : env.exploration, () => getRuleComponent(env.host.getRuleId())?.senses, env.characters ? {
							read: (token) => {
								const character = token.characterId ? env.characters?.get(token.characterId) : undefined;
								const rule = character && getRuleComponent(character.ruleId);
								if (!rule?.senses?.invisibleStatuses?.length || character?.state == null) return [];
								return rule.statusEffects?.activeIds(character.state) ?? [];
							},
							subscribe: (listener) => env.characters!.subscribe(listener),
						} : undefined),
						lightingRenderer,
						...(isPreview ? [] : [editingRenderer, ambientRenderer]),
						...(env.extensions?.renderers ?? []),
					],
					tools: isPreview
						? [...(env.extensions?.tools ?? [])]
						: [
								tokens.tool,
								...(isSession ? [tokens.targetTool] : []),
								...measure.tools,
								...sceneTools.tools,
								...createEditingTools(elements),
								{
									mode: "region",
									create: (context) => new RegionTool(context, elements),
								},
								...(env.extensions?.tools ?? []),
							],
				});
				if (controller.signal.aborted) {
					created.destroy();
					return;
				}
				engine = created;
				const next: MapSession = {
					engine: created,
					store: createdStore,
					selectSettings: tokens.settings,
					measure: measure.handle,
					sceneTools: sceneTools.settings,
					turnHighlight: tokens.turnHighlight,
					...(isSession && !isPreview
						? { sharedTargets: tokens.sharedTargets }
						: {}),
					host: env.host,
				};
				setSession(next);
				onSessionRef.current?.(next);
				setStatus((current) => ({
					...current,
					background: created.backgroundStatus,
				}));
				created.events.on("viewport", (info) => {
					lastView.current = info.view;
				});
				created.events.on("layers", ({ hidden }) => {
					lastHiddenLayers.current = hidden;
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
			onSessionRef.current?.(null);
			engine?.destroy();
			disposeMeasure?.();
			disposeTokens?.();
			disposeSceneTools?.();
			store?.dispose();
		};
	}, [tier, env]);

	const allowDrop =
		controls && !isPreview && (capabilities?.panels?.includes("place") ?? true);

	return (
		<SchemeIsland>
			<div
				className={cn("relative size-full overflow-hidden select-none", className)}
			>
				<div
					ref={hostRef}
					data-slot="map-canvas"
					className="absolute inset-0 touch-none [&>canvas]:block [&>canvas]:outline-none"
					{...tokenDropHandlers(allowDrop ? session : null)}
				/>
				<MapSessionProvider value={session}>
					{portraits ? (
						<div className="pointer-events-none absolute inset-0 isolate overflow-hidden">
							{portraits}
						</div>
					) : null}
					<div className="pointer-events-none absolute inset-0 overflow-hidden">
						{controls ? (
							<>
								{session ? (
									<MapToolbar
										session={session}
										variant={variant}
										capabilities={capabilities}
										floating={dialogue}
									/>
								) : null}
								<TokenHudHost />
								<NoteViewerHost />
								{isSession && !isPreview && session ? (
									<>
										<TokenSpeechHost session={session} />
										<SharedTargetViewerPill
											session={session}
											ownHolderKey={env.sceneTools.ownHolderKey}
										/>
									</>
								) : null}
							</>
						) : null}
						{children}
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
