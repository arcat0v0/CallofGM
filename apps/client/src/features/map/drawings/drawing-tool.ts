/**
 * 绘图工具（`drawing` 模式）：手绘、矩形、椭圆、多边形、文字，以及「选取」（点中自己的绘图以便删除）。
 *
 * - 手绘 / 矩形 / 椭圆：左键拖动绘制（工具接管手势），松手后一次 `scene-doc:create`；
 *   矩形与椭圆按住 Shift 约束为正方 / 正圆，按住 Alt 以起点为中心。
 * - 多边形：逐点点按添加顶点（拖动仍是平移），点回首个顶点、双击、Enter 或面板上的「完成」闭合；右键点按或 Backspace 撤销上一点。
 * - 文字：面板里输入内容后点按地图放置。
 * - 选取：点按选中绘图（只能选自己能删除的），Delete / Backspace 删除。
 *
 * 权限只做客户端门控（`SceneDocPermissions`），最终裁决在服务端；失败经 `reportCommandError` 提示。
 * 本文件不依赖 Pixi 运行时，引擎、存储与预览层经窄接口注入，便于单测。
 */
import type { MapPoint } from "@cogm/shared";
import type { MapEngine } from "../engine/map-engine";
import type { MapPointerEvent, MapTool } from "../engine/tools";
import type { DrawingSettings } from "../scene-tools/settings";
import {
	applyElementSelection,
	type SelectableElements,
} from "../selection/element-picker";
import type { SceneDocStore } from "../store/scene-doc-store";
import {
	buildDrawingInput,
	type DrawingDefaultColors,
	styleFromSettings,
} from "./drawing-input";
import { FreehandSampler } from "./freehand";
import type { DrawingPaint } from "./drawing-paint";
import {
	cornerPoints,
	type DrawingDoc,
	isClosingClick,
	isDegenerateCorner,
	isValidPolygonPoints,
	pickTopDrawing,
} from "./shapes";

export type DrawingToolEngine = Pick<
	MapEngine,
	"getView" | "reportCommandError" | "setSelection" | "setToolMode"
>;

export type DrawingToolStore = Pick<
	SceneDocStore,
	"getDocs" | "create" | "remove" | "permissions"
>;

/** 草稿预览层（Pixi 实现见 `drawing-overlay.ts`）；`null` 清空 */
export interface DrawingOverlay {
	show(
		draft: {
			paint: DrawingPaint | null;
			/** 多边形绘制中的顶点（含已确认的）与橡皮筋终点 */
			vertices?: readonly number[];
			cursor?: MapPoint | null;
		} | null,
	): void;
	destroy?(): void;
}

export interface DrawingToolDeps {
	engine: DrawingToolEngine;
	store: DrawingToolStore;
	settings: DrawingSettings;
	overlay: DrawingOverlay;
	/** 设置里没选色时使用的主题色（已解析成 #rrggbb） */
	defaultColors: () => DrawingDefaultColors;
	elements?: SelectableElements;
	now?: () => number;
}

/** 点选与闭合判定的屏幕像素半径 */
const PICK_RADIUS_PX = 10;
/** 低于它的拖动当作误触（场景像素 = 屏幕像素 / 缩放） */
const MIN_DRAG_PX = 4;
/** 双击判定窗口（毫秒）与距离（屏幕像素） */
const DOUBLE_TAP_MS = 350;
const DOUBLE_TAP_PX = 18;

type Gesture =
	| { kind: "freehand"; pointerId: number; sampler: FreehandSampler }
	| { kind: "corner"; pointerId: number; shape: "rect" | "ellipse"; start: MapPoint; end: MapPoint };

export class DrawingTool implements MapTool {
	private gesture: Gesture | null = null;
	private vertices: number[] = [];
	private cursor: MapPoint | null = null;
	private lastTap: { at: number; screen: MapPoint } | null = null;

	constructor(private readonly deps: DrawingToolDeps) {}

	activate(): void {
		this.deps.settings.bind({
			finish: () => this.finishPolygon(),
			cancel: () => this.cancelDraft(),
			remove: () => this.removeSelected(),
		});
		this.deps.settings.setPendingVertices(0);
	}

	deactivate(): void {
		this.cancelDraft();
		this.deps.settings.bind(null);
		this.deps.settings.update({ selectedId: null });
	}

	destroy(): void {
		this.deps.overlay.destroy?.();
	}

	// ---------- 辅助 ----------

	private get scale(): number {
		return Math.max(0.0001, this.deps.engine.getView().scale);
	}

	private px(screenPixels: number): number {
		return screenPixels / this.scale;
	}

	private get canDraw(): boolean {
		return this.deps.store.permissions.canCreate("drawings");
	}

	private style() {
		return styleFromSettings(this.deps.settings, this.deps.defaultColors());
	}

	private hiddenFlag(): boolean {
		return this.deps.settings.hidden && this.deps.store.permissions.isGm;
	}

	getCursor(): string {
		return this.deps.settings.shape === "select" ? "pointer" : this.canDraw ? "crosshair" : "";
	}

	// ---------- 指针 ----------

	onPointerDown(event: MapPointerEvent): boolean {
		if (event.button !== 0 || !event.isPrimary || !this.canDraw) {
			return false;
		}
		const { shape } = this.deps.settings;
		if (shape === "freehand") {
			const sampler = new FreehandSampler(Math.max(1, this.px(2)));
			sampler.start(event.world);
			this.gesture = { kind: "freehand", pointerId: event.pointerId, sampler };
			this.preview();
			return true;
		}
		if (shape === "rect" || shape === "ellipse") {
			this.gesture = {
				kind: "corner",
				pointerId: event.pointerId,
				shape,
				start: event.world,
				end: event.world,
			};
			this.preview(event);
			return true;
		}
		// 多边形 / 文字 / 选取靠点按，拖动仍然平移
		return false;
	}

	onPointerMove(event: MapPointerEvent): void {
		const gesture = this.gesture;
		if (!gesture) {
			if (
				this.deps.settings.shape === "polygon" &&
				this.vertices.length > 0 &&
				(event.buttons & 6) === 0
			) {
				this.cursor = event.world;
				this.preview();
			}
			return;
		}
		if (event.pointerId !== gesture.pointerId) {
			return;
		}
		if (gesture.kind === "freehand") {
			if (gesture.sampler.add(event.world)) {
				this.preview();
			}
		} else {
			gesture.end = event.world;
			this.preview(event);
		}
	}

	onPointerUp(event: MapPointerEvent): void {
		const gesture = this.gesture;
		this.gesture = null;
		if (!gesture) {
			return;
		}
		if (gesture.kind === "freehand") {
			gesture.sampler.add(event.world);
			if (gesture.sampler.isStroke) {
				const style = this.style();
				const points = gesture.sampler.finish(Math.max(0.5, style.stroke.width * 0.3));
				this.commit(buildDrawingInput("freehand", points, style, { hidden: this.hiddenFlag() }));
			} else {
				this.clearPreview();
				this.selectElementAt(event.world);
			}
			return;
		}
		const points = cornerPoints(gesture.start, event.world, {
			equal: event.shiftKey,
			fromCenter: event.altKey,
		});
		if (isDegenerateCorner(points, this.px(MIN_DRAG_PX))) {
			this.clearPreview();
			this.selectElementAt(event.world);
			return;
		}
		this.commit(
			buildDrawingInput(gesture.shape, points, this.style(), { hidden: this.hiddenFlag() }),
		);
	}

	onPointerCancel(): void {
		this.gesture = null;
		this.clearPreview();
	}

	onTap(event: MapPointerEvent): void {
		const { shape } = this.deps.settings;
		if (event.button === 2) {
			if (shape === "polygon" && this.canDraw) {
				this.undoPolygonVertex();
			}
			return;
		}
		if (event.button !== 0) {
			return;
		}
		if (this.vertices.length === 0 && this.selectElementAt(event.world)) {
			return;
		}
		if (shape === "select") {
			if (this.deps.elements) {
				this.deps.settings.update({ selectedId: null });
			} else {
				this.selectAt(event.world);
			}
		} else if (shape === "polygon" && this.canDraw) {
			this.addVertex(event);
		} else if (shape === "text" && this.canDraw) {
			this.placeText(event.world);
		}
	}

	private selectElementAt(point: MapPoint): boolean {
		const { elements, engine } = this.deps;
		if (!elements) {
			return false;
		}
		const picked = elements.pick(point);
		if (!picked) {
			return false;
		}
		applyElementSelection(engine, elements, picked);
		return true;
	}

	// ---------- 选取 ----------

	private selectAt(point: MapPoint): void {
		const { store, settings } = this.deps;
		const own = store
			.getDocs("drawings")
			.filter((doc) => store.permissions.canDelete("drawings", doc));
		const hit = pickTopDrawing(own, point, this.px(PICK_RADIUS_PX));
		settings.update({ selectedId: hit?.id ?? null });
	}

	/** 删除选中的绘图（面板按钮与键盘共用） */
	removeSelected(): void {
		const { store, settings, engine } = this.deps;
		const id = settings.selectedId;
		if (id === null) {
			return;
		}
		const doc = store.getDocs("drawings").find((item) => item.id === id);
		if (!doc || !store.permissions.canDelete("drawings", doc)) {
			return;
		}
		settings.update({ selectedId: null });
		store.remove("drawings", [id]).catch((error: unknown) => engine.reportCommandError(error));
	}

	// ---------- 多边形 ----------

	private addVertex(event: MapPointerEvent): void {
		const now = (this.deps.now ?? Date.now)();
		const doubleTap =
			this.lastTap !== null &&
			now - this.lastTap.at <= DOUBLE_TAP_MS &&
			Math.hypot(
				event.screen.x - this.lastTap.screen.x,
				event.screen.y - this.lastTap.screen.y,
			) <= DOUBLE_TAP_PX;
		this.lastTap = { at: now, screen: event.screen };
		if (this.vertices.length >= 6 && (doubleTap || isClosingClick(this.vertices, event.world, this.px(PICK_RADIUS_PX)))) {
			this.finishPolygon();
			return;
		}
		if (doubleTap) {
			return;
		}
		this.vertices = [...this.vertices, event.world.x, event.world.y];
		this.cursor = event.world;
		this.deps.settings.setPendingVertices(this.vertices.length / 2);
		this.preview();
	}

	private undoPolygonVertex(): boolean {
		if (this.vertices.length === 0) {
			return false;
		}
		this.vertices = this.vertices.slice(0, -2);
		this.lastTap = null;
		if (this.vertices.length === 0) {
			this.cursor = null;
		}
		this.deps.settings.setPendingVertices(this.vertices.length / 2);
		this.preview();
		return true;
	}

	finishPolygon(): void {
		const vertices = this.vertices;
		this.vertices = [];
		this.cursor = null;
		this.lastTap = null;
		this.deps.settings.setPendingVertices(0);
		if (!isValidPolygonPoints(vertices)) {
			this.clearPreview();
			return;
		}
		this.commit(buildDrawingInput("polygon", vertices, this.style(), { hidden: this.hiddenFlag() }));
	}

	cancelDraft(): void {
		this.gesture = null;
		this.vertices = [];
		this.cursor = null;
		this.lastTap = null;
		this.deps.settings.setPendingVertices(0);
		this.clearPreview();
	}

	// ---------- 文字 ----------

	private placeText(point: MapPoint): void {
		const { settings } = this.deps;
		const text = settings.text.trim();
		if (text === "") {
			return;
		}
		this.commit(
			buildDrawingInput("text", [point.x, point.y], this.style(), {
				text,
				fontSize: settings.fontSize,
				hidden: this.hiddenFlag(),
			}),
		);
	}

	// ---------- 预览与提交 ----------

	private paintFor(): DrawingPaint | null {
		const gesture = this.gesture;
		const style = this.style();
		if (gesture?.kind === "freehand") {
			return { type: "freehand", points: [...gesture.sampler.coords], ...style };
		}
		if (gesture?.kind === "corner") {
			return { type: gesture.shape, points: [...cornerPoints(gesture.start, gesture.end)], ...style };
		}
		return null;
	}

	private preview(event?: MapPointerEvent): void {
		const gesture = this.gesture;
		let paint = this.paintFor();
		if (gesture?.kind === "corner" && event) {
			paint = {
				type: gesture.shape,
				points: [
					...cornerPoints(gesture.start, gesture.end, {
						equal: event.shiftKey,
						fromCenter: event.altKey,
					}),
				],
				...this.style(),
			};
		}
		if (this.vertices.length > 0) {
			this.deps.overlay.show({
				paint: { type: "polygon", points: [...this.vertices], ...this.style() },
				vertices: this.vertices,
				cursor: this.cursor,
			});
			return;
		}
		this.deps.overlay.show(paint ? { paint } : null);
	}

	private clearPreview(): void {
		this.deps.overlay.show(null);
	}

	private commit(input: ReturnType<typeof buildDrawingInput>): void {
		const { store, engine } = this.deps;
		store
			.create("drawings", [input])
			.catch((error: unknown) => engine.reportCommandError(error))
			.finally(() => this.clearPreview());
	}

	// ---------- 键盘 ----------

	onKeyDown(event: KeyboardEvent): boolean {
		const { settings } = this.deps;
		if (event.key === "Escape") {
			if (this.gesture || this.vertices.length > 0) {
				this.cancelDraft();
			} else {
				settings.update({ selectedId: null });
			}
			return true;
		}
		if (event.key === "Enter" && settings.shape === "polygon") {
			this.finishPolygon();
			return true;
		}
		if (event.key === "Backspace" || event.key === "Delete") {
			if (settings.shape === "polygon" && this.undoPolygonVertex()) {
				return true;
			}
			if (settings.selectedId !== null) {
				this.removeSelected();
				return true;
			}
		}
		return false;
	}
}

export type { DrawingDoc };
