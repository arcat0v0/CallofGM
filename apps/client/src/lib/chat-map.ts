import {
	AutomationWindowPrompt,
	type ChatMessageDto,
	DiceRollResult,
	DiceSealedEvent,
	type DiceSealedEvent as DiceSealedEventPayload,
	type HistoryItem,
	RewindEvent,
	RuleEvent,
	SessionPhase,
	SessionPhaseLabel,
	type SnapshotCharacter,
} from "@cogm/shared";
import type { ChatMessage, ChatRollView } from "@/features/chat/types";
import { t } from "@/i18n";
import { expressionLabel, formatClock, initialsOf } from "@/lib/format";
import { getRuleComponent } from "@/rules/registry";

function diceRollView(result: Record<string, unknown>): ChatRollView {
	const expression =
		typeof result.expression === "string"
			? result.expression
			: t("message.diceFallback");
	const total =
		typeof result.total === "number" && Number.isFinite(result.total)
			? result.total
			: null;
	const dice = Array.isArray(result.rolls)
		? result.rolls.filter(
				(value): value is number =>
					typeof value === "number" && Number.isFinite(value),
			)
		: [];
	const parsed = DiceRollResult.safeParse(result);
	const compound =
		parsed.success &&
		parsed.data.groups &&
		(parsed.data.groups.length > 1 ||
			(expression.match(/[+-]/g)?.length ?? 0) > 1);
	const scriptValue = parsed.success ? parsed.data.value : undefined;
	const modifierMatch =
		compound || scriptValue ? null : /([+-]\d+)$/.exec(expression);
	const modifier = modifierMatch
		? Number.parseInt(modifierMatch[1] ?? "0", 10)
		: undefined;
	const comment =
		typeof result.comment === "string" && result.comment
			? result.comment
			: undefined;
	return {
		expression,
		total,
		dice,
		...(compound || scriptValue
			? { detail: parsed.success ? parsed.data.detail : "" }
			: {}),
		...(scriptValue ? { resultText: scriptValue.text } : {}),
		...(modifier !== undefined && Number.isFinite(modifier)
			? { modifier }
			: {}),
		...(comment ? { comment } : {}),
	};
}

export function obSpeakerLabel(playerId: string | null | undefined): string {
	return playerId
		? t("chat.obWithId", { id: playerId.slice(0, 6) })
		: t("common.spectator");
}

export function speakerNameOf(dto: ChatMessageDto): string {
	if (dto.senderType === "gm") {
		return dto.characterName || t("chat.role.gm");
	}
	if (dto.characterName) {
		return dto.characterName;
	}
	return obSpeakerLabel(dto.senderId);
}

export function speakerInitialsOf(dto: ChatMessageDto): string {
	if (dto.senderType === "gm") {
		return dto.characterName
			? initialsOf(dto.characterName)
			: initialsOf(t("chat.role.gm"));
	}
	return dto.characterName
		? initialsOf(dto.characterName)
		: t("chat.obInitial");
}

export function speakerRoleLabelOf(dto: ChatMessageDto): string {
	if (dto.senderType === "gm") {
		if (dto.characterName) {
			return t("common.npc");
		}
		return dto.channel === "ooc" ? t("chat.ooc") : "";
	}
	if (!dto.characterName) {
		return t("common.spectator");
	}
	return dto.channel === "ooc" ? t("chat.role.ooc") : t("chat.role.pc");
}

export function mapChatMessage(
	dto: ChatMessageDto,
	characters: readonly SnapshotCharacter[] = [],
): ChatMessage {
	const isGmNarration = dto.senderType === "gm" && !dto.characterName;
	const speakerName = speakerNameOf(dto);
	const label = characters
		.find((character) => character.characterId === dto.characterId)
		?.portraits.find(
			(portrait) => portrait.expressionKey === dto.expressionKey,
		)?.label;
	return {
		id: dto.id,
		sortKey: dto.eventId ?? dto.createdAt,
		eventId: dto.eventId ?? undefined,
		anchorable: dto.eventId != null,
		speakerName,
		speakerRoleLabel: speakerRoleLabelOf(dto),
		expressionLabel: dto.expressionKey
			? expressionLabel(dto.expressionKey, label)
			: null,
		avatarInitials: speakerInitialsOf(dto),
		avatarBg: isGmNarration ? "bg-accent" : "bg-default",
		avatarFg: isGmNarration ? "text-accent-foreground" : "text-foreground",
		time: formatClock(dto.presentedAt ?? dto.createdAt),
		body: dto.content,
		tone: dto.channel === "ooc" ? "ooc" : "ic",
		isSystem: false,
	};
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

function mapSealedDiceEvent(
	payload: DiceSealedEventPayload,
	eventId: number,
	occurredAt?: number,
): ChatMessage {
	const time = formatClock(occurredAt ?? Date.now());
	const name = t("common.gmShort");
	return {
		id: `sealed-${eventId}`,
		sortKey: eventId,
		eventId,
		anchorable: true,
		activityType: "dice:sealed",
		sealedActivityType: payload.activityType,
		speakerName: name,
		speakerRoleLabel: t("chat.role.dice"),
		avatarInitials: initialsOf(name),
		avatarBg: "bg-default",
		avatarFg: "text-foreground",
		time,
		body: `${name}${t("message.diceHidden")}`,
		tone: "ooc",
		isSystem: true,
		hidden: true,
		gmVisible: false,
	};
}

export function resolveActivityPayload(
	type: string,
	payload: Record<string, unknown>,
	characters: SnapshotCharacter[],
): Record<string, unknown> {
	if (type === "dice:sealed") {
		return payload;
	}
	if (type !== "dice:rolled" || payload.rollerType !== "player") {
		return payload;
	}
	if (payload.characterName) {
		return payload;
	}
	const byCharacter =
		typeof payload.characterId === "string"
			? characters.find(
					(character) => character.characterId === payload.characterId,
				)
			: undefined;
	if (byCharacter) {
		return { ...payload, characterName: byCharacter.name };
	}
	if (typeof payload.rollerId !== "string") {
		return payload;
	}
	const roller = characters.find(
		(character) => character.claim?.holderId === payload.rollerId,
	);
	return roller ? { ...payload, characterName: roller.name } : payload;
}

/** 映射活动事件时的观察者上下文；ruleId 为团的规则，作为事件缺少规则标识时的最后回退 */
export type ChatMapViewer = { isGm?: boolean; ruleId?: string | null };

export function mapActivityEvent(
	type: string,
	payload: unknown,
	eventId: number,
	occurredAt?: number,
	characters: SnapshotCharacter[] = [],
	viewer: ChatMapViewer = {},
): ChatMessage | null {
	if (type === "dice:sealed" && isRecord(payload)) {
		const parsed = DiceSealedEvent.safeParse(payload);
		return parsed.success
			? mapSealedDiceEvent(parsed.data, eventId, occurredAt)
			: null;
	}
	if (!isRecord(payload)) {
		return null;
	}
	const time = formatClock(occurredAt ?? Date.now());
	const characterOf = (characterId: unknown): SnapshotCharacter | undefined =>
		characters.find((character) => character.characterId === characterId);
	const characterNameOf = (characterId: unknown): string =>
		characterOf(characterId)?.name ?? t("chat.role.character");
	const systemMessage = (
		speakerName: string,
		body: string,
		anchorable: boolean,
	): ChatMessage => ({
		id: `${type}-${eventId}`,
		sortKey: eventId,
		eventId,
		anchorable,
		activityType: type,
		speakerName,
		speakerRoleLabel: t("history.event.role"),
		avatarInitials: initialsOf(speakerName),
		avatarBg: "bg-default",
		avatarFg: "text-foreground",
		time,
		body,
		tone: "ooc",
		isSystem: true,
	});
	if (type === "dice:rolled") {
		const result = isRecord(payload.result) ? payload.result : {};
		const hidden = payload.hidden === true;
		const gmVisible = payload.gmVisible === true || viewer.isGm === true;
		const name =
			typeof payload.characterName === "string" && payload.characterName
				? payload.characterName
				: payload.rollerType === "gm"
					? t("common.gmShort")
					: obSpeakerLabel(
							typeof payload.rollerId === "string" ? payload.rollerId : null,
						);
		const expression =
			typeof result.expression === "string"
				? result.expression
				: t("message.diceFallback");
		const total =
			DiceRollResult.safeParse(result).data?.value?.text ?? result.total;
		const detail = typeof result.detail === "string" ? result.detail : "";
		const comment =
			typeof result.comment === "string" ? ` · ${result.comment}` : "";
		const hiddenSuffix = hidden ? t("message.diceHidden") : "";
		const roll = diceRollView(result);
		return {
			id: `dice-${eventId}`,
			sortKey: eventId,
			eventId,
			anchorable: true,
			activityType: type,
			speakerName: name,
			speakerRoleLabel: t("chat.role.dice"),
			avatarInitials: initialsOf(name),
			avatarBg: "bg-default",
			avatarFg: "text-foreground",
			time,
			body: hidden
				? `${name}${hiddenSuffix}`
				: `${expression} = ${String(total)}${detail ? `（${detail}）` : ""}${comment}`,
			tone: "ooc",
			isSystem: true,
			hidden,
			...(hidden && !gmVisible
				? {}
				: { roll, gmVisible: !hidden || gmVisible }),
		};
	}
	if (type === "check:resolved" || type === "check:amended") {
		const amendedFrom =
			type === "check:amended" && typeof payload.amendsEventId === "number"
				? payload.amendsEventId
				: null;
		const checkEventId = amendedFrom ?? eventId;
		const result = isRecord(payload.result) ? payload.result : {};
		const hidden = payload.hidden === true;
		const gmVisible = payload.gmVisible === true || viewer.isGm === true;
		const name =
			typeof payload.characterName === "string"
				? payload.characterName
				: t("chat.role.character");
		const skillKey =
			typeof payload.skillKey === "string" ? payload.skillKey : "";
		const characterId =
			typeof payload.characterId === "string" ? payload.characterId : undefined;
		const ruleId =
			typeof payload.ruleId === "string"
				? payload.ruleId
				: typeof result.ruleId === "string"
					? result.ruleId
					: (characterOf(characterId)?.ruleId ?? viewer.ruleId);
		const rule = getRuleComponent(ruleId);
		if (!rule) return null;
		const { check, summaryText, roleLabel } = rule.formatCheckEvent({
			skillKey,
			characterId,
			result,
		});
		const success = typeof result.success === "boolean" ? result.success : null;
		return {
			id: `check-${checkEventId}`,
			sortKey: checkEventId,
			eventId,
			anchorable: true,
			activityType: type,
			requestId: typeof payload.requestId === "string" ? payload.requestId : undefined,
			ruleId: rule.metadata.id,
			characterId,
			speakerName: name,
			speakerRoleLabel: roleLabel,
			avatarInitials: initialsOf(name),
			avatarBg: "bg-default",
			avatarFg: "text-foreground",
			time,
			body: hidden
				? `${name} · ${check.skill}${t("message.diceHidden")}`
				: summaryText,
			tone: "ooc",
			isSystem: true,
			hidden,
			gmVisible: !hidden || gmVisible,
			outcome: success === null ? undefined : success ? "success" : "failure",
			...(hidden && !gmVisible ? {} : { check }),
		};
	}
	if (type === "rule:event") {
		const event = RuleEvent.safeParse(payload);
		if (!event.success) return null;
		if (event.data.kind === "automation-window" || event.data.kind === "automation-window-closed") {
			const prompt = AutomationWindowPrompt.safeParse(event.data.payload).data;
			return { ...systemMessage("", prompt?.label ?? t("automation.closed"), true), ruleEvent: event.data };
		}
		const view = getRuleComponent(event.data.ruleId)?.formatRuleEvent({
			kind: event.data.kind,
			characterId: event.data.characterId,
			payload: event.data.payload,
		});
		return view ? {
			...systemMessage(view.speaker, view.body, true),
			...(view.groupedRequestIds ? { ruleEvent: event.data, groupedRequestIds: view.groupedRequestIds } : {}),
		} : null;
	}
	if (type === "luck:recovered") {
		// 旧版事件类型：历史中仍可能存在，交由所属规则的 legacy 格式化函数渲染
		const view = getRuleComponent(
			typeof payload.ruleId === "string"
				? payload.ruleId
				: (characterOf(payload.characterId)?.ruleId ?? viewer.ruleId),
		)?.formatLegacyEvent?.(type, {
			...payload,
			characterName:
				typeof payload.characterName === "string" && payload.characterName
					? payload.characterName
					: characterNameOf(payload.characterId),
		});
		return view ? systemMessage(view.speaker, view.body, true) : null;
	}
	if (type === "session:phase-changed") {
		const phase = SessionPhase.safeParse(payload.phase);
		return phase.success
			? {
					...systemMessage(
						t("history.event.phase"),
						SessionPhaseLabel[phase.data],
						true,
					),
					phase: { label: SessionPhaseLabel[phase.data] },
				}
			: null;
	}
	if (type === "scene:changed") {
		const name = typeof payload.name === "string" ? payload.name : "";
		return systemMessage(t("history.event.scene"), name, true);
	}
	if (type === "expression:changed") {
		if (typeof payload.messageId === "string") {
			return null;
		}
		const expressionKey =
			typeof payload.expressionKey === "string" ? payload.expressionKey : "";
		const characterName = characterNameOf(payload.characterId);
		const label =
			characterOf(payload.characterId)?.portraits?.find(
				(portrait) => portrait.expressionKey === expressionKey,
			)?.label ?? null;
		return systemMessage(
			characterName,
			t("history.event.expression", {
				expression: expressionLabel(expressionKey || null, label),
			}),
			true,
		);
	}
	if (type === "handout:granted") {
		const grant = isRecord(payload.grant) ? payload.grant : payload;
		const handout = isRecord(grant.handout) ? grant.handout : {};
		const title =
			typeof handout.title === "string" && handout.title
				? handout.title
				: t("history.event.handout");
		return systemMessage(t("history.event.handout"), title, true);
	}
	if (type === "state:changed") {
		const characterName = characterNameOf(payload.characterId);
		const rule = getRuleComponent(
			characterOf(payload.characterId)?.ruleId ?? viewer.ruleId,
		);
		const body = rule?.stateSummary(payload.state) ?? t("history.event.state");
		return systemMessage(characterName, body, true);
	}
	if (type === "session:rewound") {
		const rewind = RewindEvent.safeParse(payload);
		if (!rewind.success) {
			return null;
		}
		const body =
			rewind.data.action === "undo"
				? t("history.event.undoBody")
				: t("history.event.rewindBody", {
						time: formatClock(rewind.data.anchorOccurredAt),
					});
		return systemMessage(t("history.event.rewind"), body, false);
	}
	return null;
}

export function mapHistoryItem(
	item: HistoryItem,
	characters: SnapshotCharacter[],
	viewer: ChatMapViewer = {},
): ChatMessage | null {
	if (item.kind === "chat") {
		return {
			...mapChatMessage(item.message, characters),
			eventId: item.eventId,
			anchorable: true,
		};
	}
	const payload = isRecord(item.payload)
		? resolveActivityPayload(item.type, item.payload, characters)
		: item.payload;
	return mapActivityEvent(
		item.type,
		payload,
		item.eventId,
		item.occurredAt,
		characters,
		viewer,
	);
}
