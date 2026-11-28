/**
 * 笔记图标的几何（纯函数）。笔记图标在屏幕上大小恒定（不随地图缩放），
 * 所以命中半径按当前缩放换算成场景像素。
 */
import type { MapPoint } from "@cogm/shared";
import type { NoteDoc } from "./note-visibility";

/** 图标圆底的屏幕半径（像素） */
export const NOTE_RADIUS_PX = 16;

/** 点中的最上层笔记（文档顺序靠后者在上）；`radius` 为场景像素 */
export function pickTopNote(
	notes: readonly NoteDoc[],
	point: MapPoint,
	radius: number,
	/** 拖动中的覆盖位置 */
	positionOf: (note: NoteDoc) => MapPoint = (note) => note,
): NoteDoc | undefined {
	for (let index = notes.length - 1; index >= 0; index -= 1) {
		const note = notes[index] as NoteDoc;
		const position = positionOf(note);
		if (Math.hypot(point.x - position.x, point.y - position.y) <= radius) {
			return note;
		}
	}
	return undefined;
}
