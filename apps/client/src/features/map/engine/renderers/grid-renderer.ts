import { type MapConfig, mapCanvasRect } from "@cogm/shared";
import { Graphics } from "pixi.js";
import type {
	MapLayerRenderer,
	MapRenderContext,
	MapViewInfo,
} from "../layers";
import { inflateRect, type Rect } from "../view";
import {
	computeGridPolylines,
	estimateCellCount,
	gridFromConfig,
} from "./grid-lines";

/** 整张画布的格子数超过该值就改为只画可见区域，避免超大地图 + 小格子拖垮 Graphics */
const MAX_FULL_GRID_CELLS = 30_000;
/** 可见区域重绘的合并等待时间 */
const REDRAW_DELAY_MS = 120;

function contains(outer: Rect, inner: Rect): boolean {
	return (
		inner.x >= outer.x &&
		inner.y >= outer.y &&
		inner.x + inner.width <= outer.x + outer.width &&
		inner.y + inner.height <= outer.y + outer.height
	);
}

function sameGrid(a: MapConfig, b: MapConfig): boolean {
	return (
		a.grid.type === b.grid.type &&
		a.grid.size === b.grid.size &&
		a.grid.color === b.grid.color &&
		a.grid.alpha === b.grid.alpha &&
		a.grid.offsetX === b.grid.offsetX &&
		a.grid.offsetY === b.grid.offsetY
	);
}

function sameCanvas(a: MapConfig, b: MapConfig): boolean {
	const ra = mapCanvasRect(a);
	const rb = mapCanvasRect(b);
	return (
		ra.x === rb.x &&
		ra.y === rb.y &&
		ra.width === rb.width &&
		ra.height === rb.height
	);
}

/**
 * 网格渲染器：方格 / 四种六角 / 无网格。几何全部来自 `@cogm/shared` 的网格类，
 * 这里只把折线画成 1 像素的恒定细线（`pixelLine`，任何缩放下都清晰）。
 * 配置里没有变化的网格字段不会触发重绘。
 */
export class GridRenderer implements MapLayerRenderer {
	private ctx!: MapRenderContext;
	private readonly graphics = new Graphics({ label: "map-grid" });
	private dense = false;
	private drawn: Rect | null = null;
	private timer: ReturnType<typeof setTimeout> | null = null;
	private lastVisible: Rect | null = null;

	mount(ctx: MapRenderContext): void {
		this.ctx = ctx;
		ctx.layer.addChild(this.graphics);
		this.redraw(ctx.engine.config, null);
	}

	onConfigChanged(config: MapConfig, previous: MapConfig | null): void {
		if (previous && sameGrid(config, previous) && sameCanvas(config, previous)) {
			return;
		}
		this.redraw(config, this.lastVisible);
	}

	onViewChanged(info: MapViewInfo): void {
		this.lastVisible = info.visible;
		if (!this.dense || (this.drawn && contains(this.drawn, info.visible))) {
			return;
		}
		if (this.timer !== null) {
			return;
		}
		this.timer = setTimeout(() => {
			this.timer = null;
			if (this.lastVisible) {
				this.redraw(this.ctx.engine.config, this.lastVisible);
				// 定时器回调：引擎看不到网格重画，需要显式通知
				this.ctx.engine.invalidate();
			}
		}, REDRAW_DELAY_MS);
	}

	private redraw(config: MapConfig, visible: Rect | null): void {
		const graphics = this.graphics;
		graphics.clear();
		this.drawn = null;
		const grid = gridFromConfig(config.grid);
		if (grid.isGridless) {
			this.dense = false;
			return;
		}
		const canvas = mapCanvasRect(config);
		this.dense = estimateCellCount(grid, canvas) > MAX_FULL_GRID_CELLS;
		const region =
			this.dense && visible
				? inflateRect(visible, Math.max(visible.width, visible.height) * 0.5)
				: canvas;
		for (const line of computeGridPolylines(grid, region)) {
			const [first, ...rest] = line;
			if (!first) {
				continue;
			}
			graphics.moveTo(first.x, first.y);
			for (const point of rest) {
				graphics.lineTo(point.x, point.y);
			}
		}
		graphics.stroke({
			width: 1,
			color: config.grid.color,
			alpha: config.grid.alpha,
			pixelLine: true,
		});
		this.drawn = region;
	}

	destroy(): void {
		if (this.timer !== null) {
			clearTimeout(this.timer);
			this.timer = null;
		}
		this.graphics.destroy();
	}
}
