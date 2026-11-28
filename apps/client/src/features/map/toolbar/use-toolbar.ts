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

/** 订阅「框选」开关（触屏代替 Shift 拖动） */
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
