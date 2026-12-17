import { Graphics } from "pixi.js";
import type { MapColorName } from "../engine/colors";
import type { MapEngine } from "../engine/map-engine";
import type { BoxOverlay } from "./select-tool";

/** 框选矩形：画在 `controls` 图层，默认取选中色 token，可指定其他语义色，明暗切换时自动重画 */
export class PixiBoxOverlay implements BoxOverlay {
	private readonly graphics: Graphics;
	private rect: { x: number; y: number; width: number; height: number } | null =
		null;
	private readonly unsubscribe: () => void;

	constructor(
		private readonly engine: MapEngine,
		private readonly colorName: MapColorName = "selection",
	) {
		this.graphics = new Graphics({
			label: colorName === "selection" ? "select-box" : `${colorName}-box`,
		});
		this.graphics.eventMode = "none";
		this.graphics.visible = false;
		engine.layer("controls").addChild(this.graphics);
		this.unsubscribe = engine.colors.onChange(() => this.draw());
	}

	show(rect: { x: number; y: number; width: number; height: number } | null): void {
		this.rect = rect;
		this.draw();
	}

	private draw(): void {
		this.engine.invalidate();
		const g = this.graphics;
		g.clear();
		if (!this.rect) {
			g.visible = false;
			return;
		}
		const { color } = this.engine.colors.get(this.colorName);
		g.rect(this.rect.x, this.rect.y, this.rect.width, this.rect.height)
			.fill({ color, alpha: 0.14 })
			.stroke({ width: 1.5, color, alpha: 0.9, pixelLine: true });
		g.visible = true;
	}

	destroy(): void {
		this.unsubscribe();
		this.graphics.destroy();
	}
}
