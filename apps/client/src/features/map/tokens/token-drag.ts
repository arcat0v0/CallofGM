/**
 * token 拖动的纯逻辑：整组位移的吸附与夹取，以及拖动预览的限频调度。
 */
import { MAP_DRAG_PREVIEW_HZ, type MapGrid, type MapPoint } from "@cogm/shared";
import type { Rect } from "../engine/view";
import type { PixelSize } from "./token-geometry";
import { clampTopLeft, snapTokenTopLeft } from "./token-snap";

export interface DragOrigin {
	id: string;
	topLeft: MapPoint;
	size: PixelSize;
}

export interface DragInput {
	origins: readonly DragOrigin[];
	/** 被抓住的那个 token：整组的吸附以它为准，其余保持相对队形 */
	primaryId: string;
	/** 指针相对按下点的位移（场景像素） */
	delta: MapPoint;
	grid: MapGrid;
	snap: boolean;
	canvas: Rect;
}

/**
 * 计算拖动中每个 token 的左上角：先把位移夹到「所有 token 都留在画布内」的范围，
 * 再按主 token 吸附，吸附带来的位移同样施加给其余 token；吸附若把某个 token 推出画布则再夹一次。
 */
export function computeDragPositions(input: DragInput): Map<string, MapPoint> {
	const { origins, delta, grid, snap, canvas } = input;
	const primary = origins.find((origin) => origin.id === input.primaryId) ?? origins[0];
	const result = new Map<string, MapPoint>();
	if (!primary) {
		return result;
	}
	const range = deltaRange(origins, canvas);
	const clampDelta = (value: MapPoint): MapPoint => ({
		x: Math.min(range.maxX, Math.max(range.minX, value.x)),
		y: Math.min(range.maxY, Math.max(range.minY, value.y)),
	});
	const raw = clampDelta(delta);
	const snapped = snapTokenTopLeft(
		grid,
		{ x: primary.topLeft.x + raw.x, y: primary.topLeft.y + raw.y },
		primary.size,
		snap,
	);
	const finalDelta = clampDelta({
		x: snapped.x - primary.topLeft.x,
		y: snapped.y - primary.topLeft.y,
	});
	for (const origin of origins) {
		result.set(
			origin.id,
			clampTopLeft(
				{
					x: origin.topLeft.x + finalDelta.x,
					y: origin.topLeft.y + finalDelta.y,
				},
				origin.size,
				canvas,
			),
		);
	}
	return result;
}

function deltaRange(origins: readonly DragOrigin[], canvas: Rect) {
	let minX = Number.NEGATIVE_INFINITY;
	let maxX = Number.POSITIVE_INFINITY;
	let minY = Number.NEGATIVE_INFINITY;
	let maxY = Number.POSITIVE_INFINITY;
	for (const origin of origins) {
		minX = Math.max(minX, canvas.x - origin.topLeft.x);
		maxX = Math.min(
			maxX,
			canvas.x + canvas.width - origin.size.width - origin.topLeft.x,
		);
		minY = Math.max(minY, canvas.y - origin.topLeft.y);
		maxY = Math.min(
			maxY,
			canvas.y + canvas.height - origin.size.height - origin.topLeft.y,
		);
	}
	// token 比画布还大（或队形跨度超过画布）时范围为空：不限制，由逐个夹取兜底
	return {
		minX: minX > maxX ? Number.NEGATIVE_INFINITY : minX,
		maxX: minX > maxX ? Number.POSITIVE_INFINITY : maxX,
		minY: minY > maxY ? Number.NEGATIVE_INFINITY : minY,
		maxY: minY > maxY ? Number.POSITIVE_INFINITY : maxY,
	};
}

// ---------- 预览限频 ----------

export interface PreviewClock {
	now(): number;
	setTimeout(fn: () => void, ms: number): unknown;
	clearTimeout(handle: unknown): void;
}

const SYSTEM_CLOCK: PreviewClock = {
	now: () => Date.now(),
	setTimeout: (fn, ms) => setTimeout(fn, ms),
	clearTimeout: (handle) => clearTimeout(handle as number),
};

export interface PreviewSink {
	/** `position` 为 null 表示拖动结束 / 取消 */
	send(tokenId: string, position: MapPoint | null, options: { gmOnly: boolean }): void;
}

export const DRAG_PREVIEW_INTERVAL_MS = 1000 / MAP_DRAG_PREVIEW_HZ;

/**
 * 拖动预览调度：服务端按「连接 + 消息类型」限频（约 15Hz），整组拖动时不能每个 token 各发各的，
 * 否则除第一个外全被丢弃。这里把总速率限制在 `MAP_DRAG_PREVIEW_HZ`，
 * 每个时隙轮流发送一个有更新的 token（单 token 时就是 15Hz，N 个时每个 15/N Hz）。
 * 结束时立即清除所有已发送过预览的 token（清除消息不受限频）。
 */
export class DragPreviewScheduler {
	private readonly latest = new Map<string, { position: MapPoint; gmOnly: boolean }>();
	private readonly dirty = new Set<string>();
	private readonly everSent = new Set<string>();
	private lastSentAt = Number.NEGATIVE_INFINITY;
	private cursor = 0;
	private timer: unknown = null;

	constructor(
		private readonly sink: PreviewSink,
		private readonly clock: PreviewClock = SYSTEM_CLOCK,
		private readonly intervalMs: number = DRAG_PREVIEW_INTERVAL_MS,
	) {}

	update(positions: ReadonlyMap<string, MapPoint>, gmOnly: (id: string) => boolean): void {
		for (const [id, position] of positions) {
			const previous = this.latest.get(id);
			if (previous && previous.position.x === position.x && previous.position.y === position.y) {
				continue;
			}
			this.latest.set(id, { position, gmOnly: gmOnly(id) });
			this.dirty.add(id);
		}
		this.pump();
	}

	private pump(): void {
		if (this.dirty.size === 0 || this.timer !== null) {
			return;
		}
		const wait = this.lastSentAt + this.intervalMs - this.clock.now();
		if (wait > 0) {
			this.timer = this.clock.setTimeout(() => {
				this.timer = null;
				this.pump();
			}, wait);
			return;
		}
		const ids = [...this.latest.keys()];
		for (let step = 0; step < ids.length; step += 1) {
			const id = ids[(this.cursor + step) % ids.length];
			if (id === undefined || !this.dirty.has(id)) {
				continue;
			}
			const entry = this.latest.get(id);
			if (!entry) {
				continue;
			}
			this.dirty.delete(id);
			this.everSent.add(id);
			this.cursor = (this.cursor + step + 1) % Math.max(1, ids.length);
			this.lastSentAt = this.clock.now();
			this.sink.send(id, entry.position, { gmOnly: entry.gmOnly });
			break;
		}
		if (this.dirty.size > 0) {
			this.pump();
		}
	}

	/** 结束拖动：取消待发并清除对端的预览 */
	finish(): void {
		if (this.timer !== null) {
			this.clock.clearTimeout(this.timer);
			this.timer = null;
		}
		for (const id of this.everSent) {
			const gmOnly = this.latest.get(id)?.gmOnly ?? false;
			this.sink.send(id, null, { gmOnly });
		}
		this.latest.clear();
		this.dirty.clear();
		this.everSent.clear();
	}
}
