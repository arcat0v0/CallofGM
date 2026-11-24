import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { t } from "@/i18n";
import { ContentLibrary } from "./content-library";

/** 在人物卡页等处弹出的资料库 */
function ContentLibraryDialog({
	ruleId,
	open,
	onOpenChange,
}: {
	ruleId: string;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}) {
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="flex max-h-[calc(100dvh-2rem)] max-w-2xl flex-col gap-3">
				<DialogHeader>
					<DialogTitle>{t("contentLibrary.title")}</DialogTitle>
					<DialogDescription>{t("contentLibrary.description")}</DialogDescription>
				</DialogHeader>
				<ContentLibrary ruleId={ruleId} className="min-h-0 flex-1" />
			</DialogContent>
		</Dialog>
	);
}

export { ContentLibraryDialog };
