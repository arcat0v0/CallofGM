import type { CreateSessionMapCommand } from "@cogm/shared";
import { Link } from "@tanstack/react-router";
import {
	ArrowUpRight,
	Check,
	Image as ImageIcon,
	Map as MapIcon,
	MapPlus,
	Search,
	Settings2,
} from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
	InputGroup,
	InputGroupAddon,
	InputGroupInput,
} from "@/components/ui/input-group";
import { MapSceneWizard } from "@/features/gm-modules/map-wizard/map-scene-wizard";
import { t } from "@/i18n";
import { mediaVariantUrl } from "@/lib/api";
import { sendSessionCommand } from "@/lib/session-socket";
import { cn } from "@/lib/utils";
import { waitForMapCommand } from "@/stores/play/slices/map-slice";
import { usePlayStore } from "@/stores/play-store";
import { useInFloatingToolSlot } from "./gm-floating-window";
import { GmPanelShell } from "./gm-panel-fields";
import { type SceneOption, sceneOptions } from "./scene-options";

function ScenePanel({ onClose }: { onClose: () => void }) {
	const [query, setQuery] = useState("");
	const [creating, setCreating] = useState(false);
	const [switching, setSwitching] = useState(false);
	const inFloatingToolSlot = useInFloatingToolSlot();
	const scenes = usePlayStore((state) => state.catalogScenes);
	const maps = usePlayStore((state) => state.sessionMaps);
	const ruleId = usePlayStore((state) => state.ruleId);
	const status = usePlayStore((state) => state.status);
	const connected = usePlayStore((state) => state.connected);
	const catalogStatus = usePlayStore((state) => state.catalogStatus);
	const reloadCatalog = usePlayStore((state) => state.reloadCatalog);
	const current = usePlayStore((state) => state.scene);
	const moduleId = usePlayStore((state) => state.moduleId);
	const sessionId = usePlayStore((state) => state.sessionId);
	const fromSession = sessionId
		? `/gm/session/${encodeURIComponent(sessionId)}`
		: undefined;
	const canSwitch =
		connected && (status === "preparing" || status === "active");
	const options = useMemo(() => sceneOptions(scenes, maps), [scenes, maps]);
	const search = query.trim().toLowerCase();
	const filtered = options.filter((scene) =>
		scene.name.toLowerCase().includes(search),
	);

	async function createMap(command: CreateSessionMapCommand) {
		const id = sendSessionCommand("scene-map:create", command);
		if (!id) throw new Error(t("play.notConnected"));
		await waitForMapCommand(id);
		onClose();
	}

	async function switchTo(scene: SceneOption) {
		if (scene.id === current?.id) {
			onClose();
			return;
		}
		const id = sendSessionCommand("scene:switch", scene.command);
		if (!id) {
			toast.error(t("play.notConnected"));
			return;
		}
		setSwitching(true);
		try {
			await waitForMapCommand(id);
			onClose();
		} catch {
			// 服务端拒绝命令时，统一回执处理器已经显示了原因。
			if (usePlayStore.getState().lastRejection?.commandId !== id) {
				toast.error(t("gm.workbench.sceneSwitchFailed"));
			}
		} finally {
			setSwitching(false);
		}
	}

	return (
		<GmPanelShell
			title={t("gm.workbench.sceneTitle")}
			subtitle={t(
				status === "waiting"
					? "gm.workbench.sceneWaiting"
					: "gm.workbench.sceneSubtitle",
			)}
			onClose={onClose}
			footer={
				<div
					className={cn(
						"flex items-center gap-3",
						inFloatingToolSlot ? "justify-end" : "justify-between",
					)}
				>
					{!inFloatingToolSlot ? (
						<span className="text-md-on-surface-variant text-label-medium">
							{t("gm.workbench.sceneHint")}
						</span>
					) : null}
					{moduleId ? (
						<Button
							asChild
							variant="tertiary"
							size="sm"
							className="bg-md-surface-container-highest h-9"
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
					) : null}
				</div>
			}
		>
			<div className="flex shrink-0 items-center gap-2">
				<InputGroup className="h-10 min-w-0 flex-1 rounded-lg">
					<InputGroupAddon className="[&_svg]:size-5">
						<Search />
					</InputGroupAddon>
					<InputGroupInput
						type="search"
						value={query}
						aria-label={t("gm.workbench.sceneSearch")}
						placeholder={t("gm.workbench.sceneSearch")}
						className="text-label-large"
						onInput={(event) => setQuery(event.currentTarget.value)}
					/>
				</InputGroup>
				<Button
					type="button"
					variant="primary"
					size="sm"
					className="h-10 shrink-0 gap-1 px-3"
					disabled={!canSwitch || switching}
					onClick={() => setCreating(true)}
				>
					<MapPlus />
					{t("gm.workbench.newMap")}
				</Button>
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
					"-mt-1.5 -mr-2 -mb-1.5 -ml-1.5 flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overscroll-contain pt-1.5 pr-2 pl-1.5",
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
						const active = scene.id === current?.id;
						const isMap = scene.kind === "map";
						return (
							<button
								key={scene.id}
								type="button"
								aria-current={active ? "true" : undefined}
								disabled={!canSwitch || switching}
								onClick={() => void switchTo(scene)}
								className={cn(
									"flex min-h-20 w-full shrink-0 items-center gap-3.5 rounded-lg-inc p-2 text-left outline-none transition-colors duration-200 ease-standard-fast-effects focus-visible:ring-4 focus-visible:ring-focus-ring/50",
									active
										? "bg-md-secondary-container border-md-secondary/35 text-md-on-secondary-container border"
										: "bg-md-surface-container text-md-on-surface hover:bg-md-surface-container-high border border-md-outline-variant/50",
								)}
							>
								<span className="bg-md-surface-container-highest relative block h-16 w-26 shrink-0 overflow-hidden rounded-lg">
									{scene.thumbnail ? (
										<img
											src={mediaVariantUrl(scene.thumbnail, "thumb")}
											alt=""
											loading="lazy"
											className="size-full object-cover"
										/>
									) : isMap ? (
										<span className="grid size-full place-items-center bg-md-tertiary-container text-md-on-tertiary-container">
											<MapIcon className="size-6" />
										</span>
									) : (
										<ImageIcon className="text-md-on-surface-variant absolute top-1/2 left-1/2 size-5 -translate-x-1/2 -translate-y-1/2" />
									)}
								</span>
								<span className="flex min-w-0 flex-1 flex-col gap-1">
									<span className="truncate font-sans text-title-small-emph">
										{scene.name}
									</span>
									<span
										className={cn(
											"text-label-medium",
											active
												? "text-md-on-secondary-container font-medium"
												: "text-md-on-surface-variant",
										)}
									>
										{scene.sessionOnly
											? t("gm.workbench.sessionMap")
											: t(
													isMap
														? "gm.module.sceneKindMap"
														: "gm.module.sceneKindStage",
												)}
										{active ? ` · ${t("gm.workbench.presenting")}` : null}
									</span>
								</span>
								<span
									className={cn(
										"grid size-8 shrink-0 place-items-center rounded-full",
										active
											? "bg-md-secondary text-md-on-secondary"
											: "bg-md-tertiary-container text-md-on-tertiary-container",
									)}
								>
									{active ? (
										<Check className="size-4" />
									) : (
										<ArrowUpRight className="size-4" />
									)}
								</span>
							</button>
						);
					})
				)}
			</div>
		</GmPanelShell>
	);
}

export { ScenePanel };
