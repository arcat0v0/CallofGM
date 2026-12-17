import type {
	MapConfig,
	MapGrid,
	MapPoint,
	MeasurementPolicy,
	TokenMovementMode,
} from "@cogm/shared";
import { Container, Graphics } from "pixi.js";
import type {
	MapLayerRenderer,
	MapRenderContext,
	MapViewInfo,
} from "../engine/layers";
import type { SceneTempState } from "../store/map-state";
import {
	getTokenDragRuler,
	subscribeTokenDragRuler,
	type TokenDragBlockedSegment,
	type TokenDragRuler,
} from "./drag-ruler";
import {
	LabelPool,
	type LabelStyle,
	placeDragSegmentLabel,
	placeTokenLabel,
	type ScreenRect,
	screenRectCentered,
	tokenExclusionRect,
} from "./label-pool";
import { createMeasureContext, type MeasureContext } from "./measure-context";
import type { RulerController, RulerSnapshot } from "./ruler-controller";
import {
	dragSegmentLabelText,
	dragTotalLabelText,
	rulerLabels,
	totalLabelText,
} from "./ruler-labels";

export interface RulerRendererDeps {
	controller: RulerController;
	/** 当前规则的测量策略（通用代码不认识具体规则） */
	getPolicy: () => MeasurementPolicy | null;
}

/** 路径经过的格最多高亮多少个（超长标尺只画线，避免卡顿） */
const MAX_PATH_CELLS = 600;

export interface DrawRuler {
	key: string;
	path: readonly MapPoint[];
	color: number;
	owner: string | null;
	kind: "ruler" | "drag";
	tokenSize: { width: number; height: number } | null;
	blockedSegments?: readonly TokenDragBlockedSegment[];
	elevation?: number;
	movementMode?: TokenMovementMode;
}

export interface DrawRulerSources {
	remote: SceneTempState["rulers"] | undefined;
	local: RulerSnapshot;
	drag: TokenDragRuler | null;
	selectionColor: number;
	resolveColor: (value: string) => number;
}

export interface DragSegmentVisual {
	/** 撞墙前的可行段（实线）；若整段受阻或位于已撞墙段之后则为 null */
	feasible: readonly [MapPoint, MapPoint] | null;
	/** 撞墙后的受阻段（虚线 + 危险色）；无阻挡时为 null */
	blocked: readonly [MapPoint, MapPoint] | null;
	/** 主棋子该段撞墙交点 */
	hitPoint: MapPoint | null;
	/** 交点在线段上的归一化位置 [0, 1]（用于切分格高亮） */
	splitRatio: number | null;
}

/**
 * 将拖动路径单段切分为「撞墙前可行部分」与「撞墙后受阻部分」：
 * - 无阻挡且前序未撞墙：整段可行；
 * - 主棋子撞墙且有交点：交点前为可行实线，交点后为受阻虚线；
 * - 随行棋子撞墙（无单点交点）或位于前序撞墙段之后：整段标记为受阻。
 */
export function splitDragSegment(
	from: MapPoint,
	to: MapPoint,
	blocked: TokenDragBlockedSegment | undefined,
	afterBlocked = false,
): DragSegmentVisual {
	if (afterBlocked) {
		return {
			feasible: null,
			blocked: [from, to],
			hitPoint: blocked?.hitPoint ?? null,
			splitRatio: 0,
		};
	}
	if (!blocked) {
		return { feasible: [from, to], blocked: null, hitPoint: null, splitRatio: null };
	}
	const hit = blocked.hitPoint;
	if (!hit) {
		return { feasible: null, blocked: [from, to], hitPoint: null, splitRatio: 0 };
	}
	const dx = to.x - from.x;
	const dy = to.y - from.y;
	const lenSq = dx * dx + dy * dy;
	if (lenSq <= 1e-9) {
		return { feasible: null, blocked: [from, to], hitPoint: hit, splitRatio: 0 };
	}
	const raw = ((hit.x - from.x) * dx + (hit.y - from.y) * dy) / lenSq;
	const ratio = Math.max(0, Math.min(1, raw));
	const splitPoint = { x: from.x + dx * ratio, y: from.y + dy * ratio };
	return {
		feasible: ratio > 1e-4 ? [from, splitPoint] : null,
		blocked: ratio < 1 - 1e-4 ? [splitPoint, to] : null,
		hitPoint: hit,
		splitRatio: ratio,
	};
}

/** 判断某格中心在分段上属于可行部分还是受阻部分（供格高亮在墙体处清晰分界） */
export function isDragCellBlocked(
	from: MapPoint,
	to: MapPoint,
	cellCenter: MapPoint,
	split: DragSegmentVisual,
): boolean {
	if (split.blocked === null) {
		return false;
	}
	if (split.feasible === null || split.splitRatio === null) {
		return true;
	}
	const dx = to.x - from.x;
	const dy = to.y - from.y;
	const lenSq = dx * dx + dy * dy;
	if (lenSq <= 1e-9) {
		return true;
	}
	const u = ((cellCenter.x - from.x) * dx + (cellCenter.y - from.y) * dy) / lenSq;
	return u > split.splitRatio + 1e-4;
}

export function collectDrawRulers(sources: DrawRulerSources): DrawRuler[] {
	const rulers: DrawRuler[] = [];
	for (const [key, ruler] of Object.entries(sources.remote ?? {})) {
		if (ruler.waypoints.length >= 2) {
			rulers.push({
				key,
				path: ruler.waypoints,
				color: sources.resolveColor(ruler.color),
				owner: ruler.name,
				kind: "ruler",
				tokenSize: null,
			});
		}
	}
	if (sources.local.path.length >= 1) {
		rulers.push({
			key: "local",
			path: sources.local.path,
			color: sources.selectionColor,
			owner: null,
			kind: "ruler",
			tokenSize: null,
		});
	}
	if (sources.drag) {
		rulers.push({
			key: "token-drag",
			path: sources.drag.path,
			color: sources.selectionColor,
			owner: null,
			kind: "drag",
			tokenSize: sources.drag.size,
			...(sources.drag.blockedSegments?.length
				? { blockedSegments: sources.drag.blockedSegments }
				: {}),
			...(sources.drag.elevation ? { elevation: sources.drag.elevation } : {}),
			...(sources.drag.movementMode ? { movementMode: sources.drag.movementMode } : {}),
		});
	}
	return rulers;
}

/**
 * 标尺渲染器（`controls` 图层）：画本机的标尺与其他人经临时通道发来的标尺。
 * 线宽、圆点与标签按屏幕像素恒定（随缩放反向换算）；他人的标尺用其席位颜色。
 * 距离一律由本机按当前场景网格与规则策略重新折算，不信任也不传输距离数值。
 */
export class RulerRenderer implements MapLayerRenderer {
	private ctx!: MapRenderContext;
	private root!: Container;
	private cells!: Graphics;
	private lines!: Graphics;
	private labels!: LabelPool;
	private measure!: MeasureContext;
	private viewScale = 1;
	private visible: MapViewInfo["visible"] = { x: 0, y: 0, width: 0, height: 0 };
	private dirty = false;
	private destroyed = false;

	constructor(private readonly deps: RulerRendererDeps) {}

	mount(ctx: MapRenderContext): void {
		this.ctx = ctx;
		const { engine, store, bag } = ctx;
		this.root = new Container({ label: "rulers" });
		this.root.eventMode = "none";
		this.cells = new Graphics();
		this.lines = new Graphics();
		this.root.addChild(this.cells, this.lines);
		ctx.layer.addChild(this.root);
		this.labels = new LabelPool(
			this.root,
			getComputedStyle(engine.canvas).fontFamily || "sans-serif",
			Math.min(4, engine.resolution * 2),
		);
		this.measure = createMeasureContext(
			engine.config,
			this.deps.getPolicy(),
			store.getDocs("regions"),
		);
		this.viewScale = engine.getView().scale;
		this.visible = engine.viewInfo().visible;

		bag.add(
			store.subscribe((change) => {
				if (
					change.type === "reset" ||
					(change.type === "docs" && change.collection === "regions")
				)
					this.onConfigChanged(engine.config);
			}),
		);
		bag.add(this.deps.controller.subscribe(() => this.invalidate()));
		bag.add(engine.colors.onChange(() => this.invalidate()));
		if (store.temp) {
			bag.add(store.temp.subscribe(() => this.invalidate()));
		}
		bag.add(subscribeTokenDragRuler(engine, () => this.invalidate()));
		this.invalidate();
	}

	onConfigChanged(config: MapConfig): void {
		this.measure = createMeasureContext(
			config,
			this.deps.getPolicy(),
			this.ctx.store.getDocs("regions"),
		);
		this.invalidate();
	}

	onViewChanged(view: MapViewInfo): void {
		const previous = this.visible;
		this.visible = view.visible;
		if (view.view.scale !== this.viewScale) {
			this.viewScale = view.view.scale;
			this.invalidate();
		} else if (
			(previous.x !== view.visible.x ||
				previous.y !== view.visible.y ||
				previous.width !== view.visible.width ||
				previous.height !== view.visible.height) &&
			getTokenDragRuler(this.ctx.engine)
		) {
			this.invalidate();
		}
	}

	/** 合并同一帧内的多次变化 */
	private invalidate(): void {
		if (this.dirty || this.destroyed) {
			return;
		}
		this.dirty = true;
		this.ctx.engine.nextFrame(() => {
			this.dirty = false;
			if (!this.destroyed) {
				this.paint();
			}
		});
	}

	private rulers(): DrawRuler[] {
		const { engine, store } = this.ctx;
		const temp: SceneTempState | undefined = store.temp?.getState();
		return collectDrawRulers({
			remote: temp?.rulers,
			local: this.deps.controller.getSnapshot(),
			drag: getTokenDragRuler(engine),
			selectionColor: engine.colors.get("selection").color,
			resolveColor: (value) => engine.colors.resolveValue(value).color,
		});
	}

	private paint(): void {
		const { engine } = this.ctx;
		const { colors } = engine;
		const scale = this.viewScale;
		const inverse = 1 / Math.max(scale, 1e-6);
		const backdrop = colors.get("barTrack");
		const plate = colors.get("plate");
		const plateText = colors.get("plateText");
		const danger = colors.get("toneDanger");
		const onTone = colors.get("onTone");
		this.cells.clear();
		this.lines.clear();
		this.labels.begin();
		let cellBudget = MAX_PATH_CELLS;

		for (const ruler of this.rulers()) {
			const blockedByIndex = new Map(
				(ruler.blockedSegments ?? []).map((segment) => [segment.index, segment]),
			);
			const isBlocked = blockedByIndex.size > 0;
			if (this.measure.grid.isGridless === false) {
				cellBudget -= this.paintCells(
					ruler,
					cellBudget,
					blockedByIndex,
					danger.color,
				);
			}
			const width = 3 * inverse;
			let blockedReached = false;
			const segmentBlockedFlags: boolean[] = [];
			for (let index = 1; index < ruler.path.length; index += 1) {
				const from = ruler.path[index - 1] as MapPoint;
				const to = ruler.path[index] as MapPoint;
				const blocked = blockedByIndex.get(index - 1);
				const split = splitDragSegment(from, to, blocked, blockedReached);
				const segIsBlocked = split.blocked !== null || blocked !== undefined;
				segmentBlockedFlags.push(segIsBlocked);
				if (blocked !== undefined) {
					blockedReached = true;
				}
				if (split.feasible) {
					this.strokeSolidSegment(
						split.feasible[0],
						split.feasible[1],
						width,
						inverse,
						ruler.color,
						backdrop.color,
					);
				}
				if (split.blocked) {
					this.strokeDashedSegment(
						split.blocked[0],
						split.blocked[1],
						width,
						inverse,
						danger.color,
						backdrop.color,
					);
				}
				if (split.hitPoint) {
					const hit = split.hitPoint;
					const arm = 5 * inverse;
					const ring = 7.5 * inverse;
					this.lines
						.circle(hit.x, hit.y, ring)
						.fill({ color: backdrop.color, alpha: 0.85 })
						.stroke({ width: 2 * inverse, color: danger.color, alpha: 1 });
					this.lines
						.moveTo(hit.x - arm, hit.y - arm)
						.lineTo(hit.x + arm, hit.y + arm)
						.moveTo(hit.x + arm, hit.y - arm)
						.lineTo(hit.x - arm, hit.y + arm)
						.stroke({
							width: 2.2 * inverse,
							color: danger.color,
							alpha: 1,
							cap: "round",
						});
				}
			}
			ruler.path.forEach((point, index) => {
				const radius =
					(index === 0 || index === ruler.path.length - 1 ? 6 : 4.5) * inverse;
				const pointColor =
					index > 0 && segmentBlockedFlags[index - 1]
						? danger.color
						: ruler.color;
				this.lines
					.circle(point.x, point.y, radius)
					.fill({ color: pointColor, alpha: 1 })
					.stroke({ width: 2 * inverse, color: backdrop.color, alpha: 0.85 });
			});

			const labels = rulerLabels(
				this.measure,
				ruler.path,
				ruler.kind === "drag" ? "movement" : "distance",
				ruler.elevation ?? 0,
				ruler.movementMode ?? "walk",
			);
			const muted: LabelStyle = {
				fill: plateText.color,
				background: plate.color,
				backgroundAlpha: 0.78,
				fontSize: 11,
			};
			const blockedSegmentStyle: LabelStyle = {
				fill: onTone.color,
				background: danger.color,
				backgroundAlpha: 0.92,
				fontSize: 11,
				bold: true,
			};
			const total = labels.total;
			const dragSize = ruler.kind === "drag" ? ruler.tokenSize : null;
			const avoid: ScreenRect[] = [];
			if (total && dragSize) {
				avoid.push(
					tokenExclusionRect({
						center: total.at,
						tokenSize: dragSize,
						viewScale: scale,
						visible: this.visible,
					}),
				);
			}
			if (total) {
				const text =
					ruler.kind === "drag"
						? dragTotalLabelText(total, isBlocked)
						: totalLabelText(total);
				const totalStyle: LabelStyle =
					ruler.kind === "drag" && isBlocked
						? {
								fill: onTone.color,
								background: danger.color,
								backgroundAlpha: 0.96,
								fontSize: 14,
								bold: true,
							}
						: {
								fill: plateText.color,
								background: plate.color,
								backgroundAlpha: 0.92,
								fontSize: 14,
								bold: true,
							};
				if (dragSize) {
					this.labels.place(
						text,
						total.at,
						scale,
						totalStyle,
						0,
						(size) => {
							const placed = placeTokenLabel({
								center: total.at,
								tokenSize: dragSize,
								labelSize: size,
								viewScale: scale,
								visible: this.visible,
							});
							avoid.push(
								screenRectCentered(
									(placed.at.x - this.visible.x) * scale,
									(placed.at.y - this.visible.y) * scale,
									size,
								),
							);
							return placed.at;
						},
					);
				} else {
					this.labels.place(
						ruler.owner ? `${ruler.owner}  ${text}` : text,
						total.at,
						scale,
						totalStyle,
						22,
					);
				}
			}
			labels.segments.forEach((segment, index) => {
				const segBlocked = segmentBlockedFlags[index] ?? blockedByIndex.has(index);
				const style = segBlocked ? blockedSegmentStyle : muted;
				if (ruler.kind === "drag") {
					const measured = labels.result.segments[index];
					if (!measured) {
						return;
					}
					this.labels.place(
						dragSegmentLabelText(segment.text, segBlocked),
						segment.at,
						scale,
						style,
						0,
						(size) => {
							const placed = placeDragSegmentLabel({
								from: measured.from,
								to: measured.to,
								labelSize: size,
								viewScale: scale,
								visible: this.visible,
								avoid,
								blocked: segBlocked,
							});
							if (!placed) {
								return null;
							}
							avoid.push(placed.rect);
							return placed.at;
						},
					);
					return;
				}
				this.labels.place(segment.text, segment.at, scale, style, 12);
			});
		}
		this.labels.end();
	}

	private strokeSolidSegment(
		from: MapPoint,
		to: MapPoint,
		width: number,
		inverse: number,
		color: number,
		backdropColor: number,
	): void {
		this.lines
			.moveTo(from.x, from.y)
			.lineTo(to.x, to.y)
			.stroke({
				width: width + 3 * inverse,
				color: backdropColor,
				alpha: 0.55,
				join: "round",
				cap: "round",
			});
		this.lines
			.moveTo(from.x, from.y)
			.lineTo(to.x, to.y)
			.stroke({
				width,
				color,
				alpha: 1,
				join: "round",
				cap: "round",
			});
	}

	/** 受阻段使用屏幕恒定虚线 + 危险色，与实线可行段形成明确视觉区分 */
	private strokeDashedSegment(
		from: MapPoint,
		to: MapPoint,
		width: number,
		inverse: number,
		color: number,
		backdropColor: number,
	): void {
		const dx = to.x - from.x;
		const dy = to.y - from.y;
		const total = Math.hypot(dx, dy);
		if (total <= 1e-6) {
			return;
		}
		const ux = dx / total;
		const uy = dy / total;
		const dash = 8 * inverse;
		const gap = 6 * inverse;
		const step = dash + gap;
		for (let offset = 0; offset < total; offset += step) {
			const end = Math.min(total, offset + dash);
			const ax = from.x + ux * offset;
			const ay = from.y + uy * offset;
			const bx = from.x + ux * end;
			const by = from.y + uy * end;
			this.lines
				.moveTo(ax, ay)
				.lineTo(bx, by)
				.stroke({
					width: width + 2.5 * inverse,
					color: backdropColor,
					alpha: 0.5,
					cap: "round",
				});
			this.lines
				.moveTo(ax, ay)
				.lineTo(bx, by)
				.stroke({
					width,
					color,
					alpha: 0.96,
					cap: "round",
				});
		}
	}

	/** 高亮路径经过的格；撞墙段按交点切分可行格与受阻格；返回用掉的格数 */
	private paintCells(
		ruler: DrawRuler,
		budget: number,
		blockedByIndex: ReadonlyMap<number, TokenDragBlockedSegment>,
		dangerColor: number,
	): number {
		const grid: MapGrid = this.measure.grid;
		let used = 0;
		let blockedReached = false;
		for (
			let index = 1;
			index < ruler.path.length && used < budget;
			index += 1
		) {
			const from = ruler.path[index - 1] as MapPoint;
			const to = ruler.path[index] as MapPoint;
			const blocked = blockedByIndex.get(index - 1);
			const split = splitDragSegment(from, to, blocked, blockedReached);
			if (blocked !== undefined) {
				blockedReached = true;
			}
			for (const offset of grid.getDirectPath(from, to)) {
				if (used >= budget) {
					break;
				}
				const cellBlocked = isDragCellBlocked(
					from,
					to,
					grid.getCenter(offset),
					split,
				);
				const fillColor = cellBlocked ? dangerColor : ruler.color;
				const fillAlpha = cellBlocked ? 0.24 : 0.16;
				const vertices = grid.getVertices(offset);
				this.cells
					.poly(
						vertices.flatMap((p) => [p.x, p.y]),
						true,
					)
					.fill({ color: fillColor, alpha: fillAlpha });
				used += 1;
			}
		}
		return used;
	}

	destroy(): void {
		this.destroyed = true;
		this.labels.destroy();
		this.root.destroy({ children: true });
	}
}
