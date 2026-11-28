/**
 * 网格对齐工具（`align` 模式）：在底图上放置两个手柄。
 *
 * - 按在手柄上并拖动：接管手势，移动手柄；
 * - 点按空白处（短按且几乎没移动）：放置 / 挪动手柄；
 * - 其余拖动不接管，仍是视口平移与捏合缩放，方便先放大到网格交点再点。
 */
import type { MapEngine } from "../engine/map-engine";
import type { MapPointerEvent, MapTool } from "../engine/tools";
import {
	type AlignHandle,
	type AlignState,
	HANDLE_HIT_PX,
	handleForTap,
	nearestHandle,
} from "./align-state";

export interface AlignToolDeps {
	engine: Pick<MapEngine, "getView">;
	state: AlignState;
}

export class AlignTool implements MapTool {
	private dragging: { pointerId: number; handle: AlignHandle } | null = null;

	constructor(private readonly deps: AlignToolDeps) {}

	activate(): void {
		this.deps.state.setActive(true);
	}

	deactivate(): void {
		this.dragging = null;
		this.deps.state.setActive(false);
	}

	private radius(): number {
		return HANDLE_HIT_PX / Math.max(0.0001, this.deps.engine.getView().scale);
	}

	getCursor(): string {
		return "crosshair";
	}

	onPointerDown(event: MapPointerEvent): boolean {
		if (event.button !== 0 || !event.isPrimary) {
			return false;
		}
		const handle = nearestHandle(this.deps.state.points, event.world, this.radius());
		if (handle === null) {
			return false;
		}
		this.dragging = { pointerId: event.pointerId, handle };
		return true;
	}

	onPointerMove(event: MapPointerEvent): void {
		if (this.dragging?.pointerId === event.pointerId) {
			this.deps.state.setPoint(this.dragging.handle, event.world);
		}
	}

	onPointerUp(): void {
		this.dragging = null;
	}

	onPointerCancel(): void {
		this.dragging = null;
	}

	onTap(event: MapPointerEvent): void {
		if (event.button !== 0) {
			return;
		}
		const { state } = this.deps;
		state.setPoint(handleForTap(state.points, event.world), event.world);
	}
}
