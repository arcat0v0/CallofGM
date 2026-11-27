/**
 * 放置 token 的纯逻辑：把「来源」（团内人物 / NPC 资料库条目）算成 `scene-doc:create` 的输入。
 *
 * 服务端约定（见 `apps/server/.../scene-doc-service.ts`）：
 * - 带 `characterId`（团内人物）：关联 token，`linked = true`，仅 GM 可创建；
 * - 带 `spawn: { characterId }`（GM 资料库里的 NPC）：服务端为每只 token 生成一个独立实例，
 *   以人物的 `prototypeToken` 为默认值，客户端字段覆盖原型；`name` 由服务端取自来源。
 */
import { type MapGrid, type MapPoint, PrototypeToken } from "@cogm/shared";
import type { SceneDocCreateInput } from "../store/scene-doc-store";
import { clampTopLeft, snapTokenTopLeft } from "./token-snap";
import type { Rect } from "../engine/view";

export type PlacementSource =
	| {
			kind: "linked";
			characterId: string;
			name: string;
			/** 默认立绘素材 id，作为 token 头像 */
			img: string | null;
			role: "pc" | "npc";
			/** PC 所属玩家账号（匿名席位为 null） */
			ownerUserId: string | null;
	  }
	| {
			kind: "spawn";
			/** 资料库里的 NPC 人物 id */
			characterId: string;
			name: string;
			prototype: PrototypeToken | null;
	  };

export function parsePrototypeToken(
	json: string | null | undefined,
): PrototypeToken | null {
	if (!json) {
		return null;
	}
	try {
		const parsed = PrototypeToken.safeParse(JSON.parse(json));
		return parsed.success ? parsed.data : null;
	} catch {
		return null;
	}
}

/** 来源对应的 token 尺寸（格数） */
export function placementCells(source: PlacementSource): {
	width: number;
	height: number;
} {
	return source.kind === "spawn" && source.prototype
		? { width: source.prototype.width, height: source.prototype.height }
		: { width: 1, height: 1 };
}

/** 已被占用的格心附近不再放新 token */
function isFree(grid: MapGrid, occupied: readonly MapPoint[], point: MapPoint): boolean {
	return !occupied.some(
		(other) => Math.hypot(other.x - point.x, other.y - point.y) < grid.size * 0.45,
	);
}

/**
 * 从期望位置出发找最近的空格心（广度优先，六角 / 方格按各自邻接；无网格按螺旋环）。
 * 找不到（场景被占满）时返回期望位置。
 */
export function findFreeCenter(
	grid: MapGrid,
	wanted: MapPoint,
	occupied: readonly MapPoint[],
	limit = 600,
): MapPoint {
	if (grid.isGridless) {
		for (let ring = 0; ring < 20; ring += 1) {
			for (let dx = -ring; dx <= ring; dx += 1) {
				for (let dy = -ring; dy <= ring; dy += 1) {
					if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) {
						continue;
					}
					const point = { x: wanted.x + dx * grid.size, y: wanted.y + dy * grid.size };
					if (isFree(grid, occupied, point)) {
						return point;
					}
				}
			}
		}
		return wanted;
	}
	const start = grid.getOffset(wanted);
	const seen = new Set<string>([`${start.i},${start.j}`]);
	const queue = [start];
	for (let head = 0; head < queue.length && queue.length <= limit; head += 1) {
		const cell = queue[head];
		if (!cell) {
			break;
		}
		const center = grid.getCenter(cell);
		if (isFree(grid, occupied, center)) {
			return center;
		}
		for (const next of grid.getNeighbors(cell)) {
			const key = `${next.i},${next.j}`;
			if (!seen.has(key)) {
				seen.add(key);
				queue.push(next);
			}
		}
	}
	return grid.getCenter(start);
}

export interface PlacementContext {
	grid: MapGrid;
	/** 期望放置的中心（视野中央或拖放落点） */
	center: MapPoint;
	canvas: Rect;
	/** 已有 token 的中心；有值时错开占用的格子 */
	occupied: readonly MapPoint[];
	/** 本团规则建议的默认资源条 */
	defaultBarKeys: readonly string[];
	/** 是否把位置吸附到网格（拖放可由 Shift 关闭） */
	snap?: boolean;
}

export function planPlacement(
	source: PlacementSource,
	context: PlacementContext,
): SceneDocCreateInput<"tokens"> {
	const { grid, canvas } = context;
	const cells = placementCells(source);
	const size = { width: cells.width * grid.size, height: cells.height * grid.size };
	const target =
		context.snap === false
			? context.center
			: findFreeCenter(grid, context.center, context.occupied);
	const topLeft = clampTopLeft(
		snapTokenTopLeft(
			grid,
			{ x: target.x - size.width / 2, y: target.y - size.height / 2 },
			size,
			context.snap !== false,
		),
		size,
		canvas,
	);
	const base = { x: topLeft.x, y: topLeft.y };
	if (source.kind === "linked") {
		const pc = source.role === "pc";
		return {
			...base,
			characterId: source.characterId,
			name: source.name,
			img: source.img,
			disposition: pc ? "friendly" : "neutral",
			displayName: pc ? "always" : "owner-hover",
			displayBars: pc ? "owner" : "owner-hover",
			bars: [...context.defaultBarKeys],
			ownerUserIds: source.ownerUserId ? [source.ownerUserId] : [],
		};
	}
	const prototype = source.prototype;
	return {
		...base,
		spawn: { characterId: source.characterId },
		// 没有原型：怪物默认敌对；没有选条则给规则建议的条
		...(prototype === null ? { disposition: "hostile" as const } : {}),
		...(prototype === null || prototype.bars.length === 0
			? { bars: [...context.defaultBarKeys] }
			: {}),
	};
}
