import { createContext, useContext, useEffect, useState } from "react";
import type { MapEngine } from "./engine/map-engine";
import type { MapHost } from "./host/types";
import type { MeasureHandle } from "./measure";
import type { SceneToolSettings } from "./scene-tools/settings";
import type { SceneDocStore } from "./store/scene-doc-store";
import type { SelectToolSettings } from "./tokens/select-tool";
import type { SharedTargetSettings } from "./tokens/shared-targets";
import type { TurnHighlight } from "./turn/turn-highlight";

/** 一次地图会话：引擎、数据存储与 React 层需要读写的交互设置；MapCanvas 创建引擎后提供 */
export interface MapSession {
	engine: MapEngine;
	store: SceneDocStore;
	selectSettings: SelectToolSettings;
	/** 标尺与测量模板的共享状态（面板与工具按钮读写） */
	measure: MeasureHandle;
	/** 绘图 / 贴图 / 笔记 / 迷雾 / ping 工具的设置（React 面板与引擎内工具共享） */
	sceneTools: SceneToolSettings;
	/** 回合追踪器的当前行动者高亮（团内写入；模组编辑器没有回合追踪，可不提供） */
	turnHighlight?: TurnHighlight;
	/** 队友目标共享的本机配置（仅团内实时地图提供） */
	sharedTargets?: SharedTargetSettings;
	/** 面板读写外部数据的适配器：团内（play store）或模组编辑器（REST） */
	host: MapHost;
}

const MapSessionContext = createContext<MapSession | null>(null);

export const MapSessionProvider = MapSessionContext.Provider;

/** 引擎未就绪（或已销毁）时为 null */
export function useMapSession(): MapSession | null {
	return useContext(MapSessionContext);
}

/** 订阅引擎选择变化 */
export function useEngineSelection(session: MapSession | null): readonly string[] {
	const [ids, setIds] = useState<readonly string[]>(
		() => session?.engine.getSelection() ?? [],
	);
	useEffect(() => {
		if (!session) {
			setIds([]);
			return;
		}
		setIds(session.engine.getSelection());
		return session.engine.events.on("selection", ({ ids: next }) => setIds(next));
	}, [session]);
	return ids;
}

/** 订阅引擎目标集合变化 */
export function useEngineTargets(session: MapSession | null): readonly string[] {
	const [ids, setIds] = useState<readonly string[]>(
		() => session?.engine.getTargets() ?? [],
	);
	useEffect(() => {
		if (!session) {
			setIds([]);
			return;
		}
		setIds(session.engine.getTargets());
		return session.engine.events.on("targets", ({ ids: next }) => setIds(next));
	}, [session]);
	return ids;
}

/** 订阅 token 集合与权限变化，返回随之更新的版本号（读数据时用） */
export function useTokenDocsVersion(session: MapSession | null): number {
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
				(change.type === "docs" && change.collection === "tokens")
			) {
				setVersion((current) => current + 1);
			}
		});
	}, [session]);
	return version;
}
