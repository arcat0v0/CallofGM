import { Check, Crosshair, RotateCcw } from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
	type AlignableGridType,
	alignCountFields,
	alignGrid,
	SKEW_WARNING_RATIO,
	suggestCellCounts,
} from "@/features/map/align/grid-align";
import type { AlignState } from "@/features/map/align/align-state";
import type { MapSession } from "@/features/map/map-session";
import { useObservable } from "@/features/map/scene-tools/use-observable";
import { t } from "@/i18n";
import type { GridDraft } from "./wizard-model";

function parseCount(text: string): number {
	return text.trim() === "" ? Number.NaN : Number(text);
}

function CountField({
	label,
	value,
	onChange,
}: {
	label: string;
	value: string;
	onChange: (value: string) => void;
}) {
	const id = useId();
	return (
		<div className="flex min-w-0 flex-1 flex-col gap-1.5">
			<Label htmlFor={id}>{label}</Label>
			<Input
				id={id}
				type="number"
				inputMode="numeric"
				min={0}
				step={1}
				value={value}
				onChange={(event) => onChange(event.target.value)}
			/>
		</div>
	);
}

/**
 * 两点对齐：在地图上取两个相隔已知格数的位置（方格取格角，六角取格心），填入相隔格数，
 * 「应用」后按两点反推格子尺寸与偏移，网格预览随即对齐到底图。
 * 地图上的取点由引擎里的 `align` 工具完成，这里只负责开关、格数输入与应用。
 */
export function AlignPanel({
	align,
	session,
	grid,
	onApply,
}: {
	align: AlignState;
	/** 引擎就绪后的会话（用来切换到取点模式）；未就绪时按钮不可用 */
	session: MapSession | null;
	grid: GridDraft;
	onApply: (result: { size: number; offsetX: number; offsetY: number }) => void;
}) {
	useObservable(align);
	const [counts, setCounts] = useState({ cols: "1", rows: "0" });
	const [touched, setTouched] = useState(false);
	const pair = align.pair();
	const type = grid.type;

	// 两点变化时按当前格子尺寸预填相隔格数，用户改过之后不再覆盖
	const pairKey = pair
		? `${pair.a.x},${pair.a.y},${pair.b.x},${pair.b.y},${type}`
		: "";
	// biome-ignore lint/correctness/useExhaustiveDependencies: pairKey 汇总了两点与类型
	useEffect(() => {
		if (!pair || touched || type === "gridless") {
			return;
		}
		const suggestion = suggestCellCounts(
			type as AlignableGridType,
			pair.a,
			pair.b,
			grid.size,
		);
		setCounts({ cols: String(suggestion.cols), rows: String(suggestion.rows) });
	}, [pairKey]);

	const fields = type === "gridless" ? { cols: false, rows: false } : alignCountFields(type as AlignableGridType);
	const result = useMemo(
		() =>
			pair && type !== "gridless"
				? alignGrid({
						type: type as AlignableGridType,
						a: pair.a,
						b: pair.b,
						cols: fields.cols ? parseCount(counts.cols) : 0,
						rows: fields.rows ? parseCount(counts.rows) : 0,
					})
				: null,
		// biome-ignore lint/correctness/useExhaustiveDependencies: pair 由 pairKey 标识
		[pairKey, counts, type],
	);

	if (type === "gridless") {
		return null;
	}
	const active = align.active;

	return (
		<section
			aria-label={t("gm.module.mapWizard.align.title")}
			className="border-md-outline-variant/60 bg-md-surface-container-low flex flex-col gap-3 rounded-lg border p-3"
		>
			<header className="flex flex-col gap-1">
				<h3 className="text-title-small-emph">{t("gm.module.mapWizard.align.title")}</h3>
				<p className="text-body-small text-md-on-surface-variant">
					{t(
						type === "square"
							? "gm.module.mapWizard.align.hintSquare"
							: "gm.module.mapWizard.align.hintHex",
					)}
				</p>
			</header>
			<div className="flex flex-wrap items-center gap-2">
				<Button
					type="button"
					size="sm"
					variant={active ? "primary" : "tonal"}
					disabled={!session}
					aria-pressed={active}
					onClick={() => session?.engine.setToolMode(active ? "select" : "align")}
				>
					<Crosshair />
					{active
						? t("gm.module.mapWizard.align.stop")
						: t("gm.module.mapWizard.align.start")}
				</Button>
				{pair || align.points[0] || align.points[1] ? (
					<Button
						type="button"
						size="sm"
						variant="text"
						onClick={() => {
							align.reset();
							setTouched(false);
						}}
					>
						<RotateCcw />
						{t("gm.module.mapWizard.align.clear")}
					</Button>
				) : null}
			</div>
			{active && !pair ? (
				<p role="status" className="text-body-small text-accent">
					{t(
						align.points[0]
							? "gm.module.mapWizard.align.pickSecond"
							: "gm.module.mapWizard.align.pickFirst",
					)}
				</p>
			) : null}
			{pair ? (
				<div className="flex flex-col gap-3">
					<div className="flex gap-3">
						{fields.cols ? (
							<CountField
								label={t(
									type === "square"
										? "gm.module.mapWizard.align.cols"
										: "gm.module.mapWizard.align.stepsRow",
								)}
								value={counts.cols}
								onChange={(cols) => {
									setTouched(true);
									setCounts((current) => ({ ...current, cols }));
								}}
							/>
						) : null}
						{fields.rows ? (
							<CountField
								label={t(
									type === "square"
										? "gm.module.mapWizard.align.rows"
										: "gm.module.mapWizard.align.stepsColumn",
								)}
								value={counts.rows}
								onChange={(rows) => {
									setTouched(true);
									setCounts((current) => ({ ...current, rows }));
								}}
							/>
						) : null}
					</div>
					{result && !result.ok ? (
						<p role="alert" className="text-label-medium text-danger">
							{t(`gm.module.mapWizard.align.error.${result.error}`)}
						</p>
					) : null}
					{result?.ok ? (
						<div className="flex flex-col gap-1.5">
							<p className="text-body-small text-md-on-surface-variant tabular-nums">
								{t("gm.module.mapWizard.align.result", {
									size: result.size,
									x: result.offsetX,
									y: result.offsetY,
								})}
							</p>
							{result.skew > SKEW_WARNING_RATIO ? (
								<p className="text-label-medium text-warning">
									{t("gm.module.mapWizard.align.skew")}
								</p>
							) : null}
							<Button
								type="button"
								size="sm"
								variant="primary"
								className="self-start"
								onClick={() =>
									onApply({
										size: result.size,
										offsetX: result.offsetX,
										offsetY: result.offsetY,
									})
								}
							>
								<Check />
								{t("gm.module.mapWizard.align.apply")}
							</Button>
						</div>
					) : null}
				</div>
			) : null}
		</section>
	);
}
