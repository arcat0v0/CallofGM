/**
 * 本机标尺的状态与设置：标尺工具（指针 / 键盘）、标尺渲染器与 React 面板共享同一个实例。
 *
 * 阶段：
 * - `idle`：没有在测量；
 * - `dragging`：指针按住，端点跟着指针；
 * - `placed`：已放下，标尺留在画面上（鼠标悬停时端点继续跟随），点按加中途点，直到被清除。
 *
 * 任何状态变化都会经 `RulerBroadcaster` 广播给其他人（去重、保活、清除）。
 */
import type { MapPoint } from "@cogm/shared";
import type { RulerBroadcaster } from "./ruler-broadcaster";
import {
	addRulerWaypoint,
	EMPTY_RULER,
	isRulerActive,
	moveRulerEnd,
	removeRulerWaypoint,
	type RulerState,
	rulerPath,
	startRuler,
} from "./ruler-model";

export type RulerPhase = "idle" | "dragging" | "placed";

export interface RulerSnapshot {
	phase: RulerPhase;
	state: RulerState;
	/** 完整路径（中途点 + 端点，已去重）；空表示没有在测量 */
	path: readonly MapPoint[];
	/** 吸附网格的默认值（按住 Shift 临时取反） */
	snap: boolean;
	/** 仅 GM 可见（GM 私下测量） */
	gmOnly: boolean;
}

type Listener = () => void;

export interface RulerControllerDeps {
	broadcaster: RulerBroadcaster | null;
	/** 当前席位是否会向他人广播标尺（观察者的标尺只在本机显示） */
	canBroadcast: () => boolean;
}

export class RulerController {
	private phase: RulerPhase = "idle";
	private state: RulerState = EMPTY_RULER;
	private snapDefault = true;
	private gmOnlyFlag = false;
	private snapshot: RulerSnapshot;
	private readonly listeners = new Set<Listener>();

	constructor(private readonly deps: RulerControllerDeps) {
		this.snapshot = this.build();
	}

	getSnapshot(): RulerSnapshot {
		return this.snapshot;
	}

	subscribe(listener: Listener): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	get isActive(): boolean {
		return this.phase !== "idle";
	}

	// ---------- 设置 ----------

	setSnap(snap: boolean): void {
		if (this.snapDefault !== snap) {
			this.snapDefault = snap;
			this.commit();
		}
	}

	setGmOnly(gmOnly: boolean): void {
		if (this.gmOnlyFlag !== gmOnly) {
			this.gmOnlyFlag = gmOnly;
			this.commit();
		}
	}

	// ---------- 路径编辑 ----------

	/** 在 `origin` 开始测量并进入按住阶段 */
	begin(origin: MapPoint): void {
		this.phase = "dragging";
		this.state = startRuler(origin);
		this.commit();
	}

	/** 重新按住（已放下的标尺上再次按下 / 拖动）：保留已有路径，继续拖端点 */
	resume(): void {
		if (this.phase === "placed") {
			this.phase = "dragging";
			this.commit();
		}
	}

	moveEnd(point: MapPoint): void {
		if (!isRulerActive(this.state)) {
			return;
		}
		const next = moveRulerEnd(this.state, point);
		if (next !== this.state) {
			this.state = next;
			this.commit();
		}
	}

	/** 把当前端点确认为中途点 */
	addWaypoint(): void {
		const next = addRulerWaypoint(this.state);
		if (next !== this.state) {
			this.state = next;
			this.commit();
		}
	}

	/** 撤销最后一个中途点 */
	removeWaypoint(): void {
		const next = removeRulerWaypoint(this.state);
		if (next !== this.state) {
			this.state = next;
			this.commit();
		}
	}

	/** 放下：标尺保留在画面上（只有起点时同样保留，等待点按加点） */
	place(): void {
		if (this.phase === "dragging") {
			this.phase = "placed";
			this.commit();
		}
	}

	/** 结束并清除（广播清除） */
	clear(): void {
		if (this.phase === "idle" && !isRulerActive(this.state)) {
			return;
		}
		this.phase = "idle";
		this.state = EMPTY_RULER;
		this.commit();
	}

	dispose(): void {
		this.listeners.clear();
		this.deps.broadcaster?.dispose();
	}

	// ---------- 内部 ----------

	private build(): RulerSnapshot {
		return {
			phase: this.phase,
			state: this.state,
			path: rulerPath(this.state),
			snap: this.snapDefault,
			gmOnly: this.gmOnlyFlag,
		};
	}

	private commit(): void {
		this.snapshot = this.build();
		const { broadcaster } = this.deps;
		if (broadcaster) {
			if (this.deps.canBroadcast()) {
				// 只有起点（还没拖出去）时别人没有可看的东西
				broadcaster.publish(
					this.snapshot.path.length >= 2 ? this.snapshot.path : [],
					this.gmOnlyFlag,
				);
			} else {
				broadcaster.clear();
			}
		}
		for (const listener of [...this.listeners]) {
			listener();
		}
	}
}
