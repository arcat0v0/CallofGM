import { BoxSelect, Plus, X } from "lucide-react";
import { useEffect, useState } from "react";
import { ToolDock, ToolDockButton } from "@/components/shared/tool-dock";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@/components/ui/popover";
import { t, useI18nVersion } from "@/i18n";
import { useEngineSelection, useMapSession } from "./map-session";
import { MeasureToolButtons } from "./measure/measure-tool-buttons";
import { TokenPlacementPanel } from "./placement/token-placement-panel";

/**
 * 地图左上角的工具条：框选开关（触屏代替 Shift 拖动）、取消选择、GM 的放置 token 入口。
 * 任务 10 会把这些入口并入 GM 工具栏 / 移动端底部抽屉；各面板自成一体，可直接搬走。
 */
export function MapControls() {
	useI18nVersion();
	const session = useMapSession();
	const selection = useEngineSelection(session);
	const [boxMode, setBoxMode] = useState(false);

	useEffect(() => {
		if (!session) {
			return;
		}
		setBoxMode(session.selectSettings.boxMode);
		return session.selectSettings.subscribe(() =>
			setBoxMode(session.selectSettings.boxMode),
		);
	}, [session]);

	if (!session) {
		return null;
	}
	const isGm = session.store.permissions.isGm;

	return (
		<ToolDock
			label={t("map.controls.label")}
			className="pointer-events-auto absolute bottom-4 left-1/2 z-10 -translate-x-1/2 p-1"
		>
			<ToolDockButton
				icon={BoxSelect}
				label={t("map.controls.boxSelect")}
				title={t("map.controls.boxSelectHint")}
				showLabel={false}
				active={boxMode}
				onClick={() => session.selectSettings.setBoxMode(!boxMode)}
			/>
			{selection.length > 0 ? (
				<ToolDockButton
					icon={X}
					label={t("map.controls.clearSelection")}
					showLabel={false}
					onClick={() => session.engine.setSelection([])}
				/>
			) : null}
			<MeasureToolButtons session={session} />
			{isGm ? (
				<Popover>
					<PopoverTrigger asChild>
						<ToolDockButton
							icon={Plus}
							label={t("map.place.label")}
							showLabel={false}
						/>
					</PopoverTrigger>
					<PopoverContent
						align="start"
						className="flex max-h-[min(32rem,70dvh)] w-80 max-w-[calc(100vw-24px)] flex-col"
					>
						<h2 className="mb-2 text-title-small-emph">{t("map.place.title")}</h2>
						<TokenPlacementPanel session={session} className="flex-1" />
					</PopoverContent>
				</Popover>
			) : null}
		</ToolDock>
	);
}
