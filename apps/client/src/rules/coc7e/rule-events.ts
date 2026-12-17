import { coc7e } from "@cogm/shared";
import { t } from "@/i18n";
import type { RuleEventInput, RuleEventView } from "../types";
import { formatRecovery } from "./check-view";
import { formatBoutDuration } from "./sanity-panel";
import { formatSpellAppliedSummary } from "./spell-card";
import { revertModeLabel } from "./spell-panel";

function luckRecoveredView(
	payload: Record<string, unknown>,
): RuleEventView | null {
	const name =
		typeof payload.characterName === "string" && payload.characterName
			? payload.characterName
			: t("chat.role.character");
	return { speaker: name, body: formatRecovery(payload) };
}

function formatSanFlowBody(payload: coc7e.SanFlowEventPayload): string {
	const modeLabel =
		payload.boutMode === "summary"
			? t("coc7e.sanity.boutModeSummary")
			: t("coc7e.sanity.boutModeRealtime");
	const durationText =
		payload.boutDuration !== undefined && payload.boutUnit
			? formatBoutDuration({
					duration: payload.boutDuration,
					unit: payload.boutUnit,
				})
			: "";
	switch (payload.step) {
		case "int-check":
			return t(
				payload.intSuccess
					? "coc7e.sanity.eventIntSuccess"
					: "coc7e.sanity.eventIntFailure",
				{
					roll: String(payload.intRoll ?? 0),
					target: String(payload.intTarget ?? 0),
				},
			);
		case "bout-started":
			return t("coc7e.sanity.eventBoutStarted", {
				mode: modeLabel,
				duration: durationText,
				symptom: payload.symptom ? `：${payload.symptom}` : "",
			});
		case "bout-ended":
			return t("coc7e.sanity.eventBoutEnded", {
				mode: modeLabel,
				duration: durationText,
			});
		case "mythos-resolved":
			return (payload.mythosGain ?? 0) > 0
				? t("coc7e.sanity.eventMythosGain", {
						gain: String(payload.mythosGain ?? 0),
						maxSan: String(payload.maxSanAfter ?? 0),
						san: String(payload.sanAfter ?? 0),
					})
				: t("coc7e.sanity.eventMythosNone");
		case "daily-reset":
			return t("coc7e.sanity.eventDailyReset", {
				startSan: String(payload.dailyStartSan ?? 0),
				threshold: String(payload.dailyThreshold ?? 0),
			});
		case "history-cleared":
			return t("coc7e.sanity.eventHistoryCleared");
		case "insanity-cleared":
			return t("coc7e.sanity.eventInsanityCleared");
	}
}

function sanFlowView(payload: coc7e.SanFlowEventPayload): RuleEventView {
	const name = payload.characterName || t("chat.role.character");
	return { speaker: name, body: formatSanFlowBody(payload) };
}

/** 新版 `rule:event`：kind 由 Coc7eRuleSystem 定义 */
export function formatCoc7eRuleEvent(
	event: RuleEventInput,
): RuleEventView | null {
	if (event.kind === coc7e.LUCK_RECOVERED_EVENT_KIND) {
		const parsed = coc7e.LuckRecoveredPayload.safeParse(event.payload);
		return parsed.success ? luckRecoveredView(parsed.data) : null;
	}
	if (event.kind === coc7e.SAN_FLOW_EVENT_KIND) {
		const parsed = coc7e.SanFlowEventPayload.safeParse(event.payload);
		return parsed.success ? sanFlowView(parsed.data) : null;
	}
	if (event.kind === coc7e.SPELL_CAST_EVENT_KIND) {
		const parsed = coc7e.SpellCastEventPayload.safeParse(event.payload);
		if (!parsed.success) return null;
		const { characterName, step, record } = parsed.data;
		const speaker = characterName || t("chat.role.character");
		if (step === "cast") {
			return {
				speaker,
				body: t("coc7e.spell.eventCast", { spell: record.spellName }),
			};
		}
		if (step === "resolved") {
			return {
				speaker,
				body: t("coc7e.spell.eventResolved", {
					spell: record.spellName,
					summary: record.applied
						? formatSpellAppliedSummary(record.applied)
						: "—",
				}),
			};
		}
		if (step === "dismissed") {
			return {
				speaker,
				body: t("coc7e.spell.eventDismissed", { spell: record.spellName }),
			};
		}
		return {
			speaker,
			body: t("coc7e.spell.eventReverted", {
				spell: record.spellName,
				mode: revertModeLabel(record.revertMode ?? "safe"),
			}),
		};
	}
	if (event.kind === coc7e.COC7E_WEAPON_RELOADED_EVENT_KIND) {
		const parsed = coc7e.Coc7eWeaponReloadedPayload.safeParse(event.payload);
		if (!parsed.success) return null;
		return {
			speaker: parsed.data.characterName || t("chat.role.character"),
			body: t("coc7e.ranged.reloadedEvent", {
				weapon: parsed.data.weaponName,
			}),
		};
	}
	if (event.kind === coc7e.COC7E_COMBAT_ATTACK_EVENT_KIND) {
		const parsed = coc7e.Coc7eCombatAttackEventPayload.safeParse(event.payload);
		if (!parsed.success) return null;
		const card = parsed.data.snapshot;
		return {
			speaker: card.attacker.name,
			body: t("coc7e.combat.eventSummary", {
				attacker: card.attacker.name,
				weapon: card.weapon.name,
				roll: String(card.attackRoll.roll),
				target: String(card.attackRoll.targetValue),
				outcome: coc7e.CheckOutcomeLabel[card.attackRoll.outcome],
			}),
			groupedRequestIds: [],
		};
	}
	if (event.kind === coc7e.COC7E_CHASE_EVENT_KIND) {
		const parsed = coc7e.Coc7eChaseEventPayload.safeParse(event.payload);
		if (!parsed.success) return null;
		const data = parsed.data;
		const speaker = data.characterName || t("coc7e.chase.title");
		switch (data.step) {
			case "init":
				return { speaker, body: t("coc7e.chase.event.init", { name: data.chaseName }) };
			case "start":
				return {
					speaker,
					body: t("coc7e.chase.event.start", {
						name: data.chaseName,
						round: String(data.round ?? 1),
					}),
				};
			case "move":
				return {
					speaker,
					body: t(
						data.direction === "backward"
							? "coc7e.chase.event.moveBackward"
							: "coc7e.chase.event.moveForward",
						{
							actor: data.characterName ?? "",
							pos: String(data.position ?? 0),
						},
					),
				};
			case "cautious":
				return {
					speaker,
					body: t("coc7e.chase.event.cautious", {
						actor: data.characterName ?? "",
						bonus: String(data.cautiousBonusDice ?? 0),
					}),
				};
			case "hazard-check": {
				const parts: string[] = [];
				if ((data.extraActionCost ?? 0) > 0)
					parts.push(`-${data.extraActionCost} 行动`);
				if ((data.damage ?? 0) > 0) parts.push(`-${data.damage} HP`);
				return {
					speaker,
					body: t("coc7e.chase.event.hazardCheck", {
						actor: data.characterName ?? "",
						location: data.locationName ?? "",
						roll: String(data.roll ?? 0),
						target: String(data.target ?? 0),
						outcome: data.outcome ? coc7e.CheckOutcomeLabel[data.outcome] : "",
						penalty: parts.length ? ` · ${parts.join("，")}` : "",
					}),
				};
			}
			case "next-round":
				return {
					speaker,
					body: t("coc7e.chase.event.nextRound", {
						name: data.chaseName,
						round: String(data.round ?? 1),
					}),
				};
			case "restart":
				return {
					speaker,
					body: t("coc7e.chase.event.restart", { name: data.chaseName }),
				};
			case "end":
				return {
					speaker,
					body: t("coc7e.chase.event.end", { name: data.chaseName }),
				};
		}
	}
	return null;
}

/** 历史中的旧 `luck:recovered` 事件（载荷同形，另含 characterId） */
export function formatCoc7eLegacyEvent(
	type: string,
	payload: Record<string, unknown>,
): RuleEventView | null {
	return type === "luck:recovered" ? luckRecoveredView(payload) : null;
}
