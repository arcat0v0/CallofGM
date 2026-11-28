/**
 * 团内地图配置的写回（GM）：整份配置经 `scene-map:update` 提交，服务端校验后向全员广播，
 * 本机经 `config` 变化重绘。网格设置、迷雾开关等都走这一条。
 */
import type { MapConfig } from "@cogm/shared";
import { sendSessionCommand } from "@/lib/session-socket";
import {
	MapCommandError,
	waitForMapCommand,
} from "@/stores/play/slices/map-slice";
import type { MapSession } from "../map-session";

export async function saveSessionMapConfig(
	session: Pick<MapSession, "store">,
	config: MapConfig,
): Promise<void> {
	const { store } = session;
	if (store.kind !== "session") {
		throw new MapCommandError(
			"UNSUPPORTED",
			"Map config can only be saved through the session store",
		);
	}
	const sceneId = store.getSceneId();
	if (!sceneId) {
		throw new MapCommandError("SCENE_NOT_FOUND", "No active map scene");
	}
	const commandId = sendSessionCommand("scene-map:update", {
		sceneId,
		map: config,
	});
	if (!commandId) {
		throw new MapCommandError("NOT_CONNECTED", "Not connected to the session");
	}
	await waitForMapCommand(commandId);
}
