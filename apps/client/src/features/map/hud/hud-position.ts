/**
 * 浮动面板定位（纯函数）：优先放在 token 右侧，放不下就放左侧，再不行贴边；
 * 纵向与 token 顶部对齐并夹进容器。所有坐标为画布内的屏幕 CSS 像素。
 */
export interface ScreenRect {
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface Size {
	width: number;
	height: number;
}

/** 操作条优先居中放在棋子上方，避开下方名牌。纵向空间不足时再换到左右。 */
export function placeTokenActions(
	anchor: ScreenRect,
	bar: Size,
	container: Size,
	others: readonly ScreenRect[] = [],
): { left: number; top: number; side: "top" | "bottom" | "left" | "right" } {
	const margin = 8;
	const gap = 14;
	const maxTop = Math.max(margin, container.height - bar.height - margin);
	const above = Math.min(maxTop, anchor.y - gap - bar.height);
	const below = Math.max(margin, anchor.y + anchor.height + gap);
	const center = anchor.x + (anchor.width - bar.width) / 2;
	const left = Math.max(margin, Math.min(center, container.width - bar.width - margin));
	const clear = (top: number) => !others.some((rect) =>
		rect.x < left + bar.width && rect.x + rect.width > left &&
		rect.y < top + bar.height && rect.y + rect.height > top,
	);
	if (above >= margin && clear(above)) return { left, top: above, side: "top" };
	if (below <= maxTop && clear(below)) return { left, top: below, side: "bottom" };
	if (!others.length) return placeFloatingPanel(anchor, bar, container);

	// 主棋子上下都被挡住时，改用整组选区的外沿，避免盖住其他棋子。
	let { x, y } = anchor;
	let right = x + anchor.width;
	let bottom = y + anchor.height;
	for (const rect of others) {
		x = Math.min(x, rect.x);
		y = Math.min(y, rect.y);
		right = Math.max(right, rect.x + rect.width);
		bottom = Math.max(bottom, rect.y + rect.height);
	}
	return placeTokenActions({ x, y, width: right - x, height: bottom - y }, bar, container);
}

export function placeFloatingPanel(
	anchor: ScreenRect,
	panel: Size,
	container: Size,
	options: { gap?: number; margin?: number } = {},
): { left: number; top: number; side: "right" | "left" } {
	const gap = options.gap ?? 14;
	const margin = options.margin ?? 8;
	const rightSpace = container.width - (anchor.x + anchor.width) - gap - margin;
	const leftSpace = anchor.x - gap - margin;
	const preferRight = rightSpace >= panel.width || rightSpace >= leftSpace;
	const rawLeft = preferRight
		? anchor.x + anchor.width + gap
		: anchor.x - gap - panel.width;
	const maxLeft = Math.max(margin, container.width - panel.width - margin);
	const maxTop = Math.max(margin, container.height - panel.height - margin);
	return {
		left: Math.min(maxLeft, Math.max(margin, rawLeft)),
		top: Math.min(maxTop, Math.max(margin, anchor.y)),
		side: preferRight ? "right" : "left",
	};
}

/** 环形菜单：把 `count` 个按钮均匀排在以 `center` 为圆心、`radius` 为半径的圆上，从正上方开始顺时针 */
export function ringPositions(
	count: number,
	radius: number,
): Array<{ x: number; y: number }> {
	return Array.from({ length: count }, (_, index) => {
		const angle = -Math.PI / 2 + (index / Math.max(1, count)) * Math.PI * 2;
		return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
	});
}

/** 把环形菜单的圆心夹进容器，保证整圈按钮都在屏幕内 */
export function clampRingCenter(
	point: { x: number; y: number },
	radius: number,
	buttonSize: number,
	container: Size,
): { x: number; y: number } {
	const reach = radius + buttonSize / 2 + 4;
	return {
		x: Math.min(Math.max(reach, container.width - reach), Math.max(reach, point.x)),
		y: Math.min(Math.max(reach, container.height - reach), Math.max(reach, point.y)),
	};
}
