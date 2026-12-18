/**
 * 笔记工具（`note` 模式，仅 GM）：点空白处按面板里的设置放一条笔记并选中，
 * 点已有笔记选中它（面板即时编辑图标 / 标题 / 关联情报 / 隐藏），拖动移动，Delete 删除。
 *
 * 选择模式（普通浏览）下点笔记是「打开」，由渲染器与选择适配器处理；本工具只负责编辑。
 * 权限只做客户端门控，最终裁决在服务端。本文件不依赖 Pixi 运行时，便于单测。
 */
import type { MapPoint } from "@cogm/shared";
import type { MapEngine } from "../engine/map-engine";
import type { MapPointerEvent, MapTool } from "../engine/tools";
import type { LocalOverrides } from "../scene-tools/overrides";
import type { NoteSettings } from "../scene-tools/settings";
import {
	applyElementSelection,
	type SelectableElements,
} from "../selection/element-picker";
import type { SceneDocStore } from "../store/scene-doc-store";
import { NOTE_RADIUS_PX, pickTopNote } from "./note-geometry";

export type NoteToolEngine = Pick<
	MapEngine,
	"getView" | "reportCommandError" | "setSelection" | "setToolMode"
>;

export type NoteToolStore = Pick<
	SceneDocStore,
	"getDocs" | "create" | "update" | "remove" | "permissions"
>;

export interface NoteToolDeps {
	engine: NoteToolEngine;
	store: NoteToolStore;
	settings: NoteSettings;
	overrides: LocalOverrides<MapPoint>;
	elements?: SelectableElements;
}

const MOVE_SLOP_PX = 4;

interface Gesture {
	pointerId: number;
	id: string;
	startWorld: MapPoint;
	startScreen: MapPoint;
	origin: MapPoint;
	current: MapPoint;
	moved: boolean;
}

export class NoteTool implements MapTool {
	private gesture: Gesture | null = null;

	constructor(private readonly deps: NoteToolDeps) {}

	deactivate(): void {
		this.abort();
		this.deps.settings.update({ selectedId: null });
	}

	private px(screenPixels: number): number {
		return screenPixels / Math.max(0.0001, this.deps.engine.getView().scale);
	}

	private get canEdit(): boolean {
		return this.deps.store.permissions.canCreate("notes");
	}

	private positionOf = (note: { id: string; x: number; y: number }): MapPoint =>
		this.deps.overrides.get(note.id) ?? { x: note.x, y: note.y };

	getCursor(): string {
		return this.canEdit ? "crosshair" : "";
	}

	onPointerDown(event: MapPointerEvent): boolean {
		if (event.button !== 0 || !event.isPrimary || !this.canEdit) {
			return false;
		}
		const hit = pickTopNote(
			this.deps.store.getDocs("notes"),
			event.world,
			this.px(NOTE_RADIUS_PX + 4),
			this.positionOf,
		);
		if (!hit) {
			return false;
		}
		this.deps.settings.update({ selectedId: hit.id });
		const origin = this.positionOf(hit);
		this.gesture = {
			pointerId: event.pointerId,
			id: hit.id,
			startWorld: event.world,
			startScreen: event.screen,
			origin,
			current: origin,
			moved: false,
		};
		return true;
	}

	onPointerMove(event: MapPointerEvent): void {
		const gesture = this.gesture;
		if (!gesture || event.pointerId !== gesture.pointerId) {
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
		gesture.current = {
			x: gesture.origin.x + event.world.x - gesture.startWorld.x,
			y: gesture.origin.y + event.world.y - gesture.startWorld.y,
		};
		this.deps.overrides.set(gesture.id, gesture.current);
	}

	onPointerUp(): void {
		const gesture = this.gesture;
		this.gesture = null;
		if (!gesture) {
			return;
		}
		if (!gesture.moved) {
			return;
		}
		const { store, overrides, engine } = this.deps;
		store
			.update("notes", [
				{ id: gesture.id, x: gesture.current.x, y: gesture.current.y },
			])
			.then(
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
		}
	}

	/** 点空白处：按当前设置放一条新笔记，并选中它方便继续编辑 */
	onTap(event: MapPointerEvent): void {
		if (!this.canEdit) {
			return;
		}
		const { settings, store, engine, elements } = this.deps;
		if (elements) {
			const picked = elements.pick(event.world);
			if (picked) {
				applyElementSelection(engine, elements, picked);
				return;
			}
		}
		store
			.create("notes", [
				{
					x: Math.round(event.world.x),
					y: Math.round(event.world.y),
					icon: settings.icon,
					label: settings.label.trim(),
					text: settings.text,
					handoutId: settings.handoutId,
					...(settings.hidden ? { hidden: true } : {}),
				},
			])
			.then(
				(ids) => {
					if (ids[0]) {
						settings.update({ selectedId: ids[0] });
					}
				},
				(error: unknown) => engine.reportCommandError(error),
			);
	}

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
		const id = settings.selectedId;
		const doc = store.getDocs("notes").find((note) => note.id === id);
		if (!doc || !store.permissions.canDelete("notes", doc)) {
			return;
		}
		settings.update({ selectedId: null });
		store.remove("notes", [doc.id]).catch((error: unknown) => engine.reportCommandError(error));
	}
}
