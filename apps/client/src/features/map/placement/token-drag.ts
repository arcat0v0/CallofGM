import type { MapPoint } from "@cogm/shared";
import type { DragEvent } from "react";
import type { MapSession } from "../map-session";
import { TOKEN_SOURCE_MIME } from "../tokens/placement-actions";

type Drop = (point: MapPoint, snap: boolean) => void;

// 原生拖放只携带本次拖动的标识。来源与放置回调留在发起拖动的地图里，
// 不把人物信息写出页面，也不从外部拖入的数据构造 GM 命令。
const drags = new WeakMap<
	MapSession,
	{
		id: string;
		sceneId: string | null;
		levelId: string | null;
		drop: Drop;
	}
>();
let nextDragId = 0;

export function beginTokenDrag(session: MapSession, transfer: DataTransfer, drop: Drop) {
	const id = String(++nextDragId);
	transfer.setData(TOKEN_SOURCE_MIME, id);
	transfer.effectAllowed = "copy";
	drags.set(session, {
		id,
		sceneId: session.store.getSceneId(),
		levelId: session.store.getLevelId?.() ?? null,
		drop,
	});
}

export function endTokenDrag(session: MapSession) {
	drags.delete(session);
}

export function tokenDropHandlers(session: MapSession | null) {
	function activeDrag(event: DragEvent) {
		if (!session || !event.dataTransfer.types.includes(TOKEN_SOURCE_MIME)) return;
		const drag = drags.get(session);
		const { engine, store } = session;
		if (
			drag &&
			!engine.isDestroyed &&
			store.permissions.isGm &&
			drag.sceneId &&
			drag.sceneId === store.getSceneId() &&
			drag.levelId === (store.getLevelId?.() ?? null)
		) {
			return drag;
		}
	}
	return {
		onDragOver(event: DragEvent) {
			if (!activeDrag(event)) return;
			event.preventDefault();
			event.dataTransfer.dropEffect = "copy";
		},
		onDrop(event: DragEvent) {
			const drag = activeDrag(event);
			if (!session || !drag || event.dataTransfer.getData(TOKEN_SOURCE_MIME) !== drag.id) return;
			event.preventDefault();
			endTokenDrag(session);
			drag.drop(session.engine.clientToScene(event.clientX, event.clientY), !event.shiftKey);
		},
	};
}
