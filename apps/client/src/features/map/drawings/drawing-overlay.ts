import { Graphics } from "pixi.js";
import type { MapEngine } from "../engine/map-engine";
import { paintDrawing } from "./drawing-paint";
import type { DrawingOverlay } from "./drawing-tool";

/** 顶点标记的屏幕半径（像素），按当前缩放换算成场景像素 */
const VERTEX_RADIUS_PX = 5;

/**
 * 绘图草稿预览：画在 `controls` 图层。正在拖动的形状用与最终一致的样式半透明显示；
 * 多边形额外显示已确认的顶点（首个顶点放大，点回它即闭合）与到指针的橡皮筋。
 */
export class PixiDrawingOverlay implements DrawingOverlay {
	private readonly shape = new Graphics({ label: "drawing-draft" });
	private readonly marks = new Graphics({ label: "drawing-draft-marks" });
	private draft: Parameters<DrawingOverlay["show"]>[0] = null;
	private readonly unsubscribe: () => void;

	constructor(private readonly engine: MapEngine) {
		this.shape.eventMode = "none";
		this.marks.eventMode = "none";
		this.shape.alpha = 0.8;
		engine.layer("controls").addChild(this.shape, this.marks);
		this.unsubscribe = engine.colors.onChange(() => this.draw());
	}

	show(draft: Parameters<DrawingOverlay["show"]>[0]): void {
		this.draft = draft;
		this.draw();
	}

	private draw(): void {
		this.engine.invalidate();
		const draft = this.draft;
		this.shape.clear();
		this.marks.clear();
		this.shape.visible = draft !== null;
		if (!draft) {
			return;
		}
		if (draft.paint) {
			paintDrawing(this.shape, draft.paint);
		}
		const vertices = draft.vertices;
		if (!vertices || vertices.length === 0) {
			return;
		}
		const { color } = this.engine.colors.get("selection");
		const scale = Math.max(0.0001, this.engine.getView().scale);
		const radius = VERTEX_RADIUS_PX / scale;
		// 橡皮筋：最后一个顶点 → 指针
		if (draft.cursor) {
			const lastX = vertices[vertices.length - 2] as number;
			const lastY = vertices[vertices.length - 1] as number;
			this.marks
				.moveTo(lastX, lastY)
				.lineTo(draft.cursor.x, draft.cursor.y)
				.stroke({ width: 1.5 / scale, color, alpha: 0.7 });
		}
		for (let index = 0; index + 1 < vertices.length; index += 2) {
			const first = index === 0;
			this.marks
				.circle(vertices[index] as number, vertices[index + 1] as number, first ? radius * 1.5 : radius)
				.fill({ color, alpha: first ? 0.45 : 0.95 })
				.stroke({ width: 1.5 / scale, color, alpha: 1 });
		}
	}

	destroy(): void {
		this.unsubscribe();
		this.shape.destroy();
		this.marks.destroy();
	}
}
