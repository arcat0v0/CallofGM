import { Eye, EyeOff, ListPlus, Share2, X } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { FilterChip } from "@/components/ui/chip";
import { t } from "@/i18n";
import { type MapSession, useEngineTargets } from "../map-session";
import { isCompactCanvas } from "../measure/panel-layout";
import { useCanvasSize } from "../measure/use-measure";
import { ButtonRow, PanelShell } from "../scene-tools/panel-parts";
import { useTargetAdditive } from "../toolbar/use-toolbar";
import {
	canShareTargets,
	hasRemoteSharedTargets,
	listVisibleSharedTargetPeers,
	resolveVisibleSharedTargets,
	subscribeSharedTargetsTemp,
} from "./shared-targets";
import { visibleTokens } from "./visible-tokens";

const MAX_NAMED_PEERS = 3;

/**
 * 目标模式面板：紧凑展示目标计数（带旁白实时播报）、多选追加开关、一键清空目标，
 * 以及可选的「共享我的目标」（默认关闭，仅 GM/PC）与「显示队友目标」紧凑设置。
 * 窄屏 / 矮画布收束为紧凑条，避免遮挡地图且保留折叠能力。
 */
export function TargetPanel({
	session,
	hint,
}: {
	session: MapSession;
	hint: string;
}) {
	const targets = useEngineTargets(session);
	const additive = useTargetAdditive(session);
	const compact = isCompactCanvas(useCanvasSize(session));
	const count = targets.length;
	const status =
		count > 0 ? t("map.target.count", { count }) : t("map.target.empty");

	const sharedSettings = session.sharedTargets;
	const store = session.store;
	const temp = store?.temp ?? null;
	const hasSharing = Boolean(sharedSettings && store && temp);
	const [remoteTick, setRemoteTick] = useState(0);

	useEffect(() => {
		if (!hasSharing || !store || !temp) {
			return;
		}
		const bump = () => setRemoteTick((value) => value + 1);
		const offs = [
			subscribeSharedTargetsTemp(temp, bump),
			store.subscribe((change) => {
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
		];
		return () => {
			for (const off of offs) {
				off();
			}
		};
	}, [hasSharing, session.engine.events, store, temp]);

	const shareOwn = useSyncExternalStore(
		sharedSettings ? sharedSettings.subscribe : () => () => {},
		() => sharedSettings?.shareOwn ?? false,
		() => false,
	);
	const showRemote = useSyncExternalStore(
		sharedSettings ? sharedSettings.subscribe : () => () => {},
		() => sharedSettings?.showRemote ?? true,
		() => true,
	);

	void remoteTick;
	const canShare = Boolean(
		hasSharing && store && canShareTargets(store.permissions),
	);
	const ownKey = sharedSettings?.ownHolderKey() ?? null;
	const sharedMap = temp?.getState().sharedTargets;
	const hasRemoteTargets =
		hasSharing && hasRemoteSharedTargets(sharedMap, ownKey);
	const visiblePeers =
		hasSharing && sharedSettings && store && temp && showRemote && hasRemoteTargets
			? listVisibleSharedTargetPeers(
					resolveVisibleSharedTargets({
						showRemote: true,
						ownHolderKey: ownKey,
						sharedTargets: sharedMap,
						visibleTokenList: visibleTokens(session.engine, store),
					}),
				)
			: [];
	const overflowPeers = Math.max(0, visiblePeers.length - MAX_NAMED_PEERS);

	return (
		<PanelShell
			title={t("map.target.label")}
			label={t("map.target.label")}
			className={compact ? "gap-2 p-2.5" : undefined}
			actions={
				<span
					aria-live="polite"
					className="text-label-medium text-md-on-surface-variant shrink-0 tabular-nums"
				>
					{status}
				</span>
			}
			onClose={() => {
				session.selectSettings.setTargetAdditive(false);
				session.engine.setToolMode("select");
			}}
		>
			<ButtonRow>
				<FilterChip
					pressed={additive}
					onPressedChange={(next) =>
						session.selectSettings.setTargetAdditive(next)
					}
					aria-description={t("map.target.additiveHint")}
					title={t("map.target.additiveHint")}
					className="h-9 px-3 text-label-medium max-lg:h-11"
				>
					<ListPlus
						aria-hidden
						className="size-4 group-data-[state=on]:hidden"
					/>
					{t("map.target.additive")}
				</FilterChip>
				<Button
					type="button"
					size="xs"
					variant="dangerSoft"
					disabled={count === 0}
					onClick={() => session.engine.setTargets([])}
				>
					<X />
					{t("map.target.clear")}
				</Button>
			</ButtonRow>
			{hasSharing && sharedSettings ? (
				<ButtonRow>
					{canShare ? (
						<FilterChip
							pressed={shareOwn}
							onPressedChange={(next) => sharedSettings.setShareOwn(next)}
							aria-description={t("map.sharedTarget.shareOwnHint")}
							title={t("map.sharedTarget.shareOwnHint")}
							className="h-9 px-3 text-label-medium max-lg:h-11"
						>
							<Share2
								aria-hidden
								className="size-4 group-data-[state=on]:hidden"
							/>
							{t("map.sharedTarget.shareOwn")}
						</FilterChip>
					) : null}
					<FilterChip
						pressed={showRemote}
						onPressedChange={(next) => sharedSettings.setShowRemote(next)}
						aria-description={t("map.sharedTarget.showRemoteHint")}
						title={t("map.sharedTarget.showRemoteHint")}
						className="h-9 px-3 text-label-medium max-lg:h-11"
					>
						{showRemote ? (
							<Eye
								aria-hidden
								className="size-4 group-data-[state=on]:hidden"
							/>
						) : (
							<EyeOff aria-hidden className="size-4" />
						)}
						{t("map.sharedTarget.showRemote")}
					</FilterChip>
				</ButtonRow>
			) : null}
			{hasSharing && (shareOwn || visiblePeers.length > 0 || !showRemote) ? (
				<div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-label-small text-md-on-surface-variant">
					{shareOwn ? (
						<span className="text-md-secondary">
							{t(
								store?.permissions.isGm
									? "map.sharedTarget.sharingActiveGm"
									: "map.sharedTarget.sharingActive",
							)}
						</span>
					) : null}
					{!showRemote ? (
						<span>{t("map.sharedTarget.remoteHidden")}</span>
					) : visiblePeers.length > 0 ? (
						<span className="inline-flex flex-wrap items-center gap-1.5">
							<span>{t("map.sharedTarget.peersLabel")}</span>
							{visiblePeers.slice(0, MAX_NAMED_PEERS).map((peer) => (
								<span
									key={peer.holderKey}
									className="bg-md-surface-container-high text-md-on-surface inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-label-small"
								>
									<span
										aria-hidden
										className="size-2 shrink-0 rounded-full"
										style={{ backgroundColor: peer.color }}
									/>
									<span className="max-w-20 truncate">{peer.name}</span>
								</span>
							))}
							{overflowPeers > 0 ? (
								<span className="tabular-nums">+{overflowPeers}</span>
							) : null}
						</span>
					) : null}
				</div>
			) : null}
			{compact ? null : (
				<p className="text-body-small text-md-on-surface-variant">
					{additive ? t("map.target.additiveHint") : hint}
				</p>
			)}
		</PanelShell>
	);
}
