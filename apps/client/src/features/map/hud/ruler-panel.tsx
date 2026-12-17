import { Eraser, EyeOff, Magnet, MapPinPlus, Undo2 } from "lucide-react";
import { useMemo } from "react";
import { IconButton } from "@/components/ui/icon-button";
import { t } from "@/i18n";
import { formatKeyLabel, useMapKeybindings } from "../engine/keybindings";
import type { MapSession } from "../map-session";
import { createMeasureContext } from "../measure/measure-context";
import { rulerLabels, totalLabelText } from "../measure/ruler-labels";
import { isCompactCanvas } from "../measure/panel-layout";
import { useCanvasSize, useRulerSnapshot } from "../measure/use-measure";
import { useCollectionVersion } from "../scene-tools/use-observable";
import { MeasurePanel } from "./measure-panel";

/**
 * 标尺面板（标尺模式）：读数、中途点编辑（触屏没有空格 / Backspace，用按钮代替）、
 * 吸附与「仅 GM 可见」开关。距离经场景网格与当前规则的测量策略折算。
 */
export function RulerPanel({ session }: { session: MapSession }) {
	const { ruler, getPolicy } = session.measure;
	const version = useCollectionVersion(session, "regions");
	const snapshot = useRulerSnapshot(ruler);
	const keybindings = useMapKeybindings();
	const isGm = session.store.permissions.isGm;
	// 画布窄 / 矮（手机）：面板压成「读数标题 + 按钮」两行，不显示键盘快捷键说明
	const compact = isCompactCanvas(useCanvasSize(session));

	const labels = useMemo(
		() =>
			rulerLabels(
				createMeasureContext(session.engine.config, getPolicy(), session.store.getDocs("regions")),
				snapshot.path,
			),
		[session, getPolicy, snapshot.path, version],
	);
	const active = snapshot.phase !== "idle";
	const waypoints = snapshot.state.waypoints;
	const lastWaypoint = waypoints[waypoints.length - 1];
	const end = snapshot.state.end;
	const canAdd =
		active &&
		end !== null &&
		lastWaypoint !== undefined &&
		(end.x !== lastWaypoint.x || end.y !== lastWaypoint.y);

	const addKey = formatKeyLabel(keybindings.addWaypoint);
	const undoKey = formatKeyLabel(keybindings.undoWaypoint);
	const rulerKey = formatKeyLabel(keybindings.toggleRuler);
	const zoomInKey = formatKeyLabel(keybindings.zoomIn);
	const zoomOutKey = formatKeyLabel(keybindings.zoomOut);
	const hint = active
		? t("map.keys.rulerHintPlaced", { add: addKey, undo: undoKey })
		: t("map.ruler.hintIdle");
	const readout = labels.total ? totalLabelText(labels.total) : null;

	return (
		<MeasurePanel
			title={
				compact
					? (readout ?? hint)
					: t("map.measure.ruler")
			}
			onClose={() => session.engine.setToolMode("select")}
		>
			{compact ? null : (
				<div className="flex min-h-12 flex-col justify-center" aria-live="polite">
					{labels.total ? (
						<>
							<p className="text-headline-small-emph tabular-nums">{readout}</p>
							<p className="text-md-on-surface-variant text-label-small">
								{t("map.ruler.segments", { count: labels.result.segments.length })}
							</p>
						</>
					) : (
						<p className="text-md-on-surface-variant text-body-small">{hint}</p>
					)}
				</div>
			)}

			<div className="flex flex-wrap items-center gap-1.5">
				<IconButton
					size="xs"
					variant="tonal"
					aria-label={t("map.ruler.addWaypoint")}
					title={t("map.ruler.addWaypoint")}
					disabled={!canAdd}
					onClick={() => ruler.addWaypoint()}
				>
					<MapPinPlus />
				</IconButton>
				<IconButton
					size="xs"
					variant="tonal"
					aria-label={t("map.ruler.removeWaypoint")}
					title={t("map.ruler.removeWaypoint")}
					disabled={waypoints.length <= 1}
					onClick={() => ruler.removeWaypoint()}
				>
					<Undo2 />
				</IconButton>
				<IconButton
					size="xs"
					variant="dangerSoft"
					aria-label={t("map.ruler.clear")}
					title={t("map.ruler.clear")}
					disabled={!active}
					onClick={() => ruler.clear()}
				>
					<Eraser />
				</IconButton>
				<span aria-hidden className="bg-md-outline-variant mx-0.5 h-5 w-px" />
				<IconButton
					size="xs"
					selected={snapshot.snap}
					aria-label={t("map.ruler.snap")}
					title={t("map.ruler.snapHint")}
					onClick={() => ruler.setSnap(!snapshot.snap)}
				>
					<Magnet />
				</IconButton>
				{isGm ? (
					<IconButton
						size="xs"
						selected={snapshot.gmOnly}
						aria-label={t("map.ruler.gmOnly")}
						title={t("map.ruler.gmOnlyHint")}
						onClick={() => ruler.setGmOnly(!snapshot.gmOnly)}
					>
						<EyeOff />
					</IconButton>
				) : null}
			</div>
			{compact ? null : (
				<p className="text-md-on-surface-variant text-label-small">
					{t("map.keys.rulerShortcuts", {
						add: addKey,
						undo: undoKey,
						ruler: rulerKey,
						zoomIn: zoomInKey,
						zoomOut: zoomOutKey,
					})}
				</p>
			)}
		</MeasurePanel>
	);
}
