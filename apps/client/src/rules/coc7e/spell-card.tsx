import { coc7e } from "@cogm/shared";
import { CheckCircle2, EyeOff, Sparkles, XCircle } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { t } from "@/i18n";
import { sendSessionCommand } from "@/lib/session-socket";
import { usePlayStore } from "@/stores/play-store";
import type { RuleEventCardProps } from "../types";
import { Coc7eAttackCard } from "./attack-card";
import { insanityKindLabel } from "./sanity-panel";
import { parseCocState } from "./sheet-data";

function parseOptionalInt(value: string): number | undefined {
	const trimmed = value.trim();
	if (!trimmed) return undefined;
	const parsed = Number.parseInt(trimmed, 10);
	if (Number.isNaN(parsed) || parsed < 0 || parsed > 99) return undefined;
	return parsed;
}

export function formatSpellAppliedSummary(
	applied: coc7e.Coc7eSpellAppliedCosts,
): string {
	const parts: string[] = [];
	if (applied.mp > 0) parts.push(`MP −${applied.mp}`);
	if (applied.san > 0) parts.push(`SAN −${applied.san}`);
	if (applied.hp > 0) parts.push(`HP −${applied.hp}`);
	if (applied.pow > 0) parts.push(`POW −${applied.pow}`);
	if (parts.length === 0) return "无数值扣除";
	return parts.join(" · ");
}

export function Coc7eSpellCard({ event }: RuleEventCardProps) {
	const parsed = coc7e.SpellCastEventPayload.safeParse(event.payload);
	const viewer = usePlayStore((state) => state.viewer);
	const characters = usePlayStore((state) => state.characters);
	const [mpOverride, setMpOverride] = useState("");
	const [sanOverride, setSanOverride] = useState("");
	const [hpOverride, setHpOverride] = useState("");
	const [powCost, setPowCost] = useState("");

	if (!parsed.success) return null;
	const { characterId, characterName, record } = parsed.data;
	const liveCharacter = characters.find(
		(item) => item.characterId === characterId,
	);
	const liveState = parseCocState(liveCharacter?.state);
	const liveRecord =
		liveState?.spellState?.history.find((item) => item.id === record.id) ??
		record;

	const isPending = liveRecord.status === "pending";
	const isReverted = liveRecord.revertedAt !== undefined;
	const mpParsed = coc7e.parseCoc7eSpellCostExpression(liveRecord.mpCostRaw);
	const sanParsed = coc7e.parseCoc7eSpellCostExpression(liveRecord.sanCostRaw);
	const hpParsed = coc7e.parseCoc7eSpellCostExpression(liveRecord.hpCostRaw);

	const mpNeedsManual = mpParsed.kind === "manual" && mpOverride.trim() === "";
	const sanNeedsManual =
		sanParsed.kind === "manual" && sanOverride.trim() === "";
	const hpNeedsManual = hpParsed.kind === "manual" && hpOverride.trim() === "";
	const missingManual = mpNeedsManual || sanNeedsManual || hpNeedsManual;

	function handleResolve() {
		const mpVal = parseOptionalInt(mpOverride);
		const sanVal = parseOptionalInt(sanOverride);
		const hpVal = parseOptionalInt(hpOverride);
		const powVal = parseOptionalInt(powCost);
		const sent = sendSessionCommand("rule:action", {
			action: "spell-resolve",
			characterId,
			input: {
				castId: liveRecord.id,
				...(mpVal !== undefined ? { mpOverride: mpVal } : {}),
				...(sanVal !== undefined ? { sanOverride: sanVal } : {}),
				...(hpVal !== undefined ? { hpOverride: hpVal } : {}),
				...(powVal !== undefined ? { powCost: powVal } : {}),
			},
		});
		if (!sent) toast.error(t("chat.notConnected"));
	}

	function handleDismiss() {
		const sent = sendSessionCommand("rule:action", {
			action: "spell-dismiss",
			characterId,
			input: { castId: liveRecord.id },
		});
		if (!sent) toast.error(t("chat.notConnected"));
	}

	const statusBadge = isReverted
		? { label: t("coc7e.spell.statusReverted"), tone: "default" as const }
		: liveRecord.status === "pending"
			? { label: t("coc7e.spell.statusPending"), tone: "warning" as const }
			: liveRecord.status === "resolved"
				? { label: t("coc7e.spell.statusResolved"), tone: "success" as const }
				: { label: t("coc7e.spell.statusDismissed"), tone: "default" as const };

	return (
		<div className="bg-md-surface-container border-md-outline-variant/60 flex flex-col gap-2.5 rounded-xl border p-3">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<div className="flex min-w-0 items-center gap-1.5">
					<Sparkles className="text-md-tertiary size-4 shrink-0" />
					<span className="text-md-on-surface truncate text-title-small-emph">
						{liveRecord.spellName}
					</span>
				</div>
				<div className="flex flex-wrap items-center gap-1.5">
					{liveRecord.hidden ? (
						<Badge variant="soft" tone="default" size="sm">
							<EyeOff className="mr-1 size-3" />
							{t("coc7e.sanity.hiddenTag")}
						</Badge>
					) : null}
					<Badge variant="soft" tone={statusBadge.tone} size="sm">
						{statusBadge.label}
					</Badge>
				</div>
			</div>

			<div className="text-md-on-surface-variant flex flex-wrap gap-x-3 gap-y-1 text-label-small">
				{characterName ? <span>{characterName}</span> : null}
				{liveRecord.castingTime ? (
					<span>
						{t("coc7e.spell.castingTime")}：{liveRecord.castingTime}
					</span>
				) : null}
				{liveRecord.mpCostRaw ? (
					<span>
						{t("coc7e.spell.costMp")}：{liveRecord.mpCostRaw}
						{mpParsed.kind === "manual" ? `（${t("coc7e.spell.manualHint")}）` : ""}
					</span>
				) : null}
				{liveRecord.sanCostRaw ? (
					<span>
						{t("coc7e.spell.costSan")}：{liveRecord.sanCostRaw}
						{sanParsed.kind === "manual"
							? `（${t("coc7e.spell.manualHint")}）`
							: ""}
					</span>
				) : null}
				{liveRecord.hpCostRaw ? (
					<span>
						{t("coc7e.spell.costHp")}：{liveRecord.hpCostRaw}
					</span>
				) : null}
				{liveRecord.powCostRaw ? (
					<span>
						{t("coc7e.spell.costPow")}：{liveRecord.powCostRaw}
					</span>
				) : null}
			</div>

			{liveRecord.effect ? (
				<p className="text-md-on-surface-variant line-clamp-3 whitespace-pre-wrap text-body-small">
					{liveRecord.effect}
				</p>
			) : null}

			{liveRecord.applied ? (
				<div className="bg-md-surface-container-high flex flex-wrap items-center gap-2 rounded-lg px-2.5 py-1.5 text-label-small">
					<span className="text-md-on-surface font-mono font-semibold">
						{formatSpellAppliedSummary(liveRecord.applied)}
					</span>
					{liveRecord.applied.sanityTriggeredPhase === "pending_int" ? (
						<Badge variant="soft" tone="danger" size="sm">
							{t("coc7e.sanity.pendingIntBadge")}
						</Badge>
					) : liveRecord.applied.sanityInsanityKind ? (
						<Badge variant="soft" tone="danger" size="sm">
							{insanityKindLabel(liveRecord.applied.sanityInsanityKind)}
						</Badge>
					) : null}
				</div>
			) : null}

			{viewer.isGm && isPending ? (
				<div className="border-md-outline-variant/50 flex flex-col gap-2 border-t pt-2">
					<div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
						<Input
							type="text"
							inputMode="numeric"
							value={mpOverride}
							aria-label={t("coc7e.spell.overrideMpAria")}
							placeholder={
								mpParsed.kind === "manual"
									? t("coc7e.spell.overrideManualPlaceholder")
									: `MP (${liveRecord.mpCostRaw || "0"})`
							}
							className="h-8 text-label-small"
							onChange={(event) => setMpOverride(event.target.value)}
						/>
						<Input
							type="text"
							inputMode="numeric"
							value={sanOverride}
							aria-label={t("coc7e.spell.overrideSanAria")}
							placeholder={
								sanParsed.kind === "manual"
									? t("coc7e.spell.overrideManualPlaceholder")
									: `SAN (${liveRecord.sanCostRaw || "0"})`
							}
							className="h-8 text-label-small"
							onChange={(event) => setSanOverride(event.target.value)}
						/>
						<Input
							type="text"
							inputMode="numeric"
							value={hpOverride}
							aria-label={t("coc7e.spell.overrideHpAria")}
							placeholder={
								hpParsed.kind === "manual"
									? t("coc7e.spell.overrideManualPlaceholder")
									: `HP (${liveRecord.hpCostRaw || "0"})`
							}
							className="h-8 text-label-small"
							onChange={(event) => setHpOverride(event.target.value)}
						/>
						<Input
							type="text"
							inputMode="numeric"
							value={powCost}
							aria-label={t("coc7e.spell.overridePowAria")}
							placeholder={`POW (${liveRecord.powCostRaw || "0"})`}
							className="h-8 text-label-small"
							onChange={(event) => setPowCost(event.target.value)}
						/>
					</div>
					<div className="flex flex-wrap items-center gap-2">
						<Button
							type="button"
							variant="primary"
							size="sm"
							className="h-8 gap-1"
							disabled={missingManual}
							onClick={handleResolve}
						>
							<CheckCircle2 className="size-3.5" />
							{t("coc7e.spell.resolveConfirm")}
						</Button>
						<Button
							type="button"
							variant="tertiary"
							size="sm"
							className="h-8 gap-1"
							onClick={handleDismiss}
						>
							<XCircle className="size-3.5" />
							{t("coc7e.spell.dismissCast")}
						</Button>
					</div>
				</div>
			) : null}
		</div>
	);
}

/** 按 `rule:event` 的 `kind` 分流渲染 CoC 7e 规则卡（法术卡 / 攻击卡） */
export function Coc7eRuleEventCard(props: RuleEventCardProps) {
	if (props.event.kind === coc7e.SPELL_CAST_EVENT_KIND) {
		return <Coc7eSpellCard {...props} />;
	}
	return <Coc7eAttackCard {...props} />;
}
