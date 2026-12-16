import {
	type SnapshotCharacter,
	STAGE_MAX_ITEMS,
	STAGE_MAX_PRESETS,
} from "@cogm/shared";
import { Layers, Search } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import type { StageQuickPresetId } from "@/features/session-stage/portrait-layout";
import { t } from "@/i18n";
import { mediaUrl } from "@/lib/api";
import { initialsOf } from "@/lib/format";
import { cn } from "@/lib/utils";
import { GmFloatingWindow } from "./gm-floating-window";
import { useGmStage, useOptionalGmStage } from "./gm-stage-context";
import {
	stageActionClass,
	stagePublishClass,
	stageSelectedClass,
} from "./gm-stage-context-pill";

const QUICK_PRESETS: StageQuickPresetId[] = [
	"auto",
	"center",
	"left",
	"right",
	"spread",
	"duel",
	"trio",
	"clear",
];
const chipClass =
	"border border-md-outline-variant/55 bg-md-surface-container/65";
type ComposerTab = "actors" | "layouts" | "fine";

export function GmStageCharacterThumb({
	character,
}: {
	character: SnapshotCharacter;
}) {
	const { displayExpressions } = useGmStage();
	const key =
		displayExpressions[character.characterId] ?? character.currentExpressionKey;
	const portrait =
		character.portraits.find((item) => item.expressionKey === key) ??
		character.portraits.find((item) => item.isDefault) ??
		character.portraits[0];
	const src = mediaUrl(portrait?.portraitAssetId);
	return (
		<span
			aria-hidden="true"
			className="bg-md-surface-container-high border-md-outline-variant/40 text-md-on-surface-variant grid size-8 shrink-0 place-items-center overflow-hidden rounded-lg border text-label-medium-emph"
		>
			{src ? (
				<img src={src} alt="" className="size-full object-cover object-top" />
			) : (
				initialsOf(character.name)
			)}
		</span>
	);
}

function ActorList() {
	const stage = useGmStage();
	const [query, setQuery] = useState("");
	const listRef = useRef<HTMLDivElement>(null);
	const [hasMore, setHasMore] = useState(false);
	const actors = stage.characters.filter((actor) =>
		actor.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
	);
	const onStageIds = new Set(
		stage.displayComposition.items.map((item) => item.characterId),
	);
	useEffect(() => {
		const list = listRef.current;
		if (!list) return;
		const measure = () =>
			setHasMore(list.scrollHeight - list.scrollTop - list.clientHeight > 2);
		const observer =
			typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
		observer?.observe(list);
		if (list.firstElementChild) observer?.observe(list.firstElementChild);
		list.addEventListener("scroll", measure, { passive: true });
		measure();
		return () => {
			observer?.disconnect();
			list.removeEventListener("scroll", measure);
		};
	}, [actors.length]);
	return (
		<>
			{stage.characters.length > 5 ? (
				<div className="relative mb-2 shrink-0">
					<Search
						aria-hidden="true"
						className="text-md-on-surface-variant pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
					/>
					<Input
						type="search"
						value={query}
						onChange={(event) => setQuery(event.target.value)}
						aria-label={t("gm.stageStudio.castSearch")}
						placeholder={t("gm.stageStudio.castSearch")}
						className="h-9 rounded-full pl-8 text-label-medium"
					/>
				</div>
			) : null}
			<div
				ref={listRef}
				data-slot={hasMore ? "gm-scroll-fade-bottom" : undefined}
				className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
			>
				<ul className="grid gap-1 pb-2">
					{actors.map((actor) => {
						const onStage = onStageIds.has(actor.characterId);
						const selected =
							onStage &&
							stage.selectedId === actor.characterId &&
							stage.canEditStage;
						const hasPortrait = actor.portraits.length > 0;
						const unavailable = !onStage && onStageIds.size >= STAGE_MAX_ITEMS;
						return (
							<li
								key={actor.characterId}
								className={cn(
									"flex min-w-0 items-center gap-1 rounded-md border border-transparent px-1.5 py-1",
									selected &&
										"border-md-secondary/45 bg-md-secondary-container/45",
								)}
							>
								<button
									type="button"
									disabled={!onStage || !stage.canEditStage}
									aria-pressed={onStage ? selected : undefined}
									className={cn(
										"enabled:hover:bg-md-on-surface/6 min-w-0 flex flex-1 items-center gap-2 rounded-lg py-0.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
										!onStage && "opacity-80",
									)}
									onClick={() => stage.setSelectedId(actor.characterId)}
								>
									<GmStageCharacterThumb character={actor} />
									<span className="grid min-w-0">
										<span className="text-md-on-surface truncate text-label-large-emph">
											{actor.name}
										</span>
										<span className="text-md-on-surface-variant truncate text-label-small">
											{[
												t(actor.kind === "pc" ? "common.pc" : "common.npc"),
												t(
													onStage
														? "gm.stageStudio.onStageBadge"
														: "gm.stageStudio.offStageBadge",
												),
												!hasPortrait && t("gm.stageStudio.portraitMissing"),
											]
												.filter(Boolean)
												.join(" · ")}
										</span>
									</span>
								</button>
								<button
									type="button"
									disabled={!stage.canEditStage || unavailable}
									title={
										unavailable
											? t("gm.stageStudio.castLimitReached", {
													max: STAGE_MAX_ITEMS,
												})
											: undefined
									}
									className={cn(
										stageActionClass,
										chipClass,
										"h-8 px-2 max-lg:h-9",
										!onStage &&
											"border-md-primary/45 text-md-primary hover:text-md-primary",
									)}
									onClick={() =>
										stage.toggleCharacterOnStage(actor.characterId)
									}
								>
									{t(
										onStage
											? "gm.stageStudio.takeOffStageShort"
											: hasPortrait
												? "gm.stageStudio.putOnStage"
												: "gm.stageStudio.putNameplateOnStage",
									)}
								</button>
							</li>
						);
					})}
					{actors.length === 0 ? (
						<li className="text-md-on-surface-variant px-2 py-3 text-label-medium">
							{t(
								query
									? "gm.stageStudio.castNoMatches"
									: "gm.stageStudio.castEmpty",
							)}
						</li>
					) : null}
				</ul>
			</div>
			<div className="border-md-outline-variant/55 flex shrink-0 flex-wrap items-center gap-1 border-t pt-2 text-label-small">
				<span className="text-md-on-surface-variant mr-auto">
					{t("gm.stageStudio.directorReferences")}
				</span>
				{(["nameplate", "hud"] as const).map((key) => (
					<button
						type="button"
						key={key}
						aria-pressed={stage.directorRefs[key]}
						className={cn(
							stageActionClass,
							chipClass,
							"h-7 px-2 text-label-small max-lg:h-9",
							stage.directorRefs[key] && stageSelectedClass,
						)}
						onClick={() =>
							stage.setDirectorRefs((refs) => ({ ...refs, [key]: !refs[key] }))
						}
					>
						{t(
							key === "nameplate"
								? "gm.stageStudio.referenceNameplate"
								: "gm.stageStudio.toggleHud",
						)}
					</button>
				))}
			</div>
		</>
	);
}

function Layouts() {
	const stage = useGmStage();
	const [name, setName] = useState("");
	const busy = stage.presetSaving || !stage.canEditStage;
	return (
		<div className="grid gap-3">
			<div
				role="group"
				aria-label={t("gm.stageStudio.quickPresetsTitle")}
				className="grid grid-cols-2 gap-1.5"
			>
				{QUICK_PRESETS.map((id) => (
					<button
						type="button"
						key={id}
						disabled={!stage.canEditStage}
						onClick={() =>
							id === "clear" ? stage.clearStage() : stage.applyPreset(id)
						}
						className={cn(
							stageActionClass,
							chipClass,
							"h-8 rounded-lg max-lg:h-9",
							id === "clear" && "text-danger hover:text-danger",
						)}
					>
						{t(`gm.stageStudio.preset.${id}`)}
					</button>
				))}
			</div>
			<label className="text-md-on-surface flex items-center justify-between gap-2 text-label-medium">
				{t("gm.stageStudio.emphasizeSpeaker")}
				<Switch
					size="sm"
					checked={stage.displayComposition.emphasizeSpeaker}
					disabled={!stage.canEditStage}
					onCheckedChange={(emphasizeSpeaker) => {
						const next = { ...stage.draftComposition, emphasizeSpeaker };
						stage.handleChangeComposition(next);
						stage.handleCommitComposition(next);
					}}
				/>
			</label>
			<div className="border-md-outline-variant/55 grid gap-2 border-t pt-2.5">
				<h3 className="text-md-on-surface flex items-center justify-between gap-2 text-label-medium-emph">
					{t("gm.stageStudio.savedPresetsTitle")}
					<span className="text-md-on-surface-variant tabular-nums">
						{t("gm.stageStudio.savedPresetsCount", {
							count: stage.stagePresets.length,
							max: STAGE_MAX_PRESETS,
						})}
					</span>
				</h3>
				<form
					className="flex gap-1"
					onSubmit={(event) => {
						event.preventDefault();
						if (
							!name.trim() ||
							busy ||
							stage.stagePresets.length >= STAGE_MAX_PRESETS
						)
							return;
						void stage.savePreset(name.trim()).then((saved) => {
							if (saved) setName("");
						});
					}}
				>
					<Input
						type="text"
						aria-label={t("gm.stageStudio.presetNameShort")}
						placeholder={t("gm.stageStudio.presetNameShort")}
						value={name}
						onChange={(event) => setName(event.target.value)}
						maxLength={40}
						disabled={busy}
						className="h-8 min-w-0 px-2.5 text-label-medium max-lg:h-9"
					/>
					<button
						type="submit"
						disabled={
							busy ||
							!name.trim() ||
							stage.stagePresets.length >= STAGE_MAX_PRESETS
						}
						className={cn(
							stageActionClass,
							stagePublishClass,
							"h-8 max-lg:h-9",
						)}
					>
						{t("common.save")}
					</button>
				</form>
				<ul className="grid gap-1">
					{stage.stagePresets.map((preset) => (
						<li
							key={preset.id}
							className="bg-md-surface-container/65 grid min-w-0 gap-0.5 rounded-lg px-2 py-1"
						>
							<span
								className="text-md-on-surface truncate text-label-medium"
								title={preset.name}
							>
								{preset.name}
							</span>
							<div className="flex gap-1">
								<button
									type="button"
									disabled={busy}
									className={cn(
										stageActionClass,
										"text-md-tertiary h-7 max-lg:h-9",
									)}
									onClick={() => stage.loadPreset(preset)}
								>
									{t("gm.stageStudio.presetLoadShort")}
								</button>
								<button
									type="button"
									disabled={busy}
									className={cn(
										stageActionClass,
										"text-md-tertiary h-7 max-lg:h-9",
									)}
									onClick={() => void stage.overwritePreset(preset)}
								>
									{t("gm.stageStudio.presetOverwriteShort")}
								</button>
								<button
									type="button"
									disabled={busy}
									className={cn(
										stageActionClass,
										"text-danger h-7 hover:text-danger max-lg:h-9",
									)}
									onClick={() => void stage.deletePreset(preset)}
								>
									{t("common.delete")}
								</button>
							</div>
						</li>
					))}
				</ul>
			</div>
		</div>
	);
}

function LiveSyncStrip() {
	const stage = useGmStage();
	return (
		<div className="bg-md-surface-container-low/75 border-md-outline-variant/60 shrink-0 border-t px-3 pt-2 pb-3">
			<label className="flex items-center justify-between gap-2 text-label-medium-emph">
				{t("gm.stageStudio.liveSync")}
				<Switch
					size="sm"
					checked={stage.stageLiveSync && !stage.ended}
					disabled={!stage.canEditStage}
					onCheckedChange={stage.requestToggleLiveSync}
				/>
			</label>
			{stage.liveSyncConfirmOpen && stage.canEditStage ? (
				<div className="mt-1.5 grid gap-1 text-label-small text-md-on-surface-variant">
					<p>{t("gm.stageStudio.liveSyncConfirm")}</p>
					<div className="flex flex-wrap gap-1">
						<button
							type="button"
							className={cn(
								stageActionClass,
								stagePublishClass,
								"min-h-8 px-2 text-label-small max-lg:min-h-9",
							)}
							onClick={stage.confirmLiveSyncWithPublish}
						>
							{t("gm.stageStudio.liveSyncPublish")}
						</button>
						<button
							type="button"
							className={cn(
								stageActionClass,
								"min-h-8 px-2 text-label-small max-lg:min-h-9",
							)}
							onClick={stage.confirmLiveSyncWithDiscard}
						>
							{t("gm.stageStudio.liveSyncDiscard")}
						</button>
						<button
							type="button"
							className={cn(
								stageActionClass,
								"min-h-8 px-2 text-label-small max-lg:min-h-9",
							)}
							onClick={() => stage.setLiveSyncConfirmOpen(false)}
						>
							{t("common.cancel")}
						</button>
					</div>
				</div>
			) : (
				<p className="text-md-on-surface-variant mt-0.5 text-label-small">
					{t(
						stage.ended
							? "gm.stageStudio.statusEnded"
							: "gm.stageStudio.liveSyncHint",
					)}
				</p>
			)}
		</div>
	);
}

export function GmStageComposerContent({ fineTune }: { fineTune?: ReactNode }) {
	const mobile = fineTune !== undefined;
	const [tab, setTab] = useState<ComposerTab>(mobile ? "fine" : "actors");
	const tabs = [
		...(mobile
			? [{ id: "fine", label: t("gm.stageStudio.selectedTab") } as const]
			: []),
		{ id: "actors", label: t("gm.stageStudio.actorTab") },
		{
			id: "layouts",
			label: t(
				mobile ? "gm.stageStudio.layoutTabShort" : "gm.stageStudio.tabPresets",
			),
		},
	] as const;
	return (
		<>
			<div
				role="group"
				aria-label={t("gm.stageStudio.title")}
				className={cn(
					"flex shrink-0 items-center",
					mobile
						? "border-md-outline-variant/50 mx-3 border-b"
						: "bg-md-surface-container-low border-md-outline-variant/50 mx-2.5 mt-2.5 gap-0.5 rounded-full border p-0.5",
				)}
			>
				{tabs.map(({ id, label }) => (
					<button
						type="button"
						key={id}
						aria-pressed={tab === id}
						onClick={() => setTab(id)}
						className={cn(
							stageActionClass,
							"h-8 min-w-0 flex-1",
							mobile && "h-10 rounded-none border-b-2 border-transparent",
							tab === id &&
								(mobile
									? "border-md-secondary text-md-secondary"
									: stageSelectedClass),
						)}
					>
						{label}
					</button>
				))}
			</div>
			<div
				className={cn(
					"flex min-h-0 flex-1 flex-col",
					mobile ? "px-3 py-2" : "p-2.5",
					tab !== "actors" && "overflow-y-auto overscroll-contain",
				)}
			>
				{tab === "actors" ? (
					<ActorList />
				) : tab === "layouts" ? (
					<Layouts />
				) : (
					fineTune
				)}
			</div>
			{!mobile || tab === "layouts" ? <LiveSyncStrip /> : null}
		</>
	);
}

export function GmStageComposerWindow() {
	const stage = useOptionalGmStage();
	if (!stage) return null;
	const castCount = t("gm.stageStudio.castCount", {
		count: stage.displayComposition.items.length,
		max: STAGE_MAX_ITEMS,
	});
	return (
		<GmFloatingWindow
			id="stage"
			title={t("gm.stageStudio.title")}
			icon={Layers}
			headerCount={castCount}
			orbBadge={stage.hasUnsavedDraft ? stage.draftChangeCount : undefined}
			orbBadgeTone="warning"
			orbDot={
				stage.stageLiveSync && !stage.hasUnsavedDraft && !stage.ended
					? "live"
					: undefined
			}
			orbTooltipSub={
				stage.hasUnsavedDraft
					? t("gm.stageStudio.draftCount", { count: stage.draftChangeCount })
					: castCount
			}
			resizable
			bodyClassName="overflow-hidden p-0"
		>
			<GmStageComposerContent />
		</GmFloatingWindow>
	);
}
