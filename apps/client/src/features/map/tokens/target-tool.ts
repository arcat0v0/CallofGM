/**
 * 目标工具（`target` 模式）：独立于棋子选择与移动的目标指定手势。
 *
 * - 仅 GM 与 PC 席位可用（与模板创建同源的席位门控），OB 与不支持目标的宿主不启用；
 * - 桌面左键点击：替换目标，再次点击唯一目标则取消；Shift+点击：增减切换；点空白清空（Shift 保留）；
 * - 拖动（无论从空白或棋子起拖）：绘制目标框并批量指定可见棋子，Shift+拖框追加到已有目标；
 * - 触屏默认单指点按指定/取消、点空白清空、单指拖动平移、双指缩放平移；开启 `boxMode` 后单指拖框，
 *   双指落下立即取消当前框选且不提交；
 * - 仅限当前楼层且可见的棋子（过滤隐藏图层、隐藏棋子、视野外、隐身与玩家手动迷雾）；
 * - 取消（`onPointerCancel` / `Esc` / 切走工具）不提交任何目标变更；
 * - 绝不改动移动选择（`selection`）、本机视野视角或触发属性卡 / 人物卡 / 环形菜单 / 移动 / 删除。
 *
 * 本文件不依赖 Pixi 运行时，引擎与存储经窄接口注入，便于单测。
 */
import type { MapPoint } from "@cogm/shared";
import { isComposingKey } from "../engine/keyboard";
import { getMapKeybindings, matchesKeybinding } from "../engine/keybindings";
import type { MapEngine } from "../engine/map-engine";
import type { MapPointerEvent, MapTool } from "../engine/tools";
import { visibleTokens } from "./visible-tokens";
import type {
	SceneDocPermissions,
	SceneDocStore,
} from "../store/scene-doc-store";
import { mergeBoxSelection } from "./selection-math";
import {
	DRAG_SLOP_MOUSE_PX,
	DRAG_SLOP_TOUCH_PX,
	type BoxOverlay,
	type SelectToolSettings,
} from "./select-tool";
import {
	normalizeRect,
	pickTopToken,
	tokensInRect,
	type TokenDoc,
} from "./token-geometry";

/** 目标工具实际用到的引擎能力（不接触选择、视野切换、文档写入与属性卡事件） */
export type TargetToolEngine = Pick<
	MapEngine,
	| "config"
	| "getHiddenLayers"
	| "getVisibleVision"
	| "canSeeWorld"
	| "isTokenConcealed"
	| "getTargets"
	| "setTargets"
	| "toggleTarget"
	| "getHover"
	| "setHover"
>;

export type TargetToolStore = Pick<SceneDocStore, "getDocs" | "permissions"> &
	Partial<Pick<SceneDocStore, "getLevelId">>;

export interface TargetToolDeps {
	engine: TargetToolEngine;
	store: TargetToolStore;
	settings: Pick<
		SelectToolSettings,
		"boxMode" | "targetAdditive" | "setTargetAdditive"
	>;
	overlay: BoxOverlay;
}

/** GM 与团内 PC 席位可用目标模式；观战者（OB）与未入座者不可用 */
export function canUseTargetTool(
	permissions: Pick<SceneDocPermissions, "isGm" | "canCreate">,
): boolean {
	return permissions.isGm || permissions.canCreate("templates");
}

function distance(a: MapPoint, b: MapPoint): number {
	return Math.hypot(a.x - b.x, a.y - b.y);
}

type TargetGesture = {
	pointerId: number;
	pointerType: MapPointerEvent["pointerType"];
	hitId: string | null;
	startWorld: MapPoint;
	startScreen: MapPoint;
	additive: boolean;
	moved: boolean;
};

type TouchTapCandidate = {
	pointerId: number;
	startScreen: MapPoint;
	cancelled: boolean;
};

export class TargetTool implements MapTool {
	private gesture: TargetGesture | null = null;
	private touchTap: TouchTapCandidate | null = null;

	constructor(private readonly deps: TargetToolDeps) {}

	deactivate(): void {
		this.abort();
		this.touchTap = null;
		this.deps.settings.setTargetAdditive(false);
		this.deps.engine.setHover(null);
	}

	destroy(): void {
		this.abort();
		this.touchTap = null;
		this.deps.settings.setTargetAdditive(false);
		this.deps.overlay.destroy?.();
	}

	// ---------- 辅助 ----------

	private isAdditive(shiftKey: boolean): boolean {
		return shiftKey || this.deps.settings.targetAdditive;
	}

	private get gridSize(): number {
		return this.deps.engine.config.grid.size;
	}

	private visibleTokens(): readonly TokenDoc[] {
		const { engine, store } = this.deps;
		return canUseTargetTool(store.permissions) ? visibleTokens(engine, store) : [];
	}

	private abort(): void {
		const gesture = this.gesture;
		this.gesture = null;
		if (gesture) {
			this.deps.overlay.show(null);
		}
	}

	// ---------- 指针 ----------

	getCursor(): string {
		return canUseTargetTool(this.deps.store.permissions) ? "crosshair" : "";
	}

	onPointerDown(event: MapPointerEvent): boolean {
		this.touchTap = null;
		if (!canUseTargetTool(this.deps.store.permissions)) {
			return false;
		}
		if (
			event.button !== 0 ||
			!event.isPrimary ||
			event.altKey ||
			event.ctrlKey ||
			event.metaKey
		) {
			return false;
		}
		// 触屏未开启框选时把拖动留给视口平移，短按交由 onTap 处理目标切换
		if (
			event.pointerType === "touch" &&
			!this.deps.settings.boxMode &&
			!event.shiftKey
		) {
			this.touchTap = {
				pointerId: event.pointerId,
				startScreen: event.screen,
				cancelled: false,
			};
			return false;
		}
		const hit = pickTopToken(this.visibleTokens(), this.gridSize, event.world);
		this.gesture = {
			pointerId: event.pointerId,
			pointerType: event.pointerType,
			hitId: hit?.id ?? null,
			startWorld: event.world,
			startScreen: event.screen,
			additive: this.isAdditive(event.shiftKey),
			moved: false,
		};
		return true;
	}

	onPointerMove(event: MapPointerEvent): void {
		if (
			this.touchTap &&
			event.pointerId === this.touchTap.pointerId &&
			distance(this.touchTap.startScreen, event.screen) > DRAG_SLOP_TOUCH_PX
		) {
			this.touchTap.cancelled = true;
		}
		const gesture = this.gesture;
		if (!gesture) {
			this.updateHover(event);
			return;
		}
		if (event.pointerId !== gesture.pointerId) {
			return;
		}
		const slop =
			gesture.pointerType === "touch" ? DRAG_SLOP_TOUCH_PX : DRAG_SLOP_MOUSE_PX;
		if (!gesture.moved && distance(gesture.startScreen, event.screen) <= slop) {
			return;
		}
		gesture.moved = true;
		this.deps.overlay.show(normalizeRect(gesture.startWorld, event.world));
	}

	private updateHover(event: MapPointerEvent): void {
		if (event.pointerType === "touch") {
			return;
		}
		const hit = pickTopToken(this.visibleTokens(), this.gridSize, event.world);
		this.deps.engine.setHover(hit?.id ?? null);
	}

	onPointerUp(event: MapPointerEvent): void {
		const gesture = this.gesture;
		if (!gesture || gesture.pointerId !== event.pointerId) {
			return;
		}
		this.gesture = null;
		this.deps.overlay.show(null);
		if (!canUseTargetTool(this.deps.store.permissions)) {
			return;
		}
		const { engine } = this.deps;
		const visible = this.visibleTokens();
		if (gesture.moved) {
			const rect = normalizeRect(gesture.startWorld, event.world);
			const boxed = tokensInRect(visible, this.gridSize, rect);
			engine.setTargets(
				mergeBoxSelection(engine.getTargets(), boxed, gesture.additive),
			);
			return;
		}
		const hit = pickTopToken(visible, this.gridSize, event.world);
		if (gesture.hitId !== null) {
			if (hit?.id === gesture.hitId) {
				engine.toggleTarget(gesture.hitId, !gesture.additive);
			}
			return;
		}
		if (!hit && !gesture.additive) {
			engine.setTargets([]);
		}
	}

	onPointerCancel(): void {
		if (this.touchTap) {
			this.touchTap.cancelled = true;
		}
		this.abort();
	}

	onTap(event: MapPointerEvent): void {
		const candidate = this.touchTap;
		this.touchTap = null;
		if (!canUseTargetTool(this.deps.store.permissions)) {
			return;
		}
		if (
			event.button !== 0 ||
			!event.isPrimary ||
			event.altKey ||
			event.ctrlKey ||
			event.metaKey
		) {
			return;
		}
		if (
			candidate &&
			candidate.pointerId === event.pointerId &&
			(candidate.cancelled ||
				distance(candidate.startScreen, event.screen) > DRAG_SLOP_TOUCH_PX)
		) {
			return;
		}
		const additive = this.isAdditive(event.shiftKey);
		const hit = pickTopToken(this.visibleTokens(), this.gridSize, event.world);
		if (hit) {
			this.deps.engine.toggleTarget(hit.id, !additive);
			return;
		}
		if (!additive) {
			this.deps.engine.setTargets([]);
		}
	}

	onLongPress(event: MapPointerEvent): boolean {
		// 鼠标 / 触控笔静按超过长按阈值后仍可能继续慢拖框，不能中止手势
		if (event.pointerType !== "touch") {
			return false;
		}
		if (this.touchTap) {
			this.touchTap.cancelled = true;
		}
		if (this.gesture && !this.gesture.moved) {
			this.abort();
		}
		return false;
	}

	// ---------- 键盘 ----------

	onKeyDown(event: KeyboardEvent): boolean {
		if (!canUseTargetTool(this.deps.store.permissions) || isComposingKey(event)) {
			return false;
		}
		const { engine } = this.deps;
		if (event.key === "Escape") {
			if (this.gesture) {
				this.abort();
				return true;
			}
			if (engine.getTargets().length > 0) {
				engine.setTargets([]);
				return true;
			}
			return false;
		}
		if (event.ctrlKey || event.metaKey || event.altKey) {
			return false;
		}
		if (
			matchesKeybinding(event, getMapKeybindings().toggleTarget, {
				allowShift: true,
			})
		) {
			const hover = engine.getHover();
			if (
				hover !== null &&
				this.visibleTokens().some((token) => token.id === hover)
			) {
				engine.toggleTarget(hover, !this.isAdditive(event.shiftKey));
				return true;
			}
			return false;
		}
		return false;
	}
}
