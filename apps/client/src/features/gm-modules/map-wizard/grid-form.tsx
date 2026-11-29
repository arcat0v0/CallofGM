import { GRID_TYPES } from "@cogm/shared";
import { type ReactNode, useId } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { t } from "@/i18n";
import { ColorField } from "@/features/map/scene-tools/color-field";
import { SliderRow } from "@/features/map/scene-tools/panel-parts";
import type { MapEngine } from "@/features/map/engine/map-engine";
import {
	type FieldError,
	type GridDraft,
	type GridErrors,
	type GridField,
} from "./wizard-model";

export interface GridFormValue {
	grid: GridDraft;
	/** 画布四周留白占场景尺寸的比例（0–0.5） */
	padding: number;
}

function fieldMessage(field: GridField, error: FieldError | undefined): string | null {
	return error ? t(`gm.module.mapWizard.grid.error.${error}`, { field: t(`gm.module.mapWizard.grid.${field}`) }) : null;
}

function NumberField({
	label,
	value,
	field,
	error,
	suffix,
	step = 1,
	min,
	max,
	onChange,
}: {
	label: string;
	value: number;
	field: GridField;
	error: FieldError | undefined;
	suffix?: string;
	step?: number;
	min?: number;
	max?: number;
	onChange: (value: number) => void;
}) {
	const id = useId();
	const message = fieldMessage(field, error);
	return (
		<div className="flex min-w-0 flex-col gap-1.5">
			<Label htmlFor={id}>{label}</Label>
			<div className="flex items-center gap-2">
				<Input
					id={id}
					type="number"
					inputMode="decimal"
					step={step}
					min={min}
					max={max}
					value={Number.isFinite(value) ? value : ""}
					aria-invalid={error !== undefined}
					aria-describedby={message ? `${id}-error` : undefined}
					onChange={(event) =>
						onChange(event.target.value === "" ? Number.NaN : Number(event.target.value))
					}
				/>
				{suffix ? (
					<span className="text-body-small text-md-on-surface-variant shrink-0">{suffix}</span>
				) : null}
			</div>
			{message ? (
				<p id={`${id}-error`} className="text-label-small text-danger">
					{message}
				</p>
			) : null}
		</div>
	);
}

/**
 * 网格设置表单（向导与模组地图编辑器共用）：类型、尺寸、每格距离与单位、颜色、透明度、偏移与留白。
 * 受控组件，校验结果由调用方（`validateGrid`）传入；两点对齐面板作为 `children` 放在表单末尾。
 */
export function GridForm({
	value,
	errors,
	engine,
	onChange,
	children,
}: {
	value: GridFormValue;
	errors: GridErrors;
	/** 地图引擎就绪后提供：颜色选择用它解析主题色板 */
	engine?: Pick<MapEngine, "colors"> | null;
	onChange: (next: GridFormValue) => void;
	children?: ReactNode;
}) {
	const { grid, padding } = value;
	const typeId = useId();
	const unitsId = useId();
	const setGrid = (patch: Partial<GridDraft>) => onChange({ ...value, grid: { ...grid, ...patch } });
	const gridless = grid.type === "gridless";
	const unitsMessage = fieldMessage("units", errors.units);

	return (
		<div className="flex flex-col gap-4">
			<div className="flex flex-col gap-1.5">
				<Label htmlFor={typeId}>{t("gm.module.mapWizard.grid.type")}</Label>
				<Select value={grid.type} onValueChange={(type) => setGrid({ type: type as GridDraft["type"] })}>
					<SelectTrigger id={typeId} aria-label={t("gm.module.mapWizard.grid.type")}>
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						{GRID_TYPES.map((type) => (
							<SelectItem key={type} value={type}>
								{t(`gm.module.mapWizard.grid.type.${type}`)}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			</div>

			{gridless ? (
				<p className="text-body-small text-md-on-surface-variant">
					{t("gm.module.mapWizard.grid.gridlessHint")}
				</p>
			) : (
				<>
					<NumberField
						label={t("gm.module.mapWizard.grid.size")}
						field="size"
						value={grid.size}
						error={errors.size}
						suffix="px"
						min={10}
						max={1000}
						step={0.5}
						onChange={(size) => setGrid({ size })}
					/>
					<div className="grid grid-cols-2 gap-3">
						<NumberField
							label={t("gm.module.mapWizard.grid.distance")}
							field="distance"
							value={grid.distance}
							error={errors.distance}
							step={0.5}
							min={0}
							onChange={(distance) => setGrid({ distance })}
						/>
						<div className="flex min-w-0 flex-col gap-1.5">
							<Label htmlFor={unitsId}>{t("gm.module.mapWizard.grid.units")}</Label>
							<Input
								id={unitsId}
								value={grid.units}
								maxLength={16}
								aria-invalid={errors.units !== undefined}
								onChange={(event) => setGrid({ units: event.target.value })}
							/>
							{unitsMessage ? (
								<p className="text-label-small text-danger">{unitsMessage}</p>
							) : null}
						</div>
					</div>
					<div className="grid grid-cols-2 gap-3">
						<NumberField
							label={t("gm.module.mapWizard.grid.offsetX")}
							field="offsetX"
							value={grid.offsetX}
							error={errors.offsetX}
							suffix="px"
							step={0.5}
							onChange={(offsetX) => setGrid({ offsetX })}
						/>
						<NumberField
							label={t("gm.module.mapWizard.grid.offsetY")}
							field="offsetY"
							value={grid.offsetY}
							error={errors.offsetY}
							suffix="px"
							step={0.5}
							onChange={(offsetY) => setGrid({ offsetY })}
						/>
					</div>
					{engine ? (
						<ColorField
							label={t("gm.module.mapWizard.grid.color")}
							value={grid.color}
							fallback={grid.color}
							engine={engine}
							onChange={(color) => setGrid({ color })}
						/>
					) : null}
					<SliderRow
						label={t("gm.module.mapWizard.grid.alpha")}
						min={0}
						max={1}
						step={0.05}
						value={grid.alpha}
						format={(alpha) => `${Math.round(alpha * 100)}%`}
						onValueChange={(alpha) => setGrid({ alpha })}
					/>
				</>
			)}

			<SliderRow
				label={t("gm.module.mapWizard.grid.padding")}
				min={0}
				max={0.5}
				step={0.05}
				value={padding}
				format={(next) => `${Math.round(next * 100)}%`}
				onValueChange={(next) => onChange({ ...value, padding: next })}
			/>
			{children}
		</div>
	);
}
