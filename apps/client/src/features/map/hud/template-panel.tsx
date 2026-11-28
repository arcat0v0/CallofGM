import { RotateCcw, RotateCw, Trash2 } from "lucide-react";
import { useMemo } from "react";
import { SegmentedControl } from "@/components/shared/segmented-control";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { IconButton } from "@/components/ui/icon-button";
import { Label } from "@/components/ui/label";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { useMediaQuery } from "@/lib/use-media-query";
import type { MapSession } from "../map-session";
import { createMeasureContext } from "../measure/measure-context";
import {
	confirmPendingTemplate,
	removeTemplate,
	type TemplateActionDeps,
	updateTemplate,
} from "../measure/template-actions";
import {
	DEFAULT_TEMPLATE_COLOR_PRESET,
	presetHex,
	TEMPLATE_COLOR_PRESETS,
	TEMPLATE_LIMITS,
	TEMPLATE_SHAPES,
	type TemplateColorPreset,
	type TemplateParams,
	type TemplateShape,
	usesAngle,
	usesDirection,
	usesWidth,
} from "../measure/template-params";
import {
	canEditTemplate,
	canPlaceTemplate,
	canRemoveTemplate,
} from "../measure/template-permissions";
import { TEMPLATE_SHAPE_ICONS } from "../measure/template-shape-icons";
import { isCompactCanvas } from "../measure/panel-layout";
import {
	useCanvasSize,
	useTemplateDocsVersion,
	useTemplateSettings,
} from "../measure/use-measure";
import { MeasurePanel } from "./measure-panel";
import { TokenNumberField } from "./token-number-field";

/** 颜色预设的色块（与地图上的色阶同源的 MD 颜色 token） */
const SWATCH_CLASS: Record<TemplateColorPreset, string> = {
	toneWarning: "bg-md-warning",
	toneDanger: "bg-md-error",
	toneSuccess: "bg-md-success",
	toneInfo: "bg-md-secondary",
	toneAccent: "bg-md-primary",
	toneTertiary: "bg-md-tertiary",
};

const COARSE_POINTER = "(pointer: coarse)";

function normalizeDegrees(value: number): number {
	return ((Math.round(value) % 360) + 360) % 360;
}

/**
 * 模板面板（模板模式）：没有选中模板时编辑「下一次放置」的参数；点已放置模板的起点把手选中它后，
 * 同一套字段改为编辑该模板（玩家只能编辑 / 删除自己放置的）。触屏放下预览后在这里确认或取消。
 */
export function TemplatePanel({ session }: { session: MapSession }) {
	const { templates: settings, getPolicy, onError } = session.measure;
	const snapshot = useTemplateSettings(settings);
	useTemplateDocsVersion(session);
	const coarse = useMediaQuery(COARSE_POINTER, false);
	const compact = isCompactCanvas(useCanvasSize(session));
	const { permissions } = session.store;
	const config = session.engine.config;
	const measure = useMemo(
		() => createMeasureContext(config, getPolicy()),
		[config, getPolicy],
	);

	const selected = snapshot.selectedId
		? session.store.getDoc("templates", snapshot.selectedId)
		: undefined;
	const placement = settings.resolve(
		measure.grid,
		presetHex(session.engine.colors, DEFAULT_TEMPLATE_COLOR_PRESET),
	);
	const value: TemplateParams = selected
		? {
				shape: selected.shape,
				distance: selected.distance,
				angle: selected.angle,
				direction: selected.direction,
				width: selected.width,
				color: selected.color,
			}
		: placement;
	const activePreset =
		TEMPLATE_COLOR_PRESETS.find(
			(preset) =>
				presetHex(session.engine.colors, preset).toLowerCase() ===
				value.color.toLowerCase(),
		) ?? null;
	const canEdit = selected
		? canEditTemplate(permissions, selected)
		: canPlaceTemplate(permissions);
	const actionDeps: TemplateActionDeps = {
		engine: session.engine,
		store: session.store,
		onError,
	};

	function change(patch: Partial<TemplateParams>) {
		if (selected) {
			void updateTemplate(actionDeps, selected, patch);
		} else {
			settings.patch(patch);
		}
	}

	const title = selected ? t("map.template.editing") : t("map.measure.template");
	const ShapeIcon = TEMPLATE_SHAPE_ICONS[value.shape];

	return (
		<MeasurePanel
			title={title}
			collapsible
			defaultCollapsed={compact}
			footer={
				!selected && snapshot.pending ? (
					<div className="flex items-center gap-2">
						<Button
							type="button"
							size="xs"
							className="flex-1"
							onClick={() =>
								void confirmPendingTemplate({
									...actionDeps,
									engine: session.engine,
									settings,
									getPolicy,
								})
							}
						>
							{t("map.template.place")}
						</Button>
						<Button
							type="button"
							size="xs"
							variant="tonal"
							className="flex-1"
							onClick={() => settings.setPending(null)}
						>
							{t("map.template.cancel")}
						</Button>
					</div>
				) : null
			}
			onClose={() => {
				settings.setPending(null);
				settings.select(null);
				session.engine.setToolMode("select");
			}}
			headerExtra={
				selected && canRemoveTemplate(permissions, selected) ? (
					<IconButton
						size="xs"
						variant="dangerSoft"
						aria-label={t("map.template.delete")}
						title={t("map.template.delete")}
						onClick={() => {
							settings.select(null);
							void removeTemplate(actionDeps, selected);
						}}
					>
						<Trash2 />
					</IconButton>
				) : null
			}
		>
			<SegmentedControl<TemplateShape>
				aria-label={t("map.template.shape")}
				value={value.shape}
				options={TEMPLATE_SHAPES.map((shape) => {
					const Icon = TEMPLATE_SHAPE_ICONS[shape];
					return {
						value: shape,
						disabled: !canEdit,
						label: (
							<span
								className="flex items-center gap-1"
								title={t(`map.template.shape.${shape}`)}
							>
								<Icon className="size-4" />
								<span className="sr-only min-[420px]:not-sr-only">
									{t(`map.template.shape.${shape}`)}
								</span>
							</span>
						),
					};
				})}
				onValueChange={(shape) => change({ shape })}
				itemClassName="px-2 text-label-medium"
			/>

			<div className="grid grid-cols-2 gap-2">
				<TokenNumberField
					label={`${t(`map.template.distance.${value.shape}`)}${measure.units ? ` (${measure.units})` : ""}`}
					value={Math.round(value.distance * 100) / 100}
					min={TEMPLATE_LIMITS.distance.min}
					max={TEMPLATE_LIMITS.distance.max}
					step={measure.grid.distance}
					disabled={!canEdit}
					onCommit={(distance) => change({ distance })}
				/>
				{usesAngle(value.shape) ? (
					<TokenNumberField
						label={t("map.template.angle")}
						value={value.angle}
						min={TEMPLATE_LIMITS.angle.min}
						max={TEMPLATE_LIMITS.angle.max}
						step={15}
						disabled={!canEdit}
						onCommit={(angle) => change({ angle })}
					/>
				) : null}
				{usesWidth(value.shape) ? (
					<TokenNumberField
						label={`${t("map.template.width")}${measure.units ? ` (${measure.units})` : ""}`}
						value={Math.round(value.width * 100) / 100}
						min={TEMPLATE_LIMITS.width.min}
						max={TEMPLATE_LIMITS.width.max}
						step={measure.grid.distance}
						disabled={!canEdit}
						onCommit={(width) => change({ width })}
					/>
				) : null}
				{usesDirection(value.shape) ? (
					<div className="flex items-end gap-1">
						<div className="min-w-0 flex-1">
							<TokenNumberField
								label={t("map.template.direction")}
								value={normalizeDegrees(value.direction)}
								min={0}
								max={359}
								step={15}
								disabled={!canEdit}
								onCommit={(direction) => change({ direction })}
							/>
						</div>
						<IconButton
							size="xs"
							variant="tonal"
							aria-label={t("map.template.rotateLeft")}
							title={t("map.template.rotateLeft")}
							disabled={!canEdit}
							onClick={() =>
								change({ direction: normalizeDegrees(value.direction - 15) })
							}
						>
							<RotateCcw />
						</IconButton>
						<IconButton
							size="xs"
							variant="tonal"
							aria-label={t("map.template.rotateRight")}
							title={t("map.template.rotateRight")}
							disabled={!canEdit}
							onClick={() =>
								change({ direction: normalizeDegrees(value.direction + 15) })
							}
						>
							<RotateCw />
						</IconButton>
					</div>
				) : null}
			</div>

			<div className="flex flex-col gap-1.5">
				<Label className="text-label-medium text-md-on-surface-variant">
					{t("map.template.color")}
				</Label>
				<ToggleGroup
					type="single"
					aria-label={t("map.template.color")}
					value={activePreset ?? ""}
					disabled={!canEdit}
					onValueChange={(next) => {
						if (next) {
							change({
								color: presetHex(session.engine.colors, next as TemplateColorPreset),
							});
						}
					}}
				>
					{TEMPLATE_COLOR_PRESETS.map((preset) => (
						<ToggleGroupItem
							key={preset}
							value={preset}
							aria-label={t(`map.template.color.${preset}`)}
							title={t(`map.template.color.${preset}`)}
							className="min-w-0! px-2.5!"
						>
							<span
								aria-hidden
								className={cn("size-4 shrink-0 rounded-full", SWATCH_CLASS[preset])}
							/>
						</ToggleGroupItem>
					))}
				</ToggleGroup>
			</div>

			{selected ? (
				<div className="flex items-center gap-2">
					<ShapeIcon aria-hidden className="text-md-on-surface-variant size-4" />
					<p className="text-md-on-surface-variant min-w-0 flex-1 text-label-small">
						{canEdit ? t("map.template.editingHint") : t("map.template.readOnly")}
					</p>
					<Button
						type="button"
						size="xs"
						variant="tonal"
						onClick={() => settings.select(null)}
					>
						{t("map.template.done")}
					</Button>
				</div>
			) : (
				<p className="text-md-on-surface-variant text-label-small">
					{!canEdit
						? t("map.template.cannotPlace")
						: coarse
							? t("map.template.hintTouch")
							: t("map.template.hintMouse")}
				</p>
			)}
		</MeasurePanel>
	);
}
