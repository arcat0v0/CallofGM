import type {
	CharacterHistoryResponse,
	CharacterSheetContextResponse,
} from "@cogm/shared";
import { UnsupportedRule } from "@/components/shared/unsupported-rule";
import { getRuleComponent } from "@/rules/registry";

export function SheetFullViewer({
	ruleId,
	sheet,
	background,
	sheetContext,
	history,
}: {
	ruleId: string;
	sheet: unknown;
	background: string;
	sheetContext?: CharacterSheetContextResponse | null;
	history?: CharacterHistoryResponse | null;
}) {
	const Viewer = getRuleComponent(ruleId)?.sheetViewer;
	if (!Viewer) {
		return <UnsupportedRule ruleId={ruleId} />;
	}
	return (
		<Viewer
			sheet={sheet}
			background={background}
			sheetContext={sheetContext}
			history={history}
		/>
	);
}
