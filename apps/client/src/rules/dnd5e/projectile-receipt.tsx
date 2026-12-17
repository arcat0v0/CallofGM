import type { dnd5e } from "@cogm/shared";
import { t } from "@/i18n";

export function projectileTargetParts(
	card: dnd5e.ActivityCard,
	characterId: string,
): { amount: number; type: dnd5e.DamageType }[] {
	if (!card.projectiles) return [];
	const sums = new Map<dnd5e.DamageType, number>();
	for (const item of card.projectiles.items) {
		if (item.characterId !== characterId || item.attack?.hit === false) continue;
		for (const roll of item.rolls) {
			if (roll.total < 1) continue;
			sums.set(roll.type, (sums.get(roll.type) ?? 0) + roll.total);
		}
	}
	return [...sums].map(([type, total]) => ({
		amount: Math.min(9999, total),
		type,
	}));
}

export function projectileTargetHasCritical(
	card: dnd5e.ActivityCard,
	characterId: string,
): boolean {
	return (
		card.projectiles?.items.some(
			(item) =>
				item.characterId === characterId &&
				item.attack?.hit !== false &&
				item.attack?.critical,
		) ?? false
	);
}

export function ProjectileReceipt({
	projectiles,
	pendingCharacterIds,
}: {
	projectiles: NonNullable<dnd5e.ActivityCard["projectiles"]>;
	pendingCharacterIds?: ReadonlySet<string>;
}) {
	const kindLabel = t(`dndProjectile.kind.${projectiles.kind}`);
	return (
		<div className="flex flex-col gap-1.5">
			<div className="text-label-small text-foreground-secondary">
				{t("dndProjectile.summary", {
					kind: kindLabel,
					allocated: projectiles.allocated,
					max: projectiles.maxCount,
				})}
			</div>
			<ul className="flex flex-col gap-1">
				{projectiles.items.map((item) => (
					<li
						key={item.index}
						className="flex flex-wrap items-center gap-2 rounded-lg bg-md-surface-container-low px-2.5 py-1 text-body-small"
					>
						<span className="text-label-small text-foreground-secondary">
							{t("dndProjectile.shotIndex", { index: item.index })}
						</span>
						{item.name && <span className="font-medium">{item.name}</span>}
						{item.attack && (
							<>
								<span>
									{item.attack.rolls.join(" / ")} → {item.attack.total}
								</span>
								{item.attack.mode && item.attack.mode !== "normal" && (
									<span>{t("dndCombat.rollMode." + item.attack.mode)}</span>
								)}
								{item.attack.rangeBand && item.attack.rangeBand !== "normal" && (
									<span>{t("dndCombat.rangeBand." + item.attack.rangeBand)}</span>
								)}
								{item.attack.cover && item.attack.cover !== "none" && (
									<span>{t("dndCombat.coverBadge." + item.attack.cover)}</span>
								)}
								{item.attack.hit !== undefined && (
									<strong>
										{item.attack.hit &&
										item.characterId &&
										pendingCharacterIds?.has(item.characterId)
											? t("dndActivity.lifecycle.preHit")
											: t(
													item.attack.hit
														? "dnd5e.activity.hit"
														: "dnd5e.activity.miss",
												)}
									</strong>
								)}
								{item.attack.critical && (
									<strong>{t("dnd5e.activity.critical")}</strong>
								)}
							</>
						)}
						{item.rolls.map((roll, idx) => (
							<span key={roll.type + "-" + idx}>
								{t("dnd5e.damage." + roll.type)} · {roll.total}{" "}
								{roll.dice.length ? "[" + roll.dice.join(", ") + "]" : ""}
							</span>
						))}
					</li>
				))}
			</ul>
		</div>
	);
}
