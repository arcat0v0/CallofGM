import type { WallData } from "../docs";
import { distanceToPixels } from "../template";
import type { MapPoint } from "../types";
import { blocksFrom, type WallSource } from "./movement";
import { circleRoots, cross, EPSILON, pointAt, segmentOverlap } from "./segment";
import { boundsBetween, WallQuadtree, type WallBounds } from "./wall-index";

const TURN = Math.PI * 2;
const ARC_STEP = TURN / 96;

/** 将存储用墙文档的场景距离阈值换算成几何模块使用的像素。 */
export function wallThresholdToPixels<W extends WallData>(
	wall: W,
	grid: Parameters<typeof distanceToPixels>[0],
): Omit<W, "threshold"> & { threshold: number } {
	const { threshold, ...rest } = wall;
	return { ...rest, threshold: distanceToPixels(grid, threshold) };
}

export type WallSense = "sight" | "light" | "sound";

export interface VisibilityOptions {
	/** 地图像素。缺省为包住全部墙端点的半径，无墙时为 1000。 */
	radius?: number;
	/** 张角（度），缺省为 360。 */
	angle?: number;
	/** 朝向（度），0 向右，顺时针为正。 */
	rotation?: number;
}

interface Edge {
	a: MapPoint;
	b: MapPoint;
	dx: number;
	dy: number;
	numerator: number;
	limited: boolean;
	bounds: WallBounds;
}

interface Event {
	at: number;
	start?: Edge;
	end?: Edge;
}

function wrap(angle: number): number {
	return ((angle % TURN) + TURN) % TURN;
}

function fallbackRadius(bounds: WallBounds | null, origin: MapPoint): number {
	if (!bounds) return 1000;
	const x = Math.max(Math.abs(bounds.minX - origin.x), Math.abs(bounds.maxX - origin.x));
	const y = Math.max(Math.abs(bounds.minY - origin.y), Math.abs(bounds.maxY - origin.y));
	return Math.hypot(x, y) + 1;
}

function clipEdge(wall: WallData, sense: WallSense, origin: MapPoint, radius: number): Edge | null {
	const restriction = wall[sense];
	if (restriction === "none" || (wall.door !== "none" && wall.ds === "open") || !blocksFrom(wall, origin)) return null;

	const [x1, y1, x2, y2] = wall.c;
	const a = { x: x1 - origin.x, y: y1 - origin.y };
	const b = { x: x2 - origin.x, y: y2 - origin.y };
	const dx = b.x - a.x;
	const dy = b.y - a.y;
	const length = Math.hypot(dx, dy);
	const numerator = cross(a.x, a.y, dx, dy);
	// 穿过原点的墙以及沿射线的墙没有可扫描的角宽。
	if (length === 0 || Math.abs(numerator) <= EPSILON * length) return null;

	if (restriction === "proximity" && wall.threshold > 0) {
		const t = Math.max(0, Math.min(1, -(a.x * dx + a.y * dy) / (length * length)));
		const nearest = pointAt(a, b, t);
		if (Math.hypot(nearest.x, nearest.y) <= wall.threshold) return null;
	}

	const roots = circleRoots(a, b, radius);
	if (!roots) return null;
	const lo = Math.max(0, roots[0]);
	const hi = Math.min(1, roots[1]);
	if (lo >= hi) return null;
	const start = lo === 0 ? a : pointAt(a, b, lo);
	const end = hi === 1 ? b : pointAt(a, b, hi);
	return { a: start, b: end, dx, dy, numerator, limited: restriction === "limited", bounds: boundsBetween(start, end) };
}

function addEdgeEvents(events: Event[], edge: Edge, start: number, aperture: number): void {
	const [a, b] = edge.numerator > 0 ? [edge.a, edge.b] : [edge.b, edge.a];
	const enter = wrap(Math.atan2(a.y, a.x) - start);
	const leave = wrap(Math.atan2(b.y, b.x) - start);
	if (leave === enter) return;
	const end = leave < enter ? leave + TURN : leave;
	for (const offset of [-TURN, 0]) {
		const lo = Math.max(0, enter + offset);
		const hi = Math.min(aperture, end + offset);
		if (lo < hi) events.push({ at: lo, start: edge }, { at: hi, end: edge });
	}
}

function addCrossings(events: Event[], edges: Edge[], start: number, aperture: number): void {
	for (const [index, first] of edges.entries()) {
		for (let j = index + 1; j < edges.length; j++) {
			const second = edges[j]!;
			const a = first.bounds;
			const b = second.bounds;
			if (a.maxX < b.minX || a.minX > b.maxX || a.maxY < b.minY || a.minY > b.maxY) continue;
			const hit = segmentOverlap(first.a, first.b, second.a, second.b);
			// 共线墙的顺序不变，重叠区间已有端点事件。
			if (!hit || hit[0] !== hit[1] || hit[0] <= 0 || hit[0] >= 1) continue;
			const point = pointAt(first.a, first.b, hit[0]);
			const at = wrap(Math.atan2(point.y, point.x) - start);
			if (at > 0 && at < aperture) events.push({ at });
		}
	}
}

function rayDistance(edge: Edge, x: number, y: number): number {
	return edge.numerator / cross(x, y, edge.dx, edge.dy);
}

function blockingEdge(active: Set<Edge>, angle: number, radius: number): Edge | undefined {
	const x = Math.cos(angle);
	const y = Math.sin(angle);
	let closest = radius;
	let blocker: Edge | undefined;
	let firstLimited = Infinity;
	let firstEdge: Edge | undefined;
	let secondLimited = Infinity;
	let secondEdge: Edge | undefined;
	for (const edge of active) {
		const distance = rayDistance(edge, x, y);
		if (!(distance > 0 && distance < closest)) continue;
		if (!edge.limited) {
			closest = distance;
			blocker = edge;
		} else if (distance < firstLimited - EPSILON) {
			secondLimited = firstLimited;
			firstLimited = distance;
			// 记录上一层的墙，供第二层选中时投影到区间边界。
			secondEdge = firstEdge;
			firstEdge = edge;
		} else if (distance > firstLimited + EPSILON && distance < secondLimited) {
			secondLimited = distance;
			secondEdge = edge;
		}
	}
	return secondLimited < closest ? secondEdge : blocker;
}

/**
 * 顺时针扫描墙端点和交点。在相邻事件之间，遮挡次序不变。
 * limited 穿过第一层，在第二个不同距离的交点阻挡（重叠墙算一层）。
 * 墙的 threshold 必须是地图像素，使用 wallThresholdToPixels 将文档阈值按 size / distance 换算。
 * proximity 在原点到墙段最近距离大于阈值时阻挡，阈值 0 表示始终阻挡。
 * 开门忽略该墙，关门和锁门保留配置的感官阻挡类型。
 * 圆边折线近似；锥形从原点开始。顶点按顺时针顺序返回，首尾隐式闭合。
 */
export function visibilityPolygon(origin: MapPoint, walls: WallSource, sense: WallSense, options: VisibilityOptions = {}): MapPoint[] {
	const aperture = Math.min(360, options.angle ?? 360) * Math.PI / 180;
	if (!(aperture > 0) || (options.radius !== undefined && !(options.radius > 0 && Number.isFinite(options.radius)))) return [];
	const index = walls instanceof WallQuadtree ? walls : new WallQuadtree(walls);
	const radius = options.radius ?? fallbackRadius(index.bounds, origin);
	const start = wrap((options.rotation ?? 0) * Math.PI / 180 - aperture / 2);
	if (!Number.isFinite(start)) return [];
	const nearby = index.query({
		minX: origin.x - radius, minY: origin.y - radius,
		maxX: origin.x + radius, maxY: origin.y + radius,
	});
	const edges: Edge[] = [];
	const events: Event[] = [{ at: 0 }, { at: aperture }];
	for (const wall of nearby) {
		const edge = clipEdge(wall, sense, origin, radius);
		if (!edge) continue;
		edges.push(edge);
		addEdgeEvents(events, edge, start, aperture);
	}
	addCrossings(events, edges, start, aperture);
	events.sort((a, b) => a.at - b.at);

	const points: MapPoint[] = aperture < TURN ? [origin] : [];
	const active = new Set<Edge>();
	function append(at: number, edge?: Edge): void {
		const x = Math.cos(start + at);
		const y = Math.sin(start + at);
		const distance = edge ? Math.max(0, Math.min(radius, rayDistance(edge, x, y))) : radius;
		const point = { x: origin.x + x * distance, y: origin.y + y * distance };
		const previous = points.at(-1);
		if (!previous || Math.hypot(point.x - previous.x, point.y - previous.y) > EPSILON) points.push(point);
	}
	for (let i = 0; i < events.length;) {
		const at = events[i]!.at;
		while (i < events.length && events[i]!.at === at) {
			const event = events[i++]!;
			if (event.start) active.add(event.start);
			if (event.end) active.delete(event.end);
		}
		const next = events[i]?.at;
		if (next === undefined) break;
		const edge = blockingEdge(active, start + (at + next) / 2, radius);
		const steps = edge ? 1 : Math.ceil((next - at) / ARC_STEP);
		for (let j = 0; j <= steps; j++) append(j === steps ? next : at + (next - at) * j / steps, edge);
	}

	const first = points[0];
	const last = points.at(-1);
	if (first && last && points.length > 1 && Math.hypot(first.x - last.x, first.y - last.y) <= EPSILON) points.pop();
	return points;
}
