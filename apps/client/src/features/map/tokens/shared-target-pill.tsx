import { Eye, EyeOff } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { FilterChip } from "@/components/ui/chip";
import { t } from "@/i18n";
import type { MapSession } from "../map-session";
import {
	canShareTargets,
	hasRemoteSharedTargets,
	listVisibleSharedTargetPeers,
	resolveVisibleSharedTargets,
	subscribeSharedTargetsTemp,
} from "./shared-targets";
import { visibleTokens } from "./visible-tokens";

/**
 * 面向无「目标」工具入口的观战者（OB）的极简接收显示开关：
 * - GM 与 PC 已在 `TargetPanel` 内提供完整设置，本组件对他们不渲染；
 * - 无队友共享且未关闭显示时不占位；一旦有可见队友目标或已手动关闭显示，在画布右上提供一键切换。
 */
export function SharedTargetViewerPill({
	session,
	ownHolderKey,
}: {
	session: MapSession;
	ownHolderKey: () => string | null;
}) {
	const sharedTargets = session.sharedTargets;
	const temp = session.store.temp;
	const [tick, setTick] = useState(0);

	useEffect(() => {
		const bump = () => setTick((value) => value + 1);
		const offs = [
			session.store.subscribe((change) => {
				if (
					change.type === "reset" ||
					change.type === "access" ||
					change.type === "config" ||
					(change.type === "docs" &&
						(change.collection === "tokens" ||
							change.collection === "fogReveals"))
				) {
					bump();
				}
			}),
			session.engine.events.on("vision", bump),
			session.engine.events.on("layers", bump),
			...(temp ? [subscribeSharedTargetsTemp(temp, bump)] : []),
		];
		return () => {
			for (const off of offs) {
				off();
			}
		};
	}, [session, temp]);

	const showRemote = useSyncExternalStore(
		sharedTargets ? sharedTargets.subscribe : () => () => {},
		() => sharedTargets?.showRemote ?? true,
		() => true,
	);

	void tick;
	if (
		!sharedTargets ||
		!temp ||
		canShareTargets(session.store.permissions)
	) {
		return null;
	}

	const ownKey = ownHolderKey();
	const sharedMap = temp.getState().sharedTargets;
	const peers =
		showRemote && hasRemoteSharedTargets(sharedMap, ownKey)
			? listVisibleSharedTargetPeers(
					resolveVisibleSharedTargets({
						showRemote: true,
						ownHolderKey: ownKey,
						sharedTargets: sharedMap,
						visibleTokenList: visibleTokens(session.engine, session.store),
					}),
				)
			: [];

	if (peers.length === 0 && showRemote) {
		return null;
	}

	return (
		<div className="pointer-events-none absolute top-3 right-3 z-20 flex justify-end">
			<FilterChip
				pressed={showRemote}
				onPressedChange={(next) => sharedTargets.setShowRemote(next)}
				title={t("map.sharedTarget.showRemoteHint")}
				className="stage-glass pointer-events-auto h-9 px-3 text-label-medium shadow-overlay max-lg:h-11"
			>
				{showRemote ? (
					<Eye aria-hidden className="size-4" />
				) : (
					<EyeOff aria-hidden className="size-4" />
				)}
				{showRemote
					? t("map.sharedTarget.peersCount", { count: peers.length })
					: t("map.sharedTarget.remoteHidden")}
			</FilterChip>
		</div>
	);
}
