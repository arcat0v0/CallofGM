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
