import { TriangleAlert } from "lucide-react";
import {
	Alert,
	AlertContent,
	AlertDescription,
	AlertIcon,
} from "@/components/ui/alert";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";

/** 客户端没有对应 RuleComponent 的规则：不再静默回退，统一显示占位 */
function UnsupportedRule({
	ruleId,
	className,
}: {
	ruleId?: string | null;
	className?: string;
}) {
	return (
		<Alert
			variant="warning"
			className={cn("items-center shadow-none", className)}
		>
			<AlertIcon>
				<TriangleAlert aria-hidden="true" />
			</AlertIcon>
			<AlertContent>
				<AlertDescription>
					{ruleId
						? t("rules.unsupportedWithId", { ruleId })
						: t("rules.unsupported")}
				</AlertDescription>
			</AlertContent>
		</Alert>
	);
}

/** 弹窗入口遇到不支持的规则时的占位弹窗 */
function UnsupportedRuleDialog({
	open,
	onClose,
	ruleId,
}: {
	open: boolean;
	onClose: () => void;
	ruleId?: string | null;
}) {
	return (
		<Dialog open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
			<DialogContent className="max-w-md">
				<DialogHeader>
					<DialogTitle>{t("rules.unsupported")}</DialogTitle>
					<DialogDescription className="sr-only">
						{t("rules.unsupported")}
					</DialogDescription>
				</DialogHeader>
				<UnsupportedRule ruleId={ruleId} />
			</DialogContent>
		</Dialog>
	);
}

export { UnsupportedRule, UnsupportedRuleDialog };
