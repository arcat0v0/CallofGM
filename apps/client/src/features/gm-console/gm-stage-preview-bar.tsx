import { ArrowLeft, ChevronDown, Eye, SlidersHorizontal } from "lucide-react";
import { useEffect, useRef } from "react";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@/components/ui/popover";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { useGmStage, useOptionalGmStage } from "./gm-stage-context";
import {
	GmStageDivider,
	stageActionClass,
	stageSelectedClass,
} from "./gm-stage-context-pill";

const VIEW_OPTIONS = [
	{
		id: "player-desktop",
		label: "gm.stageStudio.viewportDesktopShort",
		title: "gm.stageStudio.viewportPlayerDesktop",
	},
	{
		id: "player-mobile",
		label: "gm.stageStudio.viewportMobileShort",
		title: "gm.stageStudio.viewportPortrait",
	},
] as const;
const PREVIEW_OVERLAYS = [
	{ id: "hud", label: "gm.stageStudio.toggleHud" },
	{ id: "nameplate", label: "gm.stageStudio.toggleNameplate" },
	{ id: "dialogue", label: "gm.stageStudio.toggleDialogue" },
	{ id: "chatGuide", label: "gm.stageStudio.toggleChatGuide" },
] as const;

export function GmPlayerPreviewTrigger() {
	const stage = useOptionalGmStage();
	const triggerRef = useRef<HTMLButtonElement>(null);
	const active = stage?.isPlayerPreview ?? false;
	const wasActive = useRef(false);
	useEffect(() => {
		if (
			wasActive.current &&
			!active &&
			document.activeElement === document.body
		) {
			triggerRef.current?.focus({ preventScroll: true });
		}
		wasActive.current = active;
	}, [active]);
	if (!stage) return null;
	const label = t("gm.stageStudio.playerViewShort");
	return (
		<button
			ref={triggerRef}
			type="button"
			aria-label={label}
			aria-pressed={stage.isPlayerPreview}
			title={
				stage.hasUnsavedDraft ? t("gm.stageStudio.triggerDraftHint") : label
			}
			className={cn(
				stageActionClass,
				"relative size-9 border border-transparent px-0 sm:h-9 sm:w-auto sm:px-2.5 lg:h-10 lg:max-xl:w-10 lg:max-xl:px-0",
				stage.isPlayerPreview
					? stageSelectedClass
					: "bg-md-tertiary-container text-md-on-tertiary-container hover:bg-md-tertiary-container/90 hover:text-md-on-tertiary-container",
			)}
			onClick={() => {
				if (stage.isPlayerPreview) stage.exitPlayerPreview();
				else
					stage.enterPlayerPreview(
						window.matchMedia?.("(min-width: 1024px)").matches === false
							? "player-mobile"
							: "player-desktop",
					);
			}}
		>
			<Eye className="size-4" aria-hidden="true" />
			<span className="hidden sm:inline lg:max-xl:hidden">{label}</span>
			{stage.hasUnsavedDraft ? (
				<span
					aria-hidden="true"
					className="bg-md-warning ring-md-surface absolute top-0.5 right-0.5 size-2 rounded-full ring-1"
				/>
			) : null}
		</button>
	);
}

export function GmStagePreviewBar() {
	const stage = useGmStage();
	if (!stage.isPlayerPreview) return null;
	const chip =
		"border-md-outline-variant/45 flex shrink-0 items-center rounded-full border p-0.5";
	const segment = cn(
		stageActionClass,
		"h-7 px-1.5 text-label-small sm:px-2.5 sm:text-label-medium",
	);
	const stageName = stage.previewScene?.name ?? t("gm.workbench.noScene");
	const sceneLabel = t("gm.stageStudio.scenePicker", { name: stageName });
	return (
		<div
			role="toolbar"
			data-gm-preview-toolbar=""
			aria-label={t("gm.stageStudio.titleEnded")}
			className="stage-glass bg-md-surface-container-lowest/90 shadow-card flex h-10 min-w-0 max-w-full items-center gap-0.5 rounded-full p-1 sm:gap-1.5"
		>
			{stage.hasUnsavedDraft ? (
				<div
					role="group"
					aria-label={t("gm.stageStudio.sourceAria")}
					className={chip}
				>
					{(["draft", "live"] as const).map((source) => (
						<button
							key={source}
							type="button"
							aria-pressed={stage.previewSource === source}
							className={cn(
								segment,
								stage.previewSource === source &&
									(source === "draft"
										? "bg-md-warning-container/65 text-md-on-warning-container"
										: stageSelectedClass),
							)}
							onClick={() => stage.setPreviewSource(source)}
						>
							{t(
								source === "draft"
									? "gm.stageStudio.sourceDraft"
									: "gm.stageStudio.sourceLive",
							)}
						</button>
					))}
				</div>
			) : null}
			<div
				role="group"
				aria-label={t("gm.stageStudio.viewportAria")}
				className={chip}
			>
				{VIEW_OPTIONS.map(({ id, title, label }) => (
					<button
						key={id}
						type="button"
						aria-label={t(title)}
						aria-pressed={id === stage.previewMode}
						className={cn(
							segment,
							id === stage.previewMode && stageSelectedClass,
						)}
						onClick={() => stage.setPreviewMode(id)}
					>
						{t(label)}
					</button>
				))}
			</div>
			<Select
				value={stage.previewSceneId ?? "live-scene"}
				onValueChange={(id) =>
					stage.setPreviewSceneId(id === "live-scene" ? null : id)
				}
			>
				<SelectTrigger
					aria-label={sceneLabel}
					title={sceneLabel}
					className="hover:bg-md-on-surface/10 h-8 min-w-0 max-w-44 flex-auto gap-1.5 rounded-full border-transparent bg-transparent px-1.5 text-md-on-surface text-label-small hover:border-transparent sm:px-2 sm:text-label-medium lg:max-xl:max-w-29 [&_svg]:size-3.5"
				>
					<span className="min-w-0 truncate">{sceneLabel}</span>
				</SelectTrigger>
				<SelectContent position="popper" align="start">
					<SelectItem value="live-scene">
						{t("gm.stageStudio.scenePicker", {
							name: stage.scene?.name ?? t("gm.workbench.noScene"),
						})}
					</SelectItem>
					{stage.catalogScenes
						.filter((scene) => scene.id !== stage.scene?.id)
						.map((scene) => (
							<SelectItem value={scene.id} key={scene.id}>
								{t("gm.stageStudio.scenePicker", { name: scene.name })}
							</SelectItem>
						))}
				</SelectContent>
			</Select>
			<Popover>
				<PopoverTrigger asChild>
					<button
						type="button"
						aria-label={t("gm.stageStudio.displayOptions")}
						className={cn(
							stageActionClass,
							"text-md-tertiary data-[state=open]:bg-md-tertiary-container data-[state=open]:text-md-on-tertiary-container h-8 gap-1 px-1.5 text-label-small sm:px-2 sm:text-label-medium",
						)}
					>
						<SlidersHorizontal
							className="size-3.5 sm:hidden lg:max-xl:block"
							aria-hidden="true"
						/>
						<span className="hidden sm:inline lg:max-xl:hidden">
							{t("gm.stageStudio.displayOptions")}
						</span>
						<ChevronDown
							className="hidden size-3.5 sm:block lg:max-xl:hidden"
							aria-hidden="true"
						/>
					</button>
				</PopoverTrigger>
				<PopoverContent
					align="end"
					className="bg-md-surface-container-low/95 border-md-outline-variant/65 grid w-48 gap-1 rounded-xl p-2 backdrop-blur-xl"
				>
					{PREVIEW_OVERLAYS.map(({ id, label }) => (
						<label
							key={id}
							className="hover:bg-md-on-surface/8 text-md-on-surface flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-label-medium"
						>
							{t(label)}
							<Switch
								size="sm"
								checked={stage.previewOverlays[id]}
								onCheckedChange={(checked) =>
									stage.setPreviewOverlays((current) => ({
										...current,
										[id]: checked,
									}))
								}
							/>
						</label>
					))}
				</PopoverContent>
			</Popover>
			<GmStageDivider />
			<button
				type="button"
				aria-label={t("gm.stageStudio.backToDirector")}
				title={t("gm.stageStudio.backToDirector")}
				className={cn(
					stageActionClass,
					"h-8 gap-1 px-1.5 text-label-small-emph text-md-on-surface sm:px-2 sm:text-label-medium-emph",
				)}
				onClick={stage.exitPlayerPreview}
			>
				<ArrowLeft className="size-3.5" aria-hidden="true" />
				<span className="hidden sm:inline lg:max-xl:hidden">
					{t("gm.stageStudio.backToDirector")}
				</span>
				<kbd className="text-md-on-surface-variant hidden font-sans text-label-small xl:inline">
					{t("gm.stageStudio.escapeHint")}
				</kbd>
			</button>
		</div>
	);
}
