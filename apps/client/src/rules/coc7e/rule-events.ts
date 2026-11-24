import { coc7e } from "@cogm/shared";
import { t } from "@/i18n";
import type { RuleEventInput, RuleEventView } from "../types";
import { formatRecovery } from "./check-view";

function luckRecoveredView(
	payload: Record<string, unknown>,
): RuleEventView | null {
	const name =
		typeof payload.characterName === "string" && payload.characterName
			? payload.characterName
			: t("chat.role.character");
	return { speaker: name, body: formatRecovery(payload) };
}

/** 新版 `rule:event`：kind 由 Coc7eRuleSystem 定义 */
export function formatCoc7eRuleEvent(
	event: RuleEventInput,
): RuleEventView | null {
	if (event.kind !== coc7e.LUCK_RECOVERED_EVENT_KIND) return null;
	const parsed = coc7e.LuckRecoveredPayload.safeParse(event.payload);
	return parsed.success ? luckRecoveredView(parsed.data) : null;
}

/** 历史中的旧 `luck:recovered` 事件（载荷同形，另含 characterId） */
export function formatCoc7eLegacyEvent(
	type: string,
	payload: Record<string, unknown>,
): RuleEventView | null {
	return type === "luck:recovered" ? luckRecoveredView(payload) : null;
}
