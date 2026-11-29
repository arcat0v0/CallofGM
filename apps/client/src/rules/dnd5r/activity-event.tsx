import { dnd5r } from "@cogm/shared";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import type { RuleEventCardProps } from "../types";
import { useDndCatalog } from "./content-catalog";
import { activityLabel } from "./labels";
import { sendDndAction } from "./runtime-actions";

export function DndActivityEvent({
	event,
	isGm,
	results,
	pendingIds,
	respond,
}: RuleEventCardProps) {
	const { catalog } = useDndCatalog();
	const card = dnd5r.ActivityCard.safeParse(event.payload).data;
	if (!card) return null;
	const row = card.entryKey ? catalog.entries.get(card.entryKey) : undefined;
	const activity = row && dnd5r.entryActivities(row).find(({ id }) => id === card.activityId)?.activity;
	const name = activity?.name ?? card.activity;
	const description = activity?.description ?? card.description;
	return (
		<article className="flex flex-col gap-2 rounded-xl bg-md-surface-container p-3 text-body-medium">
			<header>
				<div className="text-label-medium">{card.actor}</div>
				<h3 className="text-title-small">
					{row?.name ?? card.entry} ·{" "}
					{activityLabel(card.type, name)}
				</h3>
			</header>
			{description && <p>{description}</p>}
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
			{card.resolved?.map((result) => <div key={result.characterId} className="flex flex-wrap gap-2">
				<span>{result.name}</span>
				{result.save && <span>{result.save.total} / DC {result.save.dc} · {t(result.save.success ? "automation.saveSuccess" : "automation.saveFailure")}</span>}
				{result.pending && <span>{t("automation.waiting")}</span>}
				{result.reaction && <span>{result.reaction}</span>}
				{result.damage !== undefined && <span>{t("automation.damage")} {result.damage}</span>}
			</div>)}
			{isGm && !card.automated && (card.targets ?? []).map(({ id, name }) => {
				const attack = card.attacks.find(({ characterId }) => characterId === id);
				const parts = card.rolls.flatMap((roll) => {
					if (roll.total < 1 || roll.type === "utility" || !!roll.critical !== !!attack?.critical) return [];
					const type = dnd5r.DamageType.safeParse(roll.type).data;
					return [{ amount: Math.min(9999, roll.total), type }];
				});
				if (!parts.length) return null;
				return (
					<div key={id} className="flex flex-wrap items-center gap-1">
						<span>{name}</span>
						{dnd5r.DamageApplication.options.map((mode) => (
							<Button key={mode} type="button" size="sm" variant="outline"
								onClick={() => sendDndAction({
									action: "apply-damage", characterId: id,
									input: { mode, parts, critical: attack?.critical },
								})}>
								{t("dnd5r.applyDamage." + mode)}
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
