import {
	AUTOMATION_RESPONSE_ACTION, AutomationWindowPrompt, RuleEvent,
	type ChatMessageDto,
	type CheckRequestDto,
	DiceSealedEvent,
	type DirectControlMessageType,
	type MapTempMessageType,
	RewindEvent,
	RegionSceneRequestedEvent,
	SessionSettingsChangedEvent,
} from "@cogm/shared";
import { toast } from "sonner";
import { sendSessionCommand } from "@/lib/session-socket";
import { t } from "@/i18n";
import {
	mapActivityEvent,
	mapChatMessage,
	resolveActivityPayload,
} from "@/lib/chat-map";
import { reduceBgm, reduceSeCue } from "./slices/audio-slice";
import {
	appendLiveMessage,
	appendMessage,
	applyChatQueue,
	applyPendingChat,
	applyRejectedChat,
	withActivityMessage,
} from "./slices/chat-slice";
import {
	applyHandoutOverview,
	reduceHandoutGrant,
} from "./slices/handouts-slice";
import {
	applyFogExplorationReset,
	applyMapTemp,
	reduceMapConfigUpdated,
	reduceMapSceneChanged,
	reduceSceneDocSnapshot,
	reduceSceneDocsDeleted,
	reduceSceneDocsUpserted,
} from "./slices/map-slice";
import { applyKick, applyPresence } from "./slices/presence-slice";
import {
	characterStatePatch,
	reduceCharacterActivity,
	reduceExpression,
	reduceLayout,
	reduceRuleState,
	reduceScene,
	reduceStateHint,
} from "./slices/stage-slice";
import { isEventPayload, type PlaySet, type PlayState } from "./types";

type EventType =
	| "chat:message"
	| "dice:rolled"
	| "dice:sealed"
	| "check:amended"
	| "check:resolved"
	| "session:status-changed"
	| "session:settings-changed"
	| "session:phase-changed"
	| "region:scene-requested"
	| "scene:changed"
	| "scene:map-updated"
	| "scene-doc:snapshot"
	| "scene-doc:created"
	| "scene-doc:updated"
	| "scene-doc:deleted"
	| "stage:layout-changed"
	| "expression:changed"
	| "audio:bgm"
	| "handout:granted"
	| "check:requested"
	| "state:changed"
	| "rule:event"
	| "state:public-changed"
	| "npc:state-visibility-changed"
	| "rule:state-changed"
	| "state:hint"
	| "session:rewound"
	| "audio:se";

type EventReducer = (
	state: PlayState,
	payload: Record<string, unknown>,
	type: EventType,
	eventId?: number,
	occurredAt?: number,
) => Partial<PlayState>;

const reduceRollActivity: EventReducer = (
	state,
	payload,
	type,
	eventId,
	occurredAt,
) => {
	if (type === "dice:sealed" && !DiceSealedEvent.safeParse(payload).success) {
		return {};
	}
	const activityPayload = resolveActivityPayload(
		type,
		payload,
		state.characters,
	);
	const next = mapActivityEvent(
		type,
		activityPayload,
		eventId ?? Date.now(),
		occurredAt,
		state.characters,
		{ isGm: state.viewer.isGm, ruleId: state.ruleId },
	);
	const patch: Partial<PlayState> = {
		messages: appendMessage(state.messages, next),
	};
	if (type === "check:resolved") {
		const requestId =
			typeof payload.requestId === "string" ? payload.requestId : null;
		if (requestId) {
			patch.pendingChecks = state.pendingChecks.filter(
				(item) => item.id !== requestId,
			);
			patch.dismissedChecks = state.dismissedChecks.filter(
				(item) => item !== requestId,
			);
		}
	}
	return patch;
};

const eventHandlers: Record<EventType, EventReducer> = {
	"dice:rolled": reduceRollActivity,
	"dice:sealed": reduceRollActivity,
	"check:amended": reduceRollActivity,
	"check:resolved": reduceRollActivity,
	"state:public-changed": characterStatePatch,
	"npc:state-visibility-changed": characterStatePatch,
	"audio:se": (_state, payload) => reduceSeCue(payload),
	"chat:message": (state, payload) => {
		const dto = (payload.message ?? payload) as ChatMessageDto;
		if (!dto?.id) {
			return {};
		}
		return {
			messages: appendLiveMessage(
				state.messages,
				mapChatMessage(dto, state.characters),
			),
		};
	},
	"session:status-changed": (_state, payload) => {
		const status = payload.status;
		if (
			status === "waiting" ||
			status === "preparing" ||
			status === "active" ||
			status === "ended"
		) {
			return { status };
		}
		return {};
	},
	"session:settings-changed": (_state, payload) => {
		const parsed = SessionSettingsChangedEvent.safeParse(payload);
		if (!parsed.success) {
			return {};
		}
		return {
			settings: parsed.data,
		};
	},
	"session:phase-changed": (state, payload, type, eventId, occurredAt) => {
		const phase = payload.phase;
		if (
			phase === "free_discussion" ||
			phase === "performance_time" ||
			phase === "forced_cg" ||
			phase === "free_performance"
		) {
			return withActivityMessage(state, type, payload, eventId, occurredAt, {
				phase,
			});
		}
		return {};
	},
	"scene:changed": (state, payload, type, eventId, occurredAt) => ({
		...reduceScene(state, payload, type, eventId, occurredAt),
		...reduceMapSceneChanged(state, payload),
	}),
	"scene:map-updated": reduceMapConfigUpdated,
	"scene-doc:snapshot": reduceSceneDocSnapshot,
	"scene-doc:created": reduceSceneDocsUpserted,
	"scene-doc:updated": reduceSceneDocsUpserted,
	"scene-doc:deleted": reduceSceneDocsDeleted,
	"stage:layout-changed": reduceLayout,
	"expression:changed": reduceExpression,
	"audio:bgm": reduceBgm,
	"handout:granted": reduceHandoutGrant,
	"check:requested": (state, payload) => {
		const request = (payload.request ?? payload) as CheckRequestDto;
		if (!request?.id) {
			return {};
		}
		if (state.pendingChecks.some((item) => item.id === request.id)) {
			return {};
		}
		return { pendingChecks: [...state.pendingChecks, request] };
	},
	"state:changed": reduceCharacterActivity,
	"rule:event": (state, payload, type, eventId, occurredAt) => {
		const event = RuleEvent.safeParse(payload).data;
		if (event?.kind === "automation-window") {
			const prompt = AutomationWindowPrompt.safeParse(event.payload).data;
			if (prompt && prompt.expiresAt > Date.now()) {
				const id = "automation:" + prompt.id;
				const reply = (accept: boolean) => sendSessionCommand("rule:action", {
					action: AUTOMATION_RESPONSE_ACTION, characterId: prompt.characterId, input: { id: prompt.id, accept },
				});
				toast.message(prompt.label, {
					id, duration: prompt.expiresAt - Date.now(),
					action: { label: t("automation.accept"), onClick: () => reply(true) },
					cancel: { label: t("automation.skip"), onClick: () => reply(false) },
				});
			}
		} else if (event?.kind === "automation-window-closed") {
			const id = (event.payload as { id?: string } | null)?.id;
			if (id) toast.dismiss("automation:" + id);
		}
		return withActivityMessage(state, type, payload, eventId, occurredAt, {});
	},
	"rule:state-changed": reduceRuleState,
	"region:scene-requested": (_state, payload, _type, eventId) => {
		const parsed = RegionSceneRequestedEvent.safeParse(payload);
		if (parsed.success) {
			const { sceneId, name } = parsed.data;
			toast.message(`区域触发切换场景：${name}`, {
				id: `region-scene-${eventId}`,
				action: { label: "确认切换", onClick: () => sendSessionCommand("scene:switch", { sceneId }) },
			});
		}
		return {};
	},
	"state:hint": reduceStateHint,
	"session:rewound": (_state, payload, _type, eventId, occurredAt) => {
		const rewind = RewindEvent.safeParse(payload);
		if (!rewind.success) {
			return {};
		}
		toast.info(
			rewind.data.action === "rewind"
				? t("history.rewoundNotice")
				: t("history.undoNotice"),
		);
		return {
			lastRewind: {
				id: rewind.data.rewindId,
				action: rewind.data.action,
				eventId: eventId ?? 0,
				anchorEventId: rewind.data.anchorEventId,
				occurredAt: occurredAt ?? Date.now(),
			},
			lastRewindSeenId: eventId ?? 0,
		};
	},
};

export function applyEvent(
	state: PlayState,
	type: string,
	payload: unknown,
	eventId?: number,
	occurredAt?: number,
): Partial<PlayState> {
	if (!isEventPayload(payload) || !Object.hasOwn(eventHandlers, type)) {
		return {};
	}
	const eventType = type as EventType;
	return eventHandlers[eventType](
		state,
		payload,
		eventType,
		eventId,
		occurredAt,
	);
}

type DirectEventType =
	| Exclude<
			(typeof DirectControlMessageType.options)[number],
			"session:refresh"
	  >
	| "audio:se"
	| MapTempMessageType;

const directEventHandlers: Record<
	DirectEventType,
	(set: PlaySet, payload: unknown) => void
> = {
	"chat:pending": applyPendingChat,
	"chat:rejected": applyRejectedChat,
	"chat:queue": applyChatQueue,
	"handout:grants": applyHandoutOverview,
	"presence:updated": applyPresence,
	"session:kicked": applyKick,
	"fog-exploration:reset": applyFogExplorationReset,
	"audio:se": (set, payload) => {
		set(() => reduceSeCue(payload));
	},
	"map:cursor": applyMapTemp,
	"map:ping": applyMapTemp,
	"map:ruler": applyMapTemp,
	"map:drag-preview": applyMapTemp,
	"map:targets": applyMapTemp,
};

export function applyDirectEvent(
	set: PlaySet,
	type: string,
	payload: unknown,
): void {
	if (Object.hasOwn(directEventHandlers, type)) {
		directEventHandlers[type as DirectEventType](set, payload);
	}
}
