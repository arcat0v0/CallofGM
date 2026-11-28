import type { MapPoint, SceneDoc } from "@cogm/shared";
import { Container, Sprite, Text } from "pixi.js";
import { batchedGraphics } from "../engine/batched-graphics";
import type { MapColorResolver } from "../engine/colors";
import type { MapRenderContext, MapViewInfo } from "../engine/layers";
import { DocLayerRenderer } from "../engine/renderers/doc-layer-renderer";
import type { LocalOverrides } from "../scene-tools/overrides";
import type { NoteSettings } from "../scene-tools/settings";
import { StatusIconAtlas } from "../tokens/status-icons";
import { NOTE_RADIUS_PX } from "./note-geometry";
import { NOTE_ICON_COMPONENTS } from "./note-icons";
import {
	isNoteVisible,
	type NoteFog,
	type NoteViewer,
	noteFogState,
} from "./note-visibility";

/** 图标在圆底内的边长占比 */
const ICON_RATIO = 1.15;
/** GM 看到的隐藏笔记透明度 */
const HIDDEN_ALPHA = 0.5;
/** 点按（而不是拖动平移）的位移上限（屏幕像素） */
const TAP_SLOP_PX = 8;

interface NoteViewEnv {
	colors: MapColorResolver;
	icons: StatusIconAtlas;
	fontFamily: string;
	textResolution: number;
	onActivate(id: string, position: MapPoint): void;
	/** 当前是否应响应点击（选择模式下点笔记打开它） */
	canActivate(): boolean;
}

interface NoteViewState {
	doc: SceneDoc<"notes">;
	position: MapPoint;
	selected: boolean;
	visible: boolean;
	isGm: boolean;
}

/** 一条笔记的显示对象：圆底 + 图标 + 标题牌；大小恒定为屏幕像素（随缩放反向缩放） */
export class NoteView {
	readonly root = new Container({ label: "note" });
	private readonly body = batchedGraphics();
	private readonly icon = new Sprite();
	private readonly labelBox = batchedGraphics();
	private readonly label: Text;
	private state: NoteViewState | null = null;
	private downAt: MapPoint | null = null;

	constructor(private readonly env: NoteViewEnv) {
		this.icon.anchor.set(0.5);
		this.icon.visible = false;
		this.label = new Text({
			text: "",
			style: { fontFamily: env.fontFamily, fontSize: 12, fontWeight: "600" },
		});
		this.label.anchor.set(0.5, 0);
		this.label.resolution = env.textResolution;
		this.root.addChild(this.body, this.icon, this.labelBox, this.label);
		this.root.eventMode = "static";
		this.root.cursor = "pointer";
		this.root.on("pointerdown", (event) => {
			this.downAt = { x: event.global.x, y: event.global.y };
		});
		this.root.on("pointerup", (event) => {
			const down = this.downAt;
			this.downAt = null;
			const id = this.state?.doc.id;
			if (
				down &&
				id !== undefined && this.state &&
				this.env.canActivate() &&
				Math.hypot(event.global.x - down.x, event.global.y - down.y) <= TAP_SLOP_PX
			) {
				this.env.onActivate(id, this.state.position);
			}
		});
		this.root.on("pointerupoutside", () => {
			this.downAt = null;
		});
	}

	setScale(scale: number): void {
		this.root.scale.set(1 / Math.max(0.0001, scale));
	}

	render(state: NoteViewState): void {
		this.state = state;
		const { doc } = state;
		this.root.visible = state.visible;
		this.root.position.set(state.position.x, state.position.y);
		this.root.alpha = doc.hidden && state.isGm ? HIDDEN_ALPHA : 1;
		this.root.zIndex = doc.sort;
		const { colors } = this.env;
		const plate = colors.get("plate");
		const ink = colors.get("plateText");
		const border = state.selected ? colors.get("selection") : ink;
		const radius = NOTE_RADIUS_PX;
		this.body
			.clear()
			.circle(0, 0, radius)
			.fill({ color: plate.color, alpha: 0.95 })
			.stroke({
				width: state.selected ? 3 : 1.5,
				color: border.color,
				alpha: state.selected ? 1 : 0.55,
			});
		if (doc.handoutId !== null) {
			// 关联情报的小圆点：点击会打开情报
			this.body
				.circle(radius * 0.72, -radius * 0.72, 5)
				.fill({ color: colors.get("toneAccent").color })
				.stroke({ width: 1.5, color: plate.color });
		}
		const texture = this.env.icons.get(NOTE_ICON_COMPONENTS[doc.icon]);
		this.icon.visible = texture !== null;
		if (texture) {
			this.icon.texture = texture;
			this.icon.width = radius * ICON_RATIO;
			this.icon.height = radius * ICON_RATIO;
			this.icon.tint = ink.color;
		}
		const text = doc.label.trim();
		this.label.visible = text !== "";
		this.labelBox.visible = text !== "";
		if (text !== "") {
			this.label.text = text;
			this.label.style.fill = ink.color;
			this.label.position.set(0, radius + 5);
			const padX = 6;
			const padY = 2;
			this.labelBox
				.clear()
				.roundRect(
					-this.label.width / 2 - padX,
					radius + 5 - padY,
					this.label.width + padX * 2,
					this.label.height + padY * 2,
					6,
				)
				.fill({ color: plate.color, alpha: 0.88 });
		}
	}

	destroy(): void {
		this.root.destroy({ children: true });
	}
}

export interface NoteRendererDeps {
	settings: NoteSettings;
	overrides: LocalOverrides<MapPoint>;
	/** 当前查看者（GM / 已获授的情报）；返回值变化时调用 `subscribe` 的回调 */
	viewer: {
		get(): NoteViewer;
		subscribe(listener: () => void): () => void;
	};
}

/** 笔记图层渲染器。服务端已按情报发放范围过滤；这里再按查看者做一次显示层防御。 */
export class NoteLayerRenderer extends DocLayerRenderer<"notes", NoteView> {
	protected readonly collection = "notes" as const;
	private env!: NoteViewEnv;
	private icons!: StatusIconAtlas;
	private scale = 1;
	private selectedId: string | null = null;
	private fogCache: {
		reveals: readonly SceneDoc<"fogReveals">[];
		enabled: boolean;
		fog: NoteFog;
	} | null = null;

	constructor(private readonly deps: NoteRendererDeps) {
		super();
	}

	override mount(ctx: MapRenderContext): void {
		const { engine, bag } = ctx;
		this.icons = new StatusIconAtlas(() => this.refreshAll());
		this.scale = engine.getView().scale;
		this.selectedId = this.deps.settings.selectedId;
		this.env = {
			colors: engine.colors,
			icons: this.icons,
			fontFamily: getComputedStyle(engine.canvas).fontFamily || "sans-serif",
			textResolution: Math.min(4, engine.resolution * 2),
			onActivate: (id, position) => {
				if (engine.canSeeWorld(position)) this.deps.settings.requestOpen(id);
			},
			canActivate: () => engine.toolMode === "select",
		};
		super.mount(ctx);
		bag.add(
			this.deps.settings.subscribe(() => {
				if (this.deps.settings.selectedId !== this.selectedId) {
					const previous = this.selectedId;
					this.selectedId = this.deps.settings.selectedId;
					this.refresh(previous);
					this.refresh(this.selectedId);
				}
			}),
		);
		bag.add(this.deps.viewer.subscribe(() => this.refreshAll()));
		bag.add(
			this.deps.overrides.subscribe((id) => {
				this.refresh(id);
			}),
		);
		bag.add(engine.colors.onChange(() => this.refreshAll()));
		bag.add(
			ctx.store.subscribe((change) => {
				if (
					change.type === "access" ||
					change.type === "config" ||
					(change.type === "docs" && change.collection === "fogReveals")
				) {
					// 迷雾揭开 / 遮蔽或开关变化会改变哪些笔记落在雾里
					this.refreshAll();
				}
			}),
		);
		bag.add(() => this.icons.destroy());
	}

	onViewChanged(view: MapViewInfo): void {
		if (view.view.scale === this.scale) {
			return;
		}
		this.scale = view.view.scale;
		for (const noteView of this.views.values()) {
			noteView.setScale(this.scale);
		}
	}

	/** 当前迷雾状态；按迷雾文档与开关缓存，避免每条笔记重算 */
	private fogState(): NoteFog {
		const { store } = this.ctx;
		const reveals = store.getDocs("fogReveals");
		const enabled = store.getMapConfig()?.fog.enabled ?? false;
		if (
			this.fogCache?.reveals !== reveals ||
			this.fogCache.enabled !== enabled
		) {
			this.fogCache = { reveals, enabled, fog: noteFogState(enabled, reveals) };
		}
		return this.fogCache.fog;
	}

	private stateFor(doc: SceneDoc<"notes">): NoteViewState {
		return {
			doc,
			position: this.deps.overrides.get(doc.id) ?? { x: doc.x, y: doc.y },
			selected: doc.id === this.selectedId,
			visible: isNoteVisible(doc, this.deps.viewer.get(), this.fogState()),
			isGm: this.ctx.store.permissions.isGm,
		};
	}

	private refresh(id: string | null): void {
		if (id === null) {
			return;
		}
		// 笔记查看权限、设置与拖动覆盖来自外部订阅，引擎看不到这些变化
		this.ctx.engine.invalidate();
		const view = this.views.get(id);
		const doc = this.ctx.store.getDoc("notes", id);
		if (view && doc) {
			view.render(this.stateFor(doc));
		}
	}

	private refreshAll(): void {
		for (const id of this.views.keys()) {
			this.refresh(id);
		}
	}

	protected createView(doc: SceneDoc<"notes">): NoteView {
		const view = new NoteView(this.env);
		view.setScale(this.scale);
		this.ctx.layer.addChild(view.root);
		view.render(this.stateFor(doc));
		return view;
	}

	protected updateView(view: NoteView, doc: SceneDoc<"notes">): void {
		this.deps.overrides.resolveIfReached(doc.id, { x: doc.x, y: doc.y });
		view.render(this.stateFor(doc));
	}

	protected destroyView(view: NoteView): void {
		view.destroy();
	}
}
