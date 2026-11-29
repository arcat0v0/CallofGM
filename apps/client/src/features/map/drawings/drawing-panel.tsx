import {
	Check,
	Circle,
	Eye,
	EyeOff,
	MousePointer2,
	Pencil,
	Pentagon,
	Square,
	Trash2,
	Type,
	X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
	Popover,
	PopoverTrigger,
} from "@/components/ui/popover";
import { t } from "@/i18n";
import { errorText } from "@/lib/errors";
import type { MapSession } from "../map-session";
import { ColorField } from "../scene-tools/color-field";
import { resolvedToHex } from "../scene-tools/color-utils";
import {
	ButtonRow,
	IslandPopoverContent,
	PanelShell,
	SliderRow,
	ToggleRow,
} from "../scene-tools/panel-parts";
import type { DrawingToolShape } from "../scene-tools/settings";
import {
	useCollectionVersion,
	useObservable,
} from "../scene-tools/use-observable";

const SHAPES: ReadonlyArray<{
	shape: DrawingToolShape;
	icon: typeof Pencil;
	labelKey: string;
}> = [
	{ shape: "freehand", icon: Pencil, labelKey: "map.drawing.freehand" },
	{ shape: "rect", icon: Square, labelKey: "map.drawing.rect" },
	{ shape: "ellipse", icon: Circle, labelKey: "map.drawing.ellipse" },
	{ shape: "polygon", icon: Pentagon, labelKey: "map.drawing.polygon" },
	{ shape: "text", icon: Type, labelKey: "map.drawing.text" },
	{ shape: "select", icon: MousePointer2, labelKey: "map.drawing.select" },
];

function ColorSwatch({ color }: { color: string }) {
	// 当前选中的文档颜色是运行时数据，只能用内联 style 表达
	return (
		<span
			aria-hidden
			className="size-4 rounded-full border border-md-outline-variant"
			style={{ backgroundColor: color }}
		/>
	);
}

/** 绘图选项：形状、线条与填充（popover）、文字、选取与删除；玩家看不到「对玩家隐藏」 */
export function DrawingPanel({ session }: { session: MapSession }) {
	const settings = useObservable(session.sceneTools.drawing);
	useCollectionVersion(session, "drawings");
	const { engine, store } = session;
	const isGm = store.permissions.isGm;
	const defaults = {
		stroke: resolvedToHex(engine.colors.resolveVar("--color-md-on-surface")),
		fill: resolvedToHex(engine.colors.resolveVar("--color-md-primary")),
	};
	const strokeColor = settings.strokeColor ?? defaults.stroke;
	const fillColor = settings.fillColor ?? defaults.fill;
	const selected =
		settings.selectedId === null
			? undefined
			: store.getDoc("drawings", settings.selectedId);
	const canDeleteSelected =
		selected !== undefined && store.permissions.canDelete("drawings", selected);

	function toggleSelectedHidden() {
		if (!selected) {
			return;
		}
		store
			.update("drawings", [{ id: selected.id, hidden: !selected.hidden }])
			.catch((error: unknown) =>
				toast.error(errorText(error, "map.drawing.failed")),
			);
	}

	return (
		<PanelShell title={t("map.drawing.title")} label={t("map.drawing.title")}>
			<div
				role="radiogroup"
				aria-label={t("map.drawing.shape")}
				className="flex flex-wrap gap-1.5"
			>
				{SHAPES.map(({ shape, icon: Icon, labelKey }) => (
					<IconButton
						key={shape}
						role="radio"
						aria-checked={settings.shape === shape}
						size="sm"
						variant="tonal"
						selected={settings.shape === shape}
						aria-label={t(labelKey)}
						title={t(labelKey)}
						onClick={() => {
							settings.cancelDraft();
							settings.update({ shape, selectedId: null });
						}}
					>
						<Icon />
					</IconButton>
				))}
			</div>

			{settings.shape !== "select" ? (
				<>
					<ButtonRow>
						<Popover>
							<PopoverTrigger asChild>
								<Button type="button" variant="tonal" size="sm" className="gap-2">
									<ColorSwatch color={strokeColor} />
									{t("map.drawing.stroke")}
								</Button>
							</PopoverTrigger>
							<IslandPopoverContent
								align="start"
								className="flex w-72 max-w-[calc(100vw-24px)] flex-col gap-3"
							>
								<ColorField
									label={t("map.drawing.strokeColor")}
									value={settings.strokeColor}
									fallback={defaults.stroke}
									engine={engine}
									onChange={(hex) => settings.update({ strokeColor: hex })}
								/>
								{settings.shape !== "text" ? (
									<SliderRow
										label={t("map.drawing.strokeWidth")}
										min={1}
										max={40}
										step={1}
										value={settings.strokeWidth}
										format={(value) => `${value}px`}
										onValueChange={(strokeWidth) => settings.update({ strokeWidth })}
									/>
								) : null}
								<SliderRow
									label={t("map.drawing.opacity")}
									min={0.1}
									max={1}
									step={0.05}
									value={settings.strokeAlpha}
									format={(value) => `${Math.round(value * 100)}%`}
									onValueChange={(strokeAlpha) => settings.update({ strokeAlpha })}
								/>
							</IslandPopoverContent>
						</Popover>
						{settings.shape === "rect" ||
						settings.shape === "ellipse" ||
						settings.shape === "polygon" ? (
							<Popover>
								<PopoverTrigger asChild>
									<Button type="button" variant="tonal" size="sm" className="gap-2">
										{settings.fillEnabled ? (
											<ColorSwatch color={fillColor} />
										) : (
											<X className="size-4" />
										)}
										{t("map.drawing.fill")}
									</Button>
								</PopoverTrigger>
								<IslandPopoverContent
									align="start"
									className="flex w-72 max-w-[calc(100vw-24px)] flex-col gap-3"
								>
									<ToggleRow
										label={t("map.drawing.fillEnabled")}
										checked={settings.fillEnabled}
										onCheckedChange={(fillEnabled) => settings.update({ fillEnabled })}
									/>
									<ColorField
										label={t("map.drawing.fillColor")}
										value={settings.fillColor}
										fallback={defaults.fill}
										engine={engine}
										onChange={(hex) =>
											settings.update({ fillColor: hex, fillEnabled: true })
										}
									/>
									<SliderRow
										label={t("map.drawing.opacity")}
										min={0.05}
										max={1}
										step={0.05}
										value={settings.fillAlpha}
										format={(value) => `${Math.round(value * 100)}%`}
										disabled={!settings.fillEnabled}
										onValueChange={(fillAlpha) => settings.update({ fillAlpha })}
									/>
								</IslandPopoverContent>
							</Popover>
						) : null}
					</ButtonRow>

					{settings.shape === "text" ? (
						<div className="flex flex-col gap-2">
							<Label
								htmlFor="map-drawing-text"
								className="text-label-medium text-md-on-surface-variant"
							>
								{t("map.drawing.textLabel")}
							</Label>
							<Input
								id="map-drawing-text"
								value={settings.text}
								maxLength={500}
								placeholder={t("map.drawing.textPlaceholder")}
								onChange={(event) => settings.update({ text: event.target.value })}
							/>
							<SliderRow
								label={t("map.drawing.fontSize")}
								min={16}
								max={200}
								step={4}
								value={settings.fontSize}
								format={(value) => `${value}px`}
								onValueChange={(fontSize) => settings.update({ fontSize })}
							/>
						</div>
					) : null}

					{settings.shape === "polygon" && settings.pendingVertices > 0 ? (
						<ButtonRow>
							<Button
								type="button"
								variant="primary"
								size="sm"
								disabled={settings.pendingVertices < 3}
								onClick={() => settings.finishPolygon()}
							>
								<Check />
								{t("map.drawing.finish")}
							</Button>
							<Button
								type="button"
								variant="tonal"
								size="sm"
								onClick={() => settings.cancelDraft()}
							>
								{t("map.drawing.cancel")}
							</Button>
						</ButtonRow>
					) : null}

					{isGm ? (
						<ToggleRow
							label={t("map.drawing.hidden")}
							description={t("map.drawing.hiddenHint")}
							checked={settings.hidden}
							onCheckedChange={(hidden) => settings.update({ hidden })}
						/>
					) : null}
					<p className="text-md-on-surface-variant text-label-small">
						{t(`map.drawing.hint.${settings.shape}`)}
					</p>
				</>
			) : (
				<div className="flex flex-col gap-2">
					<p className="text-md-on-surface-variant text-label-small">
						{selected
							? t("map.drawing.selected")
							: isGm
								? t("map.drawing.hint.select")
								: t("map.drawing.hint.selectOwn")}
					</p>
					{selected ? (
						<ButtonRow>
							<Button
								type="button"
								variant="tonal"
								size="sm"
								disabled={!canDeleteSelected}
								onClick={() => settings.removeSelected()}
							>
								<Trash2 />
								{t("map.drawing.delete")}
							</Button>
							{isGm ? (
								<Button
									type="button"
									variant="tonal"
									size="sm"
									onClick={toggleSelectedHidden}
								>
									{selected.hidden ? <Eye /> : <EyeOff />}
									{selected.hidden
										? t("map.drawing.show")
										: t("map.drawing.hide")}
								</Button>
							) : null}
						</ButtonRow>
					) : null}
				</div>
			)}
		</PanelShell>
	);
}
