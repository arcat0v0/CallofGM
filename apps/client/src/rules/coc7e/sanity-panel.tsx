import { coc7e } from "@cogm/shared";
import {
	Brain,
	ChevronDown,
	ChevronRight,
	Clock,
	Dices,
	Flame,
	History,
	RotateCcw,
	ShieldOff,
	Trash2,
} from "lucide-react";
import { useEffect, useId, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { t } from "@/i18n";
import { sendSessionCommand } from "@/lib/session-socket";
import { cn } from "@/lib/utils";

export function insanityKindLabel(
	kind: coc7e.Coc7eInsanityKind | null | undefined,
): string {
	switch (kind) {
		case "temporary":
			return t("coc7e.sanity.kindTemporary");
		case "indefinite":
			return t("coc7e.sanity.kindIndefinite");
		case "permanent":
			return t("coc7e.sanity.kindPermanent");
		default:
			return "";
	}
}

export function historyOutcomeLabel(
	outcome: coc7e.Coc7eSanityHistoryOutcome,
): string {
	switch (outcome) {
		case "none":
			return t("coc7e.sanity.outcomeNone");
		case "repressed":
			return t("coc7e.sanity.outcomeRepressed");
		case "temporary":
			return t("coc7e.sanity.kindTemporary");
		case "indefinite":
			return t("coc7e.sanity.kindIndefinite");
		case "permanent":
			return t("coc7e.sanity.kindPermanent");
		case "superseded":
			return t("coc7e.sanity.outcomeSuperseded");
	}
}

export function formatBoutDuration(
	bout: Pick<coc7e.Coc7eSanityBout, "duration" | "unit">,
): string {
	return bout.unit === "rounds"
		? t("coc7e.sanity.boutDurationRounds", { n: bout.duration })
		: t("coc7e.sanity.boutDurationHours", { n: bout.duration });
}

interface CocSanitySectionProps {
	characterId: string;
	state: coc7e.CharacterSessionState;
	mode: "gm" | "player";
	canPerform?: boolean;
}

export function CocSanitySection({
	characterId,
	state,
	mode,
	canPerform = false,
}: CocSanitySectionProps) {
	const tracker =
		state.sanity ?? coc7e.createInitialCoc7eSanityTracker(state.san);
	const threshold = coc7e.coc7eEffectiveDailyThreshold(tracker);
	const flow = tracker.activeFlow ?? null;
	const recommendedMythos = coc7e.coc7eRecommendedMythosGain(tracker);

	const [customThreshold, setCustomThreshold] = useState(
		tracker.dailyThresholdOverride != null
			? String(tracker.dailyThresholdOverride)
			: "",
	);
	const [boutMode, setBoutMode] =
		useState<coc7e.Coc7eMadnessBoutMode>("realtime");
	const [boutDuration, setBoutDuration] = useState("");
	const [boutSymptom, setBoutSymptom] = useState("");
	const [keepTempOnEnd, setKeepTempOnEnd] = useState(false);
	const [mythosGain, setMythosGain] = useState(String(recommendedMythos));
	const [keepHistory, setKeepHistory] = useState(true);
	const [historyOpen, setHistoryOpen] = useState(false);
	const historyPanelId = useId();

	useEffect(() => {
		setCustomThreshold(
			tracker.dailyThresholdOverride != null
				? String(tracker.dailyThresholdOverride)
				: "",
		);
	}, [tracker.dailyThresholdOverride]);

	useEffect(() => {
		setMythosGain(String(recommendedMythos));
	}, [recommendedMythos, flow?.id]);

	function dispatch(action: string, input?: Record<string, unknown>) {
		const payload: Record<string, unknown> = { action, characterId };
		if (input !== undefined) {
			payload.input = input;
		}
		const sent = sendSessionCommand("rule:action", payload);
		if (!sent) {
			toast.error(t("chat.notConnected"));
		}
	}

	function handleResetDaily() {
		const trimmed = customThreshold.trim();
		if (!trimmed) {
			dispatch("san-reset-daily", { threshold: null });
			return;
		}
		const parsed = Number.parseInt(trimmed, 10);
		if (Number.isNaN(parsed) || parsed < 0 || parsed > 99) {
			toast.error(t("coc7e.sanity.dailyThresholdInput"));
			return;
		}
		dispatch("san-reset-daily", { threshold: parsed });
	}

	function handleStartBout() {
		if (!flow) return;
		const trimmedDuration = boutDuration.trim();
		const parsedDuration = trimmedDuration
			? Number.parseInt(trimmedDuration, 10)
			: undefined;
		const validDuration =
			parsedDuration !== undefined &&
			Number.isInteger(parsedDuration) &&
			parsedDuration >= 1 &&
			parsedDuration <= 10
				? parsedDuration
				: undefined;
		dispatch("san-start-bout", {
			flowId: flow.id,
			mode: boutMode,
			...(validDuration !== undefined ? { duration: validDuration } : {}),
			...(boutSymptom.trim() ? { symptom: boutSymptom.trim() } : {}),
		});
		setBoutDuration("");
		setBoutSymptom("");
	}

	function handleEndBout() {
		if (!flow) return;
		dispatch("san-end-bout", {
			flowId: flow.id,
			keepTempInsanity: keepTempOnEnd,
		});
		setKeepTempOnEnd(false);
	}

	function handleFinalizeMythos(overrideGain?: number) {
		if (!flow) return;
		const parsed =
			overrideGain !== undefined
				? overrideGain
				: Number.parseInt(mythosGain.trim(), 10);
		const safeGain = Number.isNaN(parsed)
			? 0
			: Math.min(99, Math.max(0, parsed));
		dispatch("san-resolve-mythos", {
			flowId: flow.id,
			gain: safeGain,
			keepHistory,
		});
	}

	const hasInsanityStatus =
		state.statuses.includes("temp_insanity") ||
		state.statuses.includes("indefinite_insanity");

	const reachedThreshold = tracker.dailyLoss >= threshold && threshold > 0;

	return (
		<section
			aria-label={t("coc7e.sanity.sectionTitle")}
			className="bg-md-surface-container-high border-md-outline-variant/60 flex flex-col gap-3 rounded-xl border p-3"
		>
			<div className="flex flex-wrap items-center justify-between gap-2">
				<div className="flex items-center gap-1.5">
					<Brain className="text-md-tertiary size-4 shrink-0" />
					<span className="text-md-on-surface text-label-large-emph">
						{t("coc7e.sanity.sectionTitle")}
					</span>
				</div>
				<div className="flex flex-wrap items-center gap-1.5">
					<Badge
						variant="soft"
						tone={reachedThreshold ? "danger" : "default"}
						size="sm"
					>
						{t("coc7e.sanity.dailySummary", {
							loss: tracker.dailyLoss,
							threshold,
						})}
					</Badge>
					{tracker.mythosGain > 0 ? (
						<Badge variant="soft" tone="accent" size="sm">
							{t("coc7e.sanity.mythosBonus", { gain: tracker.mythosGain })}
						</Badge>
					) : null}
				</div>
			</div>

			<div className="grid grid-cols-3 gap-2 text-center">
				<div className="bg-md-surface-container rounded-lg px-2 py-1.5">
					<div className="text-md-on-surface-variant text-label-small">
						{t("coc7e.sanity.dailyStart")}
					</div>
					<div className="text-md-on-surface font-mono text-title-small-emph tabular-nums">
						{tracker.dailyStartSan}
					</div>
				</div>
				<div className="bg-md-surface-container rounded-lg px-2 py-1.5">
					<div className="text-md-on-surface-variant text-label-small">
						{t("coc7e.sanity.dailyLoss")}
					</div>
					<div
						className={cn(
							"font-mono text-title-small-emph tabular-nums",
							reachedThreshold ? "text-danger" : "text-md-on-surface",
						)}
					>
						{tracker.dailyLoss}
					</div>
				</div>
				<div className="bg-md-surface-container rounded-lg px-2 py-1.5">
					<div className="text-md-on-surface-variant text-label-small">
						{t("coc7e.sanity.dailyThreshold")}
					</div>
					<div className="text-md-on-surface font-mono text-title-small-emph tabular-nums">
						{threshold}
					</div>
				</div>
			</div>

			{mode === "gm" ? (
				<div className="flex flex-wrap items-center gap-2">
					<Input
						type="text"
						value={customThreshold}
						inputMode="numeric"
						aria-label={t("coc7e.sanity.dailyThresholdInput")}
						placeholder={t("coc7e.sanity.dailyThresholdInput")}
						className="h-9 min-w-[10rem] flex-1"
						onChange={(event) => setCustomThreshold(event.target.value)}
					/>
					<Button
						type="button"
						variant="tertiary"
						size="sm"
						className="h-9 gap-1.5"
						onClick={handleResetDaily}
					>
						<RotateCcw className="size-3.5" />
						{t("coc7e.sanity.dailyReset")}
					</Button>
				</div>
			) : null}

			{flow ? (
				<div className="bg-md-error-container/35 border-danger/35 flex flex-col gap-2.5 rounded-lg border p-3">
					<div className="flex flex-wrap items-center justify-between gap-2">
						<div className="flex flex-wrap items-center gap-1.5">
							<Flame className="text-danger size-4 shrink-0" />
							<span className="text-md-on-surface text-label-large-emph">
								{flow.phase === "pending_int"
									? t("coc7e.sanity.pendingIntTitle")
									: flow.phase === "madness_pending"
										? t("coc7e.sanity.madnessPendingTitle")
										: flow.phase === "bout_active"
											? t("coc7e.sanity.boutActiveTitle")
											: t("coc7e.sanity.mythosPendingTitle")}
							</span>
						</div>
						<div className="flex flex-wrap items-center gap-1.5">
							{flow.insanityKind ? (
								<Badge variant="soft" tone="danger" size="sm">
									{insanityKindLabel(flow.insanityKind)}
								</Badge>
							) : null}
							{flow.hidden ? (
								<Badge variant="soft" tone="default" size="sm">
									{t("coc7e.sanity.hiddenTag")}
								</Badge>
							) : null}
						</div>
					</div>

					<p className="text-md-on-surface-variant text-label-small">
						{flow.reason ? `${flow.reason} · ` : ""}
						SAN {flow.sanBefore} → {flow.sanAfter}（−{flow.loss}）
						{flow.intCheck
							? ` · INT ${flow.intCheck.roll}/${flow.intCheck.target}`
							: ""}
					</p>

					{flow.phase === "pending_int" ? (
						<div className="flex flex-col gap-2">
							<p className="text-md-on-surface-variant text-label-small">
								{t("coc7e.sanity.pendingIntDesc")}
							</p>
							{mode === "gm" || canPerform ? (
								<Button
									type="button"
									variant="primary"
									size="sm"
									className="h-9 self-start gap-1.5"
									onClick={() =>
										dispatch("san-int-check", { flowId: flow.id })
									}
								>
									<Dices className="size-4" />
									{t("coc7e.sanity.rollInt")}
								</Button>
							) : null}
						</div>
					) : null}

					{flow.phase === "madness_pending" && mode === "gm" ? (
						<div className="flex flex-col gap-2">
							<div className="flex flex-wrap gap-1.5">
								<Button
									type="button"
									size="sm"
									variant={boutMode === "realtime" ? "tonal" : "tertiary"}
									className="h-8 flex-1"
									onClick={() => setBoutMode("realtime")}
								>
									{t("coc7e.sanity.boutModeRealtime")}
								</Button>
								<Button
									type="button"
									size="sm"
									variant={boutMode === "summary" ? "tonal" : "tertiary"}
									className="h-8 flex-1"
									onClick={() => setBoutMode("summary")}
								>
									{t("coc7e.sanity.boutModeSummary")}
								</Button>
							</div>
							<div className="flex flex-wrap gap-2">
								<Input
									type="text"
									value={boutDuration}
									inputMode="numeric"
									aria-label={t("coc7e.sanity.boutDurationAria")}
									placeholder={t("coc7e.sanity.boutDurationPlaceholder")}
									className="h-9 w-40"
									onChange={(event) => setBoutDuration(event.target.value)}
								/>
								<Input
									type="text"
									value={boutSymptom}
									placeholder={t("coc7e.sanity.boutSymptomPlaceholder")}
									className="h-9 min-w-[10rem] flex-1"
									onChange={(event) => setBoutSymptom(event.target.value)}
								/>
							</div>
							<div className="flex flex-wrap items-center gap-2">
								<Button
									type="button"
									variant="primary"
									size="sm"
									className="h-9 gap-1.5"
									onClick={handleStartBout}
								>
									<Clock className="size-4" />
									{t("coc7e.sanity.startBout")}
								</Button>
								<Button
									type="button"
									variant="tertiary"
									size="sm"
									className="h-9"
									onClick={() => handleFinalizeMythos(0)}
								>
									{t("coc7e.sanity.skipBout")}
								</Button>
							</div>
						</div>
					) : null}

					{flow.phase === "bout_active" && flow.bout ? (
						<div className="flex flex-col gap-2">
							<p className="text-md-on-surface text-body-small">
								{flow.bout.mode === "realtime"
									? t("coc7e.sanity.boutModeRealtime")
									: t("coc7e.sanity.boutModeSummary")}
								{" · "}
								{formatBoutDuration(flow.bout)}
								{flow.bout.symptom ? ` · ${flow.bout.symptom}` : ""}
							</p>
							{mode === "gm" ? (
								<>
									<label className="text-md-on-surface-variant flex items-center justify-between gap-2 text-label-small">
										<span>{t("coc7e.sanity.keepTempInsanity")}</span>
										<Switch
											checked={keepTempOnEnd}
											onCheckedChange={(checked) =>
												setKeepTempOnEnd(Boolean(checked))
											}
										/>
									</label>
									<Button
										type="button"
										variant="primary"
										size="sm"
										className="h-9 self-start"
										onClick={handleEndBout}
									>
										{t("coc7e.sanity.endBout")}
									</Button>
								</>
							) : null}
						</div>
					) : null}

					{flow.phase === "mythos_pending" && mode === "gm" ? (
						<div className="flex flex-col gap-2">
							{flow.bout ? (
								<p className="text-md-on-surface-variant text-label-small">
									{flow.bout.mode === "realtime"
										? t("coc7e.sanity.boutModeRealtime")
										: t("coc7e.sanity.boutModeSummary")}
									{" · "}
									{formatBoutDuration(flow.bout)}
									{flow.bout.symptom ? ` · ${flow.bout.symptom}` : ""}
								</p>
							) : null}
							<div className="flex flex-wrap gap-1.5">
								{[
									{ value: 0, label: t("coc7e.sanity.mythosGainNone") },
									{ value: 5, label: t("coc7e.sanity.mythosGainFirst") },
									{ value: 1, label: t("coc7e.sanity.mythosGainNext") },
								].map((preset) => (
									<Button
										key={preset.value}
										type="button"
										size="sm"
										variant={
											mythosGain === String(preset.value) ? "tonal" : "tertiary"
										}
										className="h-8"
										onClick={() => setMythosGain(String(preset.value))}
									>
										{preset.label}
									</Button>
								))}
								<Input
									type="text"
									value={mythosGain}
									inputMode="numeric"
									aria-label={t("coc7e.sanity.mythosGainCustom")}
									className="h-8 w-20"
									onChange={(event) => setMythosGain(event.target.value)}
								/>
							</div>
							<label className="text-md-on-surface-variant flex items-center justify-between gap-2 text-label-small">
								<span>{t("coc7e.sanity.keepHistory")}</span>
								<Switch
									checked={keepHistory}
									onCheckedChange={(checked) =>
										setKeepHistory(Boolean(checked))
									}
								/>
							</label>
							<Button
								type="button"
								variant="primary"
								size="sm"
								className="h-9 self-start"
								onClick={() => handleFinalizeMythos()}
							>
								{t("coc7e.sanity.finalizeFlow")}
							</Button>
						</div>
					) : null}
				</div>
			) : null}

			{mode === "gm" && hasInsanityStatus && flow?.phase !== "bout_active" ? (
				<div className="flex justify-end">
					<Button
						type="button"
						variant="tertiary"
						size="sm"
						className="h-8 gap-1.5"
						onClick={() => dispatch("san-clear-insanity", { kind: "all" })}
					>
						<ShieldOff className="size-3.5" />
						{t("coc7e.sanity.clearInsanity")}
					</Button>
				</div>
			) : null}

			<div className="flex flex-col gap-1.5">
				<div className="flex flex-wrap items-center justify-between gap-2">
					<button
						type="button"
						aria-expanded={historyOpen}
						aria-controls={historyPanelId}
						aria-label={t("coc7e.sanity.toggleHistory")}
						className="text-md-on-surface-variant hover:text-md-on-surface focus-visible:outline-md-primary flex min-h-9 min-w-0 flex-1 items-center gap-1.5 rounded-md px-1 text-left text-label-medium focus-visible:outline-2"
						onClick={() => setHistoryOpen((open) => !open)}
					>
						{historyOpen ? (
							<ChevronDown className="size-3.5 shrink-0" aria-hidden="true" />
						) : (
							<ChevronRight className="size-3.5 shrink-0" aria-hidden="true" />
						)}
						<History className="size-3.5 shrink-0" aria-hidden="true" />
						<span className="truncate">
							{t("coc7e.sanity.historyTitle")} ({tracker.history.length})
						</span>
					</button>
					{mode === "gm" && tracker.history.length > 0 && historyOpen ? (
						<Button
							type="button"
							variant="ghost"
							size="sm"
							className="h-8 gap-1 px-2 text-label-small"
							onClick={() => dispatch("san-clear-history")}
						>
							<Trash2 className="size-3" />
							{t("coc7e.sanity.clearHistory")}
						</Button>
					) : null}
				</div>
				{historyOpen ? (
					<div id={historyPanelId}>
						{tracker.history.length === 0 ? (
							<p className="text-md-on-surface-variant/75 text-label-small">
								{t("coc7e.sanity.historyEmpty")}
							</p>
						) : (
							<ul className="flex max-h-48 flex-col gap-1 overflow-y-auto">
								{tracker.history.map((entry) => (
									<li
										key={entry.id}
										className="bg-md-surface-container flex items-start justify-between gap-2 rounded-lg px-2.5 py-1.5 text-label-small"
									>
										<div className="min-w-0 flex-1">
											<div className="flex flex-wrap items-center gap-1.5">
												<span className="text-md-on-surface font-mono font-semibold tabular-nums">
													SAN {entry.sanBefore}→{entry.sanAfter} (−{entry.loss})
												</span>
												<Badge
													variant="soft"
													tone={
														entry.outcome === "none" ||
														entry.outcome === "repressed"
															? "default"
															: "danger"
													}
													size="sm"
												>
													{historyOutcomeLabel(entry.outcome)}
												</Badge>
												{entry.mythosGain > 0 ? (
													<Badge variant="soft" tone="accent" size="sm">
														{t("coc7e.sanity.mythosBonus", {
															gain: entry.mythosGain,
														})}
													</Badge>
												) : null}
												{entry.hidden ? (
													<Badge variant="soft" tone="default" size="sm">
														{t("coc7e.sanity.hiddenTag")}
													</Badge>
												) : null}
											</div>
											<p className="text-md-on-surface-variant truncate">
												{[
													entry.reason,
													entry.bout
														? `${formatBoutDuration(entry.bout)}${entry.bout.symptom ? ` · ${entry.bout.symptom}` : ""}`
														: "",
												]
													.filter(Boolean)
													.join(" · ") || `1d100=${entry.roll}`}
											</p>
										</div>
										{mode === "gm" ? (
											<Button
												type="button"
												variant="ghost"
												size="sm"
												aria-label={t("coc7e.sanity.deleteHistoryEntry")}
												className="h-7 w-7 shrink-0 p-0"
												onClick={() =>
													dispatch("san-clear-history", { entryId: entry.id })
												}
											>
												<Trash2 className="size-3" />
											</Button>
										) : null}
									</li>
								))}
							</ul>
						)}
					</div>
				) : null}
			</div>
		</section>
	);
}
