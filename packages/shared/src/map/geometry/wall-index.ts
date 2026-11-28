import type { WallData } from "../docs";
import type { MapPoint } from "../types";

export interface WallBounds {
	minX: number;
	minY: number;
	maxX: number;
	maxY: number;
}

interface Entry<W> {
	wall: W;
	bounds: WallBounds;
}

export function boundsBetween(a: MapPoint, b: MapPoint): WallBounds {
	return {
		minX: Math.min(a.x, b.x), minY: Math.min(a.y, b.y),
		maxX: Math.max(a.x, b.x), maxY: Math.max(a.y, b.y),
	};
}

function overlaps(a: WallBounds, b: WallBounds): boolean {
	return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;
}

class Node<W> {
	private readonly entries: Entry<W>[] = [];
	private readonly children: Node<W>[] = [];

	constructor(private readonly bounds: WallBounds, entries: Entry<W>[], depth: number) {
		if (entries.length <= 8 || depth === 8) {
			this.entries = entries;
			return;
		}

		const { minX, minY, maxX, maxY } = bounds;
		const x = (minX + maxX) / 2;
		const y = (minY + maxY) / 2;
		const quadrants = [
			{ minX, minY, maxX: x, maxY: y },
			{ minX: x, minY, maxX, maxY: y },
			{ minX, minY: y, maxX: x, maxY },
			{ minX: x, minY: y, maxX, maxY },
		];
		const groups: Entry<W>[][] = [[], [], [], []];
		for (const entry of entries) {
			const b = entry.bounds;
			const column = b.maxX <= x ? 0 : b.minX >= x ? 1 : -1;
			const row = b.maxY <= y ? 0 : b.minY >= y ? 1 : -1;
			if (column < 0 || row < 0) this.entries.push(entry);
			else groups[row * 2 + column]!.push(entry);
		}
		for (const [index, group] of groups.entries()) {
			if (group.length > 0) this.children.push(new Node(quadrants[index]!, group, depth + 1));
		}
	}

	query(bounds: WallBounds, result: W[]): void {
		if (!overlaps(this.bounds, bounds)) return;
		for (const entry of this.entries) {
			if (overlaps(entry.bounds, bounds)) result.push(entry.wall);
		}
		for (const child of this.children) child.query(bounds, result);
	}
}

/** 静态墙段索引。墙坐标变动后应重新构建。查询包含接触边界的包围盒。 */
export class WallQuadtree<W extends WallData = WallData> {
	readonly bounds: Readonly<WallBounds> | null;
	private readonly root: Node<W> | null;

	constructor(walls: readonly W[]) {
		const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
		const entries = walls.map((wall) => {
			const [x1, y1, x2, y2] = wall.c;
			const box = boundsBetween({ x: x1, y: y1 }, { x: x2, y: y2 });
			bounds.minX = Math.min(bounds.minX, box.minX);
			bounds.minY = Math.min(bounds.minY, box.minY);
			bounds.maxX = Math.max(bounds.maxX, box.maxX);
			bounds.maxY = Math.max(bounds.maxY, box.maxY);
			return { wall, bounds: box };
		});
		this.bounds = entries.length ? bounds : null;
		this.root = this.bounds ? new Node(this.bounds, entries, 0) : null;
	}

	query(bounds: WallBounds): W[] {
		const result: W[] = [];
		this.root?.query(bounds, result);
		return result;
	}
}
