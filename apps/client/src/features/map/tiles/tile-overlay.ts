import { Graphics } from "pixi.js";
import type { MapEngine } from "../engine/map-engine";
import { toFlat } from "../geometry";
import {
	handlePosition,
	rotateHandlePosition,
	TILE_HANDLES,
	tileCorners,
	type TileBox,
	type TileGrab,
} from "./tile-geometry";
import type { TileOverlay } from "./tile-tool";
import { ROTATE_OFFSET_PX } from "./tile-tool";

/** 手柄方块的屏幕边长（像素） */
const HANDLE_SIZE_PX = 10;

/** 选中贴图的框、8 个缩放手柄与旋转手柄；画在 `controls` 图层，大小恒定为屏幕像素 */
export class PixiTileOverlay implements TileOverlay {
	private readonly graphics = new Graphics({ label: "tile-overlay" });
	private state: { box: TileBox; hover: TileGrab | null } | null = null;
	private readonly unsubscribe: () => void;

	constructor(private readonly engine: MapEngine) {
		this.graphics.eventMode = "none";
		this.graphics.visible = false;
		engine.layer("controls").addChild(this.graphics);
		this.unsubscribe = engine.colors.onChange(() => this.draw());
	}

	show(state: { box: TileBox; hover: TileGrab | null } | null): void {
		this.state = state;
		this.draw();
	}

	private draw(): void {
		this.engine.invalidate();
		const g = this.graphics;
		g.clear();
		const state = this.state;
		if (!state) {
			g.visible = false;
			return;
		}
		const { color } = this.engine.colors.get("selection");
		const light = this.engine.colors.get("plateText").color;
		const scale = Math.max(0.0001, this.engine.getView().scale);
		const unit = 1 / scale;
		const { box } = state;
		g.poly(toFlat(tileCorners(box)), true).stroke({
			width: 2 * unit,
			color,
			alpha: 0.95,
		});
		// 旋转手柄：从上边中点引出一根短杆
		const top = handlePosition(box, "n");
		const rotate = rotateHandlePosition(box, ROTATE_OFFSET_PX * unit);
		g.moveTo(top.x, top.y).lineTo(rotate.x, rotate.y).stroke({
			width: 1.5 * unit,
			color,
			alpha: 0.8,
		});
		g.circle(rotate.x, rotate.y, 6 * unit)
			.fill({ color, alpha: state.hover === "rotate" ? 1 : 0.85 })
			.stroke({ width: 1.5 * unit, color: light, alpha: 0.9 });
		const half = (HANDLE_SIZE_PX / 2) * unit;
		for (const handle of TILE_HANDLES) {
			const position = handlePosition(box, handle);
			g.rect(position.x - half, position.y - half, half * 2, half * 2)
				.fill({ color: light, alpha: state.hover === handle ? 1 : 0.92 })
				.stroke({ width: 1.5 * unit, color, alpha: 1 });
		}
		g.visible = true;
	}

	destroy(): void {
		this.unsubscribe();
		this.graphics.destroy();
	}
}
