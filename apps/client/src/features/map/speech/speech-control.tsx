import { MessageSquareText } from "lucide-react";
import { t, useI18nVersion } from "@/i18n";
import { ToggleRow } from "../scene-tools/panel-parts";
import {
	setMapSpeechSettings,
	useMapSpeechSettings,
} from "./speech-settings";

/**
 * 地图棋子发言设置（嵌入「显示与画质」面板，位于画质控件之前）：
 * 提供本机持久化的独立气泡与镜头跟随开关，默认全部关闭。
 */
export function MapSpeechControl() {
	useI18nVersion();
	const settings = useMapSpeechSettings();
	return (
		<div
			data-slot="map-speech-control"
			className="border-md-outline-variant/40 flex min-w-0 flex-col gap-2.5 border-b pb-3"
		>
			<div className="flex min-w-0 items-center gap-1.5">
				<MessageSquareText className="text-md-on-surface-variant size-4 shrink-0" />
				<h3 className="text-label-large-emph truncate">
					{t("map.speech.title")}
				</h3>
			</div>
			<ToggleRow
				label={t("map.speech.bubbles")}
				description={t("map.speech.bubblesHint")}
				checked={settings.bubblesEnabled}
				onCheckedChange={(bubblesEnabled) =>
					setMapSpeechSettings({ bubblesEnabled })
				}
			/>
			<ToggleRow
				label={t("map.speech.followCamera")}
				description={t("map.speech.followCameraHint")}
				checked={settings.followCamera}
				onCheckedChange={(followCamera) =>
					setMapSpeechSettings({ followCamera })
				}
			/>
		</div>
	);
}
