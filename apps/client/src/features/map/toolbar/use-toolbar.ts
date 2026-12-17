import { useEffect, useState } from "react";
import type { MapLayerId } from "../engine/layers";
import type { MapSession } from "../map-session";

/** 订阅本机隐藏的图层集合 */
export function useHiddenLayers(session: MapSession): readonly MapLayerId[] {
	const [hidden, setHidden] = useState(() => session.engine.getHiddenLayers());
	useEffect(() => {
		setHidden(session.engine.getHiddenLayers());
		return session.engine.events.on("layers", ({ hidden: next }) =>
			setHidden(next),
		);
	}, [session]);
	return hidden;
}

/** 订阅触屏的单指框选开关 */
export function useBoxMode(session: MapSession): boolean {
	const [boxMode, setBoxMode] = useState(session.selectSettings.boxMode);
	useEffect(() => {
		setBoxMode(session.selectSettings.boxMode);
		return session.selectSettings.subscribe(() =>
			setBoxMode(session.selectSettings.boxMode),
		);
	}, [session]);
	return boxMode;
}

/** 订阅目标模式的多选追加开关 */
export function useTargetAdditive(session: MapSession): boolean {
	const read = () => session.selectSettings.targetAdditive ?? false;
	const [additive, setAdditive] = useState(read);
	useEffect(() => {
		setAdditive(read());
		return session.selectSettings.subscribe(() => setAdditive(read()));
	}, [session]);
	return additive;
}

/** 订阅 GM 本机「无约束移动（穿墙拖动）」开关 */
export function useFreeMove(session: MapSession): boolean {
	const read = () => session.selectSettings.freeMove ?? false;
	const [freeMove, setFreeMove] = useState(read);
	useEffect(() => {
		setFreeMove(read());
		return session.selectSettings.subscribe(() => setFreeMove(read()));
	}, [session]);
	return freeMove;
}
