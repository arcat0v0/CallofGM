import { coc7e } from "@cogm/shared";
import {
	AlertTriangle,
	CheckCircle2,
	Crosshair,
	Dices,
	Eye,
	EyeOff,
	Sparkles,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { t } from "@/i18n";

function outcomeTone(
	outcome: coc7e.CheckOutcome,
): "success" | "warning" | "danger" | "default" {
	if (outcome === "critical" || outcome === "extreme_success") return "warning";
	if (outcome === "hard_success" || outcome === "regular_success")
		return "success";
	return "danger";
}

function ShotItem({
	card,
	shot,
	gm,
	canControlAttacker,
	canSpendAttackerLuck,
	attackerLuck,
	busy,
	runAction,
}: {
	card: coc7e.Coc7eAttackCard;
	shot: coc7e.Coc7eRangedShot;
	gm: boolean;
	canControlAttacker: boolean;
	canSpendAttackerLuck: boolean;
	attackerLuck: number;
	busy: boolean;
	runAction: (payload: Record<string, unknown>) => void;
}) {
	const [armorInput, setArmorInput] = useState<string>(
		String(shot.damage?.armorDefault ?? 0),
	);
	const [ignoreArmor, setIgnoreArmor] = useState(false);

	useEffect(() => {
		if (shot.damage && !shot.damage.applied) {
			setArmorInput(String(shot.damage.armorDefault ?? 0));
			setIgnoreArmor(false);
		}
	}, [shot.damage?.rawTotal, shot.damage?.armorDefault, shot.damage?.applied]);

	const net = shot.roll.bonusDice - shot.roll.penaltyDice;
	const luckOptions =
		canSpendAttackerLuck &&
		shot.phase !== "damage_applied" &&
		!shot.damage?.applied
			? coc7e.coc7eCombatLuckOptions(shot.roll, attackerLuck)
			: [];
	const canAdjustDice =
		canControlAttacker &&
		!shot.malfunctioned &&
		shot.phase !== "damage_rolled" &&
		shot.phase !== "damage_applied" &&
		shot.roll.luckSpent === undefined &&
		!shot.roll.diceAdjusted;
	const parsedArmor = Math.max(
		0,
		Math.min(99, Number.parseInt(armorInput, 10) || 0),
	);
	const effectiveArmor = ignoreArmor ? 0 : parsedArmor;
	const perHit = shot.damage?.hitTotals?.length
		? shot.damage.hitTotals
		: shot.damage
			? [shot.damage.rawTotal]
			: [];
	const previewFinal = perHit.reduce(
		(sum, hit) => sum + Math.max(0, hit - effectiveArmor),
		0,
	);

	return (
		<div
			className="flex flex-col gap-2 rounded-lg bg-md-surface-container-low p-2.5"
			data-shot-id={shot.shotId}
			data-shot-phase={shot.phase}
		>
			<div className="flex flex-wrap items-center justify-between gap-2">
				<div className="flex flex-wrap items-center gap-1.5 text-label-small">
					<span className="font-semibold text-md-on-surface">
						{t("coc7e.ranged.shotTitle", { index: shot.index })}
					</span>
					<span className="text-md-on-surface-variant">
						→ {shot.target?.name ?? t("coc7e.combat.noTarget")}
					</span>
					{shot.distanceMeters !== null ? (
						<span className="font-mono text-md-on-surface-variant">
							{shot.distanceMeters}m
						</span>
					) : null}
					{shot.rangeBand !== "unspecified" ? (
						<Badge variant="soft" tone="default" size="sm">
							{t(
								`coc7e.ranged.rangeBand.${shot.rangeBand}` as Parameters<
									typeof t
								>[0],
							)}
						</Badge>
					) : null}
					<Badge variant="soft" tone="default" size="sm">
						{coc7e.CheckDifficultyLabel[shot.difficulty]}
					</Badge>
					{shot.roundsFired > 1 ? (
						<span className="font-mono text-md-on-surface-variant">
							{t("coc7e.ranged.roundsFired", { rounds: shot.roundsFired })}
						</span>
					) : null}
				</div>
				<div className="flex flex-wrap items-center gap-1">
					{shot.malfunctioned ? (
						<Badge variant="soft" tone="danger" size="sm">
							<AlertTriangle className="mr-1 size-3" aria-hidden="true" />
							{t("coc7e.ranged.malfunctionBadge")}
						</Badge>
					) : null}
					{shot.roll.luckSpent !== undefined ? (
						<Badge variant="soft" tone="warning" size="sm">
							{t("coc7e.chat.luckStamp", { n: shot.roll.luckSpent })}
						</Badge>
					) : null}
					<Badge
						variant="soft"
						tone={shot.roll.success && !shot.malfunctioned ? outcomeTone(shot.roll.outcome) : "danger"}
						size="sm"
					>
						{coc7e.CheckOutcomeLabel[shot.roll.outcome]}
					</Badge>
				</div>
			</div>

			<div className="flex flex-wrap items-baseline gap-2">
				<span className="font-serif text-headline-small-emph tabular-nums text-md-on-surface">
					{shot.roll.roll}
				</span>
				<span className="font-mono text-body-medium tabular-nums text-md-on-surface-variant">
					/ {coc7e.coc7eDifficultyThreshold(shot.roll.targetValue, shot.difficulty)}
				</span>
				{shot.roll.originalRoll !== undefined &&
				shot.roll.luckSpent !== undefined ? (
					<span className="font-mono text-label-small text-md-on-surface-variant">
						({t("chat.originalRoll", { roll: shot.roll.originalRoll })})
					</span>
				) : null}
				{shot.roll.tensCandidates.length > 1 ? (
					<span className="font-mono text-label-small text-md-on-surface-variant">
						{net > 0 ? `+${net}` : net} · [
						{shot.roll.tensCandidates.map((d) => `${d}0`).join(" / ")}] +{" "}
						{shot.roll.unitsDigit}
					</span>
				) : null}
				<span className="ml-auto text-label-small font-medium text-md-on-surface-variant">
					{shot.hitsCount > 0
						? t("coc7e.ranged.hitsSummary", { hits: shot.hitsCount })
						: t("coc7e.ranged.missed")}
				</span>
			</div>

			{canAdjustDice ? (
				<div className="flex flex-wrap gap-1.5">
					<Button
						type="button"
						size="sm"
						variant="outline"
						disabled={busy || net >= 2}
						onClick={() =>
							runAction({
								action: "attack-adjust-dice",
								characterId: card.attacker.characterId,
								input: {
									attackId: card.id,
									side: "attack",
									kind: "bonus",
									shotId: shot.shotId,
								},
							})
						}
					>
						{t("coc7e.combat.addBonusDie")}
					</Button>
					<Button
						type="button"
						size="sm"
						variant="outline"
						disabled={busy || net <= -2}
						onClick={() =>
							runAction({
								action: "attack-adjust-dice",
								characterId: card.attacker.characterId,
								input: {
									attackId: card.id,
									side: "attack",
									kind: "penalty",
									shotId: shot.shotId,
								},
							})
						}
					>
						{t("coc7e.combat.addPenaltyDie")}
					</Button>
				</div>
			) : null}

			{luckOptions.length > 0 ? (
				<div className="flex flex-col gap-1.5 border-t border-md-outline-variant/40 pt-2">
					<div className="flex items-center justify-between text-label-small text-md-on-surface-variant">
						<span className="inline-flex items-center gap-1">
							<Sparkles className="size-3" aria-hidden="true" />
							{t("coc7e.combat.spendLuck")}
						</span>
						<span className="tabular-nums">
							{t("coc7e.chat.currentLuck", { luck: attackerLuck })}
						</span>
					</div>
					<div className="flex flex-wrap gap-1.5">
						{luckOptions.map((option) => (
							<Button
								key={option.points}
								type="button"
								size="sm"
								variant="tertiary"
								disabled={busy}
								onClick={() =>
									runAction({
										action: "attack-spend-luck",
										characterId: card.attacker.characterId,
										input: {
											attackId: card.id,
											side: "attack",
											points: option.points,
											shotId: shot.shotId,
										},
									})
								}
								className="h-auto flex-col items-start gap-0 px-2.5 py-1 text-left"
							>
								<span className="font-mono text-label-small">
									−{option.points} · {coc7e.CheckOutcomeLabel[option.outcome]}
								</span>
								<span className="font-mono text-label-small opacity-75">
									{t("coc7e.combat.luckAfter", {
										luck: attackerLuck - option.points,
									})}
								</span>
							</Button>
						))}
					</div>
				</div>
			) : null}

			{shot.phase === "damage_pending" && canControlAttacker ? (
				<Button
					type="button"
					size="sm"
					disabled={busy}
					onClick={() =>
						runAction({
							action: "attack-roll-damage",
							characterId: card.attacker.characterId,
							input: { attackId: card.id, shotId: shot.shotId },
						})
					}
				>
					<Dices className="size-4" aria-hidden="true" />
					{t("coc7e.combat.rollDamage")} ({shot.damageExpression})
				</Button>
			) : null}

			{shot.damage ? (
				<div className="flex flex-col gap-2 border-t border-md-outline-variant/40 pt-2">
					<div className="flex flex-wrap items-center justify-between gap-2">
						<span className="text-label-small text-md-on-surface-variant">
							{t("coc7e.combat.damageSection")} · {shot.damage.expression}
						</span>
						<span className="font-serif text-title-medium-emph tabular-nums text-md-on-surface">
							{shot.damage.rawTotal}
						</span>
					</div>
					<div className="font-mono text-label-small text-md-on-surface-variant">
						{shot.damage.detail}
					</div>
					{shot.damage.applied ? (
						<div className="flex items-center gap-1.5 rounded-md bg-md-secondary-container/50 px-2 py-1 text-label-small text-md-on-secondary-container">
							<CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
							<span>
								{shot.damage.hpBefore !== undefined &&
								shot.damage.hpAfter !== undefined
									? t("coc7e.combat.appliedSummary", {
											raw: shot.damage.rawTotal,
											armor: shot.damage.effectiveArmor ?? 0,
											final: shot.damage.finalDamage ?? 0,
											before: shot.damage.hpBefore,
											after: shot.damage.hpAfter,
										})
									: t("coc7e.combat.appliedSummaryRedacted", {
											raw: shot.damage.rawTotal,
											armor: shot.damage.effectiveArmor ?? 0,
											final: shot.damage.finalDamage ?? 0,
										})}
							</span>
						</div>
					) : (
						<>
							<p className="text-label-small text-md-on-surface-variant">
								{t("coc7e.combat.damageNotApplied")}
							</p>
							{gm && shot.damage.targetCharacterId ? (
								<div className="flex flex-col gap-2">
									<div className="flex flex-wrap items-center gap-2">
										<label className="flex items-center gap-1.5 text-label-small text-md-on-surface-variant">
											<span>{t("coc7e.combat.armorLabel")}</span>
											<Input
												type="number"
												min={0}
												max={99}
												disabled={ignoreArmor || busy}
												value={armorInput}
												onChange={(e) => setArmorInput(e.target.value)}
												aria-label={t("coc7e.combat.armorLabel")}
												className="h-8 w-20 font-mono tabular-nums"
											/>
										</label>
										<label className="flex items-center gap-1.5 text-label-small text-md-on-surface-variant">
											<Switch
												checked={ignoreArmor}
												onCheckedChange={setIgnoreArmor}
											/>
											<span>{t("coc7e.combat.ignoreArmor")}</span>
										</label>
										<span className="ml-auto font-mono text-label-medium text-md-on-surface">
											{t("coc7e.combat.finalDamagePreview", {
												damage: previewFinal,
											})}
										</span>
									</div>
									<Button
										type="button"
										size="sm"
										disabled={busy}
										onClick={() =>
											runAction({
												action: "attack-apply-damage",
												characterId: shot.damage!.targetCharacterId ?? undefined,
												input: {
													attackId: card.id,
													shotId: shot.shotId,
													armor: parsedArmor,
													ignoreArmor,
												},
											})
										}
									>
										{t("coc7e.combat.applyDamage")}
									</Button>
								</div>
							) : (
								<p className="text-label-small text-md-on-surface-variant">
									{t("coc7e.combat.waitingApply")}
								</p>
							)}
						</>
					)}
				</div>
			) : null}
		</div>
	);
}

export function Coc7eRangedAttackCard({
	card,
	gm,
	canControlAttacker,
	canSpendAttackerLuck,
	attackerLuck,
	busy,
	runAction,
}: {
	card: coc7e.Coc7eAttackCard;
	gm: boolean;
	canControlAttacker: boolean;
	canSpendAttackerLuck: boolean;
	attackerLuck: number;
	busy: boolean;
	runAction: (payload: Record<string, unknown>) => void;
}) {
	const ranged = card.ranged;
	if (!ranged) return null;

	return (
		<article
			className="flex w-full min-w-0 flex-col gap-3 rounded-xl border border-md-outline-variant/60 bg-md-surface-container p-3 text-body-medium"
			data-attack-id={card.id}
			data-attack-mode="ranged"
			data-attack-phase={card.phase}
		>
			<header className="flex flex-wrap items-start justify-between gap-2 border-b border-md-outline-variant/40 pb-2">
				<div className="min-w-0 flex-1">
					<div className="flex flex-wrap items-center gap-1.5 text-label-small text-md-on-surface-variant">
						<Crosshair className="size-3.5 text-md-primary" aria-hidden="true" />
						<span className="font-semibold text-md-on-surface">
							{card.attacker.name}
						</span>
						<Badge variant="soft" tone="default" size="sm">
							{t(
								`coc7e.ranged.fireMode.${ranged.fireMode}` as Parameters<
									typeof t
								>[0],
							)}
						</Badge>
					</div>
					<div className="mt-0.5 text-title-small text-md-on-surface">
						{card.weapon.name}
						{ranged.ammoCapacity != null && ranged.ammoAfter != null ? (
							<span className="ml-2 font-mono text-label-small text-md-on-surface-variant">
								{t("coc7e.ranged.ammoSpent", {
									spent: ranged.ammoSpent,
									after: ranged.ammoAfter,
									capacity: ranged.ammoCapacity,
								})}
							</span>
						) : null}
					</div>
				</div>
				<div className="flex flex-wrap items-center gap-1.5">
					{card.hidden ? (
						<Badge variant="soft" tone="warning" size="sm">
							<EyeOff className="mr-1 size-3" aria-hidden="true" />
							{t("coc7e.combat.hiddenBadge")}
						</Badge>
					) : null}
					<Badge variant="soft" tone="accent" size="sm">
						{t(`coc7e.combat.phase.${card.phase}` as Parameters<typeof t>[0])}
					</Badge>
				</div>
			</header>

			{card.hidden && canControlAttacker ? (
				<Button
					type="button"
					size="sm"
					disabled={busy}
					onClick={() =>
						runAction({
							action: "attack-reveal",
							characterId: card.attacker.characterId,
							input: { attackId: card.id },
						})
					}
				>
					<Eye className="size-4" aria-hidden="true" />
					{t("coc7e.combat.reveal")}
				</Button>
			) : null}

			<div className="flex flex-col gap-2">
				{ranged.shots.map((shot) => (
					<ShotItem
						key={shot.shotId}
						card={card}
						shot={shot}
						gm={gm}
						canControlAttacker={canControlAttacker}
						canSpendAttackerLuck={canSpendAttackerLuck}
						attackerLuck={attackerLuck}
						busy={busy}
						runAction={runAction}
					/>
				))}
			</div>
		</article>
	);
}
