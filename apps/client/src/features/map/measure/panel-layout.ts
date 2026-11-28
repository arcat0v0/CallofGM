/**
 * 测量面板的版面判定（纯函数）。面板浮在地图画布上：手机上画布只有屏幕上半部分，
 * 完整面板会盖住整张地图，所以画布窄或矮时改用紧凑版面（标尺压成两行、模板默认折叠）。
 * 以画布尺寸而不是指针类型判定，窄窗口的桌面端同样受益。
 */
export const COMPACT_CANVAS_WIDTH_PX = 480;
export const COMPACT_CANVAS_HEIGHT_PX = 560;

export function isCompactCanvas(size: {
	width: number;
	height: number;
}): boolean {
	return (
		size.width < COMPACT_CANVAS_WIDTH_PX ||
		size.height < COMPACT_CANVAS_HEIGHT_PX
	);
}
