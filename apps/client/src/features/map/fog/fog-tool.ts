/**
 * 迷雾工具（`fog` 模式，仅 GM）：用多边形、矩形或画笔「揭开」/「遮蔽」。
 *
 * - 矩形 / 画笔：拖动绘制，松手后提交；画笔笔划拆成若干胶囊多边形（见 `fog-geometry`）。
 * - 多边形：逐点点按添加顶点，点回首个顶点、双击、Enter 或面板上的「完成」闭合，Backspace 撤销上一点。
 *
 * 每个多边形一条 `fogReveals` 文档，顺序即语义（见 `fog-compose`）。
 * 权限只做客户端门控，最终裁决在服务端。本文件不依赖 Pixi 运行时，便于单测。
 */
import type { MapPoint } from "@cogm/shared";
import { FreehandSampler } from "../drawings/freehand";
import { isClosingClick } from "../drawings/shapes";
import type { MapLayerId } from "../engine/layers";
import type { MapEngine } from "../engine/map-engine";
import type { MapPointerEvent, MapTool } from "../engine/tools";
import type { FogSettings } from "../scene-tools/settings";
import {
	applyElementSelection,
	pickFogRevealAt,
	type SelectableElement,
	type SelectableElements,
} from "../selection/element-picker";
import type { SceneDocStore } from "../store/scene-doc-store";
import {
	appendVertex,
	brushRadiusPx,
	brushToPolygons,
	isValidFogPolygon,
	MAX_FOG_POLYGON_COORDS,
	rectPolygon,
} from "./fog-geometry";

export type FogToolEngine = Pick<
	MapEngine,
	"config" | "getView" | "reportCommandError" | "setSelection" | "setToolMode"
> & {
	getHiddenLayers?(): readonly MapLayerId[];
};

export type FogToolStore = Pick<
	SceneDocStore,
	"create" | "remove" | "getDocs" | "permissions"
>;

/** 草稿预览（Pixi 实现见 `fog-overlay.ts`）；`null` 清空 */
export interface FogOverlay {
	show(
		draft: {
			mode: "reveal" | "hide";
			/** 已成形的预览多边形（矩形、画笔胶囊） */
			polygons: readonly (readonly number[])[];
			/** 多边形工具：已确认的顶点与橡皮筋终点 */
			vertices?: readonly number[];
			cursor?: MapPoint | null;
			/** 画笔光标圈 */
			ring?: { center: MapPoint; radius: number } | null;
		} | null,
	): void;
	destroy?(): void;
}

export interface FogToolDeps {
	engine: FogToolEngine;
	store: FogToolStore;
	settings: FogSettings;
	overlay: FogOverlay;
	elements?: SelectableElements;
	now?: () => number;
}

const PICK_RADIUS_PX = 10;
const MIN_DRAG_PX = 6;
const DOUBLE_TAP_MS = 350;
const DOUBLE_TAP_PX = 18;
/** 多边形最多顶点数（schema 上限的一半坐标数） */
const MAX_VERTICES = MAX_FOG_POLYGON_COORDS / 2;

type Gesture =
	| { kind: "rect"; pointerId: number; start: MapPoint; end: MapPoint }
	| { kind: "brush"; pointerId: number; sampler: FreehandSampler };

export class FogTool implements MapTool {
	private gesture: Gesture | null = null;
	private vertices: number[] = [];
	private cursor: MapPoint | null = null;
	private lastTap: { at: number; screen: MapPoint } | null = null;

	constructor(private readonly deps: FogToolDeps) {}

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
		this.deps.settings.update({ selectedId: null });
		this.deps.settings.bind(null);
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

	private get canEdit(): boolean {
		return this.deps.store.permissions.canCreate("fogReveals");
	}

	private brushRadius(): number {
		return brushRadiusPx(
			this.deps.settings.brushCells,
			this.deps.engine.config.grid.size,
		);
	}

	private clearSelected(): void {
		if (this.deps.settings.selectedId !== null) {
			this.deps.settings.update({ selectedId: null });
		}
	}

	private fogRevealAt(point: MapPoint): SelectableElement | null {
		if (!this.deps.engine.config.fog.enabled) {
			return null;
		}
		if ((this.deps.engine.getHiddenLayers?.() ?? []).includes("fog")) {
			return null;
		}
		const doc = pickFogRevealAt(this.deps.store.getDocs("fogReveals"), point);
		return doc ? { collection: "fogReveals", id: doc.id } : null;
	}

	private selectAt(point: MapPoint): boolean {
		const { elements, engine } = this.deps;
		if (!elements) {
			return false;
		}
		const picked = elements.pick(point) ?? this.fogRevealAt(point);
		if (!picked) {
			return false;
		}
		applyElementSelection(engine, elements, picked);
		return true;
	}

	getCursor(): string {
		return this.canEdit ? "crosshair" : "";
	}

	// ---------- 指针 ----------

	onPointerDown(event: MapPointerEvent): boolean {
		if (event.button !== 0 || !event.isPrimary || !this.canEdit) {
			return false;
		}
		const { shape } = this.deps.settings;
		if (shape === "rect") {
			this.clearSelected();
			this.gesture = {
				kind: "rect",
				pointerId: event.pointerId,
				start: event.world,
				end: event.world,
			};
			this.preview(event.world);
			return true;
		}
		if (shape === "brush") {
			this.clearSelected();
			const sampler = new FreehandSampler(Math.max(1, this.brushRadius() / 4));
			sampler.start(event.world);
			this.gesture = { kind: "brush", pointerId: event.pointerId, sampler };
			this.preview(event.world);
			return true;
		}
		return false;
	}

	onPointerMove(event: MapPointerEvent): void {
		const gesture = this.gesture;
		if (!gesture) {
			if (!this.canEdit || event.pointerType === "touch") {
				return;
			}
			if (this.deps.settings.shape === "polygon" && this.vertices.length > 0) {
				this.cursor = event.world;
				this.preview(event.world);
			} else if (this.deps.settings.shape === "brush") {
				this.preview(event.world);
			}
			return;
		}
		if (event.pointerId !== gesture.pointerId) {
			return;
		}
		if (gesture.kind === "rect") {
			gesture.end = event.world;
		} else {
			gesture.sampler.add(event.world);
		}
		this.preview(event.world);
	}

	onPointerUp(event: MapPointerEvent): void {
		const gesture = this.gesture;
		this.gesture = null;
		if (!gesture) {
			return;
		}
		const polygons: number[][] = [];
		if (gesture.kind === "rect") {
			const polygon = rectPolygon(gesture.start, event.world);
			const dragged =
				Math.abs(event.world.x - gesture.start.x) >= this.px(MIN_DRAG_PX) &&
				Math.abs(event.world.y - gesture.start.y) >= this.px(MIN_DRAG_PX);
			if (!dragged) {
				this.clearPreview();
				this.selectAt(event.world);
				return;
			}
			polygons.push(polygon);
		} else {
			gesture.sampler.add(event.world);
			polygons.push(
				...brushToPolygons(gesture.sampler.coords, this.brushRadius()),
			);
		}
		this.commit(polygons);
	}

	onPointerCancel(): void {
		this.gesture = null;
		this.clearPreview();
	}

	onTap(event: MapPointerEvent): void {
		if (!this.canEdit) {
			return;
		}
		const { shape } = this.deps.settings;
		if (shape === "polygon") {
			this.clearSelected();
			this.addVertex(event);
		} else if (shape === "brush") {
			this.clearSelected();
			// 点按一下 = 一个圆
			this.commit(brushToPolygons([event.world.x, event.world.y], this.brushRadius()));
		}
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
		if (
			this.vertices.length >= 6 &&
			(doubleTap || isClosingClick(this.vertices, event.world, this.px(PICK_RADIUS_PX)))
		) {
			this.finishPolygon();
			return;
		}
		if (doubleTap || this.vertices.length / 2 >= MAX_VERTICES) {
			return;
		}
		this.vertices = appendVertex(this.vertices, event.world, this.px(2));
		this.cursor = event.world;
		this.deps.settings.setPendingVertices(this.vertices.length / 2);
		this.preview(event.world);
	}

	finishPolygon(): void {
		const vertices = this.vertices;
		this.vertices = [];
		this.cursor = null;
		this.lastTap = null;
		this.deps.settings.setPendingVertices(0);
		this.commit(isValidFogPolygon(vertices) ? [vertices] : []);
	}

	cancelDraft(): void {
		this.gesture = null;
		this.vertices = [];
		this.cursor = null;
		this.lastTap = null;
		this.deps.settings.setPendingVertices(0);
		this.clearPreview();
	}

	removeSelected(): void {
		const { store, settings, engine } = this.deps;
		const id = settings.selectedId;
		if (id === null || !this.canEdit) {
			return;
		}
		settings.update({ selectedId: null });
		if (!store.getDocs("fogReveals").some((doc) => doc.id === id)) {
			return;
		}
		store
			.remove("fogReveals", [id])
			.catch((error: unknown) => engine.reportCommandError(error));
	}

	// ---------- 预览与提交 ----------

	private preview(pointer: MapPoint): void {
		const { settings } = this.deps;
		const mode = settings.operation;
		const gesture = this.gesture;
		const polygons: number[][] = [];
		if (gesture?.kind === "rect") {
			polygons.push(rectPolygon(gesture.start, gesture.end));
		} else if (gesture?.kind === "brush") {
			polygons.push(...brushToPolygons(gesture.sampler.coords, this.brushRadius()));
		}
		this.deps.overlay.show({
			mode,
			polygons,
			...(this.vertices.length > 0
				? { vertices: this.vertices, cursor: this.cursor }
				: {}),
			ring:
				settings.shape === "brush"
					? { center: pointer, radius: this.brushRadius() }
					: null,
		});
	}

	private clearPreview(): void {
		this.deps.overlay.show(null);
	}

	private commit(polygons: readonly number[][]): void {
		const valid = polygons.filter((polygon) => isValidFogPolygon(polygon));
		if (valid.length === 0) {
			this.clearPreview();
			return;
		}
		const { store, engine, settings } = this.deps;
		store
			.create(
				"fogReveals",
				valid.map((polygon) => ({ mode: settings.operation, polygon })),
			)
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
			if (settings.shape === "polygon" && this.vertices.length > 0) {
				this.vertices = this.vertices.slice(0, -2);
				settings.setPendingVertices(this.vertices.length / 2);
				if (this.cursor) {
					this.preview(this.cursor);
				}
				return true;
			}
			if (this.canEdit && settings.selectedId !== null) {
				this.removeSelected();
				return true;
			}
		}
		return false;
	}
}
