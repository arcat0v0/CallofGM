import type { MapConfig } from "@cogm/shared";
import { useCallback, useId } from "react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { t, useI18nVersion } from "@/i18n";
import { errorText } from "@/lib/errors";
import { getRuleComponent } from "@/rules/registry";
import { TokenNumberField } from "../hud/token-number-field";
import type { MapSession } from "../map-session";
import { ColorField } from "../scene-tools/color-field";
import { resolvedToHex } from "../scene-tools/color-utils";
import { PanelShell, SliderRow, ToggleRow } from "../scene-tools/panel-parts";
import { useCollectionVersion } from "../scene-tools/use-observable";
import { saveSessionMapConfig } from "../store/map-config-actions";
import {
	applyGridPatch,
	GRID_LIMITS,
	GRID_TYPE_OPTIONS,
	type GridPatch,
	gridPatchChanges,
} from "./grid-config";
import { useDraftCommit } from "./use-draft-commit";

/**
 * 场景设置（GM）：编辑当前地图的网格类型、格子大小、每格距离与单位、网格颜色与透明度、偏移。
 * 整份 `MapConfig` 经 `saveConfig` 提交（团内缺省走 `scene-map:update`，模组编辑器传自己的实现），
 * 数值字段停手后提交，颜色与透明度同理，避免每个中间值都发命令。
 */
export function SceneConfigPanel({
	session,
	saveConfig,
	onClose,
}: {
	session: MapSession;
	saveConfig?: (config: MapConfig) => Promise<void>;
	onClose?: () => void;
}) {
	useI18nVersion();
	// 配置（含服务端回写）与权限变化时重绘
	useCollectionVersion(session);
	const unitsId = useId();
	const config = session.store.getMapConfig();
	const profiles = getRuleComponent(session.host.getRuleId())?.measurementPolicy?.rangeProfiles;
	const save = useCallback(async (next: MapConfig) => {
		try {
			await (saveConfig ? saveConfig(next) : saveSessionMapConfig(session, next));
		} catch (error) {
			toast.error(errorText(error, "map.scene.saveFailed"));
		}
	}, [session, saveConfig]);

	const commit = useCallback(
		async (patch: GridPatch) => {
			const current = session.store.getMapConfig();
			if (!current || !gridPatchChanges(current, patch)) return;
			const next = applyGridPatch(current, patch);
			if (!next) {
				toast.error(t("map.scene.invalid"));
				return;
			}
			await save(next);
		},
		[session, save],
	);

	const grid = config?.grid;
	const [color, setColor] = useDraftCommit(grid?.color ?? "#000000", (value) =>
		void commit({ color: value }),
	);
	const [alpha, setAlpha] = useDraftCommit(grid?.alpha ?? 0.35, (value) =>
		void commit({ alpha: value }),
	);
	const [units, setUnits] = useDraftCommit(grid?.units ?? "", (value) =>
		void commit({ units: value }),
	);

	if (!config || !grid) {
		return null;
	}

	return (
		<PanelShell
			title={t("map.scene.title")}
			label={t("map.scene.title")}
			onClose={onClose}
		>
			<div className="flex flex-col gap-1.5">
				<Label className="text-label-medium text-md-on-surface-variant">
					{t("map.scene.gridType")}
				</Label>
				<Select
					value={grid.type}
					onValueChange={(value) =>
						void commit({ type: value as typeof grid.type })
					}
				>
					<SelectTrigger aria-label={t("map.scene.gridType")} className="h-9">
						<SelectValue />
					</SelectTrigger>
					<SelectContent data-scheme-island="dark">
						{GRID_TYPE_OPTIONS.map((type) => (
							<SelectItem key={type} value={type}>
								{t(`map.scene.gridType.${type}`)}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			</div>

			{profiles?.length ? (
				<div className="flex flex-col gap-1.5">
					<Label className="text-label-medium text-md-on-surface-variant">
						{t("map.scene.rangeProfile")}
					</Label>
					<Select
						value={
							profiles.find(({ id }) => id === config.measurement.rangeProfile)
								?.id ?? profiles[0]?.id
						}
						onValueChange={(rangeProfile) => {
							const current = session.store.getMapConfig();
							if (current && profiles.some(({ id }) => id === rangeProfile)) {
								void save({
									...current,
									measurement: { ...current.measurement, rangeProfile },
								});
							}
						}}
					>
						<SelectTrigger aria-label={t("map.scene.rangeProfile")} className="h-9">
							<SelectValue />
						</SelectTrigger>
						<SelectContent data-scheme-island="dark">
							{profiles.map(({ id, label }) => (
								<SelectItem key={id} value={id}>
									{t(label)}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				</div>
			) : null}

			<div className="grid grid-cols-2 gap-2">
				<TokenNumberField
					label={t("map.scene.gridSize")}
					value={grid.size}
					min={GRID_LIMITS.size.min}
					max={GRID_LIMITS.size.max}
					step={10}
					onCommit={(size) => void commit({ size })}
				/>
				<TokenNumberField
					label={t("map.scene.distance")}
					value={grid.distance}
					min={GRID_LIMITS.distance.min}
					max={GRID_LIMITS.distance.max}
					step={1}
					onCommit={(distance) => void commit({ distance })}
				/>
				<div className="flex min-w-0 flex-col gap-1">
					<Label
						htmlFor={unitsId}
						className="text-label-medium text-md-on-surface-variant"
					>
						{t("map.scene.units")}
					</Label>
					<Input
						id={unitsId}
						value={units}
						maxLength={16}
						className="h-9"
						onChange={(event) => setUnits(event.target.value)}
					/>
				</div>
				<TokenNumberField
					label={t("map.scene.offsetX")}
					value={grid.offsetX}
					min={GRID_LIMITS.offset.min}
					max={GRID_LIMITS.offset.max}
					step={1}
					onCommit={(offsetX) => void commit({ offsetX })}
				/>
				<TokenNumberField
					label={t("map.scene.offsetY")}
					value={grid.offsetY}
					min={GRID_LIMITS.offset.min}
					max={GRID_LIMITS.offset.max}
					step={1}
					onCommit={(offsetY) => void commit({ offsetY })}
				/>
			</div>

			<ColorField
				label={t("map.scene.gridColor")}
				value={color}
				fallback={resolvedToHex(session.engine.colors.resolveVar("--color-md-on-surface"))}
				engine={session.engine}
				onChange={setColor}
			/>
			<SliderRow
				label={t("map.scene.gridAlpha")}
				value={alpha}
				min={GRID_LIMITS.alpha.min}
				max={GRID_LIMITS.alpha.max}
				step={0.05}
				format={(value) => `${Math.round(value * 100)}%`}
				onValueChange={setAlpha}
			/>
			<ToggleRow label={t("map.vision.enabled")} checked={config.tokenVision}
				onCheckedChange={(tokenVision) => void save({ ...config, tokenVision })} />
			<ToggleRow label={t("map.vision.exploration")} checked={config.fogExploration}
				disabled={!config.tokenVision}
				onCheckedChange={(fogExploration) => void save({ ...config, fogExploration })} />
			<p className="text-md-on-surface-variant text-label-small">
				{t(
					session.host.kind === "module" ? "map.scene.hintModule" : "map.scene.hint",
				)}
			</p>
		</PanelShell>
	);
}
