import { Graphics } from "pixi.js";
import type {
	MapLayerRenderer,
	MapRenderContext,
	MapViewInfo,
} from "../engine/layers";
import type { AlignState } from "./align-state";

const HANDLE_RADIUS_PX = 7;
const CROSSHAIR_ARM_PX = 18;
const LINE_WIDTH_PX = 1.5;

/**
 * 两点对齐的手柄叠层（`controls` 图层）：A 用强调色、B 用警示色（均为主题 token），
 * 手柄是「圆圈 + 十字准星」，尺寸按屏幕像素恒定；两点之间连一条细线。
 * 只在对齐模式开启或已有点时显示。
 */
export class AlignMarkersRenderer implements MapLayerRenderer {
	private readonly graphics = new Graphics({ label: "align-markers" });
	private ctx: MapRenderContext | null = null;

	constructor(private readonly state: AlignState) {}

	mount(ctx: MapRenderContext): void {
		this.ctx = ctx;
		this.graphics.eventMode = "none";
		ctx.layer.addChild(this.graphics);
		ctx.bag.add(this.state.subscribe(() => this.draw()));
		ctx.bag.add(ctx.engine.colors.onChange(() => this.draw()));
		this.draw();
	}

	onViewChanged(_view: MapViewInfo): void {
		this.draw();
	}

	private draw(): void {
		const ctx = this.ctx;
		const g = this.graphics;
		g.clear();
		if (!ctx) {
			return;
		}
		ctx.engine.invalidate();
		const [a, b] = this.state.points;
		g.visible = this.state.active || a !== null || b !== null;
		const unit = 1 / Math.max(0.0001, ctx.engine.getView().scale);
		const colors = ctx.engine.colors;
		const accent = colors.get("toneAccent");
		const warning = colors.get("toneWarning");
		if (a && b) {
			g.moveTo(a.x, a.y)
				.lineTo(b.x, b.y)
				.stroke({ width: LINE_WIDTH_PX * unit, color: accent.color, alpha: 0.6 });
		}
		for (const [point, tone] of [
			[a, accent],
			[b, warning],
		] as const) {
			if (!point) {
				continue;
			}
			const arm = CROSSHAIR_ARM_PX * unit;
			g.moveTo(point.x - arm, point.y)
				.lineTo(point.x + arm, point.y)
				.moveTo(point.x, point.y - arm)
				.lineTo(point.x, point.y + arm)
				.stroke({ width: LINE_WIDTH_PX * unit, color: tone.color, alpha: 0.95 });
			g.circle(point.x, point.y, HANDLE_RADIUS_PX * unit)
				.fill({ color: tone.color, alpha: 0.25 })
				.stroke({ width: 2 * unit, color: tone.color, alpha: 1 });
		}
	}

	destroy(): void {
		this.graphics.destroy();
		this.ctx = null;
	}
}
