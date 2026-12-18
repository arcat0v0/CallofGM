/**
 * 绘图 / 贴图 / 笔记 / 迷雾 / ping 各工具的用户设置。工具实例（Pixi 侧）与 React 选项面板共享同一份：
 * 面板改设置，工具读设置；设置变化经 `subscribe` 通知（配合 `useSyncExternalStore`）。
 * 本文件不依赖 Pixi 与 React，可单测。
 */
import type { NoteData } from "@cogm/shared";
import type { DrawingShape } from "../drawings/shapes";
import type { PingStyle } from "../store/map-state";

type Listener = () => void;

export class Observable {
	private readonly listeners = new Set<Listener>();
	private current = 0;

	/** 每次变化自增，作为 `useSyncExternalStore` 的快照 */
	get version(): number {
		return this.current;
	}

	subscribe = (listener: Listener): (() => void) => {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	};

	protected changed(): void {
		this.current += 1;
		for (const listener of [...this.listeners]) {
			listener();
		}
	}
}

/** 绘图工具的「形状」：在文档形状之外多一个「选取」（点中已有绘图以便删除 / 隐藏） */
export type DrawingToolShape = DrawingShape | "select";

interface DrawingHandlers {
	finish: () => void;
	cancel: () => void;
	remove: () => void;
}

type DrawingPatch = Partial<
	Pick<
		DrawingSettings,
		| "shape"
		| "strokeColor"
		| "strokeWidth"
		| "strokeAlpha"
		| "fillEnabled"
		| "fillColor"
		| "fillAlpha"
		| "text"
		| "fontSize"
		| "hidden"
		| "selectedId"
	>
>;

export class DrawingSettings extends Observable {
	shape: DrawingToolShape = "freehand";
	/** `null` 表示取主题的前景色（由工具在使用时解析成 #rrggbb） */
	strokeColor: string | null = null;
	strokeWidth = 4;
	strokeAlpha = 1;
	fillEnabled = false;
	fillColor: string | null = null;
	fillAlpha = 0.25;
	/** 文字工具要放置的内容 */
	text = "";
	fontSize = 48;
	/** GM：新建的绘图对玩家隐藏 */
	hidden = false;
	/** 「选取」模式下选中的绘图 */
	selectedId: string | null = null;
	/** 多边形工具：正在绘制的顶点数（工具回报给面板，用于显示「完成」按钮） */
	pendingVertices = 0;

	private handlers: DrawingHandlers | null = null;

	update(patch: DrawingPatch): void {
		Object.assign(this, patch);
		this.changed();
	}

	setPendingVertices(count: number): void {
		if (this.pendingVertices !== count) {
			this.pendingVertices = count;
			this.changed();
		}
	}

	/** 工具挂接：让面板上的按钮能触发「完成多边形 / 取消 / 删除选中」 */
	bind(handlers: DrawingHandlers | null): void {
		this.handlers = handlers;
	}

	finishPolygon(): void {
		this.handlers?.finish();
	}

	cancelDraft(): void {
		this.handlers?.cancel();
	}

	removeSelected(): void {
		this.handlers?.remove();
	}
}

export type RoofViewMode = "full" | "semi";

export class TileSettings extends Observable {
	layer: "below" | "overhead" = "below";
	roof = false;
	occlusionAlpha = 0.2;
	/** 放置时是否隐藏（GM 先摆好再揭示） */
	hidden = false;
	snap = true;
	selectedId: string | null = null;
	/** GM 看到的屋顶：完整显示，还是半透明（透过屋顶看里面） */
	roofView: RoofViewMode = "full";

	update(
		patch: Partial<
			Pick<
				TileSettings,
				| "layer"
				| "roof"
				| "occlusionAlpha"
				| "hidden"
				| "snap"
				| "selectedId"
				| "roofView"
			>
		>,
	): void {
		Object.assign(this, patch);
		this.changed();
	}
}

export class NoteSettings extends Observable {
	icon: NoteData["icon"] = "pin";
	label = "";
	text = "";
	handoutId: string | null = null;
	hidden = false;
	selectedId: string | null = null;
	/** 请求打开某条笔记的内容（点击地图上的笔记图标）；React 宿主监听 */
	openRequest: { id: string; nonce: number } | null = null;

	update(
		patch: Partial<
			Pick<
				NoteSettings,
				"icon" | "label" | "text" | "handoutId" | "hidden" | "selectedId"
			>
		>,
	): void {
		Object.assign(this, patch);
		this.changed();
	}

	requestOpen(id: string): void {
		this.openRequest = { id, nonce: (this.openRequest?.nonce ?? 0) + 1 };
		this.changed();
	}
}

export type FogOperation = "reveal" | "hide";
export type FogToolShape = "polygon" | "rect" | "brush";

export class FogSettings extends Observable {
	operation: FogOperation = "reveal";
	shape: FogToolShape = "polygon";
	/** 画笔直径（格数） */
	brushCells = 2;
	/** 多边形工具：正在绘制的顶点数 */
	pendingVertices = 0;
	/** 从地图上选中的迷雾操作 */
	selectedId: string | null = null;

	private finishHandler: (() => void) | null = null;
	private cancelHandler: (() => void) | null = null;
	private removeHandler: (() => void) | null = null;

	update(
		patch: Partial<
			Pick<FogSettings, "operation" | "shape" | "brushCells" | "selectedId">
		>,
	): void {
		Object.assign(this, patch);
		this.changed();
	}

	setPendingVertices(count: number): void {
		if (this.pendingVertices !== count) {
			this.pendingVertices = count;
			this.changed();
		}
	}

	bind(
		handlers: {
			finish: () => void;
			cancel: () => void;
			remove: () => void;
		} | null,
	): void {
		this.finishHandler = handlers?.finish ?? null;
		this.cancelHandler = handlers?.cancel ?? null;
		this.removeHandler = handlers?.remove ?? null;
	}

	finishPolygon(): void {
		this.finishHandler?.();
	}

	cancelDraft(): void {
		this.cancelHandler?.();
	}

	removeSelected(): void {
		this.removeHandler?.();
	}
}

export class PingSettings extends Observable {
	/** 触屏长按与不带修饰键的 Alt+点击所用的样式 */
	style: PingStyle = "ping";

	setStyle(style: PingStyle): void {
		if (this.style !== style) {
			this.style = style;
			this.changed();
		}
	}
}

/** 一次地图会话里所有场景工具的设置（挂在 `MapSession.sceneTools`） */
export interface SceneToolSettings {
	drawing: DrawingSettings;
	tile: TileSettings;
	note: NoteSettings;
	fog: FogSettings;
	ping: PingSettings;
}

export function createSceneToolSettings(): SceneToolSettings {
	return {
		drawing: new DrawingSettings(),
		tile: new TileSettings(),
		note: new NoteSettings(),
		fog: new FogSettings(),
		ping: new PingSettings(),
	};
}
