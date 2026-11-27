import { useMemo } from "react";
import { SegmentedControl } from "@/components/shared/segmented-control";
import { t } from "@/i18n";
import { useMapQualityStore } from "@/stores/map-quality-store";
import {
	MAP_QUALITY_PREFERENCES,
	type MapQualityPreference,
	readDeviceSignals,
	resolveQualityTier,
} from "./engine/quality";

/** 地图画质：自动（按设备信号）或手动指定 低 / 中 / 高；仅影响本机渲染 */
function MapQualityControl({ className }: { className?: string }) {
	const preference = useMapQualityStore((state) => state.preference);
	const setPreference = useMapQualityStore((state) => state.setPreference);
	const resolved = useMemo(
		() => resolveQualityTier(preference, readDeviceSignals()),
		[preference],
	);

	return (
		<div className="flex min-w-0 flex-col gap-1.5">
			<SegmentedControl<MapQualityPreference>
				aria-label={t("map.quality.label")}
				value={preference}
				options={MAP_QUALITY_PREFERENCES.map((value) => ({
					value,
					label: t(`map.quality.${value}`),
				}))}
				onValueChange={setPreference}
				className={className}
				itemClassName="px-2 text-label-medium"
			/>
			{preference === "auto" ? (
				<p role="status" className="text-md-on-surface-variant text-label-small">
					{t("map.quality.autoHint", { tier: t(`map.quality.${resolved}`) })}
				</p>
			) : null}
		</div>
	);
}

export { MapQualityControl };
