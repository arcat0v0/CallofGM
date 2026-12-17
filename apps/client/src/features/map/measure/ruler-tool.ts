/**
 * 标尺工具：测量两点或多段路径的距离，测量结果经临时通道让其他人也看到。
 *
 * 手势（鼠标与触屏同一套）：
 * - 按下起测，拖动端点，抬起：按住阶段结束。作为「Ctrl+拖动」的临时实例（`transient`）时抬起即清除；
 *   在标尺模式下抬起后标尺留在画面上（`placed`），可读数、继续加点；
 * - 没有拖动的点按：标尺模式里第一次点按放下起点，之后每次点按在该处加一个中途点；
 * - 放下后鼠标悬停时端点跟随指针；再按下拖动则改拖端点；
 * - F / 空格 / Enter 把端点确认成中途点（空格让位给按键说话），右键点按或 Backspace 逐点撤销（仅剩起点时清除），Esc 清除（再次 Esc 退回选择）；
 * - 路径默认吸附格心，按住 Shift 临时取反（设置里也可关）。
 *
 * 本文件不依赖 Pixi 运行时，引擎经窄接口注入，便于单测。
 */
import type { MapConfig, MapGrid, MapPoint } from "@cogm/shared";
import { isComposingKey } from "../engine/keyboard";
import { getMapKeybindings, matchesKeybinding } from "../engine/keybindings";
import type { MapEngine } from "../engine/map-engine";
import { gridFromConfig } from "../engine/renderers/grid-lines";
import type { MapPointerEvent, MapTool } from "../engine/tools";
import type { RulerController } from "./ruler-controller";
import { effectiveSnap, snapRulerPoint } from "./ruler-model";

export type RulerToolEngine = Pick<MapEngine, "config">;

export interface RulerToolDeps {
	engine: RulerToolEngine;
	controller: RulerController;
	/** 作为 Ctrl+拖动的临时实例：抬起即清除 */
	transient?: boolean;
}

/** 与选择工具一致的拖动判定阈值（屏幕像素） */
export const RULER_SLOP_MOUSE_PX = 4;
export const RULER_SLOP_TOUCH_PX = 10;

interface Press {
	pointerId: number;
	pointerType: MapPointerEvent["pointerType"];
	startScreen: MapPoint;
	/** `begin`：从空闲状态起测；`extend`：在已放下的标尺上再次按下 */
	kind: "begin" | "extend";
	moved: boolean;
}

export class RulerTool implements MapTool {
	private press: Press | null = null;
	private gridCache: { config: MapConfig["grid"]; grid: MapGrid } | null = null;

	constructor(private readonly deps: RulerToolDeps) {}

	activate(): void {
		// 旧标尺（如从别的模式带回的残留）不保留
		this.deps.controller.clear();
	}

	deactivate(): void {
		this.press = null;
		this.deps.controller.clear();
	}

	destroy(): void {
		this.press = null;
		this.deps.controller.clear();
	}

	// ---------- 辅助 ----------

	private get grid(): MapGrid {
		const { grid } = this.deps.engine.config;
		if (this.gridCache?.config !== grid) {
			this.gridCache = { config: grid, grid: gridFromConfig(grid) };
		}
		return this.gridCache.grid;
	}

	private point(event: MapPointerEvent): MapPoint {
		const snap = effectiveSnap(
			this.deps.controller.getSnapshot().snap,
			event.shiftKey,
		);
		return snapRulerPoint(this.grid, event.world, snap);
	}

	getCursor(): string {
		return "crosshair";
	}

	// ---------- 指针 ----------

	onPointerDown(event: MapPointerEvent): boolean {
		if (event.button !== 0 || !event.isPrimary) {
			return false;
		}
		const { controller } = this.deps;
		const { phase } = controller.getSnapshot();
		const kind = phase === "idle" ? "begin" : phase === "placed" ? "extend" : null;
		if (kind === null) {
			return false;
		}
		if (kind === "begin") {
			controller.begin(this.point(event));
		}
		this.press = {
			pointerId: event.pointerId,
			pointerType: event.pointerType,
			startScreen: event.screen,
			kind,
			moved: false,
		};
		return true;
	}

	onPointerMove(event: MapPointerEvent): void {
		const { controller } = this.deps;
		const press = this.press;
		if (!press) {
			// 放下后的标尺：鼠标悬停时端点跟随指针（触屏没有悬停；右键/中键平移期间不抖动终点）
			if (
				event.pointerType === "mouse" &&
				(event.buttons & 6) === 0 &&
				controller.getSnapshot().phase === "placed"
			) {
				controller.moveEnd(this.point(event));
			}
			return;
		}
		if (event.pointerId !== press.pointerId) {
			return;
		}
		if (!press.moved) {
			const slop =
				press.pointerType === "mouse" ? RULER_SLOP_MOUSE_PX : RULER_SLOP_TOUCH_PX;
			const distance = Math.hypot(
				event.screen.x - press.startScreen.x,
				event.screen.y - press.startScreen.y,
			);
			if (distance <= slop) {
				return;
			}
			press.moved = true;
			if (press.kind === "extend") {
				controller.resume();
			}
		}
		controller.moveEnd(this.point(event));
	}

	onPointerUp(event: MapPointerEvent): void {
		const press = this.press;
		this.press = null;
		if (!press) {
			return;
		}
		const { controller, transient } = this.deps;
		const point = this.point(event);
		if (press.moved) {
			controller.moveEnd(point);
			if (transient) {
				controller.clear();
			} else {
				controller.place();
			}
			return;
		}
		if (transient) {
			controller.clear();
			return;
		}
		if (press.kind === "begin") {
			// 点按起点：放下，之后每次点按加一个中途点
			controller.place();
			return;
		}
		controller.moveEnd(point);
		controller.addWaypoint();
	}

	onPointerCancel(): void {
		const press = this.press;
		this.press = null;
		const { controller, transient } = this.deps;
		if (!press) {
			return;
		}
		if (transient || !press.moved) {
			if (transient || press.kind === "begin") {
				controller.clear();
			}
			return;
		}
		controller.place();
	}

	/** 撤销最后一个中途点；只剩起点时清除整条标尺 */
	private undoOrClear(): void {
		const { controller } = this.deps;
		if (!controller.isActive) {
			return;
		}
		const before = controller.getSnapshot().state.waypoints.length;
		controller.removeWaypoint();
		if (controller.getSnapshot().state.waypoints.length === before) {
			// 只剩起点：撤销即整条清除
			this.press = null;
			controller.clear();
		}
	}

	/** 未被接管的点按：右键点按逐点撤销，只剩起点时清除（右键拖动仍然平移） */
	onTap(event: MapPointerEvent): void {
		if (event.button === 2) {
			this.undoOrClear();
		}
	}

	// ---------- 键盘 ----------

	onKeyDown(event: KeyboardEvent): boolean {
		const { controller } = this.deps;
		if (!controller.isActive || isComposingKey(event)) {
			return false;
		}
		const allowChordMod = Boolean(this.deps.transient) && this.press !== null;
		const hasDisallowedMod =
			Boolean(event.altKey) ||
			(!allowChordMod && Boolean(event.ctrlKey || event.metaKey));
		if (event.key === "Escape") {
			if (hasDisallowedMod || event.shiftKey) {
				return false;
			}
			this.press = null;
			controller.clear();
			return true;
		}
		const bindings = getMapKeybindings();
		if (
			((event.key === " " || event.key === "Enter") &&
				!event.repeat &&
				!hasDisallowedMod) ||
			matchesKeybinding(event, bindings.addWaypoint, {
				allowShift: true,
				allowChordMod,
			})
		) {
			controller.addWaypoint();
			return true;
		}
		if (
			(event.key === "Delete" && !hasDisallowedMod) ||
			matchesKeybinding(event, bindings.undoWaypoint, {
				allowShift: true,
				allowChordMod,
				allowRepeat: true,
			})
		) {
			this.undoOrClear();
			return true;
		}
		return false;
	}
}
