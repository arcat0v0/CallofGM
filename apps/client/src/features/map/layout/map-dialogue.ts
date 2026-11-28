/**
 * 地图上的浮动对话框（演绎发言）显示规则（纯函数）。
 *
 * 舞台模式的对话框一直显示最新一句；地图模式里它浮在地图底部，长期挂着会挡住地图，
 * 所以每句话按字数显示一段时间后自动淡出，点一下可立即收起，下一句话到来时重新出现。
 */

/** 最短 / 最长显示时长，以及每个字符额外增加的时长（毫秒） */
export const DIALOGUE_MIN_MS = 8_000;
export const DIALOGUE_MAX_MS = 30_000;
const DIALOGUE_PER_CHAR_MS = 90;

export function dialogueDisplayMs(text: string): number {
	const base = DIALOGUE_MIN_MS + [...text].length * DIALOGUE_PER_CHAR_MS;
	return Math.min(DIALOGUE_MAX_MS, base);
}

/** 立绘是否显示：地图模式默认隐藏，由团设置 `showMapPortraits` 打开 */
export function shouldShowMapPortraits(settings: {
	showMapPortraits: boolean;
}): boolean {
	return settings.showMapPortraits;
}
