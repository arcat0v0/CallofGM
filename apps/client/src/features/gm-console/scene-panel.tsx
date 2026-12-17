import type { CreateSessionMapCommand } from "@cogm/shared";
import { Link } from "@tanstack/react-router";
import {
	Check,
	Eye,
	Image as ImageIcon,
	Map as MapIcon,
	MapPlus,
	Search,
	Settings2,
} from "lucide-react";
import {
	type ComponentType,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
	InputGroup,
	InputGroupAddon,
	InputGroupInput,
} from "@/components/ui/input-group";
import { MapSceneWizard } from "@/features/gm-modules/map-wizard/map-scene-wizard";
import type { MapCanvasProps } from "@/features/map/map-canvas";
import { t } from "@/i18n";
import { mediaVariantUrl } from "@/lib/api";
import { sendSessionCommand } from "@/lib/session-socket";
import { useMediaQuery } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";
import { waitForMapCommand } from "@/stores/play/slices/map-slice";
import { usePlayStore } from "@/stores/play-store";
import { GmPanelShell } from "./gm-panel-fields";
import { type SceneOption, sceneOptions } from "./scene-options";
import { ScenePrivatePreviewDialog } from "./scene-private-preview";

function ScenePanel({
	onClose,
	previewRequest,
	PreviewMapCanvas,
}: {
	onClose: () => void;
	/** 测试注入，缺省使用真实只读接口 */
	previewRequest?: <T>(path: string, init?: RequestInit) => Promise<T>;
	/** 测试注入，缺省使用真实 `MapCanvas` */
	PreviewMapCanvas?: ComponentType<MapCanvasProps>;
}) {
	const [query, setQuery] = useState("");
	const [creating, setCreating] = useState(false);
	const [switching, setSwitching] = useState<string | null>(null);
	const [expandedId, setExpandedId] = useState<string | null>(null);
	const [previewTarget, setPreviewTarget] = useState<SceneOption | null>(null);
	const scenes = usePlayStore((state) => state.catalogScenes);
	const maps = usePlayStore((state) => state.sessionMaps);
	const ruleId = usePlayStore((state) => state.ruleId);
	const status = usePlayStore((state) => state.status);
	const connected = usePlayStore((state) => state.connected);
	const isGm = usePlayStore((state) => state.viewer.isGm);
	const catalogStatus = usePlayStore((state) => state.catalogStatus);
	const reloadCatalog = usePlayStore((state) => state.reloadCatalog);
	const current = usePlayStore((state) => state.scene);
	const currentMap = usePlayStore((state) => state.mapScene);
	const moduleId = usePlayStore((state) => state.moduleId);
	const sessionId = usePlayStore((state) => state.sessionId);
	const shortLandscape = useMediaQuery(
		"(min-width: 540px) and (max-width: 1023px) and (max-height: 540px)",
	);
	const fromSession = sessionId
		? `/gm/session/${encodeURIComponent(sessionId)}`
		: undefined;
	const manage = moduleId ? (
		<Button
			asChild
			variant="tertiary"
			size="sm"
			className="bg-md-surface-container-highest max-lg:h-11"
		>
			<Link
				to="/gm/module/$moduleId"
				params={{ moduleId }}
				search={fromSession ? { from: fromSession } : undefined}
			>
				<Settings2 className="size-4" />
				{t("gm.workbench.manageScenes")}
			</Link>
		</Button>
	) : null;
	const canSwitch =
		isGm && connected && (status === "preparing" || status === "active");
	const options = useMemo(() => sceneOptions(scenes, maps), [scenes, maps]);
	const search = query.trim().toLowerCase();
	const closePreview = useCallback(() => setPreviewTarget(null), []);
	const isActiveScene = (scene: SceneOption) =>
		scene.id === current?.id ||
		("sessionSceneId" in scene.command &&
			currentMap !== null &&
			scene.command.sessionSceneId === currentMap.id);
	const filtered = options
		.filter((scene) => scene.name.toLowerCase().includes(search))
		.sort((a, b) => Number(isActiveScene(b)) - Number(isActiveScene(a)));

	async function createMap(command: CreateSessionMapCommand) {
		const id = sendSessionCommand("scene-map:create", command);
		if (!id) throw new Error(t("play.notConnected"));
		await waitForMapCommand(id);
		onClose();
	}

	async function switchTo(scene: SceneOption) {
		if (!canSwitch || switching || scene.id === current?.id) return;
		const id = sendSessionCommand("scene:switch", scene.command);
		if (!id) {
			toast.error(t("play.notConnected"));
			return;
		}
		setSwitching(scene.id);
		try {
			await waitForMapCommand(id);
			onClose();
		} catch {
			// 服务端拒绝命令时，统一回执处理器已经显示了原因。
			if (usePlayStore.getState().lastRejection?.commandId !== id) {
				toast.error(t("gm.workbench.sceneSwitchFailed"));
			}
		} finally {
			setSwitching(null);
		}
	}

	return (
		<GmPanelShell
			className="max-lg:[@media(max-height:540px)]:max-h-[calc(100dvh-84px)] max-lg:[@media(max-height:540px)]:gap-2 max-lg:[@media(max-height:540px)]:p-3"
			title={t("gm.workbench.sceneTitle")}
			subtitle={t(
				!connected
					? "play.notConnected"
					: status === "waiting"
						? "gm.workbench.sceneWaiting"
						: "gm.workbench.sceneSubtitle",
			)}
			onClose={onClose}
			footer={
				manage && !shortLandscape ? (
					<div className="flex justify-end">{manage}</div>
				) : null
			}
		>
			<div className="flex shrink-0 items-center gap-2">
				<InputGroup className="h-10 min-w-0 flex-1 rounded-lg">
					<InputGroupAddon className="max-[360px]:hidden [&_svg]:size-5">
						<Search />
					</InputGroupAddon>
					<InputGroupInput
						type="search"
						value={query}
						aria-label={t("gm.workbench.sceneSearch")}
						placeholder={t("gm.workbench.sceneSearch")}
						className="text-label-large"
						onInput={(event) => {
							setQuery(event.currentTarget.value);
							setExpandedId(null);
						}}
					/>
				</InputGroup>
				<Button
					type="button"
					variant="primary"
					size="sm"
					className="h-10 shrink-0 gap-1 px-3 max-lg:h-11"
					disabled={!canSwitch || switching !== null}
					onClick={() => setCreating(true)}
				>
					<MapPlus />
					{t("gm.workbench.newMap")}
				</Button>
				{shortLandscape ? manage : null}
			</div>

			{creating && canSwitch ? (
				<MapSceneWizard
					ruleId={ruleId}
					scenes={scenes}
					onOpenChange={setCreating}
					onCreateSessionMap={createMap}
				/>
			) : null}
			{catalogStatus === "error" ? (
				<Button type="button" variant="tertiary" onClick={reloadCatalog}>
					{t("gm.workbench.retryScenes")}
				</Button>
			) : null}

			<div
				data-slot={filtered.length > 3 ? "gm-scroll-fade-bottom" : undefined}
				className={cn(
					"-mt-1.5 -mr-2 -mb-1.5 -ml-1.5 flex min-h-20 flex-1 flex-col gap-1.5 overflow-y-auto overscroll-contain pt-1.5 pr-2 pl-1.5",
					filtered.length > 3 ? "pb-6" : "pb-1.5",
				)}
			>
				{filtered.length === 0 ? (
					<p className="text-md-on-surface-variant text-body-medium">
						{catalogStatus === "loading"
							? t("common.loading")
							: t(search ? "gm.workbench.sceneEmpty" : "gm.workbench.noScenes")}
					</p>
				) : (
					filtered.map((scene) => {
						const active = isActiveScene(scene);
						const canPreview =
							isGm &&
							!active &&
							(scene.kind === "stage" ||
								!("sessionSceneId" in scene.command) ||
								Boolean(sessionId));
						return (
							<SceneRow
								key={scene.id}
								scene={scene}
								active={active}
								expanded={expandedId === scene.id}
								onBrowse={() =>
									setExpandedId(expandedId === scene.id ? null : scene.id)
								}
								canPreview={canPreview}
								onPreview={() => setPreviewTarget(scene)}
								disabled={!canSwitch || switching !== null}
								switching={switching === scene.id}
								onSwitch={() => void switchTo(scene)}
							/>
						);
					})
				)}
			</div>
			<ScenePrivatePreviewDialog
				target={previewTarget}
				sessionId={sessionId}
				ruleId={ruleId}
				isGm={isGm}
				activeSceneId={current?.id ?? null}
				activeSessionSceneId={currentMap?.id ?? null}
				activeSceneName={currentMap?.name ?? current?.name ?? null}
				onClose={closePreview}
				request={previewRequest}
				MapCanvasComponent={PreviewMapCanvas}
			/>
		</GmPanelShell>
	);
}

function sceneSource(scene: SceneOption) {
	if (scene.kind === "stage") return t("gm.workbench.sceneModuleStage");
	if (scene.source === "session") return t("gm.workbench.sessionMap");
	return t(
		scene.source === "copy"
			? "gm.workbench.sceneSavedMap"
			: "gm.workbench.sceneModuleMap",
	);
}

function SceneRow({
	scene,
	active,
	expanded,
	onBrowse,
	canPreview,
	onPreview,
	disabled,
	switching,
	onSwitch,
}: {
	scene: SceneOption;
	active: boolean;
	expanded: boolean;
	onBrowse: () => void;
	canPreview: boolean;
	onPreview: () => void;
	disabled: boolean;
	switching: boolean;
	onSwitch: () => void;
}) {
	const [failedAsset, setFailedAsset] = useState<string | null>(null);
	const row = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (expanded) row.current?.scrollIntoView({ block: "nearest" });
	}, [expanded]);
	const thumbnail =
		scene.thumbnail && scene.thumbnail !== failedAsset
			? mediaVariantUrl(scene.thumbnail, "thumb")
			: null;
	const Icon = scene.kind === "map" ? MapIcon : ImageIcon;
	const caption = thumbnail
		? t(
				scene.kind === "map"
					? "gm.workbench.sceneMapThumbnail"
					: "gm.workbench.sceneThumbnail",
			)
		: t("gm.workbench.sceneNoThumbnail");

	return (
		<div
			ref={row}
			className={cn(
				"shrink-0 scroll-mb-4 rounded-lg border p-1",
				active
					? "border-md-secondary/35 bg-segment text-segment-foreground"
					: "border-md-outline-variant/50 bg-surface text-foreground",
			)}
		>
			<div className="flex items-center gap-1 pr-1">
				<button
					type="button"
					aria-current={active ? "true" : undefined}
					aria-expanded={expanded}
					onClick={onBrowse}
					className="flex min-w-0 flex-1 items-center gap-2 rounded-md p-1 text-left outline-none transition-colors duration-150 ease-standard-fast-effects hover:bg-md-on-surface/10 focus-visible:ring-4 focus-visible:ring-focus-ring/50"
				>
					<span className="grid h-10 w-16 shrink-0 place-items-center overflow-hidden rounded-sm bg-md-tertiary-container text-md-on-tertiary-container max-[360px]:w-11">
						{thumbnail ? (
							<img
								src={thumbnail}
								alt=""
								loading="lazy"
								className="size-full object-cover"
								onError={() => setFailedAsset(scene.thumbnail)}
							/>
						) : (
							<Icon className="size-5" />
						)}
					</span>
					<span className="min-w-0">
						<span
							className={cn(
								"block text-title-small-emph",
								expanded ? "wrap-anywhere" : "truncate",
							)}
							title={scene.name}
						>
							{scene.name}
						</span>
						<span
							className={cn(
								"block text-label-medium",
								!active && "text-foreground-muted",
								!expanded && "truncate",
							)}
						>
							{sceneSource(scene)}
						</span>
					</span>
				</button>
				{active ? (
					<span className="flex shrink-0 items-center gap-1 px-1 text-label-medium-emph">
						<Check className="size-4 max-[360px]:hidden" />
						{t("gm.workbench.sceneCurrent")}
					</span>
				) : (
					<div className="flex shrink-0 items-center gap-1">
						{canPreview ? (
							<Button
								type="button"
								variant="tertiary"
								size="icon-sm"
								className="size-9 max-lg:size-11"
								title={t("map.privateView.open")}
								aria-label={t("map.privateView.openAria", { name: scene.name })}
								onClick={onPreview}
							>
								<Eye className="size-4" />
							</Button>
						) : null}
						<Button
							type="button"
							variant="accentSoft"
							size="sm"
							className="px-3 max-lg:h-11"
							aria-label={t("gm.workbench.sceneSwitchTo", { name: scene.name })}
							disabled={disabled}
							onClick={onSwitch}
						>
							{t(
								switching
									? "gm.workbench.sceneSwitching"
									: "gm.workbench.sceneSwitch",
							)}
						</Button>
					</div>
				)}
			</div>
			{expanded ? (
				<div className="space-y-2 p-1">
					<figure className="space-y-1 text-center text-label-medium">
						{thumbnail ? (
							<img
								src={thumbnail}
								alt=""
								className="h-28 w-full rounded-md bg-background object-contain"
								onError={() => setFailedAsset(scene.thumbnail)}
							/>
						) : null}
						<figcaption>{caption}</figcaption>
					</figure>
					{canPreview ? (
						<Button
							type="button"
							variant="tertiarySoft"
							size="sm"
							className="w-full gap-1.5 max-lg:h-11"
							onClick={onPreview}
						>
							<Eye className="size-4" aria-hidden="true" />
							{t("map.privateView.openFull")}
						</Button>
					) : null}
				</div>
			) : null}
		</div>
	);
}

export { ScenePanel };
