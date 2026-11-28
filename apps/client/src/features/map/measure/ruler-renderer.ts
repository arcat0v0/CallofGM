import type { MapConfig, MapGrid, MapPoint, MeasurementPolicy } from "@cogm/shared";
import { Container, Graphics } from "pixi.js";
import type {
	MapLayerRenderer,
	MapRenderContext,
	MapViewInfo,
} from "../engine/layers";
import type { SceneTempState } from "../store/map-state";
import { LabelPool, type LabelStyle } from "./label-pool";
import { createMeasureContext, type MeasureContext } from "./measure-context";
import type { RulerController } from "./ruler-controller";
import { rulerLabels, totalLabelText } from "./ruler-labels";

export interface RulerRendererDeps {
	controller: RulerController;
	/** 当前规则的测量策略（通用代码不认识具体规则） */
	getPolicy: () => MeasurementPolicy | null;
}

/** 路径经过的格最多高亮多少个（超长标尺只画线，避免卡顿） */
const MAX_PATH_CELLS = 600;

interface DrawRuler {
	key: string;
	path: readonly MapPoint[];
	color: number;
	/** 他人的标尺带发送者名字 */
	owner: string | null;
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
		this.measure = createMeasureContext(engine.config, this.deps.getPolicy(), store.getDocs("regions"));
		this.viewScale = engine.getView().scale;

		bag.add(store.subscribe((change) => {
			if (change.type === "reset" || change.type === "docs" && change.collection === "regions") this.onConfigChanged(engine.config);
		}));
		bag.add(this.deps.controller.subscribe(() => this.invalidate()));
		bag.add(engine.colors.onChange(() => this.invalidate()));
		if (store.temp) {
			bag.add(store.temp.subscribe(() => this.invalidate()));
		}
		this.invalidate();
	}

	onConfigChanged(config: MapConfig): void {
		this.measure = createMeasureContext(config, this.deps.getPolicy(), this.ctx.store.getDocs("regions"));
		this.invalidate();
	}

	onViewChanged(view: MapViewInfo): void {
		if (view.view.scale !== this.viewScale) {
			this.viewScale = view.view.scale;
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
		const rulers: DrawRuler[] = [];
		const temp: SceneTempState | undefined = store.temp?.getState();
		for (const [key, ruler] of Object.entries(temp?.rulers ?? {})) {
			if (ruler.waypoints.length >= 2) {
				rulers.push({
					key,
					path: ruler.waypoints,
					color: engine.colors.resolveValue(ruler.color).color,
					owner: ruler.name,
				});
			}
		}
		const local = this.deps.controller.getSnapshot();
		if (local.path.length >= 1) {
			rulers.push({
				key: "local",
				path: local.path,
				color: engine.colors.get("selection").color,
				owner: null,
			});
		}
		return rulers;
	}

	private paint(): void {
		const { engine } = this.ctx;
		const { colors } = engine;
		const scale = this.viewScale;
		const inverse = 1 / Math.max(scale, 1e-6);
		const backdrop = colors.get("barTrack");
		const plate = colors.get("plate");
		const plateText = colors.get("plateText");
		this.cells.clear();
		this.lines.clear();
		this.labels.begin();
		let cellBudget = MAX_PATH_CELLS;

		for (const ruler of this.rulers()) {
			if (this.measure.grid.isGridless === false) {
				cellBudget -= this.paintCells(ruler, cellBudget);
			}
			const width = 3 * inverse;
			this.lines
				.poly(ruler.path.flatMap((p) => [p.x, p.y]), false)
				.stroke({ width: width + 3 * inverse, color: backdrop.color, alpha: 0.55, join: "round", cap: "round" });
			this.lines
				.poly(ruler.path.flatMap((p) => [p.x, p.y]), false)
				.stroke({ width, color: ruler.color, alpha: 1, join: "round", cap: "round" });
			ruler.path.forEach((point, index) => {
				const radius = (index === 0 || index === ruler.path.length - 1 ? 6 : 4.5) * inverse;
				this.lines
					.circle(point.x, point.y, radius)
					.fill({ color: ruler.color, alpha: 1 })
					.stroke({ width: 2 * inverse, color: backdrop.color, alpha: 0.85 });
			});

			const labels = rulerLabels(this.measure, ruler.path);
			const muted: LabelStyle = {
				fill: plateText.color,
				background: plate.color,
				backgroundAlpha: 0.78,
				fontSize: 11,
			};
			for (const segment of labels.segments) {
				this.labels.place(segment.text, segment.at, scale, muted, 12);
			}
			if (labels.total) {
				const text = totalLabelText(labels.total);
				this.labels.place(
					ruler.owner ? `${ruler.owner}  ${text}` : text,
					labels.total.at,
					scale,
					{
						fill: plateText.color,
						background: plate.color,
						backgroundAlpha: 0.92,
						fontSize: 14,
						bold: true,
					},
					22,
				);
			}
		}
		this.labels.end();
	}

	/** 高亮路径经过的格；返回用掉的格数 */
	private paintCells(ruler: DrawRuler, budget: number): number {
		const grid: MapGrid = this.measure.grid;
		let used = 0;
		for (let index = 1; index < ruler.path.length && used < budget; index += 1) {
			const from = ruler.path[index - 1] as MapPoint;
			const to = ruler.path[index] as MapPoint;
			for (const offset of grid.getDirectPath(from, to)) {
				if (used >= budget) {
					break;
				}
				const vertices = grid.getVertices(offset);
				this.cells
					.poly(vertices.flatMap((p) => [p.x, p.y]), true)
					.fill({ color: ruler.color, alpha: 0.16 });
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
