import { useEffect, useState, useSyncExternalStore } from "react";
import type { MapSession } from "../map-session";
import type { MapToolMode } from "../engine/tools";
import type { RulerController, RulerSnapshot } from "./ruler-controller";
import type {
	TemplateSettings,
	TemplateSettingsSnapshot,
} from "./template-settings";

/** 订阅本机标尺的状态 */
export function useRulerSnapshot(ruler: RulerController): RulerSnapshot {
	return useSyncExternalStore(
		(listener) => ruler.subscribe(listener),
		() => ruler.getSnapshot(),
	);
}

/** 订阅模板放置设置 */
export function useTemplateSettings(
	settings: TemplateSettings,
): TemplateSettingsSnapshot {
	return useSyncExternalStore(
		(listener) => settings.subscribe(listener),
		() => settings.getSnapshot(),
	);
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

/** 订阅画布的屏幕尺寸（CSS 像素）；窗口 / 布局变化时更新 */
export function useCanvasSize(
	session: MapSession | null,
): { width: number; height: number } {
	const [size, setSize] = useState(() => ({
		width: session?.engine.viewInfo().screen.width ?? 0,
		height: session?.engine.viewInfo().screen.height ?? 0,
	}));
	useEffect(() => {
		if (!session) {
			return;
		}
		const sync = (screen: { width: number; height: number }) =>
			setSize((current) =>
				current.width === screen.width && current.height === screen.height
					? current
					: { width: screen.width, height: screen.height },
			);
		sync(session.engine.viewInfo().screen);
		return session.engine.events.on("viewport", (info) => sync(info.screen));
	}, [session]);
	return size;
}

/** 模板文档、场景、席位（权限）或配置变化时递增，读数据 / 判权限的组件据此重算 */
export function useTemplateDocsVersion(session: MapSession | null): number {
	const [version, setVersion] = useState(0);
	useEffect(() => {
		if (!session) {
			return;
		}
		return session.store.subscribe((change) => {
			if (
				change.type === "reset" ||
				change.type === "access" ||
				change.type === "config" ||
				(change.type === "docs" &&
					(change.collection === "templates" || change.collection === "tokens"))
			) {
				setVersion((current) => current + 1);
			}
		});
	}, [session]);
	return version;
}
