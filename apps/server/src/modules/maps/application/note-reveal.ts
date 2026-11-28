import type {
	CommandHandler,
	CommandHandlerContext,
	CommandHandlerResult,
} from "@/modules/realtime";
import type { MapsRepositoryFactory } from "./ports";
import { buildNoteRevealEvents } from "./scene-docs";

/**
 * 包装情报发放命令（`handout:grant` / `handout:append`）：发放成功后，当前地图里关联该情报的笔记
 * 要对新增的受众出现。受众沿用 `handout:granted` 事件自己的可见性（公开 / 指定 PC），
 * 因此不会比情报本身多暴露任何人。其余命令原样透传。
 */
export function revealNotesOnHandoutGrant(
	inner: CommandHandler,
	repoFactory: MapsRepositoryFactory,
): CommandHandler {
	if (inner.type !== "handout:grant" && inner.type !== "handout:append") {
		return inner;
	}
	return {
		type: inner.type,
		allowWhenEnded: inner.allowWhenEnded,
		allowedStatuses: inner.allowedStatuses,
		transientReply: inner.transientReply,
		skipHistoryCheckpoint: inner.skipHistoryCheckpoint,
		async execute(
			ctx: CommandHandlerContext,
			payload: unknown,
		): Promise<CommandHandlerResult> {
			const result = await inner.execute(ctx, payload);
			const sceneId = ctx.session.currentSessionSceneId;
			const granted = (result.events ?? []).filter(
				(event) => event.type === "handout:granted",
			);
			if (!sceneId || granted.length === 0) {
				return result;
			}
			const notes = await repoFactory(ctx.tx).listDocs(
				{ kind: "session", id: sceneId },
				"notes",
			);
			const extra = granted.flatMap((event) => {
				const handoutId = (
					event.payload as { grant?: { handout?: { id?: unknown } } }
				).grant?.handout?.id;
				return typeof handoutId === "string"
					? buildNoteRevealEvents(sceneId, notes, handoutId, event.visibility)
					: [];
			});
			return extra.length === 0
				? result
				: { ...result, events: [...(result.events ?? []), ...extra] };
		},
	};
}
