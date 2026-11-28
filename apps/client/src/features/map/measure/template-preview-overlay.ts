import { Container, Graphics } from "pixi.js";
import { parseCssColor } from "../engine/colors";
import type { MapEngine } from "../engine/map-engine";
import { LabelPool } from "./label-pool";
import type { TemplatePreviewModel } from "./template-model";
import { paintTemplateShape } from "./template-paint";

export interface TemplatePreviewRequest {
	model: TemplatePreviewModel;
	/** `#rrggbb` */
	color: string;
}

/** 放置预览的显示端（Pixi 实现见下）；`null` 隐藏 */
export interface TemplatePreviewSink {
	show(request: TemplatePreviewRequest | null): void;
	destroy?(): void;
}

/**
 * 模板放置预览：画在 `controls` 图层。形状与被覆盖的格用模板颜色，
 * 被覆盖的 token 用「目标」颜色描边，触屏的旋转把手与长度标签随缩放保持屏幕恒定大小。
 */
export class PixiTemplatePreview implements TemplatePreviewSink {
	private readonly root = new Container({ label: "template-preview" });
	private readonly shape = new Graphics();
	private readonly overlay = new Graphics();
	private readonly labels: LabelPool;
	private request: TemplatePreviewRequest | null = null;
	private readonly offs: Array<() => void> = [];

	constructor(private readonly engine: MapEngine) {
		this.root.eventMode = "none";
		this.root.visible = false;
		this.root.addChild(this.shape, this.overlay);
		engine.layer("controls").addChild(this.root);
		this.labels = new LabelPool(
			this.root,
			getComputedStyle(engine.canvas).fontFamily || "sans-serif",
			Math.min(4, engine.resolution * 2),
		);
		this.offs.push(
			engine.colors.onChange(() => this.draw()),
			engine.events.on("viewport", () => this.draw()),
		);
	}

	show(request: TemplatePreviewRequest | null): void {
		this.request = request;
		this.draw();
	}

	private draw(): void {
		const { request, engine } = this;
		engine.invalidate();
		this.shape.clear();
		this.overlay.clear();
		this.labels.begin();
		if (!request) {
			this.root.visible = false;
			this.labels.end();
			return;
		}
		this.root.visible = true;
		const scale = engine.getView().scale;
		const inverse = 1 / Math.max(scale, 1e-6);
		const { model } = request;
		const color = parseCssColor(request.color)?.color ?? 0xffffff;
		const colors = engine.colors;
		paintTemplateShape(this.shape, model, {
			color,
			strokeWidth: 2.5 * inverse,
			fillAlpha: 0.12,
			cellAlpha: 0.3,
			strokeAlpha: 0.95,
		});

		const target = colors.get("target").color;
		for (const { bounds } of model.covered) {
			const pad = 3 * inverse;
			this.overlay
				.roundRect(
					bounds.x - pad,
					bounds.y - pad,
					bounds.width + pad * 2,
					bounds.height + pad * 2,
					Math.min(bounds.width, bounds.height) * 0.18,
				)
				.stroke({ width: 3 * inverse, color: target, alpha: 0.95 });
		}

		const { geometry, handle } = model;
		const origin = { x: geometry.x, y: geometry.y };
		this.overlay
			.circle(origin.x, origin.y, 5 * inverse)
			.fill({ color, alpha: 1 })
			.stroke({ width: 2 * inverse, color: colors.get("barTrack").color, alpha: 0.85 });
		if (handle) {
			this.overlay
				.moveTo(origin.x, origin.y)
				.lineTo(handle.x, handle.y)
				.stroke({ width: 2 * inverse, color, alpha: 0.8 });
			this.overlay
				.circle(handle.x, handle.y, 13 * inverse)
				.fill({ color, alpha: 0.9 })
				.stroke({ width: 3 * inverse, color: colors.get("plateText").color, alpha: 1 });
		}

		const plate = colors.get("plate");
		this.labels.place(
			model.label,
			handle ?? origin,
			scale,
			{
				fill: colors.get("plateText").color,
				background: plate.color,
				backgroundAlpha: 0.92,
				fontSize: 13,
				bold: true,
			},
			handle ? 28 : 20,
		);
		this.labels.end();
	}

	destroy(): void {
		for (const off of this.offs.splice(0)) {
			off();
		}
		this.labels.destroy();
		this.root.destroy({ children: true });
	}
}
