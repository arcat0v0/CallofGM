import type { MapConfig, MeasurementPolicy, SceneDoc } from "@cogm/shared";
import { Container, Graphics } from "pixi.js";
import type { MapColorResolver } from "../engine/colors";
import type { MapRenderContext, MapViewInfo } from "../engine/layers";
import { DocLayerRenderer } from "../engine/renderers/doc-layer-renderer";
import { createMeasureContext, type MeasureContext } from "./measure-context";
import {
	buildTemplateModel,
	type TemplateRenderModel,
} from "./template-model";
import { paintTemplateShape } from "./template-paint";
import type { TemplateSettings } from "./template-settings";

export interface TemplateRendererDeps {
	settings: TemplateSettings;
	getPolicy: () => MeasurementPolicy | null;
}

interface TemplateViewEnv {
	colors: MapColorResolver;
	measure: () => MeasureContext;
	scale: () => number;
	isSelected: (id: string) => boolean;
}

/**
 * 已放置的一个模板：形状底色、被覆盖的格高亮、轮廓与起点把手。
 * 几何变化才重算覆盖格；缩放 / 选中 / 主题变化只重画（线宽与把手按屏幕像素恒定）。
 */
class TemplateView {
	readonly root = new Container({ label: "template" });
	private readonly shape = new Graphics();
	private readonly handle = new Graphics();
	private model: TemplateRenderModel | null = null;
	private modelKey = "";
	private doc: SceneDoc<"templates"> | null = null;

	constructor(private readonly env: TemplateViewEnv) {
		this.root.eventMode = "none";
		this.root.addChild(this.shape, this.handle);
	}

	/** 网格 / 规则策略变了：覆盖格需要重算 */
	invalidateModel(): void {
		this.modelKey = "";
	}

	render(doc: SceneDoc<"templates">): void {
		this.doc = doc;
		const ctx = this.env.measure();
		const key = [
			doc.shape,
			doc.x,
			doc.y,
			doc.distance,
			doc.angle,
			doc.direction,
			doc.width,
			ctx.grid.type,
			ctx.grid.size,
			ctx.grid.distance,
			ctx.grid.offsetX,
			ctx.grid.offsetY,
			ctx.policy.templateCoverage,
		].join("|");
		if (key !== this.modelKey || !this.model) {
			this.modelKey = key;
			this.model = buildTemplateModel(ctx, {
				shape: doc.shape,
				x: doc.x,
				y: doc.y,
				distance: doc.distance,
				direction: doc.direction,
				...(doc.shape === "cone" ? { angle: doc.angle } : {}),
				...(doc.shape === "ray" ? { width: doc.width } : {}),
			});
		}
		this.root.zIndex = doc.sort;
		this.root.alpha = doc.hidden ? 0.5 : 1;
		this.paint();
	}

	/** 只重画（缩放 / 选中 / 主题变化） */
	repaint(): void {
		if (this.doc) {
			this.paint();
		}
	}

	private paint(): void {
		const { doc, model } = this;
		if (!doc || !model) {
			return;
		}
		const { colors } = this.env;
		const inverse = 1 / Math.max(this.env.scale(), 1e-6);
		const selected = this.env.isSelected(doc.id);
		const color = colors.resolveValue(doc.color).color;
		this.shape.clear();
		paintTemplateShape(this.shape, model, {
			color,
			strokeWidth: (selected ? 3.5 : 2) * inverse,
			fillAlpha: selected ? 0.16 : 0.1,
			cellAlpha: selected ? 0.32 : 0.24,
			strokeAlpha: 0.95,
		});
		const backdrop = colors.get("barTrack").color;
		this.handle.clear();
		this.handle
			.circle(doc.x, doc.y, 5 * inverse)
			.fill({ color, alpha: 1 })
			.stroke({ width: 2 * inverse, color: backdrop, alpha: 0.85 });
		if (selected) {
			this.handle
				.circle(doc.x, doc.y, 10 * inverse)
				.stroke({ width: 2 * inverse, color: colors.get("selection").color, alpha: 1 });
		}
	}

	destroy(): void {
		this.root.destroy({ children: true });
	}
}

/**
 * 模板图层渲染器（`templates` 图层）：每个 `templates` 文档一个 `TemplateView`，
 * 覆盖格的判定来自规则的 `MeasurementPolicy.templateCoverage`。
 */
export class TemplateLayerRenderer extends DocLayerRenderer<
	"templates",
	TemplateView
> {
	protected readonly collection = "templates" as const;

	private measure!: MeasureContext;
	private viewScale = 1;
	private selectedId: string | null = null;
	private env!: TemplateViewEnv;

	constructor(private readonly deps: TemplateRendererDeps) {
		super();
	}

	override mount(ctx: MapRenderContext): void {
		const { engine, bag } = ctx;
		this.measure = createMeasureContext(engine.config, this.deps.getPolicy());
		this.viewScale = engine.getView().scale;
		this.selectedId = this.deps.settings.getSnapshot().selectedId;
		this.env = {
			colors: engine.colors,
			measure: () => this.measure,
			scale: () => this.viewScale,
			isSelected: (id) => id === this.selectedId,
		};
		super.mount(ctx);
		bag.add(
			this.deps.settings.subscribe(() => {
				const next = this.deps.settings.getSnapshot().selectedId;
				if (next === this.selectedId) {
					return;
				}
				const before = this.selectedId;
				this.selectedId = next;
				this.ctx.engine.invalidate();
				for (const id of [before, next]) {
					if (id !== null) {
						this.views.get(id)?.repaint();
					}
				}
			}),
		);
		bag.add(engine.colors.onChange(() => this.repaintAll()));
	}

	protected createView(doc: SceneDoc<"templates">): TemplateView {
		const view = new TemplateView(this.env);
		this.ctx.layer.addChild(view.root);
		view.render(doc);
		return view;
	}

	protected updateView(view: TemplateView, doc: SceneDoc<"templates">): void {
		view.render(doc);
	}

	protected destroyView(view: TemplateView): void {
		view.destroy();
	}

	override onConfigChanged(config: MapConfig): void {
		this.measure = createMeasureContext(config, this.deps.getPolicy());
		for (const view of this.views.values()) {
			view.invalidateModel();
		}
		for (const doc of this.ctx.store.getDocs("templates")) {
			this.views.get(doc.id)?.render(doc);
		}
	}

	onViewChanged(view: MapViewInfo): void {
		if (view.view.scale !== this.viewScale) {
			this.viewScale = view.view.scale;
			this.repaintAll();
		}
	}

	private repaintAll(): void {
		this.ctx.engine.invalidate();
		for (const view of this.views.values()) {
			view.repaint();
		}
	}
}
