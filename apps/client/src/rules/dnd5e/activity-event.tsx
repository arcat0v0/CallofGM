import { settledReactionIds } from "../dnd-reaction-history";
import { activityLabel } from "./labels";
import { dnd5e } from "@cogm/shared";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { usePlayStore } from "@/stores/play-store";
import type { RuleEventCardProps } from "../types";
import {
	ProjectileReceipt,
	projectileTargetHasCritical,
	projectileTargetParts,
} from "./projectile-receipt";
import { sendDndAction } from "./runtime-actions";

export function DndActivityEvent({
	event,
	isGm,
	results,
	pendingIds,
	respond,
}: RuleEventCardProps) {
	const messages = usePlayStore((state) => state.messages);
	const settledWindowIds = settledReactionIds(messages);
	const card = dnd5e.ActivityCard.safeParse(event.payload).data;
	if (!card) return null;
	const isResolution = card.stage === "resolution" || Boolean(card.reactionWindowId);
	const pendingCharacterIds = new Set(
		(card.resolved ?? []).filter((result) => result.pending).map((result) => result.characterId),
	);
	const isBeforeReaction = !isResolution && (card.stage === "initial" || pendingCharacterIds.size > 0);
	const showMeta = !isResolution && Boolean(
		card.slotLevel || card.distanceFeet !== undefined || card.rangeBand || card.cover || card.ammoSpent,
	);
	return (
		<article className="flex flex-col gap-2 rounded-xl bg-md-surface-container p-3 text-body-medium">
			<header>
				<div className="text-label-medium">{card.actor}</div>
				<div className="flex flex-wrap items-center gap-2">
					<h3 className="text-title-small">
						{card.entry} ·{" "}
						{activityLabel(card.type, card.activity)}
					</h3>
					{isResolution ? (
						<span className="rounded-full bg-md-secondary-container px-2 py-0.5 text-label-small text-md-on-secondary-container">
							{t("dndActivity.lifecycle.resolution")}
						</span>
					) : isBeforeReaction ? (
						<span className="rounded-full bg-md-surface-container-high px-2 py-0.5 text-label-small text-foreground-secondary">
							{t("dndActivity.lifecycle.beforeReaction")}
						</span>
					) : null}
					{card.manualResolution ? (
						<span className="rounded-full bg-md-tertiary-container px-2 py-0.5 text-label-small text-md-on-tertiary-container">
							{t(
								card.manualResolution.kind === "summon"
									? "dndManualCast.badge.summon"
									: "dndManualCast.badge.gmAdjudication",
							)}
						</span>
					) : null}
				</div>
				{showMeta && (
					<div className="flex flex-wrap gap-2 text-label-small text-foreground-secondary">
						{card.slotLevel ? <span>{t("dndCombat.slotUsed", { level: card.slotLevel })}</span> : null}
						{card.distanceFeet !== undefined ? <span>{card.distanceFeet} ft</span> : null}
						{card.rangeBand && card.rangeBand !== "normal" ? <span>{t("dndCombat.rangeBand." + card.rangeBand)}</span> : null}
						{card.cover && card.cover !== "none" ? <span>{t("dndCombat.coverBadge." + card.cover)}</span> : null}
						{card.ammoSpent ? <span>{t("dndCombat.ammoSpent", card.ammoSpent)}</span> : null}
					</div>
				)}
			</header>
			{!isResolution && card.description && <p>{card.description}</p>}
			{!isResolution && card.manualResolution ? (
				<div className="flex flex-col gap-1 rounded-lg bg-md-surface-container-high p-2 text-body-small text-foreground-secondary">
					<p>
						{t(
							card.manualResolution.kind === "summon"
								? "dndManualCast.hint.summon"
								: "dndManualCast.hint.gmAdjudication",
						)}
					</p>
					{card.summons?.length ? (
						<div>
							<div className="text-label-small text-foreground">
								{t("dndManualCast.summonListTitle")}
							</div>
							<ul className="mt-1 flex flex-col gap-0.5">
								{card.summons.map((item) => (
									<li key={`${item.packId}/${item.entryId}`}>
										{item.name} × {item.count}
										{!item.availableInCatalog
											? " " + t("dndManualCast.summonMissingCatalog")
											: ""}
									</li>
								))}
							</ul>
						</div>
					) : null}
				</div>
			) : null}
			{!isResolution && card.onSave && <p>{t("dnd5e.activity.onSave." + card.onSave)}</p>}
			{isResolution && card.projectiles && card.type === "attack" ? (
				<ProjectileReceipt projectiles={card.projectiles} />
			) : null}
			{!isResolution && (card.projectiles ? (
				<ProjectileReceipt
					projectiles={card.projectiles}
					pendingCharacterIds={pendingCharacterIds}
				/>
			) : (
				<>
			{card.attacks.length > 0 && (
				<ul>
					{card.attacks.map((attack, index) => (
						<li
							key={(attack.characterId ?? "unopposed") + "-" + index}
							className="flex flex-wrap gap-2"
						>
							{attack.name && <span>{attack.name}</span>}
							<span>
								{attack.rolls.join(" / ")} → {attack.total}
							</span>
							{attack.mode && attack.mode !== "normal" && (
								<span>{t("dndCombat.rollMode." + attack.mode)}</span>
							)}
							{attack.rangeBand && attack.rangeBand !== "normal" && (
								<span>{t("dndCombat.rangeBand." + attack.rangeBand)}</span>
							)}
							{attack.cover && attack.cover !== "none" && (
								<span>{t("dndCombat.coverBadge." + attack.cover)}</span>
							)}
							{attack.hit !== undefined && (
								<strong>
									{attack.hit && attack.characterId && pendingCharacterIds.has(attack.characterId)
										? t("dndActivity.lifecycle.preHit")
										: t(attack.hit ? "dnd5e.activity.hit" : "dnd5e.activity.miss")}
								</strong>
							)}
							{attack.critical && (
								<strong>{t("dnd5e.activity.critical")}</strong>
							)}
						</li>
					))}
				</ul>
			)}
			{card.rolls.length > 0 && (
				<ul>
					{card.rolls.map((roll, index) => (
						<li key={roll.type + "-" + index}>
							{dnd5e.DamageType.safeParse(roll.type).success
								? t("dnd5e.damage." + roll.type)
								: t("dnd5e.activity." + roll.type)}
							{" · "}
							{roll.total}{" "}
							{roll.dice.length ? "[" + roll.dice.join(", ") + "]" : ""}
							{roll.critical ? " · " + t("dnd5e.activity.critical") : ""}
						</li>
					))}
				</ul>
			)}
				</>
			))}
			{card.resolved?.map((result) => {
				const isSettled = Boolean(
					!isResolution && result.pending && result.windowId && settledWindowIds.has(result.windowId),
				);
				const resolutionAttack = isResolution && !card.projectiles
					? card.attacks.find(({ characterId }) => characterId === result.characterId)
					: undefined;
				return (
					<div key={result.windowId ?? result.characterId} className="flex flex-wrap gap-2">
						<span>{result.name}</span>
						{resolutionAttack?.hit !== undefined && (
							<strong>
								{t(resolutionAttack.hit ? "dnd5e.activity.hit" : "dnd5e.activity.miss")}
							</strong>
						)}
						{resolutionAttack?.critical && (
							<strong>{t("dnd5e.activity.critical")}</strong>
						)}
						{result.cover && result.cover !== "none" && (
							<span>{t("dndCombat.coverBadge." + result.cover)}</span>
						)}
						{result.save && (
							<span>
								{result.save.total} / DC {result.save.dc} ·{" "}
								{t(
									result.save.success
										? "automation.saveSuccess"
										: "automation.saveFailure",
								)}
							</span>
						)}
						{result.pending && (
							<span>{t(isSettled ? "dndActivity.lifecycle.settled" : "automation.waiting")}</span>
						)}
						{result.projectiles !== undefined && result.hits !== undefined && (
							<span>
								{t("dndProjectile.hitsRatio", {
									hits: result.hits,
									total: result.projectiles,
								})}
							</span>
						)}
						{result.reaction && <span>{result.reaction}</span>}
						{result.damage !== undefined && (
							<span>
								{t("automation.damage")} {result.damage}
							</span>
						)}
						{result.heal !== undefined && (
							<span>{t("dndCombat.healed", { amount: result.heal })}</span>
						)}
						{result.tempHp !== undefined && (
							<span>{t("dndCombat.tempHp", { amount: result.tempHp })}</span>
						)}
					</div>
				);
			})}
			{isGm &&
				!card.automated &&
				(card.targets ?? []).map(({ id, name }) => {
					const attack = card.attacks.find(
						({ characterId }) => characterId === id,
					);
					const critical = card.projectiles
						? projectileTargetHasCritical(card, id)
						: attack?.critical;
					const parts = card.projectiles
						? projectileTargetParts(card, id)
						: card.rolls.flatMap((roll) => {
							if (
								roll.total < 1 ||
								roll.type === "utility" ||
								!!roll.critical !== !!attack?.critical
							)
								return [];
							const type = dnd5e.DamageType.safeParse(roll.type).data;
							return [{ amount: Math.min(9999, roll.total), type }];
						});
					if (!parts.length) return null;
					return (
						<div key={id} className="flex flex-wrap items-center gap-1">
							<span>{name}</span>
							{dnd5e.DamageApplication.options.map((mode) => (
								<Button
									key={mode}
									type="button"
									size="sm"
									variant="outline"
									onClick={() =>
										sendDndAction({
											action: "apply-damage",
											characterId: id,
											input: { mode, parts, critical },
										})
									}
								>
									{t("dnd5e.applyDamage." + mode)}
								</Button>
							))}
						</div>
					);
				})}
			{card.requests.length > 0 && (
				<ul>
					{card.requests.map((request) => {
						const result = results.get(request.id);
						return (
							<li
								key={request.id}
								className="flex flex-wrap items-center gap-2"
							>
								<span>{request.name}</span>
								{request.dc !== undefined && <span>DC {request.dc}</span>}
								<span>{result ?? t("dnd5e.activity.pending")}</span>
								{!result && pendingIds.has(request.id) && (
									<Button
										size="sm"
										variant="outline"
										type="button"
										onClick={() => respond(request.id)}
									>
										{t("dnd5e.activity.roll")}
									</Button>
								)}
							</li>
						);
					})}
				</ul>
			)}
		</article>
	);
}
