import type { MapConfig } from "./config";
import type { RegionBehavior, RegionData, RegionShape, SceneDoc } from "./docs";
import { dedupeMapPoints } from "./geometry/movement";
import { regionContainsPoint, segmentRegionTransitions } from "./geometry/region";
import type { MapGrid } from "./grid/base";
import type {
	DiagonalRule,
	GridOffset,
	MapPoint,
	MeasureSegment,
	MeasurementPolicy,
	TokenMovementMode,
} from "./types";

export type DifficultTerrainBehavior = Extract<RegionBehavior, { type: "difficultTerrain" }>;

export interface MovementSegmentMeasure extends MeasureSegment {
	/** 本段按规则与困难地形折算后的移动成本 */
	cost: number;
	/** 截至本段末的累计移动成本 */
	cumulativeCost: number;
}

export interface MovementPathMeasure {
	movementMode: TokenMovementMode;
	segments: MovementSegmentMeasure[];
	/** 总几何距离 */
	distance: number;
	/** 总移动成本 */
	cost: number;
}

export interface TokenMovementSummary {
	tokenId: string;
	movementMode: TokenMovementMode;
	/** 总几何距离 */
	distance: number;
	/** 按规则与困难地形折算后的总移动成本 */
	cost: number;
	units: string;
	segments: Array<{ distance: number; cost: number }>;
}

export function resolveDiagonals(
	config: Pick<MapConfig, "measurement">,
	policy: Pick<MeasurementPolicy, "diagonals" | "selectableDiagonals">,
): DiagonalRule {
	const chosen = config.measurement.diagonals;
	return chosen !== undefined && policy.selectableDiagonals.includes(chosen)
		? chosen
		: policy.diagonals;
}

/** 解析困难地形在指定移动方式下的倍率；未配置该方式时回退到旧字段 `multiplier` */
export function resolveDifficultTerrainMultiplier(
	behavior: DifficultTerrainBehavior,
	movementMode: TokenMovementMode = "walk",
): number {
	return behavior.modeMultipliers?.[movementMode] ?? behavior.multiplier;
}

/** 计算单点（及高度、移动方式）下的最高困难地形倍率；多个叠区取最大值 */
export function difficultTerrainMultiplierAt(
	regions: readonly RegionData[],
	point: MapPoint,
	elevation = 0,
	movementMode: TokenMovementMode = "walk",
): number {
	let largest = 1;
	for (const region of regions) {
		if (!regionAt(region, point, elevation)) continue;
		for (const behavior of region.behaviors) {
			if (behavior.type !== "difficultTerrain") continue;
			const resolved = resolveDifficultTerrainMultiplier(behavior, movementMode);
			if (resolved > largest) largest = resolved;
		}
	}
	return largest;
}

export function regionAt(region: RegionData, point: MapPoint, elevation = 0, includeBoundary = true): boolean {
	const { min, max } = region.elevation;
	return (min === null || elevation >= min) && (max === null || elevation <= max) &&
		region.shapes.some((shape) => regionContainsPoint(shape, point, includeBoundary));
}

export function suppressWeatherAt(scene: { regions: readonly RegionData[] }, point: MapPoint, elevation = 0): boolean {
	return scene.regions.some((region) =>
		region.behaviors.some(({ type }) => type === "suppressWeather") && regionAt(region, point, elevation));
}

const interpolate = (from: MapPoint, to: MapPoint, t: number) => ({
	x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t,
});

export function regionBreaks(shapes: readonly RegionShape[], from: MapPoint, to: MapPoint): number[] {
	return [...new Set([0, 1, ...shapes.flatMap((shape) => segmentRegionTransitions(from, to, shape).map(({ t }) => t))])]
		.sort((a, b) => a - b);
}

export function regionMovementTransitions(
	regions: readonly SceneDoc<"regions">[], from: MapPoint, to: MapPoint, elevation: number,
) {
	return regions.flatMap((region) => {
		const breaks = regionBreaks(region.shapes, from, to);
		const before = regionAt(region, from, elevation, false);
		let inside = before;
		return breaks.flatMap((t, i) => {
			const next = breaks[i + 1];
			const entered = regionAt(region, interpolate(from, to, next === undefined ? t : (t + next) / 2), elevation, false);
			if (entered === inside) return [];
			inside = entered;
			return [{ region, type: entered ? "enter" as const : "leave" as const, t, point: interpolate(from, to, t) }];
		});
	}).sort((a, b) => a.t - b.t || a.region.sort - b.region.sort || a.region.id.localeCompare(b.region.id));
}

/** 沿多段折线依次产出区域进入/离开事件（保持段顺序与段内交点顺序） */
export function regionMovementPathTransitions(
	regions: readonly SceneDoc<"regions">[],
	path: readonly MapPoint[],
	elevation: number,
) {
	const clean = dedupeMapPoints(path);
	const transitions: Array<
		ReturnType<typeof regionMovementTransitions>[number] & { segmentIndex: number }
	> = [];
	for (let index = 1; index < clean.length; index += 1) {
		const from = clean[index - 1]!;
		const to = clean[index]!;
		for (const hit of regionMovementTransitions(regions, from, to, elevation)) {
			transitions.push({ ...hit, segmentIndex: index - 1 });
		}
	}
	return transitions;
}

export function regionMovementCost(
	policy: Pick<MeasurementPolicy, "movementCost">,
	segment: Pick<MeasureSegment, "from" | "to" | "distance">,
	regions: readonly RegionData[],
	elevation = 0,
	movementMode: TokenMovementMode = "walk",
): number {
	if (!policy.movementCost) return segment.distance;
	const terrain = regions.filter((region) => region.behaviors.some(({ type }) => type === "difficultTerrain"));
	if (terrain.length === 0) {
		return policy.movementCost({
			distance: segment.distance,
			terrainMultiplier: 1,
			movementMode,
		});
	}
	const { from, to, distance } = segment;
	const cuts = regionBreaks(terrain.flatMap(({ shapes }) => shapes), from, to);
	let cost = 0;
	for (let i = 1; i < cuts.length; i++) {
		const start = cuts[i - 1]!;
		const end = cuts[i]!;
		const point = interpolate(from, to, (start + end) / 2);
		const multiplier = difficultTerrainMultiplierAt(terrain, point, elevation, movementMode);
		cost += policy.movementCost({
			distance: distance * (end - start),
			terrainMultiplier: multiplier,
			movementMode,
		});
	}
	return cost;
}

function squareOrthogonalSteps(start: GridOffset, end: GridOffset): GridOffset[] {
	const di = end.i - start.i;
	const dj = end.j - start.j;
	const absI = Math.abs(di);
	const absJ = Math.abs(dj);
	const stepI = Math.sign(di);
	const stepJ = Math.sign(dj);
	const total = absI + absJ;
	const offsets: GridOffset[] = [];
	let curI = start.i;
	let curJ = start.j;
	let doneI = 0;
	let doneJ = 0;
	for (let step = 0; step < total; step += 1) {
		const needI = doneI < absI;
		const needJ = doneJ < absJ;
		if (needI && (!needJ || (doneI + 0.5) / absI <= (doneJ + 0.5) / absJ)) {
			curI += stepI;
			doneI += 1;
		} else {
			curJ += stepJ;
			doneJ += 1;
		}
		offsets.push({ i: curI, j: curJ });
	}
	return offsets;
}

function squareSegmentSteps(
	start: GridOffset,
	end: GridOffset,
	rule: DiagonalRule,
	diagonalsBefore: number,
	segmentCells: number,
): { steps: Array<{ offset: GridOffset; cells: number }>; diagonalsAfter: number } {
	const di = end.i - start.i;
	const dj = end.j - start.j;
	if (di === 0 && dj === 0) {
		return { steps: [], diagonalsAfter: diagonalsBefore };
	}
	if (rule === "rectilinear" || rule === "illegal") {
		return {
			steps: squareOrthogonalSteps(start, end).map((offset) => ({ offset, cells: 1 })),
			diagonalsAfter: diagonalsBefore,
		};
	}
	const count = Math.max(Math.abs(di), Math.abs(dj));
	const rawSteps: Array<{ offset: GridOffset; cells: number }> = [];
	let prev = start;
	let diagonals = diagonalsBefore;
	let rawTotal = 0;
	for (let k = 1; k <= count; k += 1) {
		const next: GridOffset = {
			i: start.i + Math.round((di * k) / count),
			j: start.j + Math.round((dj * k) / count),
		};
		const stepDi = Math.abs(next.i - prev.i);
		const stepDj = Math.abs(next.j - prev.j);
		const isDiagonal = stepDi > 0 && stepDj > 0;
		let cells: number;
		switch (rule) {
			case "equidistant":
				cells = 1;
				if (isDiagonal) diagonals += 1;
				break;
			case "alternating-1-2-1":
			case "alternating-2-1-2": {
				if (isDiagonal) {
					diagonals += 1;
					const firstCost = rule === "alternating-1-2-1" ? 1 : 2;
					cells = diagonals % 2 === 1 ? firstCost : 3 - firstCost;
				} else {
					cells = 1;
				}
				break;
			}
			case "approximate":
				cells = isDiagonal ? 1.5 : 1;
				if (isDiagonal) diagonals += 1;
				break;
			case "exact":
				cells = Math.hypot(stepDi, stepDj);
				if (isDiagonal) diagonals += 1;
				break;
		}
		rawTotal += cells;
		rawSteps.push({ offset: next, cells });
		prev = next;
	}
	if (rule === "exact" && rawTotal > 0 && Math.abs(rawTotal - segmentCells) > 1e-9) {
		const scale = segmentCells / rawTotal;
		return {
			steps: rawSteps.map((step) => ({ offset: step.offset, cells: step.cells * scale })),
			diagonalsAfter: diagonals,
		};
	}
	return { steps: rawSteps, diagonalsAfter: diagonals };
}

/**
 * 计算折线路径的几何距离与按规则/困难地形/移动方式折算后的实际移动成本。
 * - 方格与六角格按逐格进入的目标格中心采样困难地形倍率（叠区取最高倍率），并与网格对角线规则保持一致；
 * - 无网格（或六角同格内精确微移）按连续线段交点分段积分；
 * - 几何距离与移动成本始终分离返回。
 */
export function measureMovementPath(
	grid: MapGrid,
	waypoints: readonly MapPoint[],
	policy: Pick<MeasurementPolicy, "diagonals" | "movementCost">,
	regions: readonly RegionData[],
	options?: {
		diagonals?: DiagonalRule;
		elevation?: number;
		movementMode?: TokenMovementMode;
	},
): MovementPathMeasure {
	const movementMode = options?.movementMode ?? "walk";
	const elevation = options?.elevation ?? 0;
	const rule = options?.diagonals ?? policy.diagonals;
	const clean = dedupeMapPoints(waypoints);
	const measured = grid.measurePath(clean, policy, rule);
	if (measured.segments.length === 0) {
		return { movementMode, segments: [], distance: 0, cost: 0 };
	}
	const terrain = regions.filter((region) =>
		region.behaviors.some(({ type }) => type === "difficultTerrain"),
	);
	let diagonalsBefore = 0;
	let cumulativeCost = 0;
	const segments: MovementSegmentMeasure[] = [];

	for (const segment of measured.segments) {
		let segmentCost: number;
		if (!policy.movementCost) {
			segmentCost = segment.distance;
		} else if (grid.isGridless) {
			segmentCost = regionMovementCost(policy, segment, terrain, elevation, movementMode);
		} else if (grid.isHex) {
			const hexPath = grid.getDirectPath(segment.from, segment.to);
			const steps = Math.max(0, hexPath.length - 1);
			if (steps === 0) {
				segmentCost = regionMovementCost(policy, segment, terrain, elevation, movementMode);
			} else {
				const stepDistance = segment.distance / steps;
				segmentCost = 0;
				for (let index = 1; index < hexPath.length; index += 1) {
					const center = grid.getCenter(hexPath[index]!);
					const multiplier = difficultTerrainMultiplierAt(terrain, center, elevation, movementMode);
					segmentCost += policy.movementCost({
						distance: stepDistance,
						terrainMultiplier: multiplier,
						movementMode,
					});
				}
			}
		} else {
			const start = grid.getOffset(segment.from);
			const end = grid.getOffset(segment.to);
			const { steps, diagonalsAfter } = squareSegmentSteps(
				start,
				end,
				rule,
				diagonalsBefore,
				segment.cells,
			);
			diagonalsBefore = diagonalsAfter;
			segmentCost = 0;
			for (const step of steps) {
				const center = grid.getCenter(step.offset);
				const multiplier = difficultTerrainMultiplierAt(terrain, center, elevation, movementMode);
				segmentCost += policy.movementCost({
					distance: step.cells * grid.distance,
					terrainMultiplier: multiplier,
					movementMode,
				});
			}
		}
		cumulativeCost += segmentCost;
		segments.push({
			...segment,
			cost: segmentCost,
			cumulativeCost,
		});
	}

	return {
		movementMode,
		segments,
		distance: measured.total,
		cost: cumulativeCost,
	};
}
