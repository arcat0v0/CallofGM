import { UnsupportedRule } from "@/components/shared/unsupported-rule";
import { t } from "@/i18n";
import { getRuleComponent } from "@/rules/registry";
import { usePlayStore } from "@/stores/play-store";
import { GmPanelShell } from "./gm-panel-fields";

export function CheckPanel({ onClose }: { onClose: () => void }) {
	const characters = usePlayStore((state) => state.characters);
	const ruleId = usePlayStore((state) => state.ruleId);
	const ruleState = usePlayStore((state) => state.ruleState);
	const Panel = getRuleComponent(ruleId ?? characters[0]?.ruleId)?.checkPanel;
	if (!Panel) {
		return (
			<GmPanelShell
				title={t("gm.workbench.checkTitle")}
				subtitle={t("gm.workbench.checkSubtitle")}
				onClose={onClose}
			>
				<UnsupportedRule ruleId={ruleId ?? characters[0]?.ruleId} />
			</GmPanelShell>
		);
	}
	return (
		<Panel characters={characters} ruleState={ruleState} onClose={onClose} />
	);
}
