/**
 * 网格两点对齐的工具状态与命中逻辑（不依赖 Pixi / React，可单测）。
 *
 * 两个手柄 A、B：点按空白处依次放置，拖动手柄微调；两点都放好后再点按空白处，
 * 把离点按位置最近的手柄挪过去。工具只产出两点坐标，计算见 `grid-align.ts`。
 */
import type { MapPoint } from "@cogm/shared";
import { Observable } from "../scene-tools/settings";

export type AlignHandle = 0 | 1;
export type AlignPoints = readonly [MapPoint | null, MapPoint | null];

/** 手柄命中半径（屏幕像素）：触屏手指比鼠标粗，取大一些 */
export const HANDLE_HIT_PX = 18;

export class AlignState extends Observable {
	points: AlignPoints = [null, null];
	/** 对齐模式是否开启（面板按钮高亮，叠层只在开启时显示手柄） */
	active = false;

	setActive(active: boolean): void {
		if (this.active !== active) {
			this.active = active;
			this.changed();
		}
	}

	setPoint(handle: AlignHandle, point: MapPoint | null): void {
		const next: [MapPoint | null, MapPoint | null] = [...this.points];
		next[handle] = point;
		this.points = next;
		this.changed();
	}

	reset(): void {
		if (this.points[0] === null && this.points[1] === null) {
			return;
		}
		this.points = [null, null];
		this.changed();
	}

	/** 两点都已放置时返回它们 */
	pair(): { a: MapPoint; b: MapPoint } | null {
		const [a, b] = this.points;
		return a && b ? { a, b } : null;
	}
}

/** 距离 `world` 在半径内最近的手柄；没有返回 null */
export function nearestHandle(
	points: AlignPoints,
	world: MapPoint,
	radius: number,
): AlignHandle | null {
	let best: AlignHandle | null = null;
	let bestDistance = radius;
	for (const index of [0, 1] as const) {
		const point = points[index];
		if (!point) {
			continue;
		}
		const distance = Math.hypot(point.x - world.x, point.y - world.y);
		if (distance <= bestDistance) {
			best = index;
			bestDistance = distance;
		}
	}
	return best;
}

/**
 * 点按空白处时要放置 / 挪动哪个手柄：先填满 A、B，之后挪最近的一个。
 */
export function handleForTap(points: AlignPoints, world: MapPoint): AlignHandle {
	if (points[0] === null) {
		return 0;
	}
	if (points[1] === null) {
		return 1;
	}
	return nearestHandle(points, world, Number.POSITIVE_INFINITY) ?? 0;
}
