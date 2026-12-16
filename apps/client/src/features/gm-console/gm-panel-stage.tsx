import type { ChatMessageDto, SessionPhase } from "@cogm/shared";
import { useParams } from "@tanstack/react-router";
import type { LucideIcon } from "lucide-react";
import {
	ArrowUpRight,
	Ban,
	Check,
	ChevronRight,
	ChevronsUpDown,
	ChevronUp,
	Clapperboard,
	GripVertical,
	HeartPulse,
	Inbox,
	MessagesSquare,
	Music2,
	Pause,
	Play,
	Speech,
	Theater,
	Volume2,
	X,
} from "lucide-react";
import type { DragEvent, KeyboardEvent } from "react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import {
	getTrackCover,
	resolveTrackCoverSrc,
	TrackCover,
} from "@/components/shared/track-cover";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@/components/ui/popover";
import { Slider } from "@/components/ui/slider";
import { Textarea } from "@/components/ui/textarea";
import { t } from "@/i18n";
import { sessionPhaseLabel, sessionStatusLabel } from "@/i18n/labels";
import { api } from "@/lib/api";
import {
	speakerInitialsOf,
	speakerNameOf,
	speakerRoleLabelOf,
} from "@/lib/chat-map";
import { errorText } from "@/lib/errors";
import { expressionLabel, formatDurationMmSs } from "@/lib/format";
import { sendSessionCommand } from "@/lib/session-socket";
import { cn } from "@/lib/utils";
import { usePlayStore } from "@/stores/play-store";
import { playbackModeLabel, useBgmPlayback } from "./gm-audio";
import { useOptionalGmFloating } from "./gm-floating-layout";
import { GmFloatingWindow } from "./gm-floating-window";
import {
	type CharacterStateEntry,
	orderBySeverity,
	stateEntries,
} from "./gm-state";
import { gmFloatingCard, gmFloatingCardIsland } from "./gm-styles";
import { useGmTool } from "./gm-tool-context";

const SESSION_PHASES: Array<{ key: SessionPhase; icon: LucideIcon }> = [
	{ key: "free_discussion", icon: MessagesSquare },
	{ key: "performance_time", icon: Theater },
	{ key: "forced_cg", icon: Clapperboard },
	{ key: "free_performance", icon: Speech },
];

function queueContext(
	item: ChatMessageDto,
	expressionName?: string | null,
): string {
	if (item.channel === "ooc") {
		return `${speakerRoleLabelOf(item)} · ${t("gm.workbench.releaseToChat")}`;
	}
	return `${t("gm.workbench.roleplay")} · ${expressionLabel(
		item.expressionKey,
		expressionName,
	)}`;
}

function PhaseCard() {
	const { sessionId } = useParams({ from: "/gm/session/$sessionId" });
	const active = usePlayStore((state) => state.phase);
	const status = usePlayStore((state) => state.status);
	const floating = useOptionalGmFloating();
	const desktopFloating = Boolean(floating?.isDesktop && floating.portalHost);
	const [open, setOpen] = useState(false);
	const phaseLocked = status !== null && status !== "active";
	const activeLabel = active ? sessionPhaseLabel(active) : "—";
	const summaryText = phaseLocked
		? t("gm.workbench.phaseRequiresActive")
		: active
			? t(`gm.workbench.phaseSummary.${active}`)
			: t("gm.workbench.phaseUnset");

	function changePhase(phase: SessionPhase) {
		if (phaseLocked) {
			return;
		}
		setOpen(false);
		void api(`/gm/sessions/${encodeURIComponent(sessionId)}/phase`, {
			method: "POST",
			body: JSON.stringify({ phase }),
		}).catch((error) =>
			toast.error(errorText(error, "play.phaseUpdateFailed")),
		);
	}

	const popover = (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger asChild>
				{desktopFloating ? (
					<button
						type="button"
						className="text-md-on-surface hover:bg-md-on-surface/8 focus-visible:ring-focus-ring/50 -m-1.5 flex w-[calc(100%+12px)] items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left outline-none transition-colors duration-150 focus-visible:ring-4"
					>
						<span className="flex min-w-0 flex-col gap-0.5">
							<span className="text-md-primary truncate font-sans text-title-medium-emph leading-tight">
								{activeLabel}
							</span>
							<span className="text-md-on-surface-variant truncate text-label-medium">
								{summaryText}
							</span>
						</span>
						{open ? (
							<ChevronUp className="text-md-on-surface-variant size-4 shrink-0" />
						) : (
							<ChevronsUpDown className="text-md-on-surface-variant size-4 shrink-0" />
						)}
					</button>
				) : (
					<button
						type="button"
						{...gmFloatingCardIsland}
						className={cn(
				gmFloatingCard,
							"text-md-on-surface focus-visible:ring-focus-ring/50 flex min-h-32 shrink-0 flex-col gap-2 rounded-xl p-4 text-left outline-none transition-[background-color,border-color,box-shadow] duration-200 ease-standard-fast-effects focus-visible:ring-4 2xl:min-h-36 2xl:gap-2.5 2xl:p-5",
						)}
					>
						<span className="flex w-full items-center justify-between gap-2">
							<span className="text-md-on-surface-variant text-label-medium">
								{t("gm.console.phaseTitle")}
							</span>
							{open ? (
								<ChevronUp className="text-md-on-surface-variant size-5" />
							) : (
								<ChevronsUpDown className="text-md-on-surface-variant size-5" />
							)}
						</span>
						<span className="text-md-primary font-sans text-headline-small leading-[1.05] font-semibold 2xl:text-headline-medium">
							{activeLabel}
						</span>
						<span className="text-md-on-surface-variant text-label-large">
							{summaryText}
						</span>
					</button>
				)}
			</PopoverTrigger>
			<PopoverContent
				align="start"
				side="bottom"
				sideOffset={12}
				className="bg-md-surface-container-high shadow-overlay max-h-[70dvh] w-[min(380px,calc(100vw-1.5rem))] overflow-y-auto rounded-xl p-3"
			>
				<div className="flex h-11 items-center justify-between gap-3 px-3">
					<span className="text-md-on-surface text-title-small-emph">
						{t("gm.workbench.switchPhase")}
					</span>
					<Button
						type="button"
						variant="ghost"
						size="icon-sm"
						className="size-8"
						aria-label={t("common.close")}
						onClick={() => setOpen(false)}
					>
						<X className="size-4" />
					</Button>
				</div>
				{phaseLocked && status ? (
					<p className="bg-md-tertiary-container text-md-on-tertiary-container mx-1 mb-2 rounded-lg px-3 py-2 text-label-small">
						{t("gm.workbench.phaseRequiresActiveHint", {
							status: sessionStatusLabel(status),
						})}
					</p>
				) : null}
				<div className="flex flex-col gap-1">
					{SESSION_PHASES.map((phase) => {
						const selected = phase.key === active;
						return (
							<button
								key={phase.key}
								type="button"
								disabled={phaseLocked}
								aria-current={selected ? "true" : undefined}
								onClick={() => changePhase(phase.key)}
								className={cn(
									"flex h-22 w-full items-center gap-3.5 rounded-lg-inc p-3 px-4 text-left outline-none transition-colors duration-200 ease-standard-fast-effects focus-visible:ring-4 focus-visible:ring-focus-ring/50 disabled:cursor-not-allowed disabled:opacity-50",
									selected
										? "bg-md-secondary-container text-md-on-secondary-container"
										: "text-md-on-surface hover:bg-md-on-surface/8",
								)}
							>
								<phase.icon className="size-6 shrink-0" />
								<span className="flex min-w-0 flex-1 flex-col gap-1">
									<span className="text-title-medium-emph">
										{sessionPhaseLabel(phase.key)}
									</span>
									<span
										className={cn(
											"text-label-medium",
											selected
												? "text-md-on-secondary-container"
												: "text-md-on-surface-variant",
										)}
									>
										{t(`gm.workbench.phaseDetail.${phase.key}`)}
									</span>
								</span>
								{selected ? (
									<Check className="size-5 shrink-0" />
								) : (
									<span
										aria-hidden
										className="border-md-outline-variant size-4 shrink-0 rounded-full border-2"
									/>
								)}
							</button>
						);
					})}
				</div>
			</PopoverContent>
		</Popover>
	);

	if (!desktopFloating) {
		return popover;
	}

	return (
		<GmFloatingWindow
			id="phase"
			title={t("gm.console.phaseTitle")}
			icon={Clapperboard}
			orbTooltipSub={activeLabel}
			autoHeight
			bodyClassName="p-2.5"
		>
			{popover}
		</GmFloatingWindow>
	);
}

type QueueDragHandlers = {
	draggable: boolean;
	dragging: boolean;
	over: boolean;
	onDragStart: () => void;
	onDragEnd: () => void;
	onDragOver: (event: DragEvent<HTMLDivElement>) => void;
	onDragLeave: () => void;
	onDrop: () => void;
};

function QueueRow({
	item,
	expanded,
	onToggle,
	onReorder,
	disabled = false,
	drag,
	expressionName,
}: {
	item: ChatMessageDto;
	expanded: boolean;
	onToggle: () => void;
	onReorder: (direction: -1 | 1) => void;
	disabled?: boolean;
	drag?: QueueDragHandlers;
	expressionName?: string | null;
}) {
	const name = speakerNameOf(item);
	const context = queueContext(item, expressionName);
	const [rejectOpen, setRejectOpen] = useState(false);
	const [reason, setReason] = useState("");

	function onGripKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
		if (!event.altKey) {
			return;
		}
		if (event.key === "ArrowUp") {
			event.preventDefault();
			onReorder(-1);
		}
		if (event.key === "ArrowDown") {
			event.preventDefault();
			onReorder(1);
		}
	}

	const dragProps = drag
		? {
				draggable: drag.draggable,
				onDragStart: drag.onDragStart,
				onDragEnd: drag.onDragEnd,
				onDragOver: drag.onDragOver,
				onDragLeave: drag.onDragLeave,
				onDrop: drag.onDrop,
			}
		: {};

	if (!expanded) {
		return (
			<div
				{...dragProps}
				className={cn(
					"shrink-0 transition-opacity duration-150",
					drag?.dragging && "opacity-40",
				)}
			>
				<button
					type="button"
					onClick={onToggle}
					disabled={disabled}
					className="hover:bg-md-on-surface/8 flex h-13 w-full items-center gap-2.5 rounded-lg px-2 text-left outline-none transition-colors duration-150 ease-standard-fast-effects focus-visible:ring-4 focus-visible:ring-focus-ring/50 disabled:opacity-50"
				>
					<Avatar size="sm" className="bg-md-surface-container-high size-8">
						<AvatarFallback className="text-md-on-surface text-label-medium">
							{speakerInitialsOf(item)}
						</AvatarFallback>
					</Avatar>
					<span className="flex min-w-0 flex-1 flex-col">
						<span className="text-md-on-surface truncate text-label-large-emph">
							{name}
						</span>
						<span className="text-md-on-surface-variant truncate text-label-small">
							{context}
						</span>
					</span>
					<ChevronRight className="text-md-on-surface-variant size-4 shrink-0" />
				</button>
			</div>
		);
	}

	return (
		<div
			{...dragProps}
			data-queue-row={item.id}
			className={cn(
				"bg-md-surface-container-high border border-md-outline-variant/50 flex shrink-0 flex-col gap-2.5 rounded-3xl p-4 transition-opacity duration-150",
				drag?.dragging && "opacity-40",
				drag?.over && "ring-2 ring-inset ring-md-primary",
			)}
		>
			<div className="flex items-center gap-2.5">
				<Avatar size="sm" className="bg-md-primary-container size-8">
					<AvatarFallback className="text-md-on-primary-container text-label-medium">
						{speakerInitialsOf(item)}
					</AvatarFallback>
				</Avatar>
				<span className="flex min-w-0 flex-1 flex-col">
					<span className="text-md-on-surface truncate text-label-large-emph">
						{name}
					</span>
					<span className="text-md-on-surface-variant truncate text-label-small">
						{context}
					</span>
				</span>
				<button
					type="button"
					aria-label={t("gm.workbench.reorderAria", { name })}
					title={t("gm.workbench.reorderHint")}
					onKeyDown={onGripKeyDown}
					className="text-md-on-surface-variant hover:bg-md-on-surface/8 grid size-7 shrink-0 cursor-grab place-items-center rounded-full outline-none focus-visible:ring-4 focus-visible:ring-focus-ring/50 active:cursor-grabbing"
				>
					<GripVertical className="size-4" />
				</button>
			</div>
			<p className="text-md-on-surface-variant whitespace-pre-wrap break-words text-body-medium">
				{item.content}
			</p>
			<div className="flex items-center gap-2">
				<Button
					type="button"
					variant="primary"
					size="sm"
					className="h-12 flex-1"
					disabled={disabled}
					aria-label={t("gm.console.queueReleaseAria", { name })}
					onClick={() =>
						sendSessionCommand("chat:release", { messageId: item.id })
					}
				>
					<Play className="size-4" />
					{t("gm.workbench.releaseLine")}
				</Button>
				<Button
					type="button"
					variant="tertiary"
					size="icon-sm"
					className="bg-md-surface-container size-10 shrink-0"
					disabled={disabled}
					aria-label={t("gm.console.queueDiscardAria", { name })}
					title={t("gm.workbench.discardLine")}
					onClick={() => {
						setReason("");
						setRejectOpen(true);
					}}
				>
					<Ban className="size-4" />
				</Button>
			</div>
			<Dialog open={rejectOpen} onOpenChange={setRejectOpen}>
				<DialogContent className="max-w-sm">
					<DialogHeader>
						<DialogTitle>{t("gm.console.rejectTitle")}</DialogTitle>
						<DialogDescription>
							{t("gm.console.rejectDescription")}
						</DialogDescription>
					</DialogHeader>
					<div className="bg-md-surface-container-high flex flex-col gap-1 rounded-lg px-3 py-2">
						<span className="text-md-on-surface-variant text-label-small">
							{name}
						</span>
						<p className="text-md-on-surface text-body-medium whitespace-pre-wrap break-words">
							{item.content}
						</p>
					</div>
					<Textarea
						value={reason}
						onChange={(event) => setReason(event.target.value)}
						placeholder={t("gm.console.rejectReasonPlaceholder")}
						aria-label={t("gm.console.rejectReasonPlaceholder")}
						rows={3}
						maxLength={500}
					/>
					<div className="flex items-center justify-end gap-2">
						<Button
							type="button"
							variant="outline"
							onClick={() => setRejectOpen(false)}
						>
							{t("common.cancel")}
						</Button>
						<Button
							type="button"
							variant="danger"
							onClick={() => {
								const sent = sendSessionCommand("chat:discard", {
									messageId: item.id,
									...(reason.trim() ? { reason: reason.trim() } : {}),
								});
								if (!sent) {
									toast.error(t("chat.notConnected"));
									return;
								}
								setRejectOpen(false);
							}}
						>
							{t("gm.console.rejectConfirm")}
						</Button>
					</div>
				</DialogContent>
			</Dialog>
		</div>
	);
}

function QueueCard({ className }: { className?: string }) {
	const pending = usePlayStore((state) => state.pendingQueue);
	const discarded = usePlayStore((state) => state.discardedQueue);
	const characters = usePlayStore((state) => state.characters);
	const ended = usePlayStore((state) => state.status === "ended");
	const floating = useOptionalGmFloating();
	const desktopFloating = Boolean(floating?.isDesktop && floating.portalHost);
	const [expandedId, setExpandedId] = useState<string | null>(null);
	const [showDiscarded, setShowDiscarded] = useState(false);
	const [dragId, setDragId] = useState<string | null>(null);
	const [overId, setOverId] = useState<string | null>(null);
	const currentExpanded =
		pending.find((item) => item.id === expandedId)?.id ??
		pending[0]?.id ??
		null;
	const isEmpty = pending.length === 0 && discarded.length === 0;
	const countText = t("gm.workbench.queueCount", { count: pending.length });

	function reorder(index: number, direction: -1 | 1) {
		const ids = pending.map((entry) => entry.id);
		const target = index + direction;
		const current = ids[index];
		const swap = ids[target];
		if (current === undefined || swap === undefined) {
			return;
		}
		const next = [...ids];
		next[index] = swap;
		next[target] = current;
		sendSessionCommand("chat:reorder", { messageIds: next });
	}

	function move(sourceId: string, targetId: string) {
		if (sourceId === targetId) {
			return;
		}
		const ids = pending.map((entry) => entry.id);
		const from = ids.indexOf(sourceId);
		const to = ids.indexOf(targetId);
		if (from < 0 || to < 0) {
			return;
		}
		const next = [...ids];
		next.splice(from, 1);
		next.splice(from < to ? to - 1 : to, 0, sourceId);
		sendSessionCommand("chat:reorder", { messageIds: next });
	}

	function dragHandlers(item: ChatMessageDto): QueueDragHandlers {
		return {
			draggable: !ended && pending.length > 1,
			dragging: dragId === item.id,
			over: overId === item.id && dragId !== item.id,
			onDragStart: () => setDragId(item.id),
			onDragEnd: () => {
				setDragId(null);
				setOverId(null);
			},
			onDragOver: (event) => {
				if (!dragId || dragId === item.id) {
					return;
				}
				event.preventDefault();
				setOverId(item.id);
			},
			onDragLeave: () => {
				setOverId((current) => (current === item.id ? null : current));
			},
			onDrop: () => {
				if (dragId) {
					move(dragId, item.id);
				}
				setDragId(null);
				setOverId(null);
			},
		};
	}

	const queueBody = (
		<>
			{isEmpty ? (
				desktopFloating ? (
					<p className="text-md-on-surface-variant py-0.5 text-label-medium">
						{t("gm.workbench.queueEmptyTitle")}
					</p>
				) : (
					<div className="flex flex-1 flex-col items-center justify-center gap-1.5 py-3 text-center 2xl:py-5">
						<Inbox className="text-md-tertiary size-6" />
						<p className="text-md-on-surface-variant text-label-medium">
							{t("gm.workbench.queueEmptyTitle")}
						</p>
						<p className="text-md-on-surface-variant/75 hidden text-label-small 2xl:block">
							{t("gm.workbench.queueEmptyHint")}
						</p>
					</div>
				)
			) : null}
			<div
				className={cn(
					"-m-1 flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-1 pr-1.5",
					isEmpty && "hidden",
				)}
			>
				{pending.map((item, index) => (
					<QueueRow
						key={item.id}
						item={item}
						expanded={item.id === currentExpanded}
						disabled={ended}
						drag={dragHandlers(item)}
						expressionName={
							characters
								.find((character) => character.characterId === item.characterId)
								?.portraits?.find(
									(portrait) => portrait.expressionKey === item.expressionKey,
								)?.label ?? null
						}
						onToggle={() =>
							setExpandedId(item.id === currentExpanded ? null : item.id)
						}
						onReorder={(direction) => reorder(index, direction)}
					/>
				))}
				{discarded.length > 0 ? (
					<div className="mt-1 flex shrink-0 flex-col gap-1.5 border-t border-separator-secondary pt-2">
						<button
							type="button"
							onClick={() => setShowDiscarded((value) => !value)}
							className="text-md-on-surface-variant hover:bg-md-on-surface/8 flex h-8 items-center justify-between rounded-lg px-1 text-label-medium outline-none focus-visible:ring-4 focus-visible:ring-focus-ring/50"
						>
							<span>
								{t("gm.console.discardedCount", { count: discarded.length })}
							</span>
							<ChevronRight
								className={cn(
									"size-4 transition-transform",
									showDiscarded && "rotate-90",
								)}
							/>
						</button>
						{showDiscarded
							? discarded.map((item) => (
									<div key={item.id} className="flex flex-col gap-1">
										<div className="flex items-center gap-1.5">
											<span className="text-md-on-surface-variant min-w-0 flex-1 truncate text-label-small">
												{speakerNameOf(item)} · {item.content}
											</span>
											<Button
												type="button"
												variant="accentSoft"
												size="xs"
												className="h-7 px-2 text-label-small"
												disabled={ended}
												onClick={() =>
													sendSessionCommand("chat:restore", {
														messageId: item.id,
													})
												}
											>
												{t("gm.console.restore")}
											</Button>
										</div>
										{item.rejectionReason ? (
											<span className="text-danger-soft-foreground text-label-small">
												{t("gm.console.rejectedReason", {
													reason: item.rejectionReason,
												})}
											</span>
										) : null}
									</div>
								))
							: null}
					</div>
				) : null}
			</div>
		</>
	);

	if (desktopFloating) {
		return (
			<GmFloatingWindow
				id="queue"
				title={t("gm.workbench.queueTitle")}
				icon={Inbox}
				headerCount={countText}
				orbTooltipSub={countText}
				orbDot={pending.length > 0 ? "warning" : undefined}
				resizable={!isEmpty}
				autoHeight={isEmpty}
				bodyClassName={isEmpty ? "px-3 py-2.5" : "p-2.5"}
			>
				{queueBody}
			</GmFloatingWindow>
		);
	}

	return (
		<div
			{...gmFloatingCardIsland}
			className={cn(
				gmFloatingCard,
				"flex min-h-0 shrink-0 flex-col gap-2.5 overflow-hidden rounded-xl p-3 2xl:gap-3 2xl:p-3.5",
				className,
			)}
		>
			<div className="flex shrink-0 items-center justify-between gap-3">
				<span className="text-md-on-surface text-label-large-emph">
					{t("gm.workbench.queueTitle")}
				</span>
				<span className="text-md-on-surface-variant text-label-medium">
					{countText}
				</span>
			</div>
			{queueBody}
		</div>
	);
}

function CharacterStateRow({ entry }: { entry: CharacterStateEntry }) {
	const { character, critical, summary, bars } = entry;
	const matchedBars = bars.filter((bar) => summary.includes(bar.label));
	const primaryBars = (matchedBars.length > 0 ? matchedBars : bars).slice(0, 2);
	const roleText =
		character.kind === "pc" ? t("common.pc") : t("common.npc");

	return (
		<div
			className={cn(
				"flex h-[66px] shrink-0 items-center gap-2 rounded-md border px-2 py-1.5 transition-colors duration-150",
				critical
					? "bg-md-error-container/42 border-md-error/38"
					: "bg-md-surface-container/82 border-md-on-surface/[0.055]",
			)}
		>
			<Avatar
				size="sm"
				className={cn(
					"size-7 shrink-0",
					critical
						? "bg-md-error-container"
						: character.kind === "pc"
							? "bg-md-primary-container"
							: "bg-md-surface-container-highest",
				)}
			>
				<AvatarFallback
					className={cn(
						"text-label-medium",
						critical
							? "text-md-on-error-container"
							: character.kind === "pc"
								? "text-md-on-primary-container"
								: "text-md-on-surface",
					)}
				>
					{character.name.slice(0, 1)}
				</AvatarFallback>
			</Avatar>
			<div className="flex min-w-0 flex-1 flex-col gap-1">
				<div className="flex items-center justify-between gap-2">
					<span
						className={cn(
							"truncate text-label-large font-medium",
							critical ? "text-md-on-error-container" : "text-md-on-surface",
						)}
					>
						{character.name}
					</span>
					<span
						className={cn(
							"shrink-0 font-mono text-label-small",
							critical
								? "text-md-error font-semibold"
								: "text-md-on-surface-variant",
						)}
					>
						{roleText}
					</span>
				</div>
				<span
					className={cn(
						"truncate font-mono text-[11px] tracking-tight tabular-nums",
						critical
							? "text-md-on-error-container/90"
							: "text-md-on-surface-variant",
					)}
				>
					{summary}
				</span>
				{primaryBars.length > 0 ? (
					<div
						className={cn(
							"grid gap-2 pt-0.5",
							primaryBars.length > 1 ? "grid-cols-2" : "grid-cols-1",
						)}
					>
						{primaryBars.map((bar, index) => {
							const pct =
								bar.max > 0
									? Math.max(0, Math.min(100, Math.round((bar.current / bar.max) * 100)))
									: 0;
							return (
								<div
									key={bar.key}
									className={cn(
										"h-[3px] w-full overflow-hidden rounded-full",
										critical
											? "bg-md-error/24"
											: "bg-md-on-surface/16",
									)}
								>
									{pct > 0 ? (
										<div
											className={cn(
												"h-full rounded-full",
												index === 0 ? "bg-md-primary" : "bg-gm-bar-secondary",
											)}
											style={{ width: `${pct}%` }}
										/>
									) : null}
								</div>
							);
						})}
					</div>
				) : null}
			</div>
		</div>
	);
}

function CharacterStateCard() {
	const characters = usePlayStore((state) => state.characters);
	const { openTool } = useGmTool();
	const floating = useOptionalGmFloating();
	const desktopFloating = Boolean(floating?.isDesktop && floating.portalHost);
	const entries = useMemo(
		() => orderBySeverity(stateEntries(characters)),
		[characters],
	);
	const featured = entries[0] ?? null;
	const criticalCount = useMemo(
		() => entries.filter((entry) => entry.critical).length,
		[entries],
	);

	const listContent =
		entries.length > 0 ? (
			<div
				data-slot={
					desktopFloating && entries.length > 4
						? "gm-scroll-fade-bottom"
						: undefined
				}
				className={cn(
					"-mr-1 flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto overscroll-contain pr-1",
					desktopFloating && entries.length > 4 && "pb-5",
				)}
			>
				{entries.map((entry) => (
					<CharacterStateRow
						key={entry.character.characterId}
						entry={entry}
					/>
				))}
			</div>
		) : (
			<p className="text-md-on-surface-variant py-1 text-label-small">
				{t("gm.console.noCharacters")}
			</p>
		);

	if (desktopFloating) {
		return (
			<GmFloatingWindow
				id="roster"
				title={t("gm.workbench.stateTitle")}
				icon={HeartPulse}
				headerCount={entries.length}
				headerAlert={
					criticalCount > 0
						? t("gm.workbench.criticalCount", { count: criticalCount })
						: undefined
				}
				headerExtra={
					<button
						type="button"
						aria-label={t("gm.workbench.openCharacters")}
						title={t("gm.workbench.openCharacters")}
						onClick={(event) => {
							event.stopPropagation();
							openTool("characters");
						}}
						className="bg-md-on-surface/[0.07] border-md-on-surface/[0.09] text-md-on-surface-variant hover:bg-md-on-surface/16 hover:text-md-on-surface grid size-7 place-items-center rounded-full border outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-focus-ring"
					>
						<ArrowUpRight className="size-3.5" aria-hidden="true" />
					</button>
				}
				orbBadge={criticalCount > 0 ? criticalCount : undefined}
				orbBadgeTone="danger"
				orbTooltipSub={
					featured
						? `${featured.character.name} · ${entries.length}`
						: String(entries.length)
				}
				resizable
				bodyClassName="p-2.5"
			>
				{listContent}
			</GmFloatingWindow>
		);
	}

	return (
		<div
			{...gmFloatingCardIsland}
			className={cn(
				gmFloatingCard,
				"flex shrink-0 flex-col gap-2 rounded-3xl p-3 2xl:gap-2.5 2xl:p-3.5",
			)}
		>
			<div className="flex items-center justify-between gap-2">
				<span className="text-md-on-surface text-label-large-emph">
					{t("gm.workbench.stateTitle")}
				</span>
				<Button
					type="button"
					variant="ghost"
					size="icon-sm"
					className="text-md-on-surface-variant size-7"
					aria-label={t("gm.workbench.openCharacters")}
					onClick={() => openTool("characters")}
				>
					<ArrowUpRight className="size-4" />
				</Button>
			</div>
			{listContent}
		</div>
	);
}

function AudioMiniCard() {
	const {
		current,
		bgm,
		durationMs,
		displayPosition,
		setSeekDraft,
		togglePlay,
		seek,
	} = useBgmPlayback();
	const { openTool } = useGmTool();
	const floating = useOptionalGmFloating();
	const desktopFloating = Boolean(floating?.isDesktop && floating.portalHost);
	const hasTrack = Boolean(current || bgm?.trackId);
	const currentCover = getTrackCover(current);
	const bgmCover = getTrackCover(bgm);
	const coverAssetId = currentCover.coverAssetId ?? bgmCover.coverAssetId;
	const coverUrl = currentCover.coverUrl ?? bgmCover.coverUrl;
	const hasCover = Boolean(resolveTrackCoverSrc({ coverAssetId, coverUrl }));
	const trackTitle = current?.name ?? bgm?.name ?? t("gm.console.audioNone");
	const subtitle = hasTrack
		? bgm?.playing
			? t("gm.workbench.bgmLoopPlaying", {
					loop: playbackModeLabel(bgm?.mode ?? "single"),
				})
			: t("gm.workbench.bgmPaused")
		: t("gm.workbench.bgmNone");

	const compactEmptyBody = (
		<div className="flex items-center justify-between gap-2.5">
			<span className="text-md-on-surface-variant min-w-0 truncate text-label-medium">
				{trackTitle}
			</span>
			<Button
				type="button"
				variant="tertiarySoft"
				size="xs"
				className="h-7 shrink-0 rounded-full border border-transparent px-2.5 text-label-small"
				aria-label={t("gm.workbench.openAudio")}
				onClick={() => openTool("audio")}
			>
				<Volume2 className="size-3.5" />
				{t("gm.workbench.bgmPickTrack")}
			</Button>
		</div>
	);

	const body =
		desktopFloating && !hasTrack ? (
			compactEmptyBody
		) : (
			<div className="flex flex-col gap-1">
			<div className="flex items-center gap-2.5">
				{hasCover ? (
					<TrackCover
						size="sm"
						coverAssetId={coverAssetId}
						coverUrl={coverUrl}
						playing={Boolean(bgm?.playing)}
					/>
				) : !desktopFloating ? (
					<Music2 className="text-md-on-surface-variant size-5 shrink-0" />
				) : null}
				<span className="flex min-w-0 flex-1 flex-col">
					<span className="text-md-on-surface truncate text-label-large-emph">
						{trackTitle}
					</span>
					<span className="text-md-on-surface-variant truncate text-label-small">
						{subtitle}
					</span>
				</span>
				<Button
					type="button"
					variant="primary"
					size="icon-sm"
					className="size-9 shrink-0"
					disabled={!bgm?.trackId && !current}
					aria-label={
						bgm?.playing
							? t("gm.console.audioPause")
							: t("gm.console.audioPlay")
					}
					onClick={togglePlay}
				>
					{bgm?.playing ? (
						<Pause className="size-4" />
					) : (
						<Play className="size-4" />
					)}
				</Button>
			</div>
			<Slider
				size="sm"
				wavy
				value={[displayPosition]}
				min={0}
				max={Math.max(durationMs, 1)}
				playing={Boolean(bgm?.playing)}
				disabled={durationMs <= 0}
				aria-label={t("gm.console.progressAria")}
				className={cn(durationMs <= 0 && "opacity-40", "min-h-7!")}
				onValueChange={(value) => setSeekDraft(value[0] ?? 0)}
				onValueCommit={(value) => seek(value[0] ?? 0)}
			/>
			<div className="flex items-center justify-between gap-2">
				<span className="text-md-on-surface-variant font-mono text-label-small tabular-nums">
					{formatDurationMmSs(displayPosition)}
				</span>
				<span className="flex items-center gap-2">
					<span className="text-md-on-surface-variant font-mono text-label-small tabular-nums">
						{formatDurationMmSs(durationMs)}
					</span>
					<button
						type="button"
						aria-label={t("gm.workbench.openAudio")}
						className="text-md-on-surface-variant hover:bg-md-on-surface/10 hover:text-md-on-surface grid size-7 place-items-center rounded-full outline-none transition-colors duration-150 focus-visible:ring-4 focus-visible:ring-focus-ring/50"
						onClick={() => openTool("audio")}
					>
						<Volume2 className="size-4" />
					</button>
				</span>
			</div>
		</div>
	);

	if (desktopFloating) {
		return (
			<GmFloatingWindow
				id="bgm"
				title={t("gm.workbench.bgmMiniTitle")}
				icon={Music2}
				orbSpinning={Boolean(bgm?.playing)}
				orbTooltipSub={
					bgm?.playing
						? `${trackTitle} · ${formatDurationMmSs(displayPosition)}`
						: trackTitle
				}
				autoHeight
				bodyClassName="p-2.5"
			>
				{body}
			</GmFloatingWindow>
		);
	}

	return (
		<div
			{...gmFloatingCardIsland}
			className={cn(
				gmFloatingCard,
				"flex shrink-0 flex-col gap-1 rounded-3xl p-2.5 2xl:p-3",
			)}
		>
			{body}
		</div>
	);
}

export { AudioMiniCard, CharacterStateCard, PhaseCard, QueueCard, QueueRow };
