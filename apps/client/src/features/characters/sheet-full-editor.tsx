import type { CharacterSheetContextResponse } from "@cogm/shared";
import type { ReactNode } from "react";
import { UnsupportedRule } from "@/components/shared/unsupported-rule";
import { getRuleComponent } from "@/rules/registry";

export function SheetFullEditor({
	ruleId,
	sheet,
	onChange,
	onSheetAction,
	showValidation,
	onValidityChange,
	onWarningsChange,
	characterName,
	onCharacterNameChange,
	background,
	onBackgroundChange,
	backgroundRequired,
	portraitPreviewUrl,
	portraitPending,
	onPickPortraitFile,
	onClearPendingPortrait,
	onManageExpressions,
	sheetContext,
	onSubmitAction,
	submitLabel,
	submitPending,
	identityHeaderSlot,
}: {
	ruleId: string;
	sheet: unknown;
	onChange: (sheet: unknown) => void;
	onSheetAction?: (input: unknown) => Promise<void>;
	showValidation: boolean;
	onValidityChange: (valid: boolean) => void;
	onWarningsChange?: (count: number) => void;
	characterName?: string;
	onCharacterNameChange?: (name: string) => void;
	background?: string;
	onBackgroundChange?: (background: string) => void;
	backgroundRequired?: boolean;
	portraitPreviewUrl?: string | null;
	portraitPending?: boolean;
	onPickPortraitFile?: (file: File) => void;
	onClearPendingPortrait?: () => void;
	onManageExpressions?: () => void;
	sheetContext?: CharacterSheetContextResponse | null;
	onSubmitAction?: () => void;
	submitLabel?: string;
	submitPending?: boolean;
	identityHeaderSlot?: ReactNode;
}) {
	const CreationEditor = getRuleComponent(ruleId)?.creationEditor;
	if (!CreationEditor) return <UnsupportedRule ruleId={ruleId} />;
	return (
		<CreationEditor
			sheet={sheet}
			onChange={onChange}
			onSheetAction={onSheetAction}
			showValidation={showValidation}
			onValidityChange={onValidityChange}
			onWarningsChange={onWarningsChange}
			characterName={characterName}
			onCharacterNameChange={onCharacterNameChange}
			background={background}
			onBackgroundChange={onBackgroundChange}
			backgroundRequired={backgroundRequired}
			portraitPreviewUrl={portraitPreviewUrl}
			portraitPending={portraitPending}
			onPickPortraitFile={onPickPortraitFile}
			onClearPendingPortrait={onClearPendingPortrait}
			onManageExpressions={onManageExpressions}
			sheetContext={sheetContext}
			onSubmitAction={onSubmitAction}
			submitLabel={submitLabel}
			submitPending={submitPending}
			identityHeaderSlot={identityHeaderSlot}
		/>
	);
}
