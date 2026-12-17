import type { ChatMessage } from "@/features/chat/types";

// 一批聊天消息中可能有多张等待反应的活动卡，每次消息列表变化只扫描一次。
const history = new WeakMap<readonly ChatMessage[], ReadonlySet<string>>();

export function settledReactionIds(messages: readonly ChatMessage[]): ReadonlySet<string> {
	const cached = history.get(messages);
	if (cached) return cached;
	const ids = new Set<string>();
	for (const { ruleEvent } of messages) {
		if (!ruleEvent || !ruleEvent.payload || typeof ruleEvent.payload !== "object") continue;
		const { kind, payload } = ruleEvent;
		if (kind === "automation-window-closed" && "id" in payload) {
			if (typeof payload.id === "string" && payload.id) ids.add(payload.id);
		} else if (kind === "activity-used" && "reactionWindowId" in payload) {
			const id = payload.reactionWindowId;
			if (typeof id === "string" && id) ids.add(id);
		}
	}
	history.set(messages, ids);
	return ids;
}
