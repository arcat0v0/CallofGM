import {
	describeLevelInitialView,
	MapConfig,
	MapInitialView,
	type MapWeatherConfig,
	MapWeatherType,
	sceneLevelExists,
	withLevelInitialView,
} from "@cogm/shared";
import { Scan } from "lucide-react";
import { useCallback, useId, useRef } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
	Select,
	SelectContent,
	SelectGroup,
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
import { LevelSettings } from "./level-settings";
import { useDraftCommit } from "./use-draft-commit";

/**
 * 场景设置（GM）：编辑当前地图的初始视角、网格、视野和天气。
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
	const weatherId = useId();
	const config = session.store.getMapConfig();
	const profiles = getRuleComponent(session.host.getRuleId())?.measurementPolicy?.rangeProfiles;
	const save = useCallback(async (next: MapConfig) => {
		try {
			await (saveConfig ? saveConfig(next) : saveSessionMapConfig(session, next));
		} catch (error) {
			toast.error(errorText(error, "map.scene.saveFailed"));
		}
	}, [session, saveConfig]);

	const pendingSave = useRef(Promise.resolve());
	const commit = useCallback(
		(update: (current: MapConfig) => MapConfig | null) => {
			const sceneId = session.store.getSceneId();
			pendingSave.current = pendingSave.current
				.then(async () => {
					const current = session.store.getMapConfig();
					if (
						!current ||
						session.store.getSceneId() !== sceneId ||
						!session.store.permissions.isGm
					) {
						return;
					}
					const next = update(current);
					if (!next) return;
					const parsed = MapConfig.safeParse(next);
					if (!parsed.success) {
						toast.error(t("map.scene.invalid"));
						return;
					}
					await save(parsed.data);
				})
				.catch((error) => {
					toast.error(errorText(error, "map.scene.saveFailed"));
				});
		},
		[session, save],
	);

	const commitGrid = (patch: GridPatch) => commit((current) => {
		if (!gridPatchChanges(current, patch)) return null;
		const next = applyGridPatch(current, patch);
		if (!next) toast.error(t("map.scene.invalid"));
		return next;
	});
	const commitWeather = (patch: Partial<MapWeatherConfig>) => commit((current) => {
		const next = MapConfig.safeParse({
			...current,
			weather: { ...current.weather, ...patch },
		});
		if (!next.success) {
			toast.error(t("map.scene.invalid"));
			return null;
		}
		return next.data;
	});

	const grid = config?.grid;
	const [color, setColor] = useDraftCommit(grid?.color ?? "#000000", (value) =>
		commitGrid({ color: value }),
	);
	const [alpha, setAlpha] = useDraftCommit(grid?.alpha ?? 0.35, (value) =>
		commitGrid({ alpha: value }),
	);
	const [units, setUnits] = useDraftCommit(grid?.units ?? "", (value) =>
		commitGrid({ units: value }),
	);

	const weather = config?.weather;
	const [intensity, setIntensity] = useDraftCommit(
		weather?.intensity ?? 0.5,
		(value) => commitWeather({ intensity: value }),
	);
	const [windDirection, setWindDirection] = useDraftCommit(
		weather?.windDirection ?? 0,
		(value) => commitWeather({ windDirection: value }),
	);
	const [windSpeed, setWindSpeed] = useDraftCommit(
		weather?.windSpeed ?? 0,
		(value) => commitWeather({ windSpeed: value }),
	);

	if (!config || !grid || !weather || !session.store.permissions.isGm) {
		return null;
	}

	const levelId = session.store.getLevelId?.() ?? null;
	const activeLevel =
		levelId !== null
			? config.levels.find((level) => level.id === levelId) ?? null
			: null;
	const resolvedLevelId = activeLevel ? activeLevel.id : null;
	const resolvedInitial = describeLevelInitialView(config, resolvedLevelId);
	const initial = resolvedInitial.view;
	const floorLabel = activeLevel ? activeLevel.name : t("map.level.ground");

	function captureView() {
		const { center, scale } = session.engine.getView();
		const view = MapInitialView.safeParse({ ...center, scale });
		if (!view.success) {
			toast.error(t("map.scene.viewInvalid"));
			return;
		}
		const targetLevelId = resolvedLevelId;
		commit((current) => {
			if (targetLevelId !== null && !sceneLevelExists(current, targetLevelId)) {
				return null;
			}
			return withLevelInitialView(current, targetLevelId, view.data);
		});
	}

	function clearView() {
		const targetLevelId = resolvedLevelId;
		commit((current) => {
			if (targetLevelId !== null && !sceneLevelExists(current, targetLevelId)) {
				return null;
			}
			return withLevelInitialView(current, targetLevelId, null);
		});
	}

	return (
		<PanelShell
			title={t("map.scene.title")}
			label={t("map.scene.title")}
			onClose={onClose}
		>
			<fieldset className="flex min-w-0 flex-col gap-1.5">
				<legend className="text-label-large-emph">{t("map.scene.initialView")}</legend>
				{config.levels.length > 0 ? (
					<p className="text-label-medium text-md-secondary truncate">
						{t("map.levelView.currentFloor", { name: floorLabel })}
					</p>
				) : null}
				<p role="status" className="text-label-medium text-md-on-surface-variant tabular-nums">
					{initial
						? t(
								resolvedInitial.source === "fallback"
									? "map.levelView.inherited"
									: "map.scene.viewSaved",
								{
									x: Math.round(initial.x),
									y: Math.round(initial.y),
									zoom: Math.round(initial.scale * 100),
								},
							)
						: t("map.scene.viewFit")}
				</p>
				<div className="flex flex-wrap gap-1">
					<Button size="sm" variant="tonal" onClick={captureView}>
						<Scan />{t("map.scene.captureView")}
					</Button>
					{initial && (
						<Button size="sm" variant="ghost" onClick={clearView}>
							{t("map.scene.resetView")}
						</Button>
					)}
				</div>
				<p className="text-md-on-surface-variant text-label-small">
					{t(config.levels.length > 0 ? "map.levelView.hint" : "map.scene.viewHint")}
				</p>
			</fieldset>
			<div className="flex flex-col gap-1.5">
				<Label className="text-label-medium text-md-on-surface-variant">
					{t("map.scene.gridType")}
				</Label>
				<Select
					value={grid.type}
					onValueChange={(value) =>
						commitGrid({ type: value as typeof grid.type })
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
							if (profiles.some(({ id }) => id === rangeProfile)) {
								commit((current) => ({
									...current,
									measurement: { ...current.measurement, rangeProfile },
								}));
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
					onCommit={(size) => commitGrid({ size })}
				/>
				<TokenNumberField
					label={t("map.scene.distance")}
					value={grid.distance}
					min={GRID_LIMITS.distance.min}
					max={GRID_LIMITS.distance.max}
					step={1}
					onCommit={(distance) => commitGrid({ distance })}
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
					onCommit={(offsetX) => commitGrid({ offsetX })}
				/>
				<TokenNumberField
					label={t("map.scene.offsetY")}
					value={grid.offsetY}
					min={GRID_LIMITS.offset.min}
					max={GRID_LIMITS.offset.max}
					step={1}
					onCommit={(offsetY) => commitGrid({ offsetY })}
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
				onCheckedChange={(tokenVision) => commit((current) => ({ ...current, tokenVision }))} />
			<ToggleRow label={t("map.vision.exploration")} checked={config.fogExploration}
				disabled={!config.tokenVision}
				onCheckedChange={(fogExploration) => commit((current) => ({ ...current, fogExploration }))} />
			<Field>
				<FieldLabel htmlFor={weatherId}>{t("map.scene.weather")}</FieldLabel>
				<Select
					value={weather.type}
					onValueChange={(value) => {
						const type = MapWeatherType.safeParse(value);
						if (type.success) commitWeather({ type: type.data });
					}}
				>
					<SelectTrigger id={weatherId} className="h-9">
						<SelectValue />
					</SelectTrigger>
					<SelectContent data-scheme-island="dark">
						<SelectGroup>
							{MapWeatherType.options.map((type) => (
								<SelectItem key={type} value={type}>
									{t(`map.scene.weather.${type}`)}
								</SelectItem>
							))}
						</SelectGroup>
					</SelectContent>
				</Select>
			</Field>
			{weather.type !== "none" && (
				<>
					<SliderRow
						label={t("map.scene.weatherIntensity")}
						value={intensity}
						min={0}
						max={1}
						step={0.05}
						format={(value) => `${Math.round(value * 100)}%`}
						onValueChange={setIntensity}
					/>
					<SliderRow
						label={t("map.scene.windDirection")}
						value={windDirection}
						min={0}
						max={360}
						step={5}
						format={(value) => `${value}°`}
						onValueChange={setWindDirection}
					/>
					<SliderRow
						label={t("map.scene.windSpeed")}
						value={windSpeed}
						min={0}
						max={1}
						step={0.05}
						format={(value) => `${Math.round(value * 100)}%`}
						onValueChange={setWindSpeed}
					/>
				</>
			)}

			<LevelSettings key={session.store.getSceneId()} config={config} commit={commit} />
			<p className="text-md-on-surface-variant text-label-small">
				{t(
					session.host.kind === "module" ? "map.scene.hintModule" : "map.scene.hint",
				)}
			</p>
		</PanelShell>
	);
}
