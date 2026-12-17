import { resolveLevelInitialView, type SceneLevelId } from "@cogm/shared";
import {
	Eye,
	Image as ImageIcon,
	ImageOff,
	Layers,
	Maximize2,
	RefreshCw,
	RotateCcw,
	X,
	ZoomIn,
	ZoomOut,
} from "lucide-react";
import {
	type ComponentType,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/loading-indicator";
import {
	createPrivatePreviewEnvironment,
	loadPrivateMapPreview,
	type PrivateMapPreviewData,
	type PrivateMapPreviewTarget,
} from "@/features/map/host/private-preview-host";
import { MapCanvas, type MapCanvasProps } from "@/features/map/map-canvas";
import type { MapSession } from "@/features/map/map-session";
import { createPlayStoreCharacterSource } from "@/features/map/tokens/character-source";
import { LevelSelect } from "@/features/map/toolbar/level-select";
import { t } from "@/i18n";
import { api, mediaUrl } from "@/lib/api";
import { errorText } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { usePlayStore } from "@/stores/play-store";
import type { SceneOption } from "./scene-options";

const ZOOM_STEP = 1.25;

type LoadState =
	| { status: "idle" }
	| { status: "loading"; key: string }
	| { status: "ready"; key: string; data: PrivateMapPreviewData }
	| { status: "error"; key: string; message: string };

function isAbortError(error: unknown): boolean {
	return error instanceof DOMException && error.name === "AbortError";
}

function sourceLabel(scene: SceneOption): string {
	if (scene.kind === "stage") return t("gm.workbench.sceneModuleStage");
	if (scene.source === "session") return t("gm.workbench.sessionMap");
	return t(
		scene.source === "copy"
			? "gm.workbench.sceneSavedMap"
			: "gm.workbench.sceneModuleMap",
	);
}

function previewRequestFor(
	target: SceneOption,
	sessionId: string | null,
): { key: string; request: PrivateMapPreviewTarget } | null {
	if (target.kind !== "map") {
		return null;
	}
	if (target.command.sessionSceneId) {
		if (!sessionId) {
			return null;
		}
		return {
			key: `session:${sessionId}:${target.command.sessionSceneId}`,
			request: {
				kind: "session-map",
				sessionId,
				sessionSceneId: target.command.sessionSceneId,
			},
		};
	}
	if (!target.command.sceneId) {
		return null;
	}
	return {
		key: `module:${target.command.sceneId}`,
		request: {
			kind: "module-map",
			sceneId: target.command.sceneId,
			name: target.name,
			map: target.map ?? null,
		},
	};
}

function targetIsNowActive(
	target: SceneOption,
	activeSceneId: string | null,
	activeSessionSceneId: string | null,
): boolean {
	if (target.command.sessionSceneId) {
		return (
			activeSessionSceneId !== null &&
			target.command.sessionSceneId === activeSessionSceneId
		);
	}
	return (
		activeSceneId !== null &&
		target.command.sceneId !== undefined &&
		target.command.sceneId === activeSceneId
	);
}

export interface ScenePrivatePreviewDialogProps {
	target: SceneOption | null;
	sessionId: string | null;
	ruleId: string | null;
	isGm: boolean;
	activeSceneId: string | null;
	activeSessionSceneId: string | null;
	activeSceneName: string | null;
	onClose: () => void;
	/** 测试可注入请求函数或替身画布，缺省使用真实 `api` 与 `MapCanvas` */
	request?: <T>(path: string, init?: RequestInit) => Promise<T>;
	MapCanvasComponent?: ComponentType<MapCanvasProps>;
}

/**
 * GM 独立只读大图预览弹窗：
 * - 地图场景挂载隔离的 `MapCanvas`（`host.kind === "preview"`，`controls={false}`），支持平移缩放与楼层切换；
 * - 舞台场景提供清晰的大图背景预览与无图兜底；
 * - 绝不切全团、不创建副本、不写探索/历史、不污染活动会话。
 */
export function ScenePrivatePreviewDialog({
	target,
	sessionId,
	ruleId,
	isGm,
	activeSceneId,
	activeSessionSceneId,
	activeSceneName,
	onClose,
	request = api,
	MapCanvasComponent = MapCanvas,
}: ScenePrivatePreviewDialogProps) {
	const [loadState, setLoadState] = useState<LoadState>({ status: "idle" });
	const [attempt, setAttempt] = useState(0);
	const [mapSession, setMapSession] = useState<MapSession | null>(null);
	const [levelId, setLevelId] = useState<SceneLevelId>(null);
	const [zoomPercent, setZoomPercent] = useState<number | null>(null);
	const [failedStageUrl, setFailedStageUrl] = useState<string | null>(null);
	const requestSeq = useRef(0);
	const open = target !== null && isGm;

	// 仅在预览目标变化时决定拉取目标，避免实时广播刷新目录时重置当前预览。
	const mapSpec = useMemo(
		() => (open && target ? previewRequestFor(target, sessionId) : null),
		[open, target, sessionId],
	);

	// 失去 GM 权限或切换团时立刻退出并清理预览状态。
	const previousSessionId = useRef(sessionId);
	useEffect(() => {
		const sessionChanged = previousSessionId.current !== sessionId;
		previousSessionId.current = sessionId;
		if (target && (!isGm || sessionChanged)) {
			onClose();
		}
	}, [isGm, onClose, sessionId, target]);

	useEffect(() => {
		requestSeq.current += 1;
		const seq = requestSeq.current;
		setMapSession(null);
		setLevelId(null);
		setZoomPercent(null);

		if (!open || !target) {
			setLoadState({ status: "idle" });
			return;
		}
		if (target.kind !== "map") {
			setLoadState({ status: "idle" });
			return;
		}
		if (!mapSpec) {
			setLoadState({
				status: "error",
				key: `invalid:${target.id}`,
				message: t("map.privateView.loadFailed"),
			});
			return;
		}

		const controller = new AbortController();
		setLoadState({ status: "loading", key: mapSpec.key });
		void (async () => {
			try {
				const data = await loadPrivateMapPreview(mapSpec.request, {
					signal: controller.signal,
					request,
				});
				if (controller.signal.aborted || requestSeq.current !== seq) {
					return;
				}
				setLoadState({ status: "ready", key: mapSpec.key, data });
			} catch (error) {
				if (
					controller.signal.aborted ||
					isAbortError(error) ||
					requestSeq.current !== seq
				) {
					return;
				}
				setLoadState({
					status: "error",
					key: mapSpec.key,
					message: errorText(error, "map.privateView.loadFailed"),
				});
			}
		})();

		return () => {
			controller.abort();
		};
	}, [attempt, mapSpec, open, request, target]);

	const readyData = loadState.status === "ready" ? loadState.data : null;
	const readyKey = loadState.status === "ready" ? loadState.key : null;

	const environment = useMemo(() => {
		if (!readyData) {
			return null;
		}
		return createPrivatePreviewEnvironment({
			data: readyData,
			ruleId,
			characters:
				readyData.sourceKind === "session-map"
					? createPlayStoreCharacterSource(usePlayStore)
					: null,
		});
	}, [readyData, ruleId]);

	const handleSession = useCallback((next: MapSession | null) => {
		setMapSession(next);
		if (!next) {
			setLevelId(null);
			setZoomPercent(null);
			return;
		}
		setLevelId(next.store.getLevelId?.() ?? null);
		setZoomPercent(Math.round(next.engine.getView().scale * 100));
	}, []);

	useEffect(() => {
		if (!mapSession) {
			return;
		}
		const offViewport = mapSession.engine.events.on("viewport", (info) => {
			setZoomPercent(Math.round(info.view.scale * 100));
		});
		const offStore = mapSession.store.subscribe((change) => {
			if (change.type === "reset") {
				setLevelId(mapSession.store.getLevelId?.() ?? null);
			}
		});
		return () => {
			offViewport();
			offStore();
		};
	}, [mapSession]);

	if (!open || !target) {
		return null;
	}

	const displayName = readyData?.name ?? target.name;
	const nowActive = targetIsNowActive(
		target,
		activeSceneId,
		activeSessionSceneId,
	);
	const levels = readyData?.config.levels ?? [];
	const initialView = readyData
		? resolveLevelInitialView(readyData.config, levelId)
		: undefined;
	const stageBgUrl =
		target.kind === "stage" ? mediaUrl(target.thumbnail) : null;
	const stageImageBroken =
		stageBgUrl !== null && failedStageUrl === stageBgUrl;

	function zoomBy(factor: number) {
		if (!mapSession) return;
		const view = mapSession.engine.getView();
		mapSession.engine.setView({
			center: view.center,
			scale: view.scale * factor,
		});
	}

	function selectLevel(next: SceneLevelId | undefined) {
		const normalized = next ?? null;
		mapSession?.store.setLevelId?.(normalized);
		setLevelId(mapSession?.store.getLevelId?.() ?? normalized);
	}

	return (
		<Dialog
			open={open}
			onOpenChange={(nextOpen) => {
				if (!nextOpen) {
					onClose();
				}
			}}
		>
			<DialogContent
				data-scheme-island="dark"
				data-slot="gm-scene-private-preview"
				showCloseButton={false}
				className="bg-md-surface-container-lowest border-md-outline-variant/60 flex h-[calc(100dvh-1rem)] max-h-[calc(100dvh-1rem)] w-[calc(100vw-1rem)] max-w-[min(96vw,1440px)] flex-col gap-0 overflow-hidden p-0! sm:h-[calc(100dvh-2rem)] sm:max-h-[calc(100dvh-2rem)] sm:w-[calc(100vw-2rem)]"
			>
				<header className="bg-md-surface-container-low/95 border-md-outline-variant/50 flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-3 py-2.5 sm:px-4">
					<div className="flex min-w-0 flex-1 flex-col gap-1">
						<div className="flex min-w-0 flex-wrap items-center gap-2">
							<span
								role="status"
								className="bg-md-tertiary-container border-md-tertiary/45 text-md-on-tertiary-container inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-label-small-emph"
							>
								<Eye className="size-3.5" aria-hidden="true" />
								{t("map.privateView.badge")}
							</span>
							<DialogTitle className="min-w-0 truncate text-title-medium-emph">
								{displayName}
							</DialogTitle>
							<span className="bg-md-surface-container-high text-md-on-surface-variant shrink-0 rounded-full px-2 py-0.5 text-label-small">
								{sourceLabel(target)}
							</span>
						</div>
						<DialogDescription className="text-md-on-surface-variant flex flex-wrap items-center gap-x-2 gap-y-0.5 text-label-medium">
							<span>{t("map.privateView.readonlyHint")}</span>
							{activeSceneName ? (
								<span className="text-md-secondary truncate">
									{t("map.privateView.activeScene", { name: activeSceneName })}
								</span>
							) : null}
						</DialogDescription>
					</div>

					<Button
						type="button"
						variant="tonal"
						size="sm"
						className="h-9 shrink-0 gap-1.5 px-3 max-lg:h-11"
						onClick={onClose}
					>
						<X className="size-4" aria-hidden="true" />
						{t("map.privateView.exit")}
					</Button>
				</header>

				{nowActive ? (
					<div
						role="status"
						className="bg-md-secondary-container/85 border-md-secondary/40 text-md-on-secondary-container shrink-0 border-b px-3 py-1.5 text-label-medium sm:px-4"
					>
						{t("map.privateView.nowActiveNotice")}
					</div>
				) : null}

				<div className="bg-md-surface-container-lowest relative min-h-0 flex-1 overflow-hidden">
					{target.kind === "stage" ? (
						<div className="relative grid size-full place-items-center overflow-hidden p-3 sm:p-6">
							{stageBgUrl && !stageImageBroken ? (
								<img
									src={stageBgUrl}
									alt={t("map.privateView.stageAlt", { name: displayName })}
									className="max-h-full max-w-full rounded-lg object-contain shadow-overlay"
									onError={() => setFailedStageUrl(stageBgUrl)}
								/>
							) : (
								<EmptyState
									icon={stageImageBroken ? ImageOff : ImageIcon}
									title={displayName}
									description={t(
										stageImageBroken
											? "map.privateView.stageImageFailed"
											: "map.privateView.stageNoBackground",
									)}
								/>
							)}
						</div>
					) : loadState.status === "loading" || loadState.status === "idle" ? (
						<div className="grid size-full place-items-center p-6">
							<Spinner label={t("map.privateView.loading")} />
						</div>
					) : loadState.status === "error" || !environment || !readyKey ? (
						<div className="grid size-full place-items-center p-6">
							<EmptyState
								icon={ImageOff}
								title={t("map.privateView.loadFailed")}
								description={
									loadState.status === "error" &&
									loadState.message !== t("map.privateView.loadFailed")
										? loadState.message
										: undefined
								}
								action={
									<div className="flex flex-wrap items-center justify-center gap-2">
										<Button
											type="button"
											variant="primary"
											size="sm"
											className="max-lg:h-11"
											onClick={() => setAttempt((count) => count + 1)}
										>
											<RefreshCw className="size-4" aria-hidden="true" />
											{t("map.privateView.retry")}
										</Button>
										<Button
											type="button"
											variant="tertiary"
											size="sm"
											className="max-lg:h-11"
											onClick={onClose}
										>
											{t("map.privateView.exit")}
										</Button>
									</div>
								}
							/>
						</div>
					) : (
						<MapCanvasComponent
							key={readyKey}
							environment={environment}
							controls={false}
							onSession={handleSession}
						>
							<div className="pointer-events-none absolute inset-x-3 bottom-3 z-20 flex flex-wrap items-end justify-between gap-2 sm:inset-x-4 sm:bottom-4">
								<span className="stage-glass text-md-on-surface-variant hidden rounded-full px-3 py-1.5 text-label-small sm:inline-flex">
									{t("map.privateView.panZoomHint")}
								</span>
								<div
									data-slot="gm-private-preview-controls"
									className="stage-glass pointer-events-auto ml-auto flex max-w-full flex-wrap items-center gap-1 rounded-xl p-1.5 shadow-overlay"
								>
									{levels.length > 0 ? (
										<div className="flex items-center gap-1 pr-1">
											<Layers
												className="text-md-on-surface-variant ml-1 size-4 shrink-0"
												aria-hidden="true"
											/>
											<LevelSelect
												label={t("map.level.current")}
												className="h-9 min-w-28 bg-md-surface-container-high/85 text-label-medium max-lg:h-11"
												levels={levels}
												value={levelId}
												onChange={selectLevel}
											/>
										</div>
									) : null}
									<Button
										type="button"
										variant="ghost"
										size="icon-sm"
										className="size-9 max-lg:size-11"
										aria-label={t("map.privateView.zoomOut")}
										title={t("map.privateView.zoomOut")}
										disabled={!mapSession}
										onClick={() => zoomBy(1 / ZOOM_STEP)}
									>
										<ZoomOut className="size-4" />
									</Button>
									{zoomPercent !== null ? (
										<span
											aria-live="off"
											className="text-md-on-surface min-w-11 text-center text-label-medium tabular-nums"
										>
											{zoomPercent}%
										</span>
									) : null}
									<Button
										type="button"
										variant="ghost"
										size="icon-sm"
										className="size-9 max-lg:size-11"
										aria-label={t("map.privateView.zoomIn")}
										title={t("map.privateView.zoomIn")}
										disabled={!mapSession}
										onClick={() => zoomBy(ZOOM_STEP)}
									>
										<ZoomIn className="size-4" />
									</Button>
									<Button
										type="button"
										variant="tertiary"
										size="sm"
										className="h-9 gap-1 px-2.5 max-lg:h-11"
										disabled={!mapSession}
										onClick={() => mapSession?.engine.fitScene()}
									>
										<Maximize2 className="size-4" aria-hidden="true" />
										<span className={cn("max-[380px]:sr-only")}>
											{t("map.privateView.fitScene")}
										</span>
									</Button>
									{initialView ? (
										<Button
											type="button"
											variant="ghost"
											size="sm"
											className="h-9 gap-1 px-2.5 max-lg:h-11"
											disabled={!mapSession}
											onClick={() =>
												mapSession?.engine.setView({
													center: { x: initialView.x, y: initialView.y },
													scale: initialView.scale,
												})
											}
										>
											<RotateCcw className="size-4" aria-hidden="true" />
											<span className="max-sm:sr-only">
												{t("map.privateView.initialView")}
											</span>
										</Button>
									) : null}
								</div>
							</div>
						</MapCanvasComponent>
					)}
				</div>
			</DialogContent>
		</Dialog>
	);
}
