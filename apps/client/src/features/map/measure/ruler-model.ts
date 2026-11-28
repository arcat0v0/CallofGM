/**
 * 标尺的路径模型（纯函数、不可变更新）。
 *
 * 路径 = 已确认的中途点（`waypoints`，第一个是起点）+ 活动端点（`end`，跟着指针走）。
 * 空 `waypoints` 表示没有在测量。协议里一条标尺最多 64 个点（含活动端点），所以中途点最多 63 个。
 */
import type { MapGrid, MapPoint } from "@cogm/shared";

export interface RulerState {
	waypoints: readonly MapPoint[];
	end: MapPoint | null;
}

/** 协议（`MapRulerMessage.waypoints`）允许的路径点数上限 */
export const MAX_RULER_POINTS = 64;

export const EMPTY_RULER: RulerState = { waypoints: [], end: null };

export function isRulerActive(state: RulerState): boolean {
	return state.waypoints.length > 0 && state.end !== null;
}

function samePoint(a: MapPoint, b: MapPoint): boolean {
	return a.x === b.x && a.y === b.y;
}

/** 在 `origin` 开始一次测量：起点即第一个中途点，端点与它重合 */
export function startRuler(origin: MapPoint): RulerState {
	return { waypoints: [origin], end: origin };
}

/** 移动活动端点；没有在测量时原样返回 */
export function moveRulerEnd(state: RulerState, end: MapPoint): RulerState {
	if (!isRulerActive(state)) {
		return state;
	}
	if (state.end && samePoint(state.end, end)) {
		return state;
	}
	return { waypoints: state.waypoints, end };
}

/**
 * 把活动端点确认成中途点。端点与最后一个中途点重合（还没拖出去）或点数已满时不做任何事。
 */
export function addRulerWaypoint(state: RulerState): RulerState {
	const { end } = state;
	const last = state.waypoints[state.waypoints.length - 1];
	if (!end || !last || samePoint(end, last)) {
		return state;
	}
	if (state.waypoints.length + 1 >= MAX_RULER_POINTS) {
		return state;
	}
	return { waypoints: [...state.waypoints, end], end };
}

/** 撤销最后一个中途点（起点不能撤销，清除整条标尺用 `EMPTY_RULER`） */
export function removeRulerWaypoint(state: RulerState): RulerState {
	if (state.waypoints.length <= 1) {
		return state;
	}
	return { waypoints: state.waypoints.slice(0, -1), end: state.end };
}

/** 要测量 / 广播的完整路径（中途点 + 活动端点，去掉重复的相邻点）；没有在测量时为空 */
export function rulerPath(state: RulerState): MapPoint[] {
	if (!isRulerActive(state) || !state.end) {
		return [];
	}
	const path: MapPoint[] = [];
	for (const point of [...state.waypoints, state.end]) {
		const last = path[path.length - 1];
		if (!last || !samePoint(last, point)) {
			path.push(point);
		}
	}
	return path;
}

/**
 * 标尺点吸附：默认吸附格心（`measurePath` 以点所在的格计距，吸附格心才能让格数是整数）；
 * 关闭吸附或无网格时原样返回。
 */
export function snapRulerPoint(
	grid: MapGrid,
	point: MapPoint,
	snap: boolean,
): MapPoint {
	if (!snap || grid.isGridless) {
		return { x: point.x, y: point.y };
	}
	return grid.snap(point, "center");
}

/** 吸附开关的有效值：设置里的默认值，按住 Shift 时取反 */
export function effectiveSnap(defaultSnap: boolean, shiftKey: boolean): boolean {
	return shiftKey ? !defaultSnap : defaultSnap;
}
