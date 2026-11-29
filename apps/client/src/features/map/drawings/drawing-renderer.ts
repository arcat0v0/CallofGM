import { Container, Graphics, Text } from "pixi.js";
import type { SceneDoc } from "@cogm/shared";
import type { MapColorResolver } from "../engine/colors";
import { DocLayerRenderer } from "../engine/renderers/doc-layer-renderer";
import type { MapRenderContext } from "../engine/layers";
import { hexToNumber } from "../scene-tools/color-utils";
import type { DrawingSettings } from "../scene-tools/settings";
import { paintDrawing } from "./drawing-paint";
import { drawingBounds } from "./shapes";

/** GM 看到的「对玩家隐藏」的绘图：半透明并带虚线提示由选中框承担，这里只调低透明度 */
const HIDDEN_ALPHA = 0.45;

interface DrawingViewEnv {
	colors: MapColorResolver;
	fontFamily: string;
	textResolution: number;
}

/** 一个绘图文档的显示对象：形状（Graphics）+ 文字（仅 text 类型）+ 选中框 */
export class DrawingView {
	readonly root = new Container({ label: "drawing" });
	private readonly shape = new Graphics();
	private readonly highlight = new Graphics();
	private text: Text | null = null;
	private doc: SceneDoc<"drawings"> | null = null;
	private selected = false;
	private showHidden = false;

	constructor(private readonly env: DrawingViewEnv) {
		this.root.eventMode = "none";
		this.root.addChild(this.shape, this.highlight);
	}

	render(
		doc: SceneDoc<"drawings">,
		state: { selected: boolean; isGm: boolean },
	): void {
		this.doc = doc;
		this.selected = state.selected;
		this.showHidden = doc.hidden && state.isGm;
		this.root.alpha = this.showHidden ? HIDDEN_ALPHA : 1;
		if (doc.type === "text") {
			this.shape.clear();
			const text = this.ensureText();
			text.text = doc.text ?? "";
			text.style.fontSize = doc.fontSize;
			text.style.fill = hexToNumber(doc.stroke.color);
			text.alpha = doc.stroke.alpha;
			text.position.set(doc.points[0] ?? 0, doc.points[1] ?? 0);
		} else {
			this.text?.destroy();
			this.text = null;
			paintDrawing(this.shape, doc);
		}
		this.paintHighlight();
	}

	/** 明暗切换后重画选中框（形状本身的颜色是文档数据，不随主题变化） */
	repaintHighlight(): void {
		this.paintHighlight();
	}

	private ensureText(): Text {
		if (!this.text) {
			this.text = new Text({
				text: "",
				style: {
					fontFamily: this.env.fontFamily,
					fontWeight: "600",
					wordWrap: false,
				},
			});
			this.text.resolution = this.env.textResolution;
			this.root.addChildAt(this.text, 1);
		}
		return this.text;
	}

	private paintHighlight(): void {
		const g = this.highlight;
		g.clear();
		const doc = this.doc;
		if (!doc || !this.selected) {
			return;
		}
		const { color } = this.env.colors.get("selection");
		const bounds = drawingBounds(doc);
		g.rect(bounds.x - 4, bounds.y - 4, bounds.width + 8, bounds.height + 8).stroke({
			width: 2,
			color,
			alpha: 0.95,
			pixelLine: true,
		});
	}

	destroy(): void {
		this.root.destroy({ children: true });
		this.text = null;
	}
}

/** 绘图图层渲染器：每个绘图文档一个 `DrawingView`，叠放顺序跟随文档 `sort` */
export class DrawingLayerRenderer extends DocLayerRenderer<"drawings", DrawingView> {
	protected readonly collection = "drawings" as const;
	private env!: DrawingViewEnv;
	private selectedId: string | null = null;

	constructor(private readonly settings: DrawingSettings) {
		super();
	}

	override mount(ctx: MapRenderContext): void {
		const { engine, bag } = ctx;
		this.env = {
			colors: engine.colors,
			fontFamily: getComputedStyle(engine.canvas).fontFamily || "sans-serif",
			textResolution: Math.min(4, engine.resolution * 2),
		};
		this.selectedId = this.settings.selectedId;
		super.mount(ctx);
		bag.add(
			this.settings.subscribe(() => {
				if (this.settings.selectedId !== this.selectedId) {
					const previous = this.selectedId;
					this.selectedId = this.settings.selectedId;
					this.refresh(previous);
					this.refresh(this.selectedId);
				}
			}),
		);
		bag.add(
			engine.colors.onChange(() => {
				for (const view of this.views.values()) {
					view.repaintHighlight();
				}
			}),
		);
		// 切换到别的场景或删除了选中的绘图时，清掉悬空的选中
		bag.add(
			ctx.store.subscribe((change) => {
				if (
					this.selectedId !== null &&
					(change.type === "reset" ||
						(change.type === "docs" &&
							change.collection === "drawings" &&
							change.removedIds.includes(this.selectedId)))
				) {
					this.settings.update({ selectedId: null });
				}
			}),
		);
	}

	private refresh(id: string | null): void {
		if (id === null) {
			return;
		}
		// 选中状态来自设置订阅（面板与工具修改），引擎看不到
		this.ctx.engine.invalidate();
		const view = this.views.get(id);
		const doc = this.ctx.store.getDoc("drawings", id);
		if (view && doc) {
			view.render(doc, this.stateFor(doc));
		}
	}

	private stateFor(doc: SceneDoc<"drawings">) {
		return {
			selected: doc.id === this.selectedId,
			isGm: this.ctx.store.permissions.isGm,
		};
	}

	protected createView(doc: SceneDoc<"drawings">): DrawingView {
		const view = new DrawingView(this.env);
		view.root.zIndex = doc.sort;
		this.ctx.layer.addChild(view.root);
		view.render(doc, this.stateFor(doc));
		return view;
	}

	protected updateView(view: DrawingView, doc: SceneDoc<"drawings">): void {
		view.root.zIndex = doc.sort;
		view.render(doc, this.stateFor(doc));
	}

	protected destroyView(view: DrawingView): void {
		view.destroy();
	}
}
