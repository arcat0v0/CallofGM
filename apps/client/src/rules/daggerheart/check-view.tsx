import { daggerheart as dh } from "@cogm/shared";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import type {
	RuleCheckCardProps,
	RuleCheckEvent,
	RuleCheckEventView,
	RuleComponent,
} from "../types";
import { traitLabel } from "./views";

function label(result: dh.DualityResult) {
	const base = t(`daggerheart.roll.${result.outcome}`);
	return result.outcome === "critical" || result.success === null
		? base
		: `${t(result.success ? "message.outcome.success" : "message.outcome.failure")} · ${base}`;
}

function signed(number: number) {
	return number > 0 ? `+${number}` : String(number);
}

function summary(result: dh.DualityResult) {
	const target = result.target === null ? "" : ` / ${result.target}`;
	return `${t("daggerheart.state.hope")} ${result.hopeDie} · ${t("daggerheart.fear")} ${result.fearDie} · ${result.total}${target} · ${label(result)}`;
}

export function formatDaggerheartCheck({
	result,
	skillKey,
	characterId,
}: RuleCheckEvent): RuleCheckEventView {
	const parsed = dh.DualityResult.safeParse(result);
	const data = parsed.success ? parsed.data : undefined;
	const roleLabel = t("chat.role.check");
	const skill = data?.trait
		? traitLabel(data.trait)
		: t(`daggerheart.roll.${skillKey}`);
	return {
		roleLabel,
		summaryText: data ? summary(data) : skill,
		check: {
			skill,
			skillKey,
			characterId,
			roll: data?.total ?? 0,
			target: data?.target ?? 0,
			difficulty: "",
			outcomeKey: data?.outcome,
			outcome:
				data?.outcome === "critical"
					? "critical"
					: data?.success === false
						? "failure"
						: "success",
			label: data ? label(data) : skill,
			ruleResult: data,
		},
	};
}

export const buildDaggerheartAnimation: RuleComponent["buildCheckDiceAnimation"] =
	(value) => {
		const result = dh.DualityResult.safeParse(value);
		if (!result.success) return null;
		const data = result.data;
		return {
			kind: "roll",
			faces: 12,
			total: data.total,
			rolls: [data.hopeDie, data.fearDie],
			label: summary(data),
			colorTokens: [
				"--color-daggerheart-hope-die",
				"--color-daggerheart-fear-die",
			],
		};
	};

export function DaggerheartCheckCard({
	check,
	speakerName,
	time,
	className,
}: RuleCheckCardProps) {
	const parsed = dh.DualityResult.safeParse(check.ruleResult);
	if (!parsed.success) return <div className={className}>{check.label}</div>;
	const result = parsed.data;
	return (
		<article className={cn("space-y-2 p-3 text-body-medium", className)}>
			<header className="flex justify-between gap-2">
				<strong>
					{speakerName} · {check.skill}
				</strong>
				<time>{time}</time>
			</header>
			<p className="flex flex-wrap items-center gap-3 tabular-nums">
				<span>
					<span className="text-daggerheart-hope-die" aria-hidden="true">
						●{" "}
					</span>
					{t("daggerheart.state.hope")} {result.hopeDie}
				</span>
				<span>
					<span className="text-daggerheart-fear-die" aria-hidden="true">
						●{" "}
					</span>
					{t("daggerheart.fear")} {result.fearDie}
				</span>
				<strong>
					{result.total}
					{result.target === null ? "" : ` / ${result.target}`}
				</strong>
				<span>{label(result)}</span>
			</p>
			<p>
				{result.fearHidden ? `${t("daggerheart.state.hope")} ${signed(result.hopeDelta)}` : t("daggerheart.roll.deltas", {
					hope: signed(result.hopeDelta),
					fear: signed(result.fearDelta),
				})}
			</p>
			{result.damage && (
				<p>
					{t("daggerheart.roll.damage")} {result.damage.total}
				</p>
			)}
		</article>
	);
}

export const formatDaggerheartEvent: RuleComponent["formatRuleEvent"] = ({
	kind,
	payload,
}) => {
	const speaker = t("daggerheart.roll.system");
	if (kind === "activity-resolved") {
		const parsed = dh.ActivityResolved.safeParse(payload);
		if (parsed.success) {
			const { name, description, results } = parsed.data;
			return {
				speaker: name,
				body:
					[
						description,
						...results.map(
							(result) =>
								`${result.target} · ${t(`daggerheart.activities.result.${result.kind}`)}${result.amount === undefined ? "" : ` ${result.amount}`}`,
						),
					]
						.filter(Boolean)
						.join("\n") || name,
			};
		}
	}
	if (kind === "fear-adjusted") {
		const parsed = dh.FearAdjusted.safeParse(payload);
		if (parsed.success)
			return {
				speaker,
				body: t("daggerheart.gm.fearEvent", {
					...parsed.data,
					delta: signed(parsed.data.delta),
				}),
			};
	}
	if (kind === "countdown-completed") {
		const parsed = dh.CountdownCompleted.safeParse(payload);
		if (parsed.success)
			return {
				speaker,
				body: t("daggerheart.gm.countdownEvent", {
					name: parsed.data.name,
					count: parsed.data.completions,
				}),
			};
	}
	if (kind === "gm-feature-used") {
		const parsed = dh.GmFeatureUsed.safeParse(payload);
		if (parsed.success)
			return {
				speaker: parsed.data.name,
				body:
					[parsed.data.activity, parsed.data.description]
						.filter(Boolean)
						.join("\n") || parsed.data.name,
			};
	}
	const resource = (key: string) => t(`daggerheart.resources.${key}`);
	if (kind === "slot-track-changed") {
		const parsed = dh.SlotChange.safeParse(payload);
		if (parsed.success) return { speaker, body: `${t(`daggerheart.state.${parsed.data.field}`)} · ${parsed.data.expected} → ${parsed.data.value}` };
	}

	if (kind === "damage-applied") {
		const parsed = dh.DamageApplied.safeParse(payload);
		if (parsed.success) {
			const body = t("daggerheart.resources.event.damage", {
				type: resource(parsed.data.type),
				amount: parsed.data.effectiveDamage,
				marked: parsed.data.hpMarked,
			});
			return {
				speaker,
				body: parsed.data.armorSpent
					? `${body} · ${resource("event.armor")}`
					: body,
			};
		}
	}
	if (kind === "stress-changed") {
		const parsed = dh.StressChanged.safeParse(payload);
		if (parsed.success)
			return {
				speaker,
				body: t("daggerheart.resources.event.stress", {
					delta: signed(parsed.data.delta),
					overflow: parsed.data.overflowHp,
				}),
			};
	}
	if (kind === "condition-changed") {
		const parsed = dh.ResourceAction.safeParse({
			action: "condition",
			input: payload,
		});
		if (parsed.success && parsed.data.action === "condition") {
			const { active, condition, kind } = parsed.data.input;
			return {
				speaker,
				body: `${resource(active ? "applyCondition" : "clearCondition")} · ${kind === "standard" ? t(`daggerheart.condition.${condition}`) : condition}`,
			};
		}
	}
	if (kind === "defenses-changed") {
		const parsed = dh.Defenses.safeParse(payload);
		if (parsed.success)
			return {
				speaker,
				body: `${resource("defenses")} · ${resource("physical")} ${resource(parsed.data.physical)} · ${resource("magic")} ${resource(parsed.data.magic)}`,
			};
	}
	if (kind === "rest-resolved") {
		const parsed = dh.RestResolved.safeParse(payload);
		if (parsed.success) {
			const data = parsed.data;
			const lead = data.fearHidden ? resource(data.kind) : t("daggerheart.resources.event.rest", {
				kind: resource(data.kind),
				fear: data.fearGained,
			});
			const moves = data.moves
				.filter((move) => move.note)
				.map((move) => `${resource(move.move)} · ${move.note}`);
			return {
				speaker,
				body: [lead, data.interrupted ? resource("interrupted") : "", ...moves]
					.filter(Boolean)
					.join("\n"),
			};
		}
	}
	if (kind === "death-move-resolved") {
		const parsed = dh.DeathRecord.safeParse(payload);
		if (parsed.success) {
			const data = parsed.data;
			const parts = [
				resource(data.move),
				data.outcome ? resource(`outcome.${data.outcome}`) : "",
				data.hopeDie ? `${t("daggerheart.state.hope")} ${data.hopeDie}` : "",
				data.fearDie ? `${t("daggerheart.fear")} ${data.fearDie}` : "",
				data.scar ? resource("event.scar") : "",
				data.note,
			];
			return { speaker, body: parts.filter(Boolean).join(" · ") };
		}
	}
	if (kind === "damage-rolled") {
		const parsed = dh.DamageResult.safeParse(payload);
		if (parsed.success)
			return {
				speaker,
				body: `${t("daggerheart.roll.damage")} · ${parsed.data.total} (${parsed.data.dice.join(" + ")})`,
			};
	}
	if (kind === "adversary-attack-rolled") {
		const parsed = dh.AdversaryResult.safeParse(payload);
		if (parsed.success) {
			const data = parsed.data;
			const damage = data.damage
				? ` · ${t("daggerheart.roll.damage")} ${data.damage.total}`
				: "";
			return {
				speaker,
				body: `d20 ${data.die} · ${data.total} / ${data.target} · ${t(data.success ? "message.outcome.success" : "message.outcome.failure")}${damage}`,
			};
		}
	}
	if (kind === "tag-team-started") {
		const pending = dh.PendingTagTeam.safeParse(payload);
		if (pending.success)
			return {
				speaker,
				body: `${t("daggerheart.roll.tagTeam")} · ${summary(pending.data.initiator)} | ${summary(pending.data.partner)}`,
			};
	}
	if (kind === "tag-team-resolved") {
		const parsed = dh.TagTeamResult.safeParse(payload);
		if (parsed.success) {
			const { result, partnerHopeDelta, damage } = parsed.data;
			const deltas = result.fearHidden ? `${t("daggerheart.state.hope")} ${signed(result.hopeDelta)} / ${signed(partnerHopeDelta)}` : t("daggerheart.roll.deltas", {
				hope: `${signed(result.hopeDelta)} / ${signed(partnerHopeDelta)}`,
				fear: signed(result.fearDelta),
			});
			return {
				speaker,
				body: `${t("daggerheart.roll.tagTeam")} · ${summary(result)} · ${deltas}${damage ? ` · ${t("daggerheart.roll.damage")} ${damage.total}` : ""}`,
			};
		}
	}
	if (kind === "group-rolled" || kind === "help-rolled") {
		const parsed = dh.GroupRollDetails.safeParse(payload);
		if (parsed.success)
			return {
				speaker,
				body:
					kind === "group-rolled"
						? `${t("daggerheart.roll.group")} · ${signed(parsed.data.groupModifier)}`
						: `${t("daggerheart.roll.help")} · d6 ${parsed.data.helperDice.join(" / ")}`,
			};
	}
	return null;
};
