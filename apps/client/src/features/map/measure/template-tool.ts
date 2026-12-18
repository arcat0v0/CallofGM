/**
 * 模板工具（`template` 模式）：放置圆 / 锥 / 线 / 矩形测量模板。
 *
 * 鼠标：
 * - 悬停显示预览（原点吸附格心 / 格顶点，Shift 临时取反），预览高亮被覆盖的格与 token；
 * - 滚轮旋转朝向（15 度一档，Shift+滚轮 1 度一档；Ctrl+滚轮仍是缩放；圆没有朝向，滚轮照常缩放）；
 * - 左键点一下按面板参数放置；按住拖动则以按下点为原点、拖到的位置定朝向与长度，抬起放置；
 * - 点已有模板（任意位置或起点把手）选中它（面板改为编辑），拖动可移动模板；Delete 删除选中的模板；右键 / Esc 取消。
 *
 * 触屏：点一下空白处放下待确认的预览，拖动形状远端的圆形把手旋转 / 拉伸，
 * 在面板里点「放置」确认（空白处拖动仍然平移）。
 *
 * 放置成功后放置者的目标会设为被覆盖的 token。权限只做客户端门控（`template-permissions`），
 * 最终裁决在服务端。本文件不依赖 Pixi 运行时，引擎 / 存储 / 预览端经窄接口注入，便于单测。
 */
import {
	type MapGrid,
	type MapPoint,
	type MeasurementPolicy,
	type TemplateGeometry,
} from "@cogm/shared";
import type { MapEngine } from "../engine/map-engine";
import type { MapPointerEvent, MapTool } from "../engine/tools";
import {
	applyElementSelection,
	type SelectableElements,
} from "../selection/element-picker";
import type { SceneDocStore } from "../store/scene-doc-store";
import { createMeasureContext, type MeasureContext } from "./measure-context";
import { effectiveSnap } from "./ruler-model";
import {
	aimTemplate,
	pickTemplateOrigin,
	pickTemplateShape,
	rotateDirection,
	snapTemplateOrigin,
	templateTip,
	withinRadius,
} from "./template-geometry";
import { buildTemplatePreview } from "./template-model";
import {
	paramsToGeometry,
	type TemplateParams,
	usesDirection,
} from "./template-params";
import {
	canEditTemplate,
	canPlaceTemplate,
	canRemoveTemplate,
	type TemplateDoc,
} from "./template-permissions";
import {
	placeTemplate,
	removeTemplate,
	type TemplateActionDeps,
	updateTemplate,
} from "./template-actions";
import type { TemplatePreviewSink } from "./template-preview-overlay";
import type { TemplateSettings } from "./template-settings";

export type TemplateToolEngine = Pick<
	MapEngine,
	"config" | "getView" | "setTargets" | "setSelection" | "setToolMode"
> & { events: Pick<MapEngine["events"], "on"> };

export type TemplateToolStore = Pick<
	SceneDocStore,
	| "getDocs"
	| "getDoc"
	| "create"
	| "update"
	| "remove"
	| "permissions"
	| "subscribe"
>;

export interface TemplateToolDeps {
	engine: TemplateToolEngine;
	store: TemplateToolStore;
	settings: TemplateSettings;
	getPolicy: () => MeasurementPolicy | null;
	preview: TemplatePreviewSink;
	/** 面板未指定颜色时使用的 `#rrggbb`（从当前主题解析） */
	fallbackColor: () => string;
	onError: (error: unknown) => void;
	/** 接收滚轮旋转的元素（画布的宿主）；没有则不监听滚轮 */
	wheelHost?: EventTarget | null;
	elements?: SelectableElements;
}

/** 起点把手的命中半径（屏幕像素） */
export const HANDLE_HIT_MOUSE_PX = 14;
export const HANDLE_HIT_TOUCH_PX = 26;
/** 拖动判定阈值（屏幕像素） */
export const TEMPLATE_SLOP_MOUSE_PX = 4;
export const TEMPLATE_SLOP_TOUCH_PX = 10;

type Gesture =
	| {
			kind: "place";
			pointerId: number;
			pointerType: MapPointerEvent["pointerType"];
			startScreen: MapPoint;
			origin: MapPoint;
			geometry: TemplateGeometry;
			moved: boolean;
	  }
	| {
			kind: "aim";
			pointerId: number;
			origin: MapPoint;
			geometry: TemplateGeometry;
	  }
	| {
			kind: "move";
			pointerId: number;
			pointerType: MapPointerEvent["pointerType"];
			startScreen: MapPoint;
			id: string;
			origin: MapPoint;
			grab: MapPoint;
			moved: boolean;
	  };

export class TemplateTool implements MapTool {
	private gesture: Gesture | null = null;
	/** 鼠标悬停位置（场景坐标）；离开画布或触屏为 null */
	private hover: { world: MapPoint; shift: boolean } | null = null;
	private measureCache: {
		config: unknown;
		policy: MeasurementPolicy | null;
		ctx: MeasureContext;
	} | null = null;
	/** 当前显示的预览签名；null 表示没有显示 */
	private lastPreviewKey: string | null = null;
	private readonly offs: Array<() => void> = [];

	constructor(private readonly deps: TemplateToolDeps) {}

	activate(): void {
		const { engine, store, settings, wheelHost } = this.deps;
		this.offs.push(
			settings.subscribe(() => this.refresh()),
			// 被覆盖的 token 与既有模板随文档变化，权限随席位变化：预览按最新数据重算
			store.subscribe((change) => {
				if (
					change.type !== "docs" ||
					change.collection === "tokens" ||
					change.collection === "templates"
				) {
					this.invalidatePreview();
					this.refresh();
				}
			}),
			engine.events.on("pointer", ({ world }) => {
				if (world === null) {
					this.hover = null;
					this.refresh();
				}
			}),
		);
		if (wheelHost) {
			const onWheel = (event: Event) => this.onWheel(event as WheelEvent);
			// 捕获阶段先于视口的缩放处理；只有真的要旋转时才拦截
			wheelHost.addEventListener("wheel", onWheel, {
				capture: true,
				passive: false,
			});
			this.offs.push(() =>
				wheelHost.removeEventListener("wheel", onWheel, { capture: true }),
			);
		}
		this.refresh();
	}

	deactivate(): void {
		this.teardown();
	}

	destroy(): void {
		this.teardown();
		this.deps.preview.destroy?.();
	}

	private teardown(): void {
		this.gesture = null;
		this.hover = null;
		this.lastPreviewKey = null;
		for (const off of this.offs.splice(0)) {
			off();
		}
		this.deps.settings.setPending(null);
		this.deps.preview.show(null);
	}

	// ---------- 辅助 ----------

	private get measure(): MeasureContext {
		const { engine, getPolicy } = this.deps;
		const policy = getPolicy();
		if (
			this.measureCache?.config !== engine.config ||
			this.measureCache.policy !== policy
		) {
			this.measureCache = {
				config: engine.config,
				policy,
				ctx: createMeasureContext(engine.config, policy),
			};
		}
		return this.measureCache.ctx;
	}

	private get grid(): MapGrid {
		return this.measure.grid;
	}

	private params(): TemplateParams {
		return this.deps.settings.resolve(this.grid, this.deps.fallbackColor());
	}

	private get canPlace(): boolean {
		return canPlaceTemplate(this.deps.store.permissions);
	}

	private handleRadius(pointerType: MapPointerEvent["pointerType"]): number {
		const px = pointerType === "mouse" ? HANDLE_HIT_MOUSE_PX : HANDLE_HIT_TOUCH_PX;
		return px / Math.max(this.deps.engine.getView().scale, 1e-6);
	}

	private hitTemplate(
		world: MapPoint,
		pointerType: MapPointerEvent["pointerType"],
	): TemplateDoc | undefined {
		return pickTemplateOrigin(
			this.deps.store.getDocs("templates"),
			world,
			this.handleRadius(pointerType),
		);
	}

	private hitTemplateShape(world: MapPoint): TemplateDoc | undefined {
		return pickTemplateShape(
			this.deps.store.getDocs("templates"),
			this.grid,
			world,
		);
	}

	private templateAt(world: MapPoint): TemplateDoc | undefined {
		return this.hitTemplate(world, "mouse") ?? this.hitTemplateShape(world);
	}

	private elementAt(world: MapPoint): boolean {
		return this.deps.elements
			? this.deps.elements.pick(world) !== null
			: this.templateAt(world) !== undefined;
	}

	private selectElementAt(world: MapPoint): boolean {
		const { elements, engine } = this.deps;
		if (!elements) {
			return false;
		}
		const picked = elements.pick(world);
		if (!picked) {
			return false;
		}
		this.deps.settings.setPending(null);
		applyElementSelection(engine, elements, picked);
		this.refresh();
		return true;
	}

	private actionDeps(): TemplateActionDeps {
		return {
			engine: this.deps.engine,
			store: this.deps.store,
			onError: this.deps.onError,
		};
	}

	private snapOrigin(world: MapPoint, shift: boolean): MapPoint {
		return snapTemplateOrigin(this.grid, world, effectiveSnap(true, shift));
	}

	getCursor(): string {
		if (!this.canPlace) {
			return "not-allowed";
		}
		if (this.hover && this.elementAt(this.hover.world)) {
			return "pointer";
		}
		return "crosshair";
	}

	// ---------- 预览 ----------

	/** 按当前手势 / 悬停 / 待确认点重算并显示预览；输入没变则不重画 */
	private refresh(): void {
		const { preview, store, settings } = this.deps;
		if (!this.canPlace) {
			this.hidePreview();
			return;
		}
		const grid = this.grid;
		const gesture = this.gesture;
		const snapshot = settings.getSnapshot();
		let geometry: TemplateGeometry | null = null;
		let color = this.params().color;
		let handle = false;

		if (gesture?.kind === "place" || gesture?.kind === "aim") {
			geometry = gesture.geometry;
			handle = gesture.kind === "aim";
		} else if (gesture?.kind === "move") {
			const doc = store.getDoc("templates", gesture.id);
			if (doc) {
				geometry = {
					shape: doc.shape,
					x: gesture.origin.x,
					y: gesture.origin.y,
					distance: doc.distance,
					direction: doc.direction,
					...(doc.shape === "cone" ? { angle: doc.angle } : {}),
					...(doc.shape === "ray" ? { width: doc.width } : {}),
				};
				color = doc.color;
			}
		} else if (snapshot.pending) {
			geometry = paramsToGeometry(this.params(), snapshot.pending);
			handle = true;
		} else if (this.hover && !this.elementAt(this.hover.world)) {
			geometry = paramsToGeometry(
				this.params(),
				this.snapOrigin(this.hover.world, this.hover.shift),
			);
		}
		if (!geometry) {
			this.hidePreview();
			return;
		}
		const key = `${JSON.stringify(geometry)}|${color}|${handle}|${grid.size}`;
		if (key === this.lastPreviewKey) {
			return;
		}
		preview.show({
			model: buildTemplatePreview(
				this.measure,
				geometry,
				store.getDocs("tokens"),
				{ handle },
			),
			color,
		});
		this.lastPreviewKey = key;
	}

	private hidePreview(): void {
		if (this.lastPreviewKey !== null) {
			this.deps.preview.show(null);
			this.lastPreviewKey = null;
		}
	}

	/** 下次 `refresh` 一定重画（输入签名没变但显示内容已过期时用） */
	private invalidatePreview(): void {
		if (this.lastPreviewKey !== null) {
			this.lastPreviewKey = "\u0000";
		}
	}

	// ---------- 指针 ----------

	onPointerDown(event: MapPointerEvent): boolean {
		if (event.button !== 0 || !event.isPrimary) {
			return false;
		}
		const { settings, store } = this.deps;
		const grid = this.grid;

		// 触屏：拖动待确认预览的远端把手
		const pending = settings.getSnapshot().pending;
		if (pending && event.pointerType !== "mouse") {
			const params = this.params();
			const tip = templateTip(grid, paramsToGeometry(params, pending));
			if (withinRadius(tip, event.world, this.handleRadius(event.pointerType))) {
				this.gesture = {
					kind: "aim",
					pointerId: event.pointerId,
					origin: pending,
					geometry: paramsToGeometry(params, pending),
				};
				return true;
			}
		}

		const originHit = this.hitTemplate(event.world, event.pointerType);
		const hit = originHit ?? this.hitTemplateShape(event.world);
		if (hit) {
			settings.setPending(null);
			settings.select(hit.id);
			if (!canEditTemplate(store.permissions, hit)) {
				return false;
			}
			this.gesture = {
				kind: "move",
				pointerId: event.pointerId,
				pointerType: event.pointerType,
				startScreen: event.screen,
				id: hit.id,
				origin: { x: hit.x, y: hit.y },
				grab: originHit
					? { x: 0, y: 0 }
					: { x: event.world.x - hit.x, y: event.world.y - hit.y },
				moved: false,
			};
			return true;
		}

		if (event.pointerType === "mouse") {
			if (!this.canPlace) {
				return false;
			}
			settings.select(null);
			const origin = this.snapOrigin(event.world, event.shiftKey);
			this.gesture = {
				kind: "place",
				pointerId: event.pointerId,
				pointerType: event.pointerType,
				startScreen: event.screen,
				origin,
				geometry: paramsToGeometry(this.params(), origin),
				moved: false,
			};
			this.refresh();
			return true;
		}
		// 触屏：空白处的拖动仍然平移，点按在 `onTap` 里放下预览
		return false;
	}

	onPointerMove(event: MapPointerEvent): void {
		const gesture = this.gesture;
		if (!gesture) {
			if (event.pointerType === "mouse") {
				this.hover = { world: event.world, shift: event.shiftKey };
				this.refresh();
			}
			return;
		}
		if (event.pointerId !== gesture.pointerId) {
			return;
		}
		const snap = effectiveSnap(true, event.shiftKey);
		if (gesture.kind === "aim") {
			gesture.geometry = aimTemplate(
				this.grid,
				gesture.origin,
				event.world,
				this.params(),
				snap,
			);
			this.refresh();
			return;
		}
		if (!gesture.moved) {
			const slop =
				gesture.pointerType === "mouse"
					? TEMPLATE_SLOP_MOUSE_PX
					: TEMPLATE_SLOP_TOUCH_PX;
			const distance = Math.hypot(
				event.screen.x - gesture.startScreen.x,
				event.screen.y - gesture.startScreen.y,
			);
			if (distance <= slop) {
				return;
			}
			gesture.moved = true;
		}
		if (gesture.kind === "place") {
			gesture.geometry = aimTemplate(
				this.grid,
				gesture.origin,
				event.world,
				this.params(),
				snap,
			);
		} else {
			gesture.origin = this.snapOrigin(
				{
					x: event.world.x - gesture.grab.x,
					y: event.world.y - gesture.grab.y,
				},
				event.shiftKey,
			);
		}
		this.refresh();
	}

	onPointerUp(event: MapPointerEvent): void {
		const gesture = this.gesture;
		this.gesture = null;
		if (!gesture) {
			return;
		}
		const { settings, store } = this.deps;
		if (gesture.kind === "aim") {
			const { direction, distance } = gesture.geometry;
			settings.patch({ direction, distance });
			this.refresh();
			return;
		}
		if (gesture.kind === "move") {
			const doc = store.getDoc("templates", gesture.id);
			this.refresh();
			if (
				gesture.moved &&
				doc &&
				(doc.x !== gesture.origin.x || doc.y !== gesture.origin.y)
			) {
				void updateTemplate(this.actionDeps(), doc, {
					x: gesture.origin.x,
					y: gesture.origin.y,
				});
			}
			return;
		}
		// place：点一下用面板参数，拖动过则用拖出来的朝向与长度
		if (!gesture.moved && this.selectElementAt(event.world)) {
			return;
		}
		const geometry = gesture.geometry;
		const params = this.params();
		if (gesture.moved) {
			settings.patch({
				direction: geometry.direction,
				distance: geometry.distance,
			});
		}
		this.hover = { world: event.world, shift: event.shiftKey };
		void placeTemplate(this.actionDeps(), this.measure, geometry, {
			color: params.color,
			angle: params.angle,
			width: params.width,
		});
		this.refresh();
	}

	onPointerCancel(): void {
		this.gesture = null;
		this.refresh();
	}

	/** 触屏点按空白处放下待确认的预览；右键点按取消待确认 / 选中 */
	onTap(event: MapPointerEvent): void {
		const { settings } = this.deps;
		if (event.button === 2) {
			settings.setPending(null);
			settings.select(null);
			return;
		}
		if (event.pointerType === "mouse" || !this.canPlace) {
			return;
		}
		if (this.selectElementAt(event.world)) {
			return;
		}
		settings.select(null);
		settings.setPending(this.snapOrigin(event.world, false));
	}

	// ---------- 滚轮 ----------

	private onWheel(event: WheelEvent): void {
		const { settings } = this.deps;
		const snapshot = settings.getSnapshot();
		if (
			event.ctrlKey ||
			event.metaKey ||
			!this.canPlace ||
			snapshot.selectedId !== null ||
			!usesDirection(snapshot.shape)
		) {
			return;
		}
		// Shift+滚轮在多数浏览器里会把纵向滚动换成横向
		const delta = event.deltaY || event.deltaX;
		if (delta === 0) {
			return;
		}
		event.preventDefault();
		event.stopPropagation();
		settings.patch({
			direction: rotateDirection(snapshot.direction, delta, event.shiftKey),
		});
	}

	// ---------- 键盘 ----------

	onKeyDown(event: KeyboardEvent): boolean {
		const { settings, store } = this.deps;
		const snapshot = settings.getSnapshot();
		if (event.key === "Escape") {
			if (this.gesture) {
				this.gesture = null;
				this.refresh();
				return true;
			}
			if (snapshot.pending) {
				settings.setPending(null);
				return true;
			}
			if (snapshot.selectedId) {
				settings.select(null);
				return true;
			}
			return false;
		}
		if (
			(event.key === "Delete" || event.key === "Backspace") &&
			snapshot.selectedId
		) {
			const doc = store.getDoc("templates", snapshot.selectedId);
			if (doc && canRemoveTemplate(store.permissions, doc)) {
				settings.select(null);
				void removeTemplate(this.actionDeps(), doc);
				return true;
			}
		}
		return false;
	}
}
