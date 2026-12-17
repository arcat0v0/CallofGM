import { useSyncExternalStore } from "react";
import {
	Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { t, useI18nVersion } from "@/i18n";
import { MapKeybindingsControl } from "../engine/keybindings-panel";
import { MapQualityControl } from "../map-quality-control";
import { MapSpeechControl } from "../speech/speech-control";
import type { MapSession } from "../map-session";
import { TokenPlacementPanel } from "../placement/token-placement-panel";
import { PanelShell } from "../scene-tools/panel-parts";
import type { PingStyle } from "../store/map-state";
import { useCollectionVersion, useObservable } from "../scene-tools/use-observable";
import { cn } from "@/lib/utils";

const PING_STYLES: readonly PingStyle[] = ["ping", "alert", "pull"];

/** ping 样式：普通 / 强调 / 拉视角（仅 GM）；附手势提示。ping 本身是手势，不是工具模式 */
export function PingPanel({
	session,
	onClose,
}: {
	session: MapSession;
	onClose?: () => void;
}) {
	useI18nVersion();
	const settings = useObservable(session.sceneTools.ping);
	const isGm = session.store.permissions.isGm;
	return (
		<PanelShell
			title={t("map.ping.title")}
			label={t("map.ping.title")}
			onClose={onClose}
		>
			<div
				role="radiogroup"
				aria-label={t("map.ping.title")}
				className="flex flex-col gap-1"
			>
				{PING_STYLES.filter((style) => style !== "pull" || isGm).map((style) => (
					<button
						key={style}
						type="button"
						role="radio"
						aria-checked={settings.style === style}
						className={cn(
							"flex flex-col rounded-lg px-3 py-2 text-left outline-none transition-colors focus-visible:ring-4 focus-visible:ring-focus-ring/50",
							settings.style === style
								? "bg-md-secondary-container text-md-on-secondary-container"
								: "hover:bg-md-on-surface/8",
						)}
						onClick={() => settings.setStyle(style)}
					>
						<span className="text-label-large">{t(`map.ping.style.${style}`)}</span>
						<span className="text-md-on-surface-variant text-label-small">
							{t(`map.ping.style.${style}Hint`)}
						</span>
					</button>
				))}
			</div>
			<p className="text-md-on-surface-variant text-label-small">
				{t("map.ping.hint")}
			</p>
		</PanelShell>
	);
}

/** 本机显示设置：地图画质分档（自动 / 低 / 中 / 高） */
export function ViewPanel({ session, onClose }: { session: MapSession; onClose?: () => void }) {
	useI18nVersion();
	useCollectionVersion(session, "tokens");
	const { engine, store } = session;
	const perspective = useSyncExternalStore(
		(listener) => engine.events.on("vision-perspective", listener),
		() => engine.getVisionPerspective(),
	);
	return (
		<PanelShell
			title={t("map.view.title")}
			label={t("map.view.title")}
			onClose={onClose}
		>
			{session.host.kind === "session" ? <MapSpeechControl /> : null}
			<MapQualityControl />
			<MapKeybindingsControl />
			{store.permissions.isGm && engine.config.tokenVision ? (
				<Select value={perspective ? `token:${perspective}` : "all"}
					onValueChange={(value) => engine.setVisionPerspective(value === "all" ? null : value.slice(6))}>
					<SelectTrigger aria-label={t("map.vision.perspective")}><SelectValue /></SelectTrigger>
					<SelectContent data-scheme-island="dark">
						<SelectGroup>
							<SelectItem value="all">{t("map.vision.omniscient")}</SelectItem>
							{store.getDocs("tokens").map((token) => (
								<SelectItem key={token.id} value={`token:${token.id}`}>
									{token.name || t("map.vision.unnamed")}
								</SelectItem>
							))}
						</SelectGroup>
					</SelectContent>
				</Select>
			) : null}
			<p className="text-md-on-surface-variant text-label-small">
				{t("map.quality.description")}
			</p>
		</PanelShell>
	);
}

/** 放置 token（GM）：团内人物与 NPC 资料库，可点选放置或拖到地图上 */
export function PlacePanel({
	session,
	onClose,
}: {
	session: MapSession;
	onClose?: () => void;
}) {
	useI18nVersion();
	return (
		<PanelShell
			title={t("map.place.title")}
			label={t("map.place.title")}
			onClose={onClose}
			className="max-h-[min(32rem,100%)] gap-2"
		>
			<TokenPlacementPanel session={session} onPlaced={onClose} className="shrink-0" />
		</PanelShell>
	);
}
