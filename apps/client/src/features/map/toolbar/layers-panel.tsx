import { resolveLevelInitialView } from "@cogm/shared";
import { Maximize, Scan } from "lucide-react";
import { Button } from "@/components/ui/button";
import { t, useI18nVersion } from "@/i18n";
import type { MapSession } from "../map-session";
import { PanelShell, ToggleRow } from "../scene-tools/panel-parts";
import { availableLayerToggles, isLayerToggleVisible, type LayerToggleId } from "./layer-toggles";
import { useCollectionVersion } from "../scene-tools/use-observable";
import { useHiddenLayers } from "./use-toolbar";

/**
 * 图层开关：只改本机显示（隐藏网格、贴图、绘图等便于看清底图），不改数据也不影响别人。
 * 迷雾开关只有 GM 有；另附「适应画面」把整张场景放回视野。
 */
export function LayersPanel({
	session,
	hiddenToggles = [],
	onClose,
}: {
	session: MapSession;
	/** 嵌入方不需要的开关（如模组编辑器没有迷雾预览） */
	hiddenToggles?: readonly LayerToggleId[];
	onClose?: () => void;
}) {
	useI18nVersion();
	useCollectionVersion(session);
	const config = session.store.getMapConfig();
	const levelId = session.store.getLevelId?.() ?? null;
	const initial = config ? resolveLevelInitialView(config, levelId) : undefined;
	const hidden = useHiddenLayers(session);
	const toggles = availableLayerToggles(session.store.permissions.isGm).filter(
		(toggle) => !hiddenToggles.includes(toggle.id),
	);
	return (
		<PanelShell
			title={t("map.layers.title")}
			label={t("map.layers.title")}
			onClose={onClose}
		>
			<div className="flex flex-col gap-2.5">
				{toggles.map((toggle) => (
					<ToggleRow
						key={toggle.id}
						label={t(`map.layers.${toggle.id}`)}
						checked={isLayerToggleVisible(toggle, hidden)}
						onCheckedChange={(visible) => {
							for (const layer of toggle.layers) {
								session.engine.setLayerVisible(layer, visible);
							}
						}}
					/>
				))}
			</div>
			<p className="text-md-on-surface-variant text-label-small">
				{t("map.layers.hint")}
			</p>
			<Button
				type="button"
				size="xs"
				variant="tonal"
				onClick={() => session.engine.fitScene()}
			>
				<Maximize />
				{t("map.layers.fit")}
			</Button>
			{initial && (
				<Button
					type="button"
					size="xs"
					variant="tonal"
					onClick={() => session.engine.focusOn(
						{ x: initial.x, y: initial.y },
						{ scale: initial.scale },
					)}
				>
					<Scan />
					{t("map.layers.initial")}
				</Button>
			)}
		</PanelShell>
	);
}
