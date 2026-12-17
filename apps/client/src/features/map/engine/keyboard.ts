/**
 * 地图画布键盘快捷键与输入保护（纯逻辑）。
 *
 * 约定：
 * - 引擎级快捷键只在画布作为事件目标、无修饰键、非输入法组合态时触发，绝不抢占表单控件；
 * - `R` 在 `select` 与 `ruler` 间切换，拒绝长按重复与拖动/临时工具期间误切；
 * - `Escape` 在当前工具没有可清除内容时退回 `select`（标尺先清测量，再退选择）；
 * - `PageUp` / `PageDown` 按固定倍率缩放画布并交由视图夹取；
 * - `Space` 的冒泡监听由引擎延迟至 window 阶段执行，保证按键说话优先。
 */
import {
	getMapKeybindings,
	type MapKeybindings,
	matchesKeybinding,
} from "./keybindings";
import { isExtraToolMode, type MapToolMode } from "./tools";

/** 键盘单步缩放倍率（PageUp 放大、PageDown 按倒数缩小，往返对称） */
export const KEYBOARD_ZOOM_FACTOR = 1.25;

const EDITABLE_SELECTOR =
	'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="combobox"]';

/** 输入法组合态（含旧版浏览器 / Safari 的 229 Process 键） */
export function isComposingKey(event: KeyboardEvent): boolean {
	return (
		Boolean(event.isComposing) ||
		event.keyCode === 229 ||
		event.key === "Process"
	);
}

/** 是否按下任意修饰键 */
export function hasModifierKey(event: KeyboardEvent): boolean {
	return Boolean(
		event.ctrlKey || event.metaKey || event.altKey || event.shiftKey,
	);
}

/** 是否为空格键 */
export function isSpaceKey(event: KeyboardEvent): boolean {
	return event.code === "Space" || event.key === " ";
}

/** 当前节点是否位于表单或可编辑控件内 */
export function isEditableElement(node: EventTarget | null): boolean {
	return (
		typeof Element !== "undefined" &&
		node instanceof Element &&
		node.closest(EDITABLE_SELECTOR) !== null
	);
}

/** 仅画布本身为按键目标，且当前焦点不在可编辑控件内 */
export function isCanvasKeyTarget(
	event: KeyboardEvent,
	canvas: HTMLCanvasElement,
): boolean {
	if (event.target !== canvas) {
		return false;
	}
	const active =
		typeof document !== "undefined" ? document.activeElement : null;
	if (active && active !== canvas && isEditableElement(active)) {
		return false;
	}
	return true;
}

export interface EngineShortcutState {
	isCanvasFocused: boolean;
	mode: MapToolMode;
	hasSelect: boolean;
	hasRuler: boolean;
	isDragging: boolean;
	hasChord: boolean;
}

export type EngineShortcutAction =
	| { kind: "toggle-ruler" }
	| { kind: "exit-to-select" }
	| { kind: "zoom"; factor: number };

/**
 * 解析画布级快捷键（在当前活动工具未消费按键之后调用）。
 * 返回 `null` 表示引擎不处理，保留浏览器或外层容器默认行为。
 */
export function resolveEngineShortcut(
	event: KeyboardEvent,
	state: EngineShortcutState,
	bindings: Readonly<MapKeybindings> = getMapKeybindings(),
): EngineShortcutAction | null {
	if (
		!state.isCanvasFocused ||
		event.defaultPrevented ||
		isComposingKey(event) ||
		hasModifierKey(event)
	) {
		return null;
	}
	if (matchesKeybinding(event, bindings.zoomIn, { allowRepeat: true })) {
		return { kind: "zoom", factor: KEYBOARD_ZOOM_FACTOR };
	}
	if (matchesKeybinding(event, bindings.zoomOut, { allowRepeat: true })) {
		return { kind: "zoom", factor: 1 / KEYBOARD_ZOOM_FACTOR };
	}
	if (event.repeat) {
		return null;
	}
	if (matchesKeybinding(event, bindings.toggleRuler)) {
		if (state.isDragging || state.hasChord) {
			return null;
		}
		if (state.mode === "select" && state.hasRuler) {
			return { kind: "toggle-ruler" };
		}
		if (state.mode === "ruler" && state.hasSelect) {
			return { kind: "toggle-ruler" };
		}
		return null;
	}
	if (event.key === "Escape") {
		if (
			!state.hasChord &&
			state.mode !== "select" &&
			state.hasSelect &&
			!isExtraToolMode(state.mode)
		) {
			return { kind: "exit-to-select" };
		}
		return null;
	}
	return null;
}
