import { levelOfDoc, tokenCenter } from "@cogm/shared";
import { LocateFixed } from "lucide-react";
import { useSyncExternalStore } from "react";
import { t } from "@/i18n";
import { isRevealed } from "../fog/fog-compose";
import type { MapSession } from "../map-session";
import { DockAction } from "./tool-groups";

/** 只检查本层可见的己方棋子。动态视野尚未就绪时，不用全图视角推断可见性。 */
function myToken({ engine, store }: MapSession) {
	const { permissions } = store;
	if (engine.isDestroyed || permissions.isGm || !store.getSceneId()) return;
	if (engine.getHiddenLayers().includes("tokens")) return;
	const { config } = engine;
	if (config.tokenVision && engine.getVisibleVision() === null) return;
	const level = store.getLevelId?.() ?? null;
	const fog = config.fog.enabled ? store.getDocs("fogReveals") : null;
	const selected = engine.getSelection();
	const visible = store.getDocs("tokens").filter((token) => {
		if (token.hidden || levelOfDoc(config, token) !== level || !permissions.ownsToken(token)) return false;
		const center = tokenCenter(token, config.grid.size);
		return (
			!engine.isTokenConcealed(token.id) && engine.canSeeWorld(center) && (!fog || isRevealed(fog, center))
		);
	});
	return visible.find(({ id }) => selected.includes(id)) ?? visible[0];
}

export function LocateMyToken({
	session,
	rail,
	onSelect,
}: {
	session: MapSession;
	rail: boolean;
	onSelect: () => void;
}) {
	const { engine, store } = session;
	const available = useSyncExternalStore(
		(notify) => {
			const offVision = engine.events.on("vision", notify);
			const offLayers = engine.events.on("layers", notify);
			const offDocs = store.subscribe((change) => {
				if (change.type !== "docs" || change.collection === "tokens" || change.collection === "fogReveals") {
					notify();
				}
			});
			return () => {
				offVision();
				offLayers();
				offDocs();
			};
		},
		() => !!myToken(session),
	);
	if (!available) return null;

	function locate() {
		// 点按时重新读取位置、权限和视野，不沿用上次渲染的目标。
		const token = myToken(session);
		if (!token) return;
		const size = engine.config.grid.size;
		onSelect();
		engine.focusOn(tokenCenter(token, size), { scale: Math.max(engine.getView().scale, 48 / size) });
		engine.setSelection([token.id]);
		engine.canvas.focus({ preventScroll: true });
	}

	return (
		<DockAction
			rail={rail}
			caption={t("map.toolbar.mine")}
			action={{ icon: LocateFixed, label: t("map.toolbar.locateMine"), onClick: locate }}
		/>
	);
}
