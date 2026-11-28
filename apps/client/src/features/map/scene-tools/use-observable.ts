import { useEffect, useState, useSyncExternalStore } from "react";
import type { MapEngine } from "../engine/map-engine";
import type { MapToolMode } from "../engine/tools";
import type { MapSession } from "../map-session";
import type { Observable } from "./settings";

/** 订阅一份工具设置，设置变化时重渲染；返回设置对象本身（读字段即可） */
export function useObservable<T extends Observable>(observable: T): T {
	useSyncExternalStore(
		observable.subscribe,
		() => observable.version,
		() => observable.version,
	);
	return observable;
}

/** 订阅引擎当前的交互模式 */
export function useToolMode(session: MapSession | null): MapToolMode {
	const [mode, setMode] = useState<MapToolMode>(
		() => session?.engine.toolMode ?? "select",
	);
	useEffect(() => {
		if (!session) {
			setMode("select");
			return;
		}
		setMode(session.engine.toolMode);
		return session.engine.events.on("tool", ({ mode: next }) => setMode(next));
	}, [session]);
	return mode;
}

/** 订阅某个集合的文档变化（含场景切换与权限变化），返回递增的版本号 */
export function useCollectionVersion(
	session: MapSession | null,
	...collections: Array<"tokens" | "tiles" | "drawings" | "templates" | "notes" | "fogReveals">
): number {
	const [version, setVersion] = useState(0);
	const key = collections.join(",");
	// biome-ignore lint/correctness/useExhaustiveDependencies: key 已汇总 collections
	useEffect(() => {
		if (!session) {
			return;
		}
		return session.store.subscribe((change) => {
			if (
				change.type === "reset" ||
				change.type === "access" ||
				change.type === "config" ||
				(change.type === "docs" && collections.includes(change.collection))
			) {
				setVersion((current) => current + 1);
			}
		});
	}, [session, key]);
	return version;
}

export type { MapEngine };
