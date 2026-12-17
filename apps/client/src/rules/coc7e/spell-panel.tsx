import { coc7e } from "@cogm/shared";
import {
	CheckCircle2,
	ChevronDown,
	ChevronRight,
	EyeOff,
	History,
	RotateCcw,
	Sparkles,
	XCircle,
} from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { t } from "@/i18n";
import { sendSessionCommand } from "@/lib/session-socket";
import { formatSpellAppliedSummary } from "./spell-card";

function parseOptionalInt(value: string): number | undefined {
	const trimmed = value.trim();
	if (!trimmed) return undefined;
	const parsed = Number.parseInt(trimmed, 10);
	if (Number.isNaN(parsed) || parsed < 0 || parsed > 99) return undefined;
	return parsed;
}

export function revertModeLabel(mode: coc7e.Coc7eSpellRevertMode): string {
	switch (mode) {
		case "safe":
			return t("coc7e.spell.revertModeSafe");
		case "delta":
			return t("coc7e.spell.revertModeDelta");
		case "restore_before":
			return t("coc7e.spell.revertModeRestore");
	}
}

interface CocSpellSectionProps {
	characterId: string;
	sheet: coc7e.Coc7eCharacterSheet | null;
	state: coc7e.CharacterSessionState;
	mode: "gm" | "player";
	canPerform?: boolean;
}

export function CocSpellSection({
	characterId,
	sheet,
	state,
	mode,
	canPerform = false,
}: CocSpellSectionProps) {
	const spells = sheet?.spells ?? [];
	const history = state.spellState?.history ?? [];
	const pendingCasts = history.filter((entry) => entry.status === "pending");
	const settledHistory = history.filter((entry) => entry.status !== "pending");
	const dailyLoss = state.sanity?.dailyLoss ?? 0;

	const [castHidden, setCastHidden] = useState(false);
	const [hpCostRaw, setHpCostRaw] = useState("");
	const [powCostRaw, setPowCostRaw] = useState("");
	const [note, setNote] = useState("");

	// Per-pending-cast resolve overrides keyed by castId
	const [overrides, setOverrides] = useState<
		Record<string, { mp: string; san: string; hp: string; pow: string }>
	>({});

	// Independent history collapse (default collapsed so GM editor & sheet stay compact)
	const [historyOpen, setHistoryOpen] = useState(false);
	const historyPanelId = useId();

	// Active revert preview state
	const [revertCastId, setRevertCastId] = useState<string | null>(null);
	const [revertMode, setRevertMode] =
		useState<coc7e.Coc7eSpellRevertMode>("safe");
	const [revertScope, setRevertScope] = useState<coc7e.Coc7eSpellRevertScope>({
		mp: true,
		san: true,
		hp: true,
	});
	const [confirmOverwrite, setConfirmOverwrite] = useState(false);

	function dispatch(action: string, input: Record<string, unknown>) {
		const sent = sendSessionCommand("rule:action", {
			action,
			characterId,
			input,
		});
		if (!sent) {
			toast.error(t("chat.notConnected"));
		}
	}

	function handleCast(spellIndex: number) {
		dispatch("spell-cast", {
			spellIndex,
			...(hpCostRaw.trim() ? { hpCostRaw: hpCostRaw.trim() } : {}),
			...(powCostRaw.trim() ? { powCostRaw: powCostRaw.trim() } : {}),
			...(note.trim() ? { note: note.trim() } : {}),
			...(mode === "gm" && castHidden ? { hidden: true } : {}),
		});
		setHpCostRaw("");
		setPowCostRaw("");
		setNote("");
	}

	function readOverride(castId: string) {
		return overrides[castId] ?? { mp: "", san: "", hp: "", pow: "" };
	}

	function setOverrideField(
		castId: string,
		field: "mp" | "san" | "hp" | "pow",
		value: string,
	) {
		setOverrides((prev) => ({
			...prev,
			[castId]: { ...readOverride(castId), [field]: value },
		}));
	}

	function handleResolve(entry: coc7e.Coc7eSpellCastRecord) {
		const cur = readOverride(entry.id);
		const mpVal = parseOptionalInt(cur.mp);
		const sanVal = parseOptionalInt(cur.san);
		const hpVal = parseOptionalInt(cur.hp);
		const powVal = parseOptionalInt(cur.pow);
		dispatch("spell-resolve", {
			castId: entry.id,
			...(mpVal !== undefined ? { mpOverride: mpVal } : {}),
			...(sanVal !== undefined ? { sanOverride: sanVal } : {}),
			...(hpVal !== undefined ? { hpOverride: hpVal } : {}),
			...(powVal !== undefined ? { powCost: powVal } : {}),
		});
	}

	function openRevert(castId: string) {
		if (revertCastId === castId) {
			setRevertCastId(null);
			return;
		}
		setRevertCastId(castId);
		setRevertMode("safe");
		setRevertScope({ mp: true, san: true, hp: true });
		setConfirmOverwrite(false);
	}

	function handleRevert(castId: string) {
		dispatch("spell-revert", {
			castId,
			mode: revertMode,
			scope: revertScope,
			...(revertMode === "restore_before" && confirmOverwrite
				? { confirmOverwrite: true }
				: {}),
		});
		setRevertCastId(null);
		setConfirmOverwrite(false);
	}

	if (spells.length === 0 && history.length === 0) {
		return null;
	}

	return (
		<section
			aria-label={t("coc7e.spell.sectionTitle")}
			className="bg-md-surface-container-high border-md-outline-variant/60 flex flex-col gap-3 rounded-xl border p-3"
		>
			<div className="flex flex-wrap items-center justify-between gap-2">
				<div className="flex items-center gap-1.5">
					<Sparkles className="text-md-tertiary size-4 shrink-0" />
					<span className="text-md-on-surface text-label-large-emph">
						{t("coc7e.spell.sectionTitle")}
					</span>
				</div>
				<div className="flex flex-wrap items-center gap-1.5">
					{pendingCasts.length > 0 ? (
						<Badge variant="soft" tone="warning" size="sm">
							{t("coc7e.spell.pendingTitle")} {pendingCasts.length}
						</Badge>
					) : null}
					<Badge variant="soft" tone="default" size="sm">
						{spells.length} / {settledHistory.length}
					</Badge>
				</div>
			</div>

			{pendingCasts.length > 0 ? (
				<div className="flex flex-col gap-2">
					<span className="text-warning text-label-medium-emph">
						{t("coc7e.spell.pendingTitle")} ({pendingCasts.length})
					</span>
					<ul className="flex flex-col gap-2">
						{pendingCasts.map((entry) => {
							const mpParsed = coc7e.parseCoc7eSpellCostExpression(
								entry.mpCostRaw,
							);
							const sanParsed = coc7e.parseCoc7eSpellCostExpression(
								entry.sanCostRaw,
							);
							const hpParsed = coc7e.parseCoc7eSpellCostExpression(
								entry.hpCostRaw,
							);
							const ov = readOverride(entry.id);
							const missingManual =
								(mpParsed.kind === "manual" && ov.mp.trim() === "") ||
								(sanParsed.kind === "manual" && ov.san.trim() === "") ||
								(hpParsed.kind === "manual" && ov.hp.trim() === "");

							return (
								<li
									key={entry.id}
									className="bg-md-surface-container border-warning/35 flex flex-col gap-2 rounded-lg border px-2.5 py-2 text-label-small"
								>
									<div className="flex flex-wrap items-center justify-between gap-1.5">
										<div className="flex min-w-0 flex-wrap items-center gap-1.5">
											<span className="text-md-on-surface truncate font-semibold">
												{entry.spellName}
											</span>
											{entry.hidden ? (
												<Badge variant="soft" tone="default" size="sm">
													<EyeOff className="mr-1 size-3" />
													{t("coc7e.sanity.hiddenTag")}
												</Badge>
											) : null}
											<Badge variant="soft" tone="warning" size="sm">
												{t("coc7e.spell.statusPending")}
											</Badge>
										</div>
									</div>

									<p className="text-md-on-surface-variant">
										{[
											entry.mpCostRaw ? `MP ${entry.mpCostRaw}` : "",
											entry.sanCostRaw ? `SAN ${entry.sanCostRaw}` : "",
											entry.hpCostRaw ? `HP ${entry.hpCostRaw}` : "",
											entry.powCostRaw ? `POW ${entry.powCostRaw}` : "",
										]
											.filter(Boolean)
											.join(" · ") || "—"}
									</p>

									{mode === "gm" ? (
										<div className="border-md-outline-variant/50 flex flex-col gap-1.5 border-t pt-1.5">
											<div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
												<Input
													type="text"
													inputMode="numeric"
													value={ov.mp}
													aria-label={`${entry.spellName} ${t("coc7e.spell.overrideMpAria")}`}
													placeholder={
														mpParsed.kind === "manual"
															? t("coc7e.spell.overrideManualPlaceholder")
															: `MP (${entry.mpCostRaw || "0"})`
													}
													className="h-8 text-label-small"
													onChange={(event) =>
														setOverrideField(entry.id, "mp", event.target.value)
													}
												/>
												<Input
													type="text"
													inputMode="numeric"
													value={ov.san}
													aria-label={`${entry.spellName} ${t("coc7e.spell.overrideSanAria")}`}
													placeholder={
														sanParsed.kind === "manual"
															? t("coc7e.spell.overrideManualPlaceholder")
															: `SAN (${entry.sanCostRaw || "0"})`
													}
													className="h-8 text-label-small"
													onChange={(event) =>
														setOverrideField(
															entry.id,
															"san",
															event.target.value,
														)
													}
												/>
												<Input
													type="text"
													inputMode="numeric"
													value={ov.hp}
													aria-label={`${entry.spellName} ${t("coc7e.spell.overrideHpAria")}`}
													placeholder={
														hpParsed.kind === "manual"
															? t("coc7e.spell.overrideManualPlaceholder")
															: `HP (${entry.hpCostRaw || "0"})`
													}
													className="h-8 text-label-small"
													onChange={(event) =>
														setOverrideField(entry.id, "hp", event.target.value)
													}
												/>
												<Input
													type="text"
													inputMode="numeric"
													value={ov.pow}
													aria-label={`${entry.spellName} ${t("coc7e.spell.overridePowAria")}`}
													placeholder={`POW (${entry.powCostRaw || "0"})`}
													className="h-8 text-label-small"
													onChange={(event) =>
														setOverrideField(
															entry.id,
															"pow",
															event.target.value,
														)
													}
												/>
											</div>
											<div className="flex flex-wrap gap-1.5">
												<Button
													type="button"
													variant="primary"
													size="sm"
													className="h-8 gap-1"
													disabled={missingManual}
													onClick={() => handleResolve(entry)}
												>
													<CheckCircle2 className="size-3.5" />
													{t("coc7e.spell.resolveConfirm")}
												</Button>
												<Button
													type="button"
													variant="tertiary"
													size="sm"
													className="h-8 gap-1"
													onClick={() =>
														dispatch("spell-dismiss", { castId: entry.id })
													}
												>
													<XCircle className="size-3.5" />
													{t("coc7e.spell.dismissCast")}
												</Button>
											</div>
										</div>
									) : null}
								</li>
							);
						})}
					</ul>
				</div>
			) : null}

			{spells.length === 0 ? (
				<p className="text-md-on-surface-variant/75 text-label-small">
					{t("coc7e.spell.noLearnedSpells")}
				</p>
			) : (
				<div className="flex flex-col gap-2">
					{mode === "gm" ? (
						<div className="flex flex-col gap-1.5">
							<div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
								<Input
									type="text"
									value={hpCostRaw}
									aria-label={t("coc7e.spell.hpCostOptional")}
									placeholder={t("coc7e.spell.hpCostOptional")}
									className="h-8 text-label-small"
									onChange={(event) => setHpCostRaw(event.target.value)}
								/>
								<Input
									type="text"
									value={powCostRaw}
									aria-label={t("coc7e.spell.powCostOptional")}
									placeholder={t("coc7e.spell.powCostOptional")}
									className="h-8 text-label-small"
									onChange={(event) => setPowCostRaw(event.target.value)}
								/>
							</div>
							<div className="flex flex-wrap items-center justify-between gap-2">
								<Input
									type="text"
									value={note}
									aria-label={t("coc7e.spell.noteOptional")}
									placeholder={t("coc7e.spell.noteOptional")}
									className="h-8 min-w-[10rem] flex-1 text-label-small"
									onChange={(event) => setNote(event.target.value)}
								/>
								<label className="text-md-on-surface-variant flex items-center gap-1.5 text-label-small">
									<span>{t("coc7e.spell.castHidden")}</span>
									<Switch
										checked={castHidden}
										aria-label={t("coc7e.spell.castHidden")}
										onCheckedChange={(checked) =>
											setCastHidden(Boolean(checked))
										}
									/>
								</label>
							</div>
						</div>
					) : null}

					<ul className="flex max-h-48 flex-col gap-1.5 overflow-y-auto">
						{spells.map((spell, index) => (
							<li
								key={`${spell.name}-${index}`}
								className="bg-md-surface-container flex items-center justify-between gap-2 rounded-lg px-2.5 py-2"
							>
								<div className="min-w-0 flex-1">
									<p className="text-md-on-surface truncate text-label-large-emph">
										{spell.name}
									</p>
									<p className="text-md-on-surface-variant truncate text-label-small">
										{[
											spell.mpCost ? `MP ${spell.mpCost}` : "",
											spell.sanCost ? `SAN ${spell.sanCost}` : "",
											spell.castingTime,
										]
											.filter(Boolean)
											.join(" · ") || "—"}
									</p>
								</div>
								{mode === "gm" || canPerform ? (
									<Button
										type="button"
										variant="tonal"
										size="sm"
										className="h-8 shrink-0 gap-1"
										onClick={() => handleCast(index)}
									>
										<Sparkles className="size-3.5" />
										{t("coc7e.spell.castButton")}
									</Button>
								) : null}
							</li>
						))}
					</ul>
				</div>
			)}

			<div className="flex flex-col gap-1.5">
				<button
					type="button"
					aria-expanded={historyOpen}
					aria-controls={historyPanelId}
					aria-label={t("coc7e.spell.toggleHistory")}
					className="text-md-on-surface-variant hover:text-md-on-surface focus-visible:outline-md-primary flex min-h-9 w-full items-center gap-1.5 rounded-md px-1 text-left text-label-medium focus-visible:outline-2"
					onClick={() => setHistoryOpen((open) => !open)}
				>
					{historyOpen ? (
						<ChevronDown className="size-3.5 shrink-0" aria-hidden="true" />
					) : (
						<ChevronRight className="size-3.5 shrink-0" aria-hidden="true" />
					)}
					<History className="size-3.5 shrink-0" aria-hidden="true" />
					<span className="truncate">
						{t("coc7e.spell.historyTitle")} ({settledHistory.length})
					</span>
				</button>

				{historyOpen ? (
					<div id={historyPanelId}>
						{settledHistory.length === 0 ? (
							<p className="text-md-on-surface-variant/75 text-label-small">
								{t("coc7e.spell.historyEmpty")}
							</p>
						) : (
							<ul className="flex max-h-64 flex-col gap-2 overflow-y-auto">
								{settledHistory.map((entry) => {
									const canRevert =
										mode === "gm" &&
										entry.status === "resolved" &&
										entry.revertedAt === undefined;
									const isRevertOpen = revertCastId === entry.id;

									const preview = isRevertOpen
										? coc7e.previewCoc7eSpellRevert(
												{
													hp: state.hp,
													maxHp: state.maxHp,
													mp: state.mp,
													maxMp: state.maxMp,
													san: state.san,
													maxSan: state.maxSan,
													dailyLoss,
												},
												entry,
												revertMode,
												revertScope,
											)
										: null;

									const scopeAny =
										revertScope.mp || revertScope.san || revertScope.hp;
									const canExecuteRevert =
										preview !== null &&
										scopeAny &&
										preview.canApply &&
										(!preview.requiresOverwriteConfirm || confirmOverwrite);

									return (
										<li
											key={entry.id}
											className="bg-md-surface-container flex flex-col gap-2 rounded-lg px-2.5 py-2 text-label-small"
										>
											<div className="flex flex-wrap items-center justify-between gap-1.5">
												<div className="flex min-w-0 flex-wrap items-center gap-1.5">
													<span className="text-md-on-surface truncate font-semibold">
														{entry.spellName}
													</span>
													{entry.hidden ? (
														<Badge variant="soft" tone="default" size="sm">
															<EyeOff className="mr-1 size-3" />
															{t("coc7e.sanity.hiddenTag")}
														</Badge>
													) : null}
													<Badge
														variant="soft"
														tone={
															entry.revertedAt !== undefined
																? "default"
																: entry.status === "resolved"
																	? "success"
																	: "default"
														}
														size="sm"
													>
														{entry.revertedAt !== undefined
															? t("coc7e.spell.statusReverted")
															: entry.status === "resolved"
																? t("coc7e.spell.statusResolved")
																: t("coc7e.spell.statusDismissed")}
													</Badge>
												</div>
												{canRevert ? (
													<Button
														type="button"
														variant="ghost"
														size="sm"
														className="h-7 gap-1 px-2 text-label-small"
														onClick={() => openRevert(entry.id)}
													>
														<RotateCcw className="size-3" />
														{isRevertOpen
															? t("coc7e.spell.closeRevert")
															: t("coc7e.spell.openRevert")}
													</Button>
												) : null}
											</div>

											{entry.applied ? (
												<p className="text-md-on-surface-variant font-mono">
													{formatSpellAppliedSummary(entry.applied)}
												</p>
											) : (
												<p className="text-md-on-surface-variant">
													{[
														entry.mpCostRaw ? `MP ${entry.mpCostRaw}` : "",
														entry.sanCostRaw ? `SAN ${entry.sanCostRaw}` : "",
														entry.hpCostRaw ? `HP ${entry.hpCostRaw}` : "",
														entry.powCostRaw ? `POW ${entry.powCostRaw}` : "",
													]
														.filter(Boolean)
														.join(" · ") || "—"}
												</p>
											)}

											{isRevertOpen && preview ? (
												<div className="bg-md-surface-container-high border-md-outline-variant/60 flex flex-col gap-2 rounded-lg border p-2.5">
													<div className="flex flex-wrap gap-1.5">
														{(
															["safe", "delta", "restore_before"] as const
														).map((item) => (
															<Button
																key={item}
																type="button"
																size="sm"
																variant={
																	revertMode === item ? "tonal" : "tertiary"
																}
																className="h-8"
																onClick={() => {
																	setRevertMode(item);
																	setConfirmOverwrite(false);
																}}
															>
																{revertModeLabel(item)}
															</Button>
														))}
													</div>

													<div className="flex flex-wrap items-center gap-3">
														<span className="text-md-on-surface-variant">
															{t("coc7e.spell.revertScopeLabel")}：
														</span>
														{(["mp", "san", "hp"] as const).map((field) => (
															<label
																key={field}
																className="text-md-on-surface flex items-center gap-1"
															>
																<input
																	type="checkbox"
																	checked={revertScope[field]}
																	onChange={(event) =>
																		setRevertScope((prev) => ({
																			...prev,
																			[field]: event.target.checked,
																		}))
																	}
																/>
																<span className="uppercase">{field}</span>
															</label>
														))}
													</div>

													<div className="text-md-on-surface font-mono">
														{t("coc7e.spell.revertPreviewTitle")}：
														{[
															revertScope.mp
																? `MP ${preview.before.mp}→${preview.after.mp}`
																: "",
															revertScope.san
																? `SAN ${preview.before.san}→${preview.after.san}`
																: "",
															revertScope.hp
																? `HP ${preview.before.hp}→${preview.after.hp}`
																: "",
														]
															.filter(Boolean)
															.join(" · ")}
													</div>

													{preview.driftedFields.length > 0 ? (
														<p className="text-warning">
															{t("coc7e.spell.revertDriftWarning", {
																fields: preview.driftedFields
																	.map((f) => f.toUpperCase())
																	.join(" / "),
															})}
														</p>
													) : null}

													{revertMode === "safe" && !preview.canApply ? (
														<p className="text-danger">
															{t("coc7e.spell.revertSafeBlocked")}
														</p>
													) : null}

													{preview.requiresOverwriteConfirm ? (
														<label className="text-md-on-surface flex items-center gap-2">
															<input
																type="checkbox"
																checked={confirmOverwrite}
																onChange={(event) =>
																	setConfirmOverwrite(event.target.checked)
																}
															/>
															<span>
																{t("coc7e.spell.revertConfirmOverwrite")}
															</span>
														</label>
													) : null}

													<Button
														type="button"
														variant="primary"
														size="sm"
														className="h-8 self-start gap-1"
														disabled={!canExecuteRevert}
														onClick={() => handleRevert(entry.id)}
													>
														<RotateCcw className="size-3.5" />
														{t("coc7e.spell.revertApply")}
													</Button>
												</div>
											) : null}
										</li>
									);
								})}
							</ul>
						)}
					</div>
				) : null}
			</div>
		</section>
	);
}
