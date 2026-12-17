import { dedupeMapPoints, type MapPoint, type TokenMovementMode } from "@cogm/shared";

export type TokenDragRulerPath = readonly [MapPoint, MapPoint, ...MapPoint[]];

export interface TokenDragBlockedSegment {
	/** 对应去重后 path 的第 index 段（path[index] -> path[index + 1]） */
	index: number;
	/** 主棋子该段撞墙交点；多选随行棋子撞墙时为 null */
	hitPoint: MapPoint | null;
}

export interface TokenDragRuler {
	path: TokenDragRulerPath;
	size: { width: number; height: number };
	/** 存在已知墙体阻挡的段；无阻挡时省略 */
	blockedSegments?: readonly TokenDragBlockedSegment[];
	/** 主棋子当前高度（非 0 时供区域困难地形按高度匹配） */
	elevation?: number;
	/** 主棋子当前移动方式（步行 / 飞行，用于困难地形按方式计费） */
	movementMode?: TokenMovementMode;
}

interface Hub {
	ruler: TokenDragRuler | null;
	listeners: Set<(ruler: TokenDragRuler | null) => void>;
}

const hubs = new WeakMap<object, Hub>();

function hubFor(engine: object): Hub {
	let hub = hubs.get(engine);
	if (!hub) {
		hub = { ruler: null, listeners: new Set() };
		hubs.set(engine, hub);
	}
	return hub;
}

function samePoint(a: MapPoint | null, b: MapPoint | null): boolean {
	if (a === b) return true;
	if (!a || !b) return false;
	return a.x === b.x && a.y === b.y;
}

function sameBlocked(
	a: readonly TokenDragBlockedSegment[] | undefined,
	b: readonly TokenDragBlockedSegment[] | undefined,
): boolean {
	const left = a ?? [];
	const right = b ?? [];
	if (left.length !== right.length) return false;
	for (let index = 0; index < left.length; index += 1) {
		const l = left[index]!;
		const r = right[index]!;
		if (l.index !== r.index || !samePoint(l.hitPoint, r.hitPoint)) {
			return false;
		}
	}
	return true;
}

function sameRuler(
	a: TokenDragRuler | null,
	b: TokenDragRuler | null,
): boolean {
	if (a === b) return true;
	if (!a || !b) return false;
	if (
		a.path.length !== b.path.length ||
		a.size.width !== b.size.width ||
		a.size.height !== b.size.height ||
		(a.elevation ?? 0) !== (b.elevation ?? 0) ||
		(a.movementMode ?? "walk") !== (b.movementMode ?? "walk") ||
		!sameBlocked(a.blockedSegments, b.blockedSegments)
	) {
		return false;
	}
	for (let index = 0; index < a.path.length; index += 1) {
		if (!samePoint(a.path[index] ?? null, b.path[index] ?? null)) {
			return false;
		}
	}
	return true;
}

function normalizeRuler(ruler: TokenDragRuler | null): TokenDragRuler | null {
	if (!ruler) return null;
	const clean = dedupeMapPoints(ruler.path);
	if (clean.length < 2) return null;
	const segmentCount = clean.length - 1;
	const blocked = ruler.blockedSegments?.filter(
		(segment) => segment.index >= 0 && segment.index < segmentCount,
	);
	return {
		path: clean as unknown as TokenDragRulerPath,
		size: ruler.size,
		...(blocked && blocked.length > 0 ? { blockedSegments: blocked } : {}),
		...(ruler.elevation ? { elevation: ruler.elevation } : {}),
		...(ruler.movementMode && ruler.movementMode !== "walk"
			? { movementMode: ruler.movementMode }
			: {}),
	};
}

export function getTokenDragRuler(engine: object): TokenDragRuler | null {
	return hubs.get(engine)?.ruler ?? null;
}

export function publishTokenDragRuler(
	engine: object,
	ruler: TokenDragRuler | null,
): void {
	const normalized = normalizeRuler(ruler);
	const hub = hubFor(engine);
	if (sameRuler(hub.ruler, normalized)) return;
	hub.ruler = normalized;
	for (const listener of [...hub.listeners]) {
		listener(normalized);
	}
}

export function subscribeTokenDragRuler(
	engine: object,
	listener: (ruler: TokenDragRuler | null) => void,
): () => void {
	const hub = hubFor(engine);
	hub.listeners.add(listener);
	return () => hub.listeners.delete(listener);
}
