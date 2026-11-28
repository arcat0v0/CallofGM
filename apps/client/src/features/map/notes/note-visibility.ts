/**
 * 地图笔记在客户端的可见性与点击行为（纯逻辑）。
 *
 * 服务端已按情报发放范围过滤（玩家拿不到未获授的关联笔记，见 `modules/maps/application/note-audience.ts`）；
 * 这里是纵深防御与点击决策：隐藏笔记、未获授的关联笔记即使混进来也不显示，
 * 点击已获授的关联笔记打开情报，普通笔记打开其文字。
 */
import type { GrantedHandoutDto, SceneDoc } from "@cogm/shared";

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

export function isNoteVisible(note: NoteDoc, viewer: NoteViewer): boolean {
	if (viewer.isGm) {
		return true;
	}
	if (note.hidden) {
		return false;
	}
	return note.handoutId === null || viewer.grantedHandoutIds.has(note.handoutId);
}

export function visibleNotes(
	notes: readonly NoteDoc[],
	viewer: NoteViewer,
): NoteDoc[] {
	return notes.filter((note) => isNoteVisible(note, viewer));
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
