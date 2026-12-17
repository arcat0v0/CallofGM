import { coc7e, type SnapshotCharacter } from "@cogm/shared";
import {
	CheckCircle2,
	Dices,
	Eye,
	EyeOff,
	Shield,
	Sparkles,
	Swords,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { t } from "@/i18n";
import { sendSessionCommand } from "@/lib/session-socket";
import { cn } from "@/lib/utils";
import { usePlayStore } from "@/stores/play-store";
import type { RuleEventCardProps } from "../types";
import { Coc7eRangedAttackCard } from "./ranged-attack-card";
import { parseCocSheet, parseCocState } from "./sheet-data";

const UNARMED_VALUE = "__unarmed__";
const MODIFIERS = ["-2", "-1", "0", "1", "2"] as const;
type ModifierValue = (typeof MODIFIERS)[number];

function ownsCharacter(
	character: SnapshotCharacter | undefined,
	viewer: { isGm: boolean; holderKind: string | null; holderId: string | null },
): boolean {
	if (viewer.isGm || !character?.claim) return false;
	return (
		character.claim.role === "pc" &&
		character.claim.holderKind === viewer.holderKind &&
		character.claim.holderId === viewer.holderId
	);
}

function outcomeBadgeTone(
	outcome: coc7e.CheckOutcome,
): "success" | "warning" | "danger" | "default" {
	if (outcome === "critical" || outcome === "extreme_success") return "warning";
	if (outcome === "hard_success" || outcome === "regular_success")
		return "success";
	return "danger";
}

function phaseBadgeTone(
	phase: coc7e.Coc7eAttackPhase,
): "accent" | "warning" | "success" | "default" {
	if (phase === "rolled" || phase === "awaiting_defense") return "accent";
	if (phase === "damage_pending" || phase === "damage_rolled") return "warning";
	if (phase === "damage_applied") return "success";
	return "default";
}

function sendCombatAction(payload: Record<string, unknown>): boolean {
	const sent = sendSessionCommand("rule:action", payload);
	if (!sent) {
		toast.error(t("chat.notConnected"));
	}
	return Boolean(sent);
}

function RollDetailBox({
	title,
	actorName,
	roll,
	canAdjustDice,
	canSpendLuck,
	luckCurrent,
	onAdjustDie,
	onSpendLuck,
	busy,
}: {
	title: string;
	actorName: string;
	roll: coc7e.Coc7eCombatRoll;
	canAdjustDice: boolean;
	canSpendLuck: boolean;
	luckCurrent: number;
	onAdjustDie?: (kind: "bonus" | "penalty") => void;
	onSpendLuck?: (points: number) => void;
	busy: boolean;
}) {
	const net = roll.bonusDice - roll.penaltyDice;
	const luckOptions = canSpendLuck
		? coc7e.coc7eCombatLuckOptions(roll, luckCurrent)
		: [];
	const tensText = roll.tensCandidates
		.map((d) => `${d}0`)
		.join(" / ");

	return (
		<div className="flex flex-col gap-2 rounded-lg bg-md-surface-container-low p-2.5">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<div className="min-w-0">
					<span className="text-label-small text-md-on-surface-variant">
						{title} · {actorName}
					</span>
					<div className="truncate text-label-large-emph text-md-on-surface">
						{coc7e.coc7eSkillLabel(roll.skillKey)}
					</div>
				</div>
				<div className="flex items-center gap-1.5">
					{roll.luckSpent !== undefined ? (
						<Badge variant="soft" tone="warning" size="sm">
							{t("coc7e.chat.luckStamp", { n: roll.luckSpent })}
						</Badge>
					) : null}
					<Badge
						variant="soft"
						tone={outcomeBadgeTone(roll.outcome)}
						size="sm"
					>
						{coc7e.CheckOutcomeLabel[roll.outcome]}
					</Badge>
				</div>
			</div>

			<div className="flex flex-wrap items-baseline gap-2">
				<span className="font-serif text-headline-small-emph tabular-nums text-md-on-surface">
					{roll.roll}
				</span>
				<span className="font-mono text-body-medium tabular-nums text-md-on-surface-variant">
					/ {roll.targetValue}
				</span>
				{roll.originalRoll !== undefined && roll.luckSpent !== undefined ? (
					<span className="font-mono text-label-small text-md-on-surface-variant">
						({t("chat.originalRoll", { roll: roll.originalRoll })})
					</span>
				) : null}
				{roll.tensCandidates.length > 1 ? (
					<span className="font-mono text-label-small text-md-on-surface-variant">
						{net > 0 ? `+${net}` : net} · [{tensText}] + {roll.unitsDigit}
					</span>
				) : null}
			</div>

			{canAdjustDice && onAdjustDie ? (
				<div className="flex flex-wrap gap-1.5">
					<Button
						type="button"
						size="sm"
						variant="outline"
						disabled={busy || net >= 2}
						onClick={() => onAdjustDie("bonus")}
					>
						{t("coc7e.combat.addBonusDie")}
					</Button>
					<Button
						type="button"
						size="sm"
						variant="outline"
						disabled={busy || net <= -2}
						onClick={() => onAdjustDie("penalty")}
					>
						{t("coc7e.combat.addPenaltyDie")}
					</Button>
				</div>
			) : null}

			{luckOptions.length > 0 && onSpendLuck ? (
				<div className="flex flex-col gap-1.5 border-t border-md-outline-variant/40 pt-2">
					<div className="flex items-center justify-between text-label-small text-md-on-surface-variant">
						<span className="inline-flex items-center gap-1">
							<Sparkles className="size-3" aria-hidden="true" />
							{t("coc7e.combat.spendLuck")}
						</span>
						<span className="tabular-nums">
							{t("coc7e.chat.currentLuck", { luck: luckCurrent })}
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
								onClick={() => onSpendLuck(option.points)}
								className="h-auto flex-col items-start gap-0 px-2.5 py-1 text-left"
							>
								<span className="font-mono text-label-small">
									−{option.points} · {coc7e.CheckOutcomeLabel[option.outcome]}
								</span>
								<span className="font-mono text-label-small opacity-75">
									{t("coc7e.combat.luckAfter", {
										luck: luckCurrent - option.points,
									})}
								</span>
							</Button>
						))}
					</div>
				</div>
			) : null}
		</div>
	);
}

export function Coc7eAttackCard({ event, isGm }: RuleEventCardProps) {
	const viewer = usePlayStore((state) => state.viewer);
	const ruleState = usePlayStore((state) => state.ruleState);
	const characters = usePlayStore((state) => state.characters);
	const messages = usePlayStore((state) => state.messages);

	const parsedPayload =
		event.kind === coc7e.COC7E_COMBAT_ATTACK_EVENT_KIND
			? coc7e.Coc7eCombatAttackEventPayload.safeParse(event.payload)
			: null;

	const attackId = parsedPayload?.success ? parsedPayload.data.attackId : null;
	const snapshotCard = parsedPayload?.success
		? parsedPayload.data.snapshot
		: null;

	const [defenseChoice, setDefenseChoice] =
		useState<coc7e.Coc7eDefenseChoice>("dodge");
	const [counterWeapon, setCounterWeapon] = useState<string>(UNARMED_VALUE);
	const [defenseMod, setDefenseMod] = useState<ModifierValue>("0");
	const [armorInput, setArmorInput] = useState<string>("0");
	const [ignoreArmor, setIgnoreArmor] = useState(false);
	const [busy, setBusy] = useState(false);

	const liveCard = attackId
		? coc7e
				.readCoc7eRuleState(ruleState)
				.attacks.find((item) => item.id === attackId) ?? null
		: null;
	const card = liveCard ?? snapshotCard;

	useEffect(() => {
		if (card?.damage && !card.damage.applied) {
			setArmorInput(String(card.damage.armorDefault ?? 0));
			setIgnoreArmor(false);
		}
	}, [card?.id, card?.damage?.rawTotal, card?.damage?.armorDefault, card?.damage?.applied]);

	if (!parsedPayload?.success || !card || !attackId) {
		return null;
	}

	// 若 GM 先发了暗骰攻击卡事件、揭示后又补发了公开事件，则旧的暗骰占位事件自动隐藏避免重复卡片
	const duplicateEvents = messages.filter(
		(m) =>
			m.ruleEvent?.kind === coc7e.COC7E_COMBAT_ATTACK_EVENT_KIND &&
			(m.ruleEvent.payload as { attackId?: string } | null)?.attackId ===
				attackId,
	);
	if (
		duplicateEvents.length > 1 &&
		snapshotCard?.hidden === true &&
		!card.hidden
	) {
		return null;
	}

	const gm = isGm ?? viewer.isGm;
	const attackerChar = characters.find(
		(c) => c.characterId === card.attacker.characterId,
	);
	const defenderChar = card.target
		? characters.find((c) => c.characterId === card.target?.characterId)
		: undefined;
	const ownsAttacker = ownsCharacter(attackerChar, viewer);
	const ownsDefender = ownsCharacter(defenderChar, viewer);

	const canControlAttacker = gm || ownsAttacker;
	const canControlDefender = Boolean(card.target) && (gm || ownsDefender);
	const canSpendAttackerLuck =
		card.phase !== "damage_applied" &&
		((card.attacker.kind === "pc" && !gm && ownsAttacker) ||
			(card.attacker.kind === "npc" && gm));
	const canSpendDefenderLuck =
		Boolean(card.target) &&
		card.phase !== "damage_applied" &&
		((card.target?.kind === "pc" && !gm && ownsDefender) ||
			(card.target?.kind === "npc" && gm));

	const attackerLuck =
		parseCocState(attackerChar?.state)?.luck ??
		parseCocSheet(attackerChar?.sheet)?.attributes.luck ??
		0;
	const defenderLuck =
		parseCocState(defenderChar?.state)?.luck ??
		parseCocSheet(defenderChar?.sheet)?.attributes.luck ??
		0;

	const defenderWeapons = defenderChar
		? (parseCocSheet(defenderChar.sheet)?.weapons ?? [])
		: [];

	const damageDealerId =
		card.winner === "defender_counter"
			? (card.target?.characterId ?? null)
			: card.winner === "attacker"
				? card.attacker.characterId
				: null;
	const canRollDamage =
		card.phase === "damage_pending" &&
		damageDealerId !== null &&
		(gm ||
			(card.winner === "attacker" && ownsAttacker) ||
			(card.winner === "defender_counter" && ownsDefender));

	function runAction(payload: Record<string, unknown>) {
		if (!sendCombatAction(payload)) return;
		setBusy(true);
		window.setTimeout(() => setBusy(false), 600);
	}

	if (card.mode === "ranged" && card.ranged) {
		return (
			<Coc7eRangedAttackCard
				card={card}
				gm={gm}
				canControlAttacker={canControlAttacker}
				canSpendAttackerLuck={canSpendAttackerLuck}
				attackerLuck={attackerLuck}
				busy={busy}
				runAction={runAction}
			/>
		);
	}

	const parsedArmor = Math.max(
		0,
		Math.min(99, Number.parseInt(armorInput, 10) || 0),
	);
	const effectiveArmor = ignoreArmor ? 0 : parsedArmor;
	const previewFinalDamage = card.damage
		? Math.max(0, card.damage.rawTotal - effectiveArmor)
		: 0;

	return (
		<article
			className="flex w-full min-w-0 flex-col gap-3 rounded-xl border border-md-outline-variant/60 bg-md-surface-container p-3 text-body-medium"
			data-attack-id={card.id}
			data-attack-phase={card.phase}
		>
			<header className="flex flex-wrap items-start justify-between gap-2 border-b border-md-outline-variant/40 pb-2">
				<div className="min-w-0 flex-1">
					<div className="flex flex-wrap items-center gap-1.5 text-label-small text-md-on-surface-variant">
						<Swords className="size-3.5 text-md-primary" aria-hidden="true" />
						<span className="font-semibold text-md-on-surface">
							{card.attacker.name}
						</span>
						<span>→</span>
						<span className="font-semibold text-md-on-surface">
							{card.target?.name ?? t("coc7e.combat.noTarget")}
						</span>
					</div>
					<div className="mt-0.5 text-title-small text-md-on-surface">
						{card.weapon.name}
						<span className="ml-2 font-mono text-label-small text-md-on-surface-variant">
							{card.weapon.damage}
						</span>
					</div>
				</div>
				<div className="flex flex-wrap items-center gap-1.5">
					{card.hidden ? (
						<Badge variant="soft" tone="warning" size="sm">
							<EyeOff className="mr-1 size-3" aria-hidden="true" />
							{t("coc7e.combat.hiddenBadge")}
						</Badge>
					) : null}
					<Badge variant="soft" tone={phaseBadgeTone(card.phase)} size="sm">
						{t(`coc7e.combat.phase.${card.phase}` as Parameters<typeof t>[0])}
					</Badge>
				</div>
			</header>

			<RollDetailBox
				title={t("coc7e.combat.attackRoll")}
				actorName={card.attacker.name}
				roll={card.attackRoll}
				canAdjustDice={
					canControlAttacker &&
					card.phase === "rolled" &&
					card.attackRoll.luckSpent === undefined &&
					!card.attackRoll.diceAdjusted
				}
				canSpendLuck={canSpendAttackerLuck}
				luckCurrent={attackerLuck}
				busy={busy}
				onAdjustDie={(kind) =>
					runAction({
						action: "attack-adjust-dice",
						characterId: card.attacker.characterId,
						input: { attackId: card.id, side: "attack", kind },
					})
				}
				onSpendLuck={(points) =>
					runAction({
						action: "attack-spend-luck",
						characterId: card.attacker.characterId,
						input: { attackId: card.id, side: "attack", points },
					})
				}
			/>

			{card.phase === "rolled" && canControlAttacker ? (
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

			{card.phase === "awaiting_defense" && card.target ? (
				<div className="flex flex-col gap-2.5 rounded-lg bg-md-surface-container-high/70 p-2.5">
					<div className="flex items-center gap-1.5 text-label-medium text-md-on-surface">
						<Shield className="size-4 text-md-secondary" aria-hidden="true" />
						<span>
							{canControlDefender
								? t("coc7e.combat.defensePrompt")
								: t("coc7e.combat.waitingDefense", { name: card.target.name })}
						</span>
					</div>
					{canControlDefender ? (
						<>
							<div className="grid grid-cols-3 gap-1.5">
								{(["none", "dodge", "fight_back"] as const).map((choice) => (
									<Button
										key={choice}
										type="button"
										size="sm"
										variant={defenseChoice === choice ? "tonal" : "outline"}
										aria-pressed={defenseChoice === choice}
										onClick={() => setDefenseChoice(choice)}
									>
										{t(
											`coc7e.combat.defense.${choice}` as Parameters<
												typeof t
											>[0],
										)}
									</Button>
								))}
							</div>
							{defenseChoice === "fight_back" ? (
								<div className="flex flex-col gap-1">
									<span className="text-label-small text-md-on-surface-variant">
										{t("coc7e.combat.counterWeapon")}
									</span>
									<Select
										value={counterWeapon}
										onValueChange={setCounterWeapon}
									>
										<SelectTrigger
											className="h-9"
											aria-label={t("coc7e.combat.counterWeapon")}
										>
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											{defenderWeapons.map((weapon, index) => (
												<SelectItem
													key={`${weapon.name}-${index}`}
													value={String(index)}
												>
													{weapon.name} ({weapon.damage})
												</SelectItem>
											))}
											<SelectItem value={UNARMED_VALUE}>
												{t("coc7e.combat.unarmed")} (1d3)
											</SelectItem>
										</SelectContent>
									</Select>
								</div>
							) : null}
							{defenseChoice !== "none" ? (
								<div className="grid grid-cols-5 gap-1">
									{MODIFIERS.map((value) => (
										<Button
											key={value}
											type="button"
											size="sm"
											variant={defenseMod === value ? "tonal" : "outline"}
											onClick={() => setDefenseMod(value)}
											aria-pressed={defenseMod === value}
										>
											{value === "0"
												? "0"
												: Number(value) > 0
													? `+${value}`
													: value}
										</Button>
									))}
								</div>
							) : null}
							<Button
								type="button"
								size="sm"
								disabled={busy}
								onClick={() => {
									const mod = Number(defenseMod);
									const weaponIndex =
										defenseChoice === "fight_back" &&
										counterWeapon !== UNARMED_VALUE
											? Number(counterWeapon)
											: null;
									runAction({
										action: "attack-defend",
										characterId: card.target!.characterId,
										input: {
											attackId: card.id,
											choice: defenseChoice,
											...(defenseChoice === "fight_back"
												? { weaponIndex }
												: {}),
											bonusDice: mod > 0 ? mod : 0,
											penaltyDice: mod < 0 ? Math.abs(mod) : 0,
										},
									});
								}}
							>
								{t("coc7e.combat.confirmDefense")}
							</Button>
						</>
					) : null}
				</div>
			) : null}

			{card.defense && card.target ? (
				<div className="flex flex-col gap-2">
					{card.defense.roll ? (
						<RollDetailBox
							title={
								card.defense.choice === "fight_back"
									? `${t("coc7e.combat.defense.fight_back")} · ${card.defense.weapon?.name ?? t("coc7e.combat.unarmed")}`
									: t("coc7e.combat.defense.dodge")
							}
							actorName={card.target.name}
							roll={card.defense.roll}
							canAdjustDice={
								canControlDefender &&
								card.phase !== "damage_rolled" &&
								card.phase !== "damage_applied" &&
								card.defense.roll.luckSpent === undefined &&
								!card.defense.roll.diceAdjusted
							}
							canSpendLuck={canSpendDefenderLuck}
							luckCurrent={defenderLuck}
							busy={busy}
							onAdjustDie={(kind) =>
								runAction({
									action: "attack-adjust-dice",
									characterId: card.target!.characterId,
									input: { attackId: card.id, side: "defense", kind },
								})
							}
							onSpendLuck={(points) =>
								runAction({
									action: "attack-spend-luck",
									characterId: card.target!.characterId,
									input: { attackId: card.id, side: "defense", points },
								})
							}
						/>
					) : (
						<div className="rounded-lg bg-md-surface-container-low px-2.5 py-2 text-label-medium text-md-on-surface-variant">
							{card.target.name}：{t("coc7e.combat.defense.none")}
						</div>
					)}
				</div>
			) : null}

			{card.winner !== "pending" ? (
				<div
					className={cn(
						"flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-label-large-emph",
						card.winner === "attacker" || card.winner === "defender_counter"
							? "bg-md-error-container/60 text-md-on-error-container"
							: "bg-md-secondary-container/60 text-md-on-secondary-container",
					)}
				>
					<span>
						{t(`coc7e.combat.winner.${card.winner}` as Parameters<typeof t>[0])}
					</span>
				</div>
			) : null}

			{card.phase === "damage_pending" && damageDealerId ? (
				<div className="flex flex-col gap-2 rounded-lg bg-md-surface-container-high/70 p-2.5">
					<div className="flex flex-wrap items-center justify-between gap-2 text-label-medium">
						<span>
							{t("coc7e.combat.damageDealerToTarget", {
								dealer:
									card.winner === "defender_counter"
										? (card.target?.name ?? "")
										: card.attacker.name,
								target:
									card.winner === "defender_counter"
										? card.attacker.name
										: (card.target?.name ?? t("coc7e.combat.noTarget")),
								weapon:
									card.winner === "defender_counter"
										? (card.defense?.weapon?.name ?? t("coc7e.combat.unarmed"))
										: card.weapon.name,
							})}
						</span>
						{card.winner === "attacker" &&
						(card.attackRoll.outcome === "extreme_success" ||
							card.attackRoll.outcome === "critical") ? (
							<Badge variant="soft" tone="warning" size="sm">
								{card.weapon.impale
									? t("coc7e.combat.impaleBadge")
									: t("coc7e.combat.extremeBadge")}
							</Badge>
						) : null}
					</div>
					{canRollDamage ? (
						<Button
							type="button"
							size="sm"
							disabled={busy}
							onClick={() =>
								runAction({
									action: "attack-roll-damage",
									characterId: damageDealerId,
									input: { attackId: card.id },
								})
							}
						>
							<Dices className="size-4" aria-hidden="true" />
							{t("coc7e.combat.rollDamage")}
						</Button>
					) : null}
				</div>
			) : null}

			{card.damage ? (
				<div className="flex flex-col gap-2 rounded-lg bg-md-surface-container-low p-2.5">
					<div className="flex flex-wrap items-center justify-between gap-2">
						<span className="text-label-medium text-md-on-surface-variant">
							{t("coc7e.combat.damageSection")} · {card.damage.weaponName} (
							{card.damage.expression})
						</span>
						<div className="flex items-center gap-1.5">
							{card.damage.impale ? (
								<Badge variant="soft" tone="warning" size="sm">
									{t("coc7e.combat.impaleBadge")}
								</Badge>
							) : card.damage.extreme ? (
								<Badge variant="soft" tone="warning" size="sm">
									{t("coc7e.combat.extremeBadge")}
								</Badge>
							) : null}
							<span className="font-serif text-title-large-emph tabular-nums text-md-on-surface">
								{card.damage.rawTotal}
							</span>
						</div>
					</div>
					<div className="font-mono text-label-small text-md-on-surface-variant">
						{card.damage.detail}
					</div>

					{card.damage.applied ? (
						<div className="flex items-center gap-1.5 rounded-md bg-md-secondary-container/50 px-2.5 py-1.5 text-label-medium text-md-on-secondary-container">
							<CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
							<span>
								{card.damage.hpBefore !== undefined &&
								card.damage.hpAfter !== undefined
									? t("coc7e.combat.appliedSummary", {
											raw: card.damage.rawTotal,
											armor: card.damage.effectiveArmor ?? 0,
											final: card.damage.finalDamage ?? 0,
											before: card.damage.hpBefore,
											after: card.damage.hpAfter,
										})
									: t("coc7e.combat.appliedSummaryRedacted", {
											raw: card.damage.rawTotal,
											armor: card.damage.effectiveArmor ?? 0,
											final: card.damage.finalDamage ?? 0,
										})}
							</span>
						</div>
					) : (
						<>
							<p className="text-label-small text-md-on-surface-variant">
								{t("coc7e.combat.damageNotApplied")}
							</p>
							{gm && card.damage.targetCharacterId ? (
								<div className="flex flex-col gap-2 border-t border-md-outline-variant/40 pt-2">
									<div className="flex flex-wrap items-center gap-2">
										<label className="flex items-center gap-2 text-label-small text-md-on-surface-variant">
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
												damage: previewFinalDamage,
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
												characterId: card.damage!.targetCharacterId ?? undefined,
												input: {
													attackId: card.id,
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
		</article>
	);
}
