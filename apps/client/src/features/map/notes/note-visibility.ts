/**
 * 地图笔记在客户端的可见性与点击行为（纯逻辑）。
 *
 * 服务端已按情报发放范围过滤（玩家拿不到未获授的关联笔记，见 `modules/maps/application/note-audience.ts`）；
 * 这里是纵深防御与点击决策：隐藏笔记、未获授的关联笔记即使混进来也不显示，
 * 点击已获授的关联笔记打开情报，普通笔记打开其文字。
 */
import type { GrantedHandoutDto, SceneDoc } from "@cogm/shared";
import { type FogOp, fogOpsFromDocs, isRevealed } from "../fog/fog-compose";

export type NoteDoc = SceneDoc<"notes">;

export interface NoteViewer {
	isGm: boolean;
	/** 玩家已获授的情报 id（来自 `visibleHandouts`） */
	grantedHandoutIds: ReadonlySet<string>;
}

export function grantedHandoutIds(
	handouts: readonly Pick<GrantedHandoutDto, "handout">[],
): Set<string> {
	return new Set(handouts.map((item) => item.handout.id));
}

/** 手动迷雾的当前状态：启用与否，以及按顺序的揭开 / 遮蔽操作 */
export interface NoteFog {
	enabled: boolean;
	ops: readonly FogOp[];
}

export function noteFogState(
	enabled: boolean,
	reveals: readonly SceneDoc<"fogReveals">[],
): NoteFog {
	return { enabled, ops: enabled ? fogOpsFromDocs(reveals) : [] };
}

/**
 * 笔记对查看者是否可见。GM 看到全部；其他人看不到隐藏的笔记、未获授的关联笔记，
 * 以及落在未揭开迷雾里的笔记（笔记图层在迷雾之上，不挡住的话会泄露未探索区域里的标记）。
 */
export function isNoteVisible(
	note: NoteDoc,
	viewer: NoteViewer,
	fog?: NoteFog | null,
): boolean {
	if (viewer.isGm) {
		return true;
	}
	if (note.hidden) {
		return false;
	}
	if (fog?.enabled && !isRevealed(fog.ops, { x: note.x, y: note.y })) {
		return false;
	}
	return note.handoutId === null || viewer.grantedHandoutIds.has(note.handoutId);
}

export function visibleNotes(
	notes: readonly NoteDoc[],
	viewer: NoteViewer,
	fog?: NoteFog | null,
): NoteDoc[] {
	return notes.filter((note) => isNoteVisible(note, viewer, fog));
}

/** 点击笔记要做什么 */
export type NoteAction =
	| { type: "handout"; handoutId: string }
	| { type: "text" }
	| { type: "none" };

export function noteAction(note: NoteDoc, viewer: NoteViewer): NoteAction {
	if (note.handoutId !== null) {
		return viewer.isGm || viewer.grantedHandoutIds.has(note.handoutId)
			? { type: "handout", handoutId: note.handoutId }
			: { type: "none" };
	}
	return note.text.trim() !== "" || note.label.trim() !== ""
		? { type: "text" }
		: { type: "none" };
}
