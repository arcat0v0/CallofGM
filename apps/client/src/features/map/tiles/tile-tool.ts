/**
 * 贴图工具（`tile` 模式，仅 GM）：点选贴图，拖动移动（吸附网格，按住 Shift 临时反转吸附），
 * 拖手柄缩放（角手柄按住 Shift 保持比例），拖顶部圆点旋转（15° 吸附，按住 Shift 取消吸附），
 * Delete 删除。拖动中用本地覆盖让贴图跟手，松手后一次 `scene-doc:update`。
 *
 * 权限只做客户端门控，最终裁决在服务端。本文件不依赖 Pixi 运行时，便于单测。
 */
import type { MapGrid, MapPoint } from "@cogm/shared";
import type { MapEngine } from "../engine/map-engine";
import type { MapPointerEvent, MapTool } from "../engine/tools";
import { gridFromConfig } from "../engine/renderers/grid-lines";
import type { LocalOverrides } from "../scene-tools/overrides";
import type { TileSettings } from "../scene-tools/settings";
import {
	applyElementSelection,
	type SelectableElements,
} from "../selection/element-picker";
import type { SceneDocStore } from "../store/scene-doc-store";
import {
	gridAxisSnap,
	moveTile,
	pickTileHandle,
	pickTopTile,
	resizeTile,
	rotationFromPointer,
	type TileBox,
	type TileDoc,
	type TileGrab,
	type TileHandle,
} from "./tile-geometry";

export type TileToolEngine = Pick<
	MapEngine,
	"config" | "getView" | "reportCommandError" | "setSelection" | "setToolMode"
> & { events: Pick<MapEngine["events"], "on"> };

export type TileToolStore = Pick<
	SceneDocStore,
	"getDocs" | "update" | "remove" | "permissions" | "subscribe"
>;

/** 选中框与手柄的显示（Pixi 实现见 `tile-overlay.ts`）；`null` 隐藏 */
export interface TileOverlay {
	show(state: { box: TileBox; hover: TileGrab | null } | null): void;
	destroy?(): void;
}

export interface TileToolDeps {
	engine: TileToolEngine;
	store: TileToolStore;
	settings: TileSettings;
	overrides: LocalOverrides<TileBox>;
	overlay: TileOverlay;
	elements?: SelectableElements;
}

/** 手柄命中半径 / 旋转手柄外推距离（屏幕像素） */
export const HANDLE_RADIUS_PX = 12;
export const ROTATE_OFFSET_PX = 34;
/** 低于它的拖动按点按处理（不提交） */
const MOVE_SLOP_PX = 3;
const ROTATE_STEP = 15;

type Gesture = {
	pointerId: number;
	id: string;
	grab: TileHandle | "rotate" | "move";
	startWorld: MapPoint;
	startScreen: MapPoint;
	startBox: TileBox;
	current: TileBox;
	moved: boolean;
};

function boxOf(doc: TileBox): TileBox {
	return {
		x: doc.x,
		y: doc.y,
		width: doc.width,
		height: doc.height,
		rotation: doc.rotation,
	};
}

function sameBox(a: TileBox, b: TileBox): boolean {
	return (
		a.x === b.x &&
		a.y === b.y &&
		a.width === b.width &&
		a.height === b.height &&
		a.rotation === b.rotation
	);
}

export class TileTool implements MapTool {
	private gesture: Gesture | null = null;
	private hover: TileGrab | null = null;
	private readonly offs: Array<() => void> = [];

	constructor(private readonly deps: TileToolDeps) {}

	activate(): void {
		const refresh = () => this.refreshOverlay();
		this.offs.push(
			this.deps.settings.subscribe(refresh),
			this.deps.store.subscribe((change) => {
				if (change.type !== "docs" || change.collection === "tiles") {
					refresh();
				}
			}),
			this.deps.engine.events.on("viewport", refresh),
		);
		refresh();
	}

	deactivate(): void {
		this.abort();
		for (const off of this.offs.splice(0)) {
			off();
		}
		this.deps.settings.update({ selectedId: null });
		this.deps.overlay.show(null);
	}

	destroy(): void {
		this.deps.overlay.destroy?.();
	}

	// ---------- 辅助 ----------

	private get grid(): MapGrid {
		return gridFromConfig(this.deps.engine.config.grid);
	}

	private px(screenPixels: number): number {
		return screenPixels / Math.max(0.0001, this.deps.engine.getView().scale);
	}

	private get canEdit(): boolean {
		return this.deps.store.permissions.canCreate("tiles");
	}

	private tiles(): readonly TileDoc[] {
		return this.deps.store.getDocs("tiles");
	}

	private selectedDoc(): TileDoc | undefined {
		const id = this.deps.settings.selectedId;
		return id === null ? undefined : this.tiles().find((tile) => tile.id === id);
	}

	/** 当前显示的盒子：拖动 / 待确认的覆盖优先 */
	private displayBox(doc: TileDoc): TileBox {
		return this.deps.overrides.get(doc.id) ?? boxOf(doc);
	}

	private refreshOverlay(): void {
		const doc = this.selectedDoc();
		this.deps.overlay.show(
			doc ? { box: this.displayBox(doc), hover: this.hover } : null,
		);
	}

	getCursor(): string {
		if (this.gesture?.grab === "move") {
			return "grabbing";
		}
		if (this.hover === "rotate") {
			return "alias";
		}
		if (this.hover !== null && this.hover !== "move") {
			return `${this.hover}-resize`;
		}
		return this.hover === "move" ? "move" : "";
	}

	// ---------- 指针 ----------

	private grabAt(point: MapPoint): { id: string; grab: TileGrab } | null {
		const selected = this.selectedDoc();
		if (selected) {
			const handle = pickTileHandle(
				this.displayBox(selected),
				point,
				this.px(HANDLE_RADIUS_PX),
				this.px(ROTATE_OFFSET_PX),
			);
			if (handle) {
				return { id: selected.id, grab: handle };
			}
		}
		const hit = pickTopTile(
			this.tiles().map((tile) => ({ ...tile, ...this.displayBox(tile) })),
			point,
		);
		return hit ? { id: hit.id, grab: "move" } : null;
	}

	onPointerDown(event: MapPointerEvent): boolean {
		if (event.button !== 0 || !event.isPrimary || !this.canEdit) {
			return false;
		}
		const target = this.grabAt(event.world);
		if (!target) {
			return false;
		}
		const doc = this.tiles().find((tile) => tile.id === target.id);
		if (!doc) {
			return false;
		}
		this.deps.settings.update({ selectedId: doc.id });
		const startBox = this.displayBox(doc);
		this.gesture = {
			pointerId: event.pointerId,
			id: doc.id,
			grab: target.grab,
			startWorld: event.world,
			startScreen: event.screen,
			startBox,
			current: startBox,
			moved: false,
		};
		return true;
	}

	onPointerMove(event: MapPointerEvent): void {
		const gesture = this.gesture;
		if (!gesture) {
			if (event.pointerType === "touch") {
				return;
			}
			const next = this.canEdit ? (this.grabAt(event.world)?.grab ?? null) : null;
			if (next !== this.hover) {
				this.hover = next;
				this.refreshOverlay();
			}
			return;
		}
		if (event.pointerId !== gesture.pointerId) {
			return;
		}
		if (
			!gesture.moved &&
			Math.hypot(
				event.screen.x - gesture.startScreen.x,
				event.screen.y - gesture.startScreen.y,
			) <= MOVE_SLOP_PX
		) {
			return;
		}
		gesture.moved = true;
		gesture.current = this.boxFor(gesture, event);
		this.deps.overrides.set(gesture.id, gesture.current);
		this.refreshOverlay();
	}

	private boxFor(gesture: Gesture, event: MapPointerEvent): TileBox {
		const snapOn = this.deps.settings.snap !== event.shiftKey;
		if (gesture.grab === "move") {
			return moveTile(
				gesture.startBox,
				{
					x: event.world.x - gesture.startWorld.x,
					y: event.world.y - gesture.startWorld.y,
				},
				snapOn ? this.grid : null,
			);
		}
		if (gesture.grab === "rotate") {
			return {
				...gesture.startBox,
				rotation: rotationFromPointer(
					gesture.startBox,
					event.world,
					event.shiftKey ? null : ROTATE_STEP,
				),
			};
		}
		return resizeTile(gesture.startBox, gesture.grab, event.world, {
			keepAspect: event.shiftKey,
			snap: this.deps.settings.snap ? gridAxisSnap(this.grid) : null,
		});
	}

	onPointerUp(): void {
		const gesture = this.gesture;
		this.gesture = null;
		if (!gesture || !gesture.moved || sameBox(gesture.current, gesture.startBox)) {
			if (gesture) {
				this.deps.overrides.clear(gesture.id);
				this.refreshOverlay();
			}
			return;
		}
		const { store, overrides, engine } = this.deps;
		const patch: { id: string } & Partial<TileBox> = { id: gesture.id };
		for (const key of ["x", "y", "width", "height", "rotation"] as const) {
			if (gesture.current[key] !== gesture.startBox[key]) {
				patch[key] = gesture.current[key];
			}
		}
		store.update("tiles", [patch]).then(
			() => overrides.settle(gesture.id),
			(error: unknown) => {
				overrides.clear(gesture.id);
				engine.reportCommandError(error);
			},
		);
	}

	onPointerCancel(): void {
		this.abort();
	}

	private abort(): void {
		const gesture = this.gesture;
		this.gesture = null;
		if (gesture) {
			this.deps.overrides.clear(gesture.id);
			this.refreshOverlay();
		}
	}

	onTap(event?: MapPointerEvent): void {
		const { elements, engine, settings } = this.deps;
		if (elements && event) {
			const picked = elements.pick(event.world);
			if (picked && picked.collection !== "tiles") {
				applyElementSelection(engine, elements, picked);
				return;
			}
		}
		// 点空白处取消选择（点中贴图的手势已被工具接管，不会到这里）
		if (settings.selectedId !== null) {
			settings.update({ selectedId: null });
		}
	}

	// ---------- 键盘 ----------

	onKeyDown(event: KeyboardEvent): boolean {
		const { settings } = this.deps;
		if (event.key === "Escape") {
			if (this.gesture) {
				this.abort();
			} else {
				settings.update({ selectedId: null });
			}
			return true;
		}
		if ((event.key === "Delete" || event.key === "Backspace") && settings.selectedId) {
			this.removeSelected();
			return true;
		}
		return false;
	}

	removeSelected(): void {
		const { store, settings, engine } = this.deps;
		const doc = this.selectedDoc();
		if (!doc || !store.permissions.canDelete("tiles", doc)) {
			return;
		}
		settings.update({ selectedId: null });
		store.remove("tiles", [doc.id]).catch((error: unknown) => engine.reportCommandError(error));
	}
}
