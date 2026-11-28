import { useSyncExternalStore } from "react";
import type { MapSession } from "./map-session";

/**
 * 当前正在显示的地图会话（全局只有一个团内地图）。
 * `MapSessionProvider` 只覆盖地图画布内部；回合追踪器等在画布之外的面板通过它拿到引擎，
 * 例如点击参战者让地图平移。本文件只持有类型引用，不会把 PixiJS 拉进主包。
 */
let active: MapSession | null = null;
const listeners = new Set<() => void>();

export function setActiveMapSession(session: MapSession | null): void {
	if (active === session) {
		return;
	}
	active = session;
	for (const listener of [...listeners]) {
		listener();
	}
}

export function getActiveMapSession(): MapSession | null {
	return active;
}

function subscribe(listener: () => void): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

export function useActiveMapSession(): MapSession | null {
	return useSyncExternalStore(subscribe, getActiveMapSession, getActiveMapSession);
}
