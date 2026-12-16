/**
 * 选择工具（`select` 模式）：点选、Shift 追加、框选、拖动移动、方向键微移、Delete、`T` 目标。
 *
 * 桌面交互约定：
 * - 左键点 token：选中；Shift+点：追加 / 取消；拖动已选 token：整组移动（吸附网格，按住 Shift 临时关闭吸附）；
 * - 空白处左键拖动框选，Shift 追加；触屏单指默认平移，打开 boxMode 后框选；
 * - 右键点 token 查看属性，双击查看人物卡；右键 / 中键 / 空格加左键拖动平移，滚轮缩放由视口处理；
 * - 点空白处取消选择；方向键移动一格；Delete / Backspace 请求删除；`T` 切换目标；Esc 取消拖动或清空选择；
 * - 触屏长按 token 打开环形菜单（`token-menu` 事件），长按空白处转发 `long-press`（ping 预留）。
 *
 * 权限只做客户端门控（`token-permissions`），最终裁决在服务端；服务端拒绝时位置回弹并报 `command-error`。
 * 本文件不依赖 Pixi 运行时，引擎与存储经窄接口注入，便于单测。
 */
import { tokenCenter, type MapGrid, type MapPoint } from "@cogm/shared";
import type { MapEngine } from "../engine/map-engine";
import type { MapTool, MapPointerEvent } from "../engine/tools";
import { gridFromConfig } from "../engine/renderers/grid-lines";
import type { SceneDocStore } from "../store/scene-doc-store";
import {
	applyTapOutcome,
	mergeBoxSelection,
	selectOnPress,
	type ClickSelectionOutcome,
} from "./selection-math";
import {
	DragPreviewScheduler,
	type DragOrigin,
	computeDragPositions,
} from "./token-drag";
import type { TokenInteraction } from "./token-interaction";
import {
	normalizeRect,
	pickTopToken,
	tokenPixelSize,
	tokensInRect,
	type TokenDoc,
} from "./token-geometry";
import {
	canDeleteToken,
	canMoveToken,
	filterTokens,
} from "./token-permissions";
import {
	ARROW_KEY_DIRECTIONS,
	clampTopLeft,
	nudgeTopLeft,
} from "./token-snap";

/** 选择工具实际用到的引擎能力（MapEngine 的子集，便于测试时注入） */
export type SelectToolEngine = Pick<
	MapEngine,
	| "config"
	| "canvasBounds"
	| "getHiddenLayers"
	| "canSeeWorld"
	| "isTokenConcealed"
	| "getSelection"
	| "setSelection"
	| "getTargets"
	| "setTargets"
	| "toggleTarget"
	| "getHover"
	| "setHover"
	| "reportCommandError"
> & {
	events: Pick<MapEngine["events"], "emit">;
};

export type SelectToolStore = Pick<
	SceneDocStore,
	"getDocs" | "update" | "remove" | "permissions" | "temp"
>;

/** 框选矩形的显示（Pixi 实现见 `box-overlay.ts`）；`null` 隐藏 */
export interface BoxOverlay {
	show(rect: { x: number; y: number; width: number; height: number } | null): void;
	destroy?(): void;
}

type Listener = () => void;

/** 选择工具的用户设置：触屏上用开关代替 Shift 修饰键 */
export class SelectToolSettings {
	private box = false;
	private readonly listeners = new Set<Listener>();

	get boxMode(): boolean {
		return this.box;
	}

	setBoxMode(value: boolean): void {
		if (this.box === value) {
			return;
		}
		this.box = value;
		for (const listener of [...this.listeners]) {
			listener();
		}
	}

	subscribe(listener: Listener): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}
}

export interface SelectToolDeps {
	engine: SelectToolEngine;
	store: SelectToolStore;
	interaction: TokenInteraction;
	settings: SelectToolSettings;
	overlay: BoxOverlay;
	/** 每次拖动新建一个预览调度器（测试可注入假实现） */
	createScheduler?: (store: SelectToolStore) => DragPreviewScheduler;
}

/** 鼠标拖动判定阈值（屏幕像素）；触屏手指抖动大，阈值更宽 */
export const DRAG_SLOP_MOUSE_PX = 4;
export const DRAG_SLOP_TOUCH_PX = 10;
const DOUBLE_CLICK_MS = 350;

function distance(a: MapPoint, b: MapPoint): number {
	return Math.hypot(a.x - b.x, a.y - b.y);
}

function isPlainMouseClick(event: MapPointerEvent): boolean {
	return event.pointerType === "mouse" && event.button === 0 &&
		!event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey;
}

type TokenGesture = {
	kind: "token";
	pointerId: number;
	pointerType: MapPointerEvent["pointerType"];
	hitId: string;
	startWorld: MapPoint;
	startScreen: MapPoint;
	origins: DragOrigin[];
	onTap: ClickSelectionOutcome["onTap"];
	clickStarted: number | null;
	dragging: boolean;
	longPressed: boolean;
	scheduler: DragPreviewScheduler | null;
	positions: Map<string, MapPoint>;
};

type BoxGesture = {
	kind: "box";
	pointerId: number;
	startWorld: MapPoint;
	startScreen: MapPoint;
	additive: boolean;
	moved: boolean;
};

type Gesture = TokenGesture | BoxGesture;

function buildScheduler(store: SelectToolStore): DragPreviewScheduler {
	return new DragPreviewScheduler({
		send: (tokenId, position, options) =>
			store.temp?.sendDragPreview(tokenId, position, options),
	});
}

export class SelectTool implements MapTool {
	private gesture: Gesture | null = null;
	private lastClick: { id: string; at: number; screen: MapPoint } | null = null;
	/** 右键始终交给视口拖动，只记录点按候选。 */
	private rightPress: { id: string; screen: MapPoint; pointerId: number } | null = null;
	private hovering = false;

	constructor(private readonly deps: SelectToolDeps) {}

	deactivate(): void {
		this.abort();
		this.deps.engine.setHover(null);
	}

	destroy(): void {
		this.abort();
		this.deps.overlay.destroy?.();
	}

	// ---------- 辅助 ----------

	private get grid(): MapGrid {
		return gridFromConfig(this.deps.engine.config.grid);
	}

	private tokens(): readonly TokenDoc[] {
		const { engine, store } = this.deps;
		if (engine.getHiddenLayers().includes("tokens")) return [];
		return store.getDocs("tokens").filter((token) =>
			(!token.hidden || store.permissions.isGm) &&
			!engine.isTokenConcealed(token.id) &&
			engine.canSeeWorld(tokenCenter(token, engine.config.grid.size)),
		);
	}

	private origin(token: TokenDoc, grid: MapGrid): DragOrigin {
		const override = this.deps.interaction.get(token.id);
		return {
			id: token.id,
			topLeft: override ?? { x: token.x, y: token.y },
			size: tokenPixelSize(token, grid.size),
		};
	}

	private movableOrigins(ids: readonly string[], grid: MapGrid): DragOrigin[] {
		const { permissions } = this.deps.store;
		return filterTokens(this.tokens(), ids, (token) =>
			canMoveToken(permissions, token),
		).map((token) => this.origin(token, grid));
	}

	// ---------- 指针 ----------

	getCursor(): string {
		if (this.gesture?.kind === "token" && this.gesture.dragging) {
			return "grabbing";
		}
		if (this.deps.settings.boxMode || this.gesture?.kind === "box") {
			return "crosshair";
		}
		return this.hovering ? "pointer" : "";
	}

	onPointerDown(event: MapPointerEvent): boolean {
		this.rightPress = null;
		const plainClick = isPlainMouseClick(event);
		if (!plainClick) this.lastClick = null;
		if (event.pointerType === "mouse" && event.button === 2 && event.isPrimary) {
			const hit = pickTopToken(this.tokens(), this.grid.size, event.world);
			if (hit) {
				this.rightPress = { id: hit.id, screen: event.screen, pointerId: event.pointerId };
			}
			return false;
		}
		if (event.button !== 0 || !event.isPrimary) {
			return false;
		}
		const { engine, settings } = this.deps;
		const grid = this.grid;
		const hit = pickTopToken(this.tokens(), grid.size, event.world);
		if (hit) {
			const outcome = selectOnPress({
				current: engine.getSelection(),
				hitId: hit.id,
				additive: event.shiftKey,
			});
			engine.setSelection(outcome.selection);
			this.gesture = {
				kind: "token",
				pointerId: event.pointerId,
				pointerType: event.pointerType,
				hitId: hit.id,
				startWorld: event.world,
				startScreen: event.screen,
				origins: this.movableOrigins(outcome.selection, grid),
				onTap: outcome.onTap,
				clickStarted: plainClick ? event.original?.timeStamp ?? performance.now() : null,
				dragging: false,
				longPressed: false,
				scheduler: null,
				positions: new Map(),
			};
			return true;
		}
		this.lastClick = null;
		if (event.pointerType === "mouse" || settings.boxMode || event.shiftKey) {
			this.gesture = {
				kind: "box",
				pointerId: event.pointerId,
				startWorld: event.world,
				startScreen: event.screen,
				// Shift 追加到已有选择；开关模式（触屏）从头框选
				additive: event.shiftKey,
				moved: false,
			};
			return true;
		}
		return false;
	}

	onPointerMove(event: MapPointerEvent): void {
		const gesture = this.gesture;
		if (!gesture) {
			if (this.rightPress && distance(this.rightPress.screen, event.screen) > DRAG_SLOP_MOUSE_PX) {
				this.rightPress = null;
			}
			this.updateHover(event);
			return;
		}
		if (event.pointerId !== gesture.pointerId) {
			return;
		}
		if (gesture.kind === "box") {
			this.moveBox(gesture, event);
		} else {
			this.moveToken(gesture, event);
		}
	}

	private updateHover(event: MapPointerEvent): void {
		if (event.pointerType === "touch") {
			return;
		}
		const hit = pickTopToken(this.tokens(), this.grid.size, event.world);
		this.hovering = hit !== undefined;
		this.deps.engine.setHover(hit?.id ?? null);
	}

	private moveBox(gesture: BoxGesture, event: MapPointerEvent): void {
		if (!gesture.moved && distance(gesture.startScreen, event.screen) <= DRAG_SLOP_MOUSE_PX) {
			return;
		}
		gesture.moved = true;
		this.deps.overlay.show(normalizeRect(gesture.startWorld, event.world));
	}

	private moveToken(gesture: TokenGesture, event: MapPointerEvent): void {
		if (gesture.longPressed) {
			return;
		}
		if (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) {
			gesture.clickStarted = null;
		}
		if (!gesture.dragging) {
			const slop =
				gesture.pointerType === "mouse" ? DRAG_SLOP_MOUSE_PX : DRAG_SLOP_TOUCH_PX;
			if (distance(gesture.startScreen, event.screen) <= slop) return;
			// 不可移动的棋子也可能发生拖动，不能把它算入双击。
			gesture.clickStarted = null;
			this.lastClick = null;
			if (gesture.origins.length === 0) return;
			gesture.dragging = true;
			this.deps.engine.events.emit("token-dragging", { active: true });
			gesture.scheduler = (this.deps.createScheduler ?? buildScheduler)(
				this.deps.store,
			);
		}
		const { engine, interaction } = this.deps;
		const positions = computeDragPositions({
			origins: gesture.origins,
			primaryId: gesture.hitId,
			delta: {
				x: event.world.x - gesture.startWorld.x,
				y: event.world.y - gesture.startWorld.y,
			},
			grid: this.grid,
			// Shift 临时切换吸附
			snap: !event.shiftKey,
			canvas: engine.canvasBounds,
		});
		gesture.positions = positions;
		interaction.set(positions);
		const hidden = new Set(
			this.tokens()
				.filter((token) => token.hidden)
				.map((token) => token.id),
		);
		gesture.scheduler?.update(positions, (id) => hidden.has(id));
	}

	onPointerUp(event: MapPointerEvent): void {
		const gesture = this.gesture;
		if (!gesture || gesture.pointerId !== event.pointerId) return;
		this.gesture = null;
		const { engine } = this.deps;
		if (gesture.kind === "box") {
			this.deps.overlay.show(null);
			if (!gesture.moved) {
				if (!gesture.additive) {
					engine.setSelection([]);
				}
				return;
			}
			const rect = normalizeRect(gesture.startWorld, event.world);
			const boxed = tokensInRect(this.tokens(), this.grid.size, rect);
			engine.setSelection(
				mergeBoxSelection(engine.getSelection(), boxed, gesture.additive),
			);
			return;
		}
		if (gesture.longPressed) {
			return;
		}
		if (gesture.dragging) {
			engine.events.emit("token-dragging", { active: false });
			void this.commitDrag(gesture);
			return;
		}
		if (this.isDoubleClick(gesture, event)) {
			this.openToken(gesture.hitId, "sheet");
		} else if (engine.getSelection().includes(gesture.hitId)) {
			engine.setSelection(
				applyTapOutcome(engine.getSelection(), gesture.hitId, gesture.onTap),
			);
		}
	}

	private isDoubleClick(gesture: TokenGesture, event: MapPointerEvent): boolean {
		const previous = this.lastClick;
		this.lastClick = null;
		const now = event.original?.timeStamp ?? performance.now();
		if (
			gesture.clickStarted === null || !isPlainMouseClick(event) ||
			now - gesture.clickStarted > DOUBLE_CLICK_MS ||
			distance(gesture.startScreen, event.screen) > DRAG_SLOP_MOUSE_PX ||
			pickTopToken(this.tokens(), this.grid.size, event.world)?.id !== gesture.hitId
		) return false;
		if (
			previous?.id === gesture.hitId && now - previous.at <= DOUBLE_CLICK_MS &&
			distance(previous.screen, event.screen) <= DRAG_SLOP_MOUSE_PX
		) {
			return true;
		}
		this.lastClick = { id: gesture.hitId, at: now, screen: event.screen };
		return false;
	}

	onPointerCancel(): void {
		this.abort();
	}

	/** 放弃进行中的手势：位置回到文档值，预览清除，框选隐藏 */
	private abort(): void {
		this.lastClick = null;
		this.rightPress = null;
		const gesture = this.gesture;
		this.gesture = null;
		if (!gesture) {
			return;
		}
		if (gesture.kind === "box") {
			this.deps.overlay.show(null);
			return;
		}
		if (gesture.dragging) {
			this.deps.engine.events.emit("token-dragging", { active: false });
			this.deps.interaction.clear(gesture.origins.map((origin) => origin.id));
			gesture.scheduler?.finish();
		}
	}

	onTap(event: MapPointerEvent): void {
		const press = this.rightPress;
		this.rightPress = null;
		if (
			event.button === 2 && event.pointerType === "mouse" &&
			press && event.pointerId === press.pointerId &&
			distance(press.screen, event.screen) <= DRAG_SLOP_MOUSE_PX &&
			pickTopToken(this.tokens(), this.grid.size, event.world)?.id === press.id
		) {
			this.openToken(press.id, "properties");
			return;
		}
		// 空白处点按：取消选择（Shift 点按不清）
		if (event.button === 0 && !event.shiftKey && this.deps.engine.getSelection().length > 0) {
			this.deps.engine.setSelection([]);
		}
	}

	private openToken(tokenId: string, action: "properties" | "sheet"): void {
		const { engine } = this.deps;
		engine.setSelection([tokenId]);
		engine.events.emit("token-open", { tokenId, action });
	}

	onLongPress(event: MapPointerEvent): boolean {
		const gesture = this.gesture;
		if (event.pointerType === "mouse") {
			return false;
		}
		if (gesture?.kind === "token" && !gesture.dragging) {
			gesture.longPressed = true;
			this.deps.engine.events.emit("token-menu", {
				tokenId: gesture.hitId,
				screen: event.screen,
			});
			return true;
		}
		if (!gesture || gesture.kind === "box") {
			if (gesture?.kind === "box") {
				this.abort();
			}
			this.deps.engine.events.emit("long-press", {
				world: event.world,
				screen: event.screen,
				pointerType: event.pointerType,
			});
			return true;
		}
		return false;
	}

	// ---------- 提交 ----------

	private async commitDrag(gesture: TokenGesture): Promise<void> {
		const { engine, interaction, store } = this.deps;
		const patches = this.patchesFor(gesture.positions);
		const ids = gesture.origins.map((origin) => origin.id);
		if (patches.length === 0) {
			interaction.clear(ids);
			gesture.scheduler?.finish();
			return;
		}
		try {
			await store.update("tokens", patches);
			interaction.settle(ids);
		} catch (error) {
			interaction.clear(ids);
			engine.reportCommandError(error);
		} finally {
			gesture.scheduler?.finish();
		}
	}

	private patchesFor(positions: ReadonlyMap<string, MapPoint>) {
		const byId = new Map(this.tokens().map((token) => [token.id, token]));
		const patches: Array<{ id: string; x: number; y: number }> = [];
		for (const [id, position] of positions) {
			const doc = byId.get(id);
			if (doc && (doc.x !== position.x || doc.y !== position.y)) {
				patches.push({ id, x: position.x, y: position.y });
			}
		}
		return patches;
	}

	// ---------- 键盘 ----------

	onKeyDown(event: KeyboardEvent): boolean {
		this.lastClick = null;
		if (this.gesture?.kind === "token") this.gesture.clickStarted = null;
		const { engine } = this.deps;
		if (event.key === "Escape") {
			if (this.gesture) {
				this.abort();
			} else {
				engine.setSelection([]);
			}
			return true;
		}
		if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") {
			engine.setSelection(this.tokens().map((token) => token.id));
			return true;
		}
		if (event.ctrlKey || event.metaKey || event.altKey) {
			return false;
		}
		const direction = ARROW_KEY_DIRECTIONS[event.key];
		if (direction) {
			return this.nudge(direction);
		}
		if (event.key === "Delete" || event.key === "Backspace") {
			return this.requestDelete();
		}
		if (event.key === "t" || event.key === "T") {
			return this.toggleTargets(event.shiftKey);
		}
		return false;
	}

	private nudge(direction: (typeof ARROW_KEY_DIRECTIONS)[string]): boolean {
		const { engine, interaction, store } = this.deps;
		const selection = engine.getSelection();
		if (selection.length === 0 || this.gesture) {
			return false;
		}
		const grid = this.grid;
		const origins = this.movableOrigins(selection, grid);
		if (origins.length === 0) {
			return true;
		}
		const positions = new Map<string, MapPoint>();
		for (const origin of origins) {
			positions.set(
				origin.id,
				clampTopLeft(
					nudgeTopLeft(grid, origin.topLeft, origin.size, direction),
					origin.size,
					engine.canvasBounds,
				),
			);
		}
		interaction.set(positions);
		const patches = this.patchesFor(positions);
		const ids = origins.map((origin) => origin.id);
		if (patches.length === 0) {
			interaction.clear(ids);
			return true;
		}
		void store.update("tokens", patches).then(
			() => interaction.settle(ids),
			(error: unknown) => {
				interaction.clear(ids);
				engine.reportCommandError(error);
			},
		);
		return true;
	}

	private requestDelete(): boolean {
		const { engine, store } = this.deps;
		const deletable = filterTokens(
			this.tokens(),
			engine.getSelection(),
			(token) => canDeleteToken(store.permissions, token),
		);
		if (deletable.length === 0) {
			return false;
		}
		engine.events.emit("delete-request", { ids: deletable.map((t) => t.id) });
		return true;
	}

	/**
	 * `T`：对悬停的 token（没有悬停则对选中的 token）切换目标。
	 * 单个 token 默认替换目标集合（单选目标），Shift+T 追加 / 取消；多个选中按追加处理。
	 */
	private toggleTargets(additive: boolean): boolean {
		const { engine } = this.deps;
		const hover = engine.getHover();
		const ids = hover !== null ? [hover] : [...engine.getSelection()];
		if (ids.length === 0) {
			return false;
		}
		if (ids.length === 1 && ids[0] !== undefined) {
			engine.toggleTarget(ids[0], !additive);
			return true;
		}
		const targets = new Set(engine.getTargets());
		const allTargeted = ids.every((id) => targets.has(id));
		engine.setTargets(
			allTargeted
				? engine.getTargets().filter((id) => !ids.includes(id))
				: [...new Set([...engine.getTargets(), ...ids])],
		);
		return true;
	}
}
