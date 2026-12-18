import {
	Brush,
	Check,
	Eraser,
	Eye,
	EyeOff,
	RotateCcw,
	Square,
	Pentagon,
	Trash2,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { SegmentedControl } from "@/components/shared/segmented-control";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { t } from "@/i18n";
import { errorText } from "@/lib/errors";
import type { MapSession } from "../map-session";
import {
	ButtonRow,
	PanelShell,
	SliderRow,
	ToggleRow,
} from "../scene-tools/panel-parts";
import type { FogOperation, FogToolShape } from "../scene-tools/settings";
import {
	useCollectionVersion,
	useObservable,
} from "../scene-tools/use-observable";
import { resetFog, revealAllFog, setFogEnabled } from "./fog-actions";

const SHAPES: ReadonlyArray<{
	shape: FogToolShape;
	icon: typeof Brush;
	labelKey: string;
}> = [
	{ shape: "polygon", icon: Pentagon, labelKey: "map.fog.polygon" },
	{ shape: "rect", icon: Square, labelKey: "map.fog.rect" },
	{ shape: "brush", icon: Brush, labelKey: "map.fog.brush" },
];

/** 迷雾选项（仅 GM）：启用开关、揭开 / 遮蔽、多边形 / 矩形 / 画笔、全部揭开与重置 */
export function FogPanel({ session }: { session: MapSession }) {
	const settings = useObservable(session.sceneTools.fog);
	useCollectionVersion(session, "fogReveals");
	const { engine, store } = session;
	const enabled = engine.config.fog.enabled;
	const operations = store.getDocs("fogReveals").length;
	const selected = settings.selectedId
		? store.getDoc("fogReveals", settings.selectedId)
		: undefined;
	const [pending, setPending] = useState(false);
	const [confirmReset, setConfirmReset] = useState(false);

	async function run(task: () => Promise<void>) {
		setPending(true);
		try {
			await task();
		} catch (error) {
			toast.error(errorText(error, "map.fog.failed"));
		} finally {
			setPending(false);
		}
	}

	return (
		<PanelShell title={t("map.fog.title")} label={t("map.fog.title")}>
			<ToggleRow
				label={t("map.fog.enabled")}
				description={t("map.fog.enabledHint")}
				checked={enabled}
				disabled={pending}
				onCheckedChange={(next) => void run(() => setFogEnabled(session, next))}
			/>
			{enabled ? null : (
				<p className="text-md-on-surface-variant text-label-small">
					{t("map.fog.disabledHint")}
				</p>
			)}

			{selected ? (
				<div className="flex flex-col gap-1.5 rounded-lg border border-border p-2">
					<span className="text-label-medium">
						{t("map.fog.selected", {
							mode: t(
								selected.mode === "reveal" ? "map.fog.reveal" : "map.fog.hide",
							),
						})}
					</span>
					<ButtonRow>
						<Button
							type="button"
							variant="tonal"
							size="sm"
							onClick={() => settings.removeSelected()}
						>
							<Trash2 />
							{t("map.fog.deleteSelected")}
						</Button>
					</ButtonRow>
				</div>
			) : null}

			<SegmentedControl<FogOperation>
				aria-label={t("map.fog.operation")}
				value={settings.operation}
				options={[
					{
						value: "reveal",
						label: (
							<span className="inline-flex items-center gap-1.5">
								<Eye className="size-4" />
								{t("map.fog.reveal")}
							</span>
						),
					},
					{
						value: "hide",
						label: (
							<span className="inline-flex items-center gap-1.5">
								<EyeOff className="size-4" />
								{t("map.fog.hide")}
							</span>
						),
					},
				]}
				onValueChange={(operation) => settings.update({ operation })}
			/>

			<div
				role="radiogroup"
				aria-label={t("map.fog.shape")}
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
							settings.update({ shape });
						}}
					>
						<Icon />
					</IconButton>
				))}
			</div>

			{settings.shape === "brush" ? (
				<SliderRow
					label={t("map.fog.brushSize")}
					min={0.5}
					max={8}
					step={0.5}
					value={settings.brushCells}
					format={(value) => t("map.fog.cells", { count: value })}
					onValueChange={(brushCells) => settings.update({ brushCells })}
				/>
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
						{t("map.fog.finish")}
					</Button>
					<Button
						type="button"
						variant="tonal"
						size="sm"
						onClick={() => settings.cancelDraft()}
					>
						{t("map.fog.cancel")}
					</Button>
				</ButtonRow>
			) : null}

			<p className="text-md-on-surface-variant text-label-small">
				{t(`map.fog.hint.${settings.shape}`)}
			</p>

			<ButtonRow>
				<Button
					type="button"
					variant="tonal"
					size="sm"
					disabled={pending}
					onClick={() =>
						void run(async () => {
							await revealAllFog(session);
							if (settings.selectedId !== null) {
								settings.update({ selectedId: null });
							}
						})
					}
				>
					<Eraser />
					{t("map.fog.revealAll")}
				</Button>
				<Button
					type="button"
					variant="tonal"
					size="sm"
					disabled={pending || operations === 0}
					onClick={() => setConfirmReset(true)}
				>
					<RotateCcw />
					{t("map.fog.reset")}
				</Button>
			</ButtonRow>
			<ConfirmDialog
				open={confirmReset}
				onOpenChange={setConfirmReset}
				icon={RotateCcw}
				title={t("map.fog.resetTitle")}
				description={t("map.fog.resetDescription", { count: operations })}
				confirmLabel={t("map.fog.reset")}
				onConfirm={() => {
					setConfirmReset(false);
					void run(async () => {
						await resetFog(session);
						if (settings.selectedId !== null) {
							settings.update({ selectedId: null });
						}
					});
				}}
			/>
		</PanelShell>
	);
}
