import { ChatMessageDto, type ServerMessage } from "@cogm/shared";

/** 已通过服务端权威放行且实时送达本连接的公开角色演绎发言 */
export interface LiveTokenSpeechEvent {
	id: string;
	sessionId: string;
	eventId: number;
	characterId: string;
	speakerName: string;
	content: string;
	expressionKey: string | null;
	presentedAt: number;
}

type SpeechListener = (speech: LiveTokenSpeechEvent) => void;

const listeners = new Set<SpeechListener>();

/**
 * 仅接受实时到达的公开角色演绎发言：
 * - 拒绝非 chat:message、断线补发（replayed）、无外层 eventId（待审/驳回/队列）、场外（ooc）、无角色旁白与跨团事件；
 * - 服务端公开放行/出队广播的权威序号在外层 ServerMessage.eventId，payload.message.eventId 在真实协议中允许为 null。
 */
export function extractLiveTokenSpeech(
	message: ServerMessage,
	expectedSessionId: string | null,
): LiveTokenSpeechEvent | null {
	if (
		!expectedSessionId ||
		message.type !== "chat:message" ||
		!("eventId" in message) ||
		typeof message.eventId !== "number" ||
		("replayed" in message && message.replayed === true)
	) {
		return null;
	}
	const rawPayload = message.payload as Record<string, unknown> | undefined;
	const candidate =
		rawPayload && typeof rawPayload === "object" && "message" in rawPayload
			? rawPayload.message
			: rawPayload;
	const parsed = ChatMessageDto.safeParse(candidate);
	if (!parsed.success) {
		return null;
	}
	const dto = parsed.data;
	if (
		dto.channel !== "roleplay" ||
		(dto.eventId !== null && dto.eventId !== message.eventId) ||
		!dto.characterId ||
		dto.sessionId !== expectedSessionId
	) {
		return null;
	}
	const content = dto.content.trim();
	if (content.length === 0) {
		return null;
	}
	return {
		id: dto.id,
		sessionId: dto.sessionId,
		eventId: message.eventId,
		characterId: dto.characterId,
		speakerName: dto.characterName?.trim() || "",
		content,
		expressionKey: dto.expressionKey,
		presentedAt: dto.presentedAt ?? dto.createdAt,
	};
}

/** 由 play-store 实时事件入口调用；无订阅者时零开销 */
export function publishLiveChatMessage(
	message: ServerMessage,
	expectedSessionId: string | null,
): void {
	if (listeners.size === 0) {
		return;
	}
	const speech = extractLiveTokenSpeech(message, expectedSessionId);
	if (!speech) {
		return;
	}
	for (const listener of [...listeners]) {
		listener(speech);
	}
}

export function subscribeLiveTokenSpeech(listener: SpeechListener): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}
