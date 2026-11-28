import { dnd5r } from "@cogm/shared";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import type { RuleEventCardProps } from "../types";

export function DndActivityEvent({
	event,
	results,
	pendingIds,
	respond,
}: RuleEventCardProps) {
	const card = dnd5r.ActivityCard.safeParse(event.payload).data;
	if (!card) return null;
	return (
		<article className="flex flex-col gap-2 rounded-xl bg-md-surface-container p-3 text-body-medium">
			<header>
				<div className="text-label-medium">{card.actor}</div>
				<h3 className="text-title-small">
					{card.entry} ·{" "}
					{card.activity === card.type
						? t("dnd5r.activity." + card.type)
						: card.activity}
				</h3>
			</header>
			{card.description && <p>{card.description}</p>}
			{card.onSave && <p>{t("dnd5r.activity.onSave." + card.onSave)}</p>}
			{card.attacks.length > 0 && (
				<ul>
					{card.attacks.map((attack) => (
						<li
							key={attack.characterId ?? "unopposed"}
							className="flex flex-wrap gap-2"
						>
							{attack.name && <span>{attack.name}</span>}
							<span>
								{attack.rolls.join(" / ")} → {attack.total}
							</span>
							{attack.hit !== undefined && (
								<strong>
									{t(attack.hit ? "dnd5r.activity.hit" : "dnd5r.activity.miss")}
								</strong>
							)}
							{attack.critical && (
								<strong>{t("dnd5r.activity.critical")}</strong>
							)}
						</li>
					))}
				</ul>
			)}
			{card.rolls.length > 0 && (
				<ul>
					{card.rolls.map((roll, index) => (
						<li key={roll.type + "-" + index}>
							{dnd5r.DamageType.safeParse(roll.type).success
								? t("dnd5r.damage." + roll.type)
								: t("dnd5r.activity." + roll.type)}
							{" · "}
							{roll.total}{" "}
							{roll.dice.length ? "[" + roll.dice.join(", ") + "]" : ""}
							{roll.critical ? " · " + t("dnd5r.activity.critical") : ""}
						</li>
					))}
				</ul>
			)}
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
								<span>{result ?? t("dnd5r.activity.pending")}</span>
								{!result && pendingIds.has(request.id) && (
									<Button
										size="sm"
										variant="outline"
										type="button"
										onClick={() => respond(request.id)}
									>
										{t("dnd5r.activity.roll")}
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
