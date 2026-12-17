/**
 * 交互工具：每种交互模式（选择 / 标尺 / 模板 / 绘图 / 贴图 / 笔记 / 迷雾）由一个 `MapTool`
 * 处理指针与键盘。引擎负责把 Pixi 联合事件转成 `MapPointerEvent`（场景坐标），
 * 分发给当前模式的工具；工具在 `onPointerDown` 返回 `true` 表示接管这次手势，
 * 引擎随即暂停视口的拖动平移，直到抬起或取消。
 *
 * 本文件不依赖 Pixi 运行时（仅类型引用）。
 */
import type { FederatedPointerEvent } from "pixi.js";
import type { MapPoint } from "@cogm/shared";
import type { MapEngine } from "./map-engine";
import type { SceneDocStore } from "../store/scene-doc-store";

export const MAP_TOOL_MODES = [
	"select",
	"target",
	"ruler",
	"template",
	"drawing",
	"tile",
	"note",
	"fog",
	"wall",
	"light",
	"sound",
	"region",
] as const;
/**
 * 只在特定界面（如模组向导的网格对齐）注册的模式：不属于团内与模组编辑器共有的七种交互模式，
 * 因此不进 `MAP_TOOL_MODES`。
 */
export const EXTRA_TOOL_MODES = ["align"] as const;
/** 团内与模组编辑器共有、出现在工具栏里的七种交互模式 */
export type MapToolbarMode = (typeof MAP_TOOL_MODES)[number];
export type MapToolMode = MapToolbarMode | (typeof EXTRA_TOOL_MODES)[number];

/** 是否为只在特定界面注册的额外模式（工具栏不管理它们） */
export function isExtraToolMode(mode: MapToolMode): boolean {
	return (EXTRA_TOOL_MODES as readonly string[]).includes(mode);
}

export interface MapPointerEvent {
	/** 场景坐标 */
	world: MapPoint;
	/** 相对画布左上角的屏幕坐标（CSS 像素） */
	screen: MapPoint;
	button: number;
	buttons: number;
	pointerId: number;
	pointerType: "mouse" | "touch" | "pen";
	isPrimary: boolean;
	shiftKey: boolean;
	ctrlKey: boolean;
	altKey: boolean;
	metaKey: boolean;
	/** Pixi 原始联合事件（需要命中的显示对象时使用） */
	original: FederatedPointerEvent;
}

export interface MapToolContext {
	readonly engine: MapEngine;
	readonly store: SceneDocStore;
}

export interface MapTool {
	activate?(): void;
	deactivate?(): void;
	/** 返回 true 接管手势：引擎暂停视口拖动，并保证配对的 up / cancel */
	onPointerDown?(event: MapPointerEvent): boolean | undefined;
	/** 悬停与拖动都会触发 */
	onPointerMove?(event: MapPointerEvent): void;
	onPointerUp?(event: MapPointerEvent): void;
	/** 手势被打断（多指缩放、失去焦点、系统取消） */
	onPointerCancel?(): void;
	/** 未被工具接管的手势：短按且几乎没移动（如点空白处取消选择） */
	onTap?(event: MapPointerEvent): void;
	/**
	 * 同一手势按住不动超过长按阈值（触屏上的环形菜单、空地 ping）。
	 * 被工具接管的手势也会触发；返回 true 表示已处理，工具应忽略该手势随后的抬起。
	 */
	onLongPress?(event: MapPointerEvent): boolean | undefined;
	/** 返回 true 表示已处理，引擎对该按键 preventDefault */
	onKeyDown?(event: KeyboardEvent): boolean | undefined;
	/** 画布光标样式 */
	getCursor?(): string;
	destroy?(): void;
}

/**
 * 修饰键手势：在 `modes` 里的模式下按住修饰键按下鼠标左键，这次手势改由 `create` 出的临时工具处理
 * （如选择模式下 Ctrl+拖动 = 标尺）。临时工具只服务这一次手势，手势结束即 `destroy`。
 */
export interface MapToolChord {
	modifier: "ctrl";
	modes: readonly MapToolMode[];
	create(ctx: MapToolContext): MapTool;
}

export interface MapToolRegistration {
	mode: MapToolMode;
	create(ctx: MapToolContext): MapTool;
	chord?: MapToolChord;
}

export class ToolRegistry {
	private readonly registrations = new Map<MapToolMode, MapToolRegistration>();

	register(registration: MapToolRegistration): () => void {
		if (this.registrations.has(registration.mode)) {
			throw new Error(`Map tool already registered: ${registration.mode}`);
		}
		this.registrations.set(registration.mode, registration);
		return () => {
			if (this.registrations.get(registration.mode) === registration) {
				this.registrations.delete(registration.mode);
			}
		};
	}

	has(mode: MapToolMode): boolean {
		return this.registrations.has(mode);
	}

	get(mode: MapToolMode): MapToolRegistration | undefined {
		return this.registrations.get(mode);
	}

	modes(): MapToolMode[] {
		return [...MAP_TOOL_MODES, ...EXTRA_TOOL_MODES].filter((mode) =>
			this.registrations.has(mode),
		);
	}

	/** 当前模式下按住 `modifier` 时可借用的临时工具（没有则 undefined） */
	findChord(
		mode: MapToolMode | null,
		modifier: MapToolChord["modifier"],
	): MapToolChord | undefined {
		if (mode === null) {
			return undefined;
		}
		for (const registration of this.registrations.values()) {
			const chord = registration.chord;
			if (chord?.modifier === modifier && chord.modes.includes(mode)) {
				return chord;
			}
		}
		return undefined;
	}
}

/**
 * 工具模式切换器（纯状态机）：持有当前模式与当前工具实例，保证
 * 「先 deactivate 旧工具，再 activate 新工具」，未注册的模式被忽略。
 */
export class ToolSwitcher {
	private current: { mode: MapToolMode; tool: MapTool } | null = null;

	constructor(
		private readonly registry: ToolRegistry,
		private readonly context: MapToolContext,
	) {}

	get mode(): MapToolMode | null {
		return this.current?.mode ?? null;
	}

	get tool(): MapTool | null {
		return this.current?.tool ?? null;
	}

	set(mode: MapToolMode): boolean {
		if (this.current?.mode === mode) {
			return true;
		}
		const registration = this.registry.get(mode);
		if (!registration) {
			return false;
		}
		this.clear();
		const tool = registration.create(this.context);
		this.current = { mode, tool };
		tool.activate?.();
		return true;
	}

	clear(): void {
		const previous = this.current;
		this.current = null;
		if (previous) {
			previous.tool.deactivate?.();
			previous.tool.destroy?.();
		}
	}
}
