/**
 * token 的显示规则（纯函数）：名牌 / 资源条的可见性（FVTT 六档）、性情与语义色阶到颜色名、
 * 高度标签。渲染器只把这些结果画出来。
 */
import type { TokenDisplayMode, TokenDisposition } from "@cogm/shared";
import type { RuleTokenTone } from "@/rules/types";
import type { MapColorName } from "../engine/colors";

export interface TokenViewerState {
	/** 当前用户能否操作该 token（GM 对所有 token 为 true） */
	isOwner: boolean;
	hovered: boolean;
	/** 被本机选中（FVTT 的 controlled） */
	selected: boolean;
}

/**
 * 六档显示级别：
 * - `none` 从不；`always` 所有人始终；
 * - `control` 选中时；`hover` 悬停时（任何人）；
 * - `owner-hover` 仅所有者悬停时；`owner` 所有者始终可见。
 *
 * 触屏没有悬停，所以「悬停」也包含「选中」：点一下 token 即可看到悬停才显示的名牌。
 */
export function canViewDisplayMode(
	mode: TokenDisplayMode,
	viewer: TokenViewerState,
): boolean {
	const hover = viewer.hovered || viewer.selected;
	switch (mode) {
		case "none":
			return false;
		case "always":
			return true;
		case "control":
			return viewer.selected;
		case "hover":
			return hover;
		case "owner-hover":
			return viewer.isOwner && hover;
		case "owner":
			return viewer.isOwner;
	}
}

export const DISPOSITION_COLOR: Readonly<
	Record<TokenDisposition, MapColorName>
> = {
	friendly: "dispositionFriendly",
	neutral: "dispositionNeutral",
	hostile: "dispositionHostile",
	secret: "dispositionSecret",
};

export const TONE_COLOR: Readonly<Record<RuleTokenTone, MapColorName>> = {
	danger: "toneDanger",
	warning: "toneWarning",
	success: "toneSuccess",
	info: "toneInfo",
	accent: "toneAccent",
	tertiary: "toneTertiary",
};

/** 高度标签：0 不显示；带正负号与场景单位，如 `+10 ft` */
export function formatElevation(elevation: number, units: string): string | null {
	if (!Number.isFinite(elevation) || elevation === 0) {
		return null;
	}
	const value = Number.isInteger(elevation) ? String(elevation) : elevation.toFixed(1);
	return `${elevation > 0 ? "+" : ""}${value}${units ? ` ${units}` : ""}`;
}

/** 名牌文本：空名字不显示 */
export function nameplateText(name: string): string | null {
	const text = name.trim();
	return text === "" ? null : text;
}

export function barRatio(current: number, max: number): number {
	if (!Number.isFinite(current) || !Number.isFinite(max) || max <= 0) {
		return 0;
	}
	return Math.min(1, Math.max(0, current / max));
}
