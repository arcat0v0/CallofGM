/**
 * 标尺标签（纯函数）：距离的显示格式与各段 / 总距离标签。
 * 距离折算与档位文案全部来自网格的 `measurePath` 与规则的 `MeasurementPolicy`。
 */
import {
	type MapPoint,
	type MeasureResult,
	measureMovementPath,
	type TokenMovementMode,
} from "@cogm/shared";
import { t } from "@/i18n";
import type { MeasureContext } from "./measure-context";

/** 距离显示：最多一位小数，整数不带小数点；单位前留一个空格（无单位则只有数字） */
export function formatDistance(value: number, units: string): string {
	const rounded = Math.round(value * 10) / 10;
	const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
	return units ? `${text} ${units}` : text;
}

export interface RulerSegmentLabel {
	at: MapPoint;
	text: string;
	/** 本段几何距离 */
	geometricDistance?: number;
	/** 本段移动成本（距离模式与几何距离相同） */
	cost?: number;
}

export interface RulerTotalLabel {
	at: MapPoint;
	distance: number;
	/** 总几何距离（不受困难地形影响） */
	geometricDistance: number;
	/** 总几何距离文字 */
	geometricText: string;
	/** 总移动成本（距离模式与几何距离相同） */
	cost: number;
	text: string;
	/** 规则定义的距离档位（如「近 / 远」）；规则没有档位概念则为 null */
	band: string | null;
	/** 移动模式下的棋子移动方式 */
	movementMode?: TokenMovementMode;
}

export type RulerLabelMode = "distance" | "movement";

export interface RulerLabels {
	result: MeasureResult;
	/** 多于一段时每段的距离（标在线段中点）；只有一段时为空，避免与总距离重复 */
	segments: RulerSegmentLabel[];
	total: RulerTotalLabel | null;
}

/** 去掉相邻的重复点（含活动端点与最后一个中途点重合的情形） */
export function dedupePath(path: readonly MapPoint[]): MapPoint[] {
	const result: MapPoint[] = [];
	for (const point of path) {
		const last = result[result.length - 1];
		if (!last || last.x !== point.x || last.y !== point.y) {
			result.push(point);
		}
	}
	return result;
}

export function rulerLabels(
	ctx: MeasureContext,
	path: readonly MapPoint[],
	mode: RulerLabelMode = "distance",
	elevation = 0,
	movementMode: TokenMovementMode = "walk",
): RulerLabels {
	const points = dedupePath(path);
	if (mode === "movement") {
		const measured = measureMovementPath(
			ctx.grid,
			points,
			ctx.policy,
			ctx.regions ?? [],
			{
				diagonals: ctx.diagonals,
				elevation,
				movementMode,
			},
		);
		const result: MeasureResult = {
			segments: measured.segments.map((segment) => ({
				from: segment.from,
				to: segment.to,
				cells: segment.cells,
				distance: segment.cost,
				cumulativeDistance: segment.cumulativeCost,
			})),
			total: measured.cost,
		};
		if (result.segments.length === 0) {
			return { result, segments: [], total: null };
		}
		const last = points[points.length - 1] as MapPoint;
		const band = ctx.policy.rangeBand?.(measured.distance, {
			gridDistance: ctx.grid.distance,
			rangeProfile: ctx.rangeProfile,
		});
		const segments =
			measured.segments.length > 1
				? measured.segments.map((segment) => ({
						at: {
							x: (segment.from.x + segment.to.x) / 2,
							y: (segment.from.y + segment.to.y) / 2,
						},
						text: formatDistance(segment.cost, ctx.units),
						geometricDistance: segment.distance,
						cost: segment.cost,
					}))
				: [];
		return {
			result,
			segments,
			total: {
				at: last,
				distance: measured.cost,
				geometricDistance: measured.distance,
				geometricText: formatDistance(measured.distance, ctx.units),
				cost: measured.cost,
				text: formatDistance(measured.cost, ctx.units),
				band: band ? t(band) : null,
				movementMode,
			},
		};
	}

	const measured = ctx.grid.measurePath(points, ctx.policy, ctx.diagonals);
	if (measured.segments.length === 0) {
		return { result: measured, segments: [], total: null };
	}
	const last = points[points.length - 1] as MapPoint;
	const band = ctx.policy.rangeBand?.(measured.total, {
		gridDistance: ctx.grid.distance,
		rangeProfile: ctx.rangeProfile,
	});
	const segments =
		measured.segments.length > 1
			? measured.segments.map((segment) => ({
					at: {
						x: (segment.from.x + segment.to.x) / 2,
						y: (segment.from.y + segment.to.y) / 2,
					},
					text: formatDistance(segment.distance, ctx.units),
					geometricDistance: segment.distance,
					cost: segment.distance,
				}))
			: [];
	const formattedTotal = formatDistance(measured.total, ctx.units);
	return {
		result: measured,
		segments,
		total: {
			at: last,
			distance: measured.total,
			geometricDistance: measured.total,
			geometricText: formattedTotal,
			cost: measured.total,
			text: formattedTotal,
			band: band ? t(band) : null,
		},
	};
}

/** 总距离标签的完整文字（带档位时 `距离 · 档位`） */
export function totalLabelText(total: RulerTotalLabel): string {
	return total.band ? `${total.text} · ${total.band}` : total.text;
}

/** 拖动路径总成本标签（区分几何距离与地形计费，含移动方式与已知墙阻挡提示） */
export function dragTotalLabelText(
	total: RulerTotalLabel,
	blocked: boolean,
): string {
	const base = totalLabelText(total);
	const withMode =
		total.movementMode === "fly" ? `${t("map.movement.fly")} ${base}` : base;
	const withGeometric =
		Math.abs(total.cost - total.geometricDistance) > 1e-6
			? `${withMode} · ${t("map.movement.geometric", { distance: total.geometricText })}`
			: withMode;
	return blocked ? `${withGeometric} · ${t("map.movePath.blocked")}` : withGeometric;
}

/** 拖动路径分段标签（被已知墙阻挡的段附加阻挡标记） */
export function dragSegmentLabelText(text: string, blocked: boolean): string {
	return blocked ? `${text} · ${t("map.movePath.blockedSegment")}` : text;
}
