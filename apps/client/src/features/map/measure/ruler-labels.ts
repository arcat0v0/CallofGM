/**
 * 标尺标签（纯函数）：距离的显示格式与各段 / 总距离标签。
 * 距离折算与档位文案全部来自网格的 `measurePath` 与规则的 `MeasurementPolicy`。
 */
import { regionMovementCost, type MapPoint, type MeasureResult } from "@cogm/shared";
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
}

export interface RulerTotalLabel {
	at: MapPoint;
	distance: number;
	text: string;
	/** 规则定义的距离档位（如「近 / 远」）；规则没有档位概念则为 null */
	band: string | null;
}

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
): RulerLabels {
	const points = dedupePath(path);
	const measured = ctx.grid.measurePath(points, ctx.policy, ctx.diagonals);
	let total = 0;
	const result = ctx.regions?.length && ctx.policy.movementCost ? {
		segments: measured.segments.map((segment) => {
			const distance = regionMovementCost(ctx.policy, segment, ctx.regions!);
			return { ...segment, distance, cumulativeDistance: total += distance };
		}),
		get total() { return total; },
	} : measured;
	if (result.segments.length === 0) {
		return { result, segments: [], total: null };
	}
	const last = points[points.length - 1] as MapPoint;
	const band = ctx.policy.rangeBand?.(measured.total, {
		gridDistance: ctx.grid.distance,
		rangeProfile: ctx.rangeProfile,
	});
	const segments =
		result.segments.length > 1
			? result.segments.map((segment) => ({
					at: {
						x: (segment.from.x + segment.to.x) / 2,
						y: (segment.from.y + segment.to.y) / 2,
					},
					text: formatDistance(segment.distance, ctx.units),
				}))
			: [];
	return {
		result,
		segments,
		total: {
			at: last,
			distance: result.total,
			text: formatDistance(result.total, ctx.units),
			band: band ? t(band) : null,
		},
	};
}

/** 总距离标签的完整文字（带档位时 `距离 · 档位`） */
export function totalLabelText(total: RulerTotalLabel): string {
	return total.band ? `${total.text} · ${total.band}` : total.text;
}
