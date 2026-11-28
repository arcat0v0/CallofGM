import { useI18nVersion } from "@/i18n";
import { useMapSession } from "../map-session";
import { useToolMode } from "../measure/use-measure";
import { RulerPanel } from "./ruler-panel";
import { TemplatePanel } from "./template-panel";

/**
 * 测量面板的宿主：标尺模式显示标尺面板，模板模式显示模板面板，其余模式不显示。
 * 由引擎的模式事件驱动，不持有地图数据。
 */
export function MeasureHudHost() {
	useI18nVersion();
	const session = useMapSession();
	const mode = useToolMode(session);
	if (!session) {
		return null;
	}
	if (mode === "ruler") {
		return <RulerPanel session={session} />;
	}
	if (mode === "template") {
		return <TemplatePanel session={session} />;
	}
	return null;
}
