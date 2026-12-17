import type { MapPoint } from "@cogm/shared";
import type { MapEngine } from "../engine/map-engine";
import type { MapToolMode } from "../engine/tools";

export interface AmbientAuditionState {
	/** GM 在环境音编辑模式手动开启的光标试听开关（默认关闭） */
	enabled: boolean;
	/** 当前画布内指针的世界坐标；移出画布或关闭试听时为 null */
	pointer: MapPoint | null;
	/** 浏览器是否已完成用户手势解锁音频播放 */
	unlocked: boolean;
	/** 浏览器自动播放策略拦截提示（点击画布或解锁后清除） */
	blocked: boolean;
}

const INITIAL_STATE: AmbientAuditionState = {
	enabled: false,
	pointer: null,
	unlocked: false,
	blocked: false,
};

/** 仅 GM 处于环境音编辑模式时允许光标试听 */
export function canAuditionAmbient(
	isGm: boolean,
	toolMode: MapToolMode,
): boolean {
	return isGm && toolMode === "sound";
}

/** 根据实时权限、模式与开关返回当前生效的临时听者坐标 */
export function activeAuditionPointer(
	state: Pick<AmbientAuditionState, "enabled" | "pointer">,
	isGm: boolean,
	toolMode: MapToolMode,
): MapPoint | null {
	return canAuditionAmbient(isGm, toolMode) && state.enabled
		? state.pointer
		: null;
}

export interface AmbientAuditionStore {
	get(): AmbientAuditionState;
	subscribe(listener: () => void): () => void;
	setEnabled(enabled: boolean): void;
	setPointer(pointer: MapPoint | null): void;
	setUnlocked(unlocked: boolean): void;
	setBlocked(blocked: boolean): void;
	reset(): void;
}

export function createAmbientAuditionStore(): AmbientAuditionStore {
	let state: AmbientAuditionState = INITIAL_STATE;
	const listeners = new Set<() => void>();

	function update(next: AmbientAuditionState): void {
		if (
			next.enabled === state.enabled &&
			next.unlocked === state.unlocked &&
			next.blocked === state.blocked &&
			samePoint(next.pointer, state.pointer)
		) {
			return;
		}
		state = next;
		for (const listener of [...listeners]) {
			listener();
		}
	}

	return {
		get: () => state,
		subscribe(listener) {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
		setEnabled(enabled) {
			if (enabled) {
				update({
					...state,
					enabled: true,
					unlocked: true,
					blocked: false,
				});
			} else {
				update({
					...state,
					enabled: false,
					pointer: null,
					blocked: false,
				});
			}
		},
		setPointer(pointer) {
			if (pointer !== null && !state.enabled) {
				return;
			}
			update({
				...state,
				pointer: pointer ? { x: pointer.x, y: pointer.y } : null,
			});
		},
		setUnlocked(unlocked) {
			update({
				...state,
				unlocked,
				blocked: unlocked ? false : state.blocked,
			});
		},
		setBlocked(blocked) {
			update({
				...state,
				blocked,
			});
		},
		reset() {
			update({
				...state,
				enabled: false,
				pointer: null,
				blocked: false,
			});
		},
	};
}

function samePoint(a: MapPoint | null, b: MapPoint | null): boolean {
	if (a === b) return true;
	if (!a || !b) return false;
	return a.x === b.x && a.y === b.y;
}

const stores = new WeakMap<object, AmbientAuditionStore>();

export function ambientAudition(
	engine: Pick<MapEngine, "events"> | object,
): AmbientAuditionStore {
	let store = stores.get(engine);
	if (!store) {
		store = createAmbientAuditionStore();
		stores.set(engine, store);
	}
	return store;
}

export function isAmbientAuditionActive(
	engine: Pick<MapEngine, "events"> | object,
	isGm: boolean,
	toolMode: MapToolMode,
): boolean {
	return canAuditionAmbient(isGm, toolMode) && ambientAudition(engine).get().enabled;
}
