import type { MapConfig, ModuleDto, SceneDto } from "@cogm/shared";
import { Link } from "@tanstack/react-router";
import { ChevronLeft, Grid3x3, Map as MapIcon } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/loading-indicator";
import { type AlignFeature, createAlignFeature } from "@/features/map/align";
import {
	createModuleEnvironment,
	createModuleMapHost,
	ModuleHandoutList,
} from "@/features/map/host/module-host";
import type { MapEnvironment } from "@/features/map/host/types";
import { MapCanvas } from "@/features/map/map-canvas";
import type { MapSession } from "@/features/map/map-session";
import { ModuleSceneDocStore } from "@/features/map/store/module-scene-doc-store";
import { t, useI18nVersion } from "@/i18n";
import { api, fetchAllPages } from "@/lib/api";
import { GM_BACK_PREFIXES, resolveBackTarget } from "@/lib/back-navigation";
import { errorText } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { getRuleComponent } from "@/rules/registry";
import { AlignPanel } from "../map-wizard/align-panel";
import { GridForm, type GridFormValue } from "../map-wizard/grid-form";
import { validateGrid } from "../map-wizard/wizard-model";
import { ConfigAutosaver, type SaveStatus } from "./config-autosave";
import { applyGridForm, formFromConfig } from "./settings-model";

interface Loaded {
	module: ModuleDto;
	scene: SceneDto;
	store: ModuleSceneDocStore;
	autosaver: ConfigAutosaver;
	align: AlignFeature;
	environment: MapEnvironment;
}

type LoadState =
	| { status: "loading" }
	| { status: "error"; error: unknown }
	| { status: "ready"; loaded: Loaded };

/**
 * 读取编辑器需要的一切：模组（规则）、场景、模板文档（`ModuleSceneDocStore.load`）与模组情报目录，
 * 并装配模组环境。场景不是地图场景或不属于该模组时按「找不到」处理。
 */
async function loadEditor(moduleId: string, sceneId: string): Promise<Loaded> {
	const [module, scenes] = await Promise.all([
		api<ModuleDto>(`/gm/modules/${encodeURIComponent(moduleId)}`),
		fetchAllPages<SceneDto>(`/gm/modules/${encodeURIComponent(moduleId)}/scenes`),
	]);
	const scene = scenes.find((item) => item.id === sceneId);
	if (!scene || scene.kind !== "map" || !scene.map) {
		throw new Error("Map scene not found");
	}
	const store = new ModuleSceneDocStore({
		sceneId: scene.id,
		name: scene.name,
		config: scene.map,
	});
	const handouts = new ModuleHandoutList(moduleId);
	await Promise.all([store.load(), handouts.load()]);
	const host = createModuleMapHost({
		moduleId,
		ruleId: module.ruleId,
		sceneId: scene.id,
		store,
		handouts,
	});
	const align = createAlignFeature();
	const autosaver = new ConfigAutosaver((config) => host.config.save(store, config), {
		onError: (error) => toast.error(errorText(error, "gm.module.mapEditor.saveFailed")),
	});
	return {
		module,
		scene,
		store,
		autosaver,
		align,
		environment: createModuleEnvironment({ store, host, extensions: align.extensions }),
	};
}

function useSaveStatus(autosaver: ConfigAutosaver): SaveStatus {
	return useSyncExternalStore(
		autosaver.subscribe,
		() => autosaver.status,
		() => autosaver.status,
	);
}

function SaveIndicator({
	autosaver,
	onRetry,
}: {
	autosaver: ConfigAutosaver;
	onRetry: () => void;
}) {
	const status = useSaveStatus(autosaver);
	return (
		<span
			role="status"
			className={cn(
				"flex items-center gap-1.5 text-label-medium",
				status === "error" ? "text-danger" : "text-md-on-surface-variant",
			)}
		>
			{t(`gm.module.mapEditor.save.${status}`)}
			{status === "error" ? (
				<Button type="button" size="xs" variant="text" onClick={onRetry}>
					{t("gm.module.mapEditor.save.retry")}
				</Button>
			) : null}
		</span>
	);
}

function SettingsAside({
	loaded,
	session,
}: {
	loaded: Loaded;
	session: MapSession | null;
}) {
	const { store, autosaver, align } = loaded;
	// 侧栏可以关了再开：始终从存储里的当前配置起步（含尚未保存的修改），而不是加载时的那份
	const [form, setForm] = useState<GridFormValue>(() =>
		formFromConfig(store.getMapConfig() ?? (loaded.scene.map as MapConfig)),
	);
	const errors = validateGrid(form.grid, form.padding);

	const change = useCallback(
		(next: GridFormValue) => {
			setForm(next);
			const current = store.getMapConfig();
			const config = current ? applyGridForm(current, next) : null;
			if (config) {
				// 本地立即生效（引擎重绘网格），停手后保存
				store.setMapConfig(config);
				autosaver.schedule(config);
			}
		},
		[store, autosaver],
	);

	return (
		<aside
			aria-label={t("gm.module.mapEditor.settings")}
			className="border-md-outline-variant/60 bg-md-surface flex max-h-[45dvh] shrink-0 flex-col gap-3 overflow-y-auto overscroll-contain border-t p-4 md:max-h-none md:w-80 md:border-t-0 md:border-l"
		>
			<h2 className="text-title-medium-emph">{t("gm.module.mapEditor.settings")}</h2>
			<GridForm
				value={form}
				errors={errors}
				engine={session?.engine ?? null}
				onChange={change}
			>
				<AlignPanel
					align={align.state}
					session={session}
					grid={form.grid}
					onApply={(result) => change({ ...form, grid: { ...form.grid, ...result } })}
				/>
			</GridForm>
		</aside>
	);
}

/**
 * 模组地图模板编辑器：与团内同一个 `MapCanvas`（放置预置 token、贴图、笔记、迷雾、标尺与模板），
 * 数据存储换成 `ModuleSceneDocStore`（REST），没有 ping / 光标等临时通道。
 * 网格与留白在侧栏编辑并自动保存；迷雾开关等配置项同样经模组场景接口保存。
 * 开团后首次切到该地图时，服务端把这里的全部文档复制成团内实例。
 */
export function MapTemplateEditor({
	moduleId,
	sceneId,
	from,
}: {
	moduleId: string;
	sceneId: string;
	from?: string;
}) {
	useI18nVersion();
	const [state, setState] = useState<LoadState>({ status: "loading" });
	const [session, setSession] = useState<MapSession | null>(null);
	const [settingsOpen, setSettingsOpen] = useState(false);

	useEffect(() => {
		let cancelled = false;
		let loaded: Loaded | null = null;
		setState({ status: "loading" });
		loadEditor(moduleId, sceneId)
			.then((result) => {
				loaded = result;
				if (cancelled) {
					void result.autosaver.flush();
					return;
				}
				setState({ status: "ready", loaded: result });
			})
			.catch((error) => {
				if (!cancelled) {
					setState({ status: "error", error });
				}
			});
		return () => {
			cancelled = true;
			// 离开页面前把还没保存的网格修改落盘
			void loaded?.autosaver.flush();
		};
	}, [moduleId, sceneId]);

	const backTarget = resolveBackTarget(
		{
			from,
			fallback: `/gm/module/${encodeURIComponent(moduleId)}`,
			allowedPrefixes: GM_BACK_PREFIXES,
			currentPathname: `/gm/module/${encodeURIComponent(moduleId)}/map/${encodeURIComponent(sceneId)}`,
		},
		t,
	);
	const loaded = state.status === "ready" ? state.loaded : null;
	const ruleName = useMemo(
		() => (loaded ? (getRuleComponent(loaded.module.ruleId)?.shortName ?? null) : null),
		[loaded],
	);

	return (
		<div className="flex h-[calc(100dvh-4rem)] min-h-96 flex-col md:h-dvh">
			<header className="border-md-outline-variant/60 bg-md-surface flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-3 py-2 sm:px-5">
				<Link
					to={backTarget.to as never}
					search={backTarget.search as never}
					hash={backTarget.hash}
					className="text-label-medium text-md-on-surface-variant hover:text-md-on-surface focus-visible:ring-focus-ring inline-flex min-h-11 items-center gap-1 rounded-xs py-1 transition-colors focus-visible:ring-2 sm:min-h-9"
				>
					<ChevronLeft className="size-4" aria-hidden />
					<span>{backTarget.label}</span>
				</Link>
				<h1 className="text-title-medium-emph flex min-w-0 items-center gap-2">
					<MapIcon className="text-md-on-surface-variant size-4 shrink-0" aria-hidden />
					<span className="truncate">
						{loaded?.scene.name ?? t("gm.module.mapEditor.loading")}
					</span>
					{ruleName ? (
						<span className="border-md-outline-variant/70 bg-md-surface-container-high text-md-on-surface-variant rounded-xs border px-2 py-0.5 font-mono text-label-small">
							{ruleName}
						</span>
					) : null}
				</h1>
				<div className="ml-auto flex items-center gap-3">
					{loaded ? (
						<SaveIndicator
							autosaver={loaded.autosaver}
							onRetry={() => {
								const config = loaded.store.getMapConfig();
								if (config) {
									loaded.autosaver.schedule(config);
									void loaded.autosaver.flush();
								}
							}}
						/>
					) : null}
					<Button
						type="button"
						size="sm"
						variant={settingsOpen ? "primary" : "tonal"}
						aria-pressed={settingsOpen}
						disabled={!loaded}
						onClick={() => setSettingsOpen((open) => !open)}
					>
						<Grid3x3 />
						{t("gm.module.mapEditor.settings")}
					</Button>
				</div>
			</header>

			{state.status === "loading" ? (
				<div className="grid flex-1 place-items-center">
					<Spinner label={t("gm.module.mapEditor.loading")} />
				</div>
			) : state.status === "error" ? (
				<div className="grid flex-1 place-items-center p-6">
					<EmptyState
						icon={MapIcon}
						title={t("gm.module.mapEditor.notFound")}
						description={errorText(state.error, "gm.module.mapEditor.loadFailed")}
					/>
				</div>
			) : (
				<div className="flex min-h-0 flex-1 flex-col md:flex-row">
					<div className="relative min-h-0 min-w-0 flex-1">
						<MapCanvas
							// 同一个场景只创建一次环境；换场景时整个编辑器按 sceneId 重新加载
							key={state.loaded.scene.id}
							environment={state.loaded.environment}
							onSession={setSession}
						/>
					</div>
					{settingsOpen ? <SettingsAside loaded={state.loaded} session={session} /> : null}
				</div>
			)}
		</div>
	);
}
