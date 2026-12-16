import { Link } from "@tanstack/react-router";
import {
	ArrowUpRight,
	Check,
	Image as ImageIcon,
	Search,
	Settings2,
} from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import {
	InputGroup,
	InputGroupAddon,
	InputGroupInput,
} from "@/components/ui/input-group";
import { t } from "@/i18n";
import { mediaUrl } from "@/lib/api";
import { sendSessionCommand } from "@/lib/session-socket";
import { cn } from "@/lib/utils";
import { usePlayStore } from "@/stores/play-store";
import { useInFloatingToolSlot } from "./gm-floating-window";
import { GmPanelShell } from "./gm-panel-fields";

function ScenePanel({ onClose }: { onClose: () => void }) {
	const [query, setQuery] = useState("");
	const inFloatingToolSlot = useInFloatingToolSlot();
	const scenes = usePlayStore((state) => state.catalogScenes);
	const current = usePlayStore((state) => state.scene);
	const moduleId = usePlayStore((state) => state.moduleId);
	const sessionId = usePlayStore((state) => state.sessionId);
	const fromSession = sessionId
		? `/gm/session/${encodeURIComponent(sessionId)}`
		: undefined;
	const filtered = useMemo(
		() =>
			scenes.filter((scene) =>
				scene.name.toLowerCase().includes(query.trim().toLowerCase()),
			),
		[query, scenes],
	);

	return (
		<GmPanelShell
			title={t("gm.workbench.sceneTitle")}
			subtitle={t("gm.workbench.sceneSubtitle")}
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
			<InputGroup className="h-10 shrink-0 rounded-lg">
				<InputGroupAddon className="[&_svg]:size-5">
					<Search />
				</InputGroupAddon>
				<InputGroupInput
					value={query}
					aria-label={t("gm.workbench.sceneSearch")}
					placeholder={t("gm.workbench.sceneSearch")}
					className="text-label-large"
					onChange={(event) => setQuery(event.target.value)}
				/>
			</InputGroup>

			<div
				data-slot={filtered.length > 3 ? "gm-scroll-fade-bottom" : undefined}
				className={cn(
					"-mt-1.5 -mr-2 -mb-1.5 -ml-1.5 flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overscroll-contain pt-1.5 pr-2 pl-1.5",
					filtered.length > 3 ? "pb-6" : "pb-1.5",
				)}
			>
				{filtered.length === 0 ? (
					<p className="text-md-on-surface-variant text-body-medium">
						{t("gm.workbench.sceneEmpty")}
					</p>
				) : (
					filtered.map((scene) => {
						const active = scene.id === current?.id;
						return (
							<button
								key={scene.id}
								type="button"
								aria-current={active ? "true" : undefined}
								onClick={() => {
									if (!active) {
										sendSessionCommand("scene:switch", { sceneId: scene.id });
									}
								}}
								className={cn(
									"flex min-h-20 w-full shrink-0 items-center gap-3.5 rounded-lg-inc p-2 text-left outline-none transition-colors duration-200 ease-standard-fast-effects focus-visible:ring-4 focus-visible:ring-focus-ring/50",
									active
										? "bg-md-secondary-container border-md-secondary/35 text-md-on-secondary-container border"
										: "bg-md-surface-container text-md-on-surface hover:bg-md-surface-container-high border border-md-outline-variant/50",
								)}
							>
								<span className="bg-md-surface-container-highest relative block h-16 w-26 shrink-0 overflow-hidden rounded-lg">
									{scene.bgAssetId ? (
										<img
											src={mediaUrl(scene.bgAssetId) ?? undefined}
											alt={scene.name}
											className="size-full object-cover"
										/>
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
										{active
											? t("gm.workbench.presenting")
											: t("gm.workbench.sceneOrder", {
													order: scene.sortOrder + 1,
												})}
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
