import type { NoteData } from "@cogm/shared";
import {
	BookOpen,
	CircleHelp,
	DoorOpen,
	Flag,
	KeyRound,
	type LucideIcon,
	MapPin,
	Skull,
	Star,
} from "lucide-react";

export type NoteIcon = NoteData["icon"];

/** 笔记内置图标（与 `NOTE_ICONS` 枚举一一对应）：地图上由 Pixi 光栅化，面板里直接当 React 组件用 */
export const NOTE_ICON_COMPONENTS: Record<NoteIcon, LucideIcon> = {
	pin: MapPin,
	book: BookOpen,
	skull: Skull,
	key: KeyRound,
	star: Star,
	flag: Flag,
	question: CircleHelp,
	door: DoorOpen,
};
