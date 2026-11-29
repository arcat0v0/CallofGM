import type {
	ContentPackFailureReport,
	ContentPackInstallReport,
} from "@cogm/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { t } from "@/i18n";

export type ContentPackReportView =
	| { kind: "installed"; report: ContentPackInstallReport }
	| { kind: "rejected"; message: string; report: ContentPackFailureReport };

/** 内容包安装结果：成功给出统计与警告，失败（整包拒绝）逐条列出未通过校验的条目 */
export function ContentPackReportDialog({
	view,
	onClose,
}: {
	view: ContentPackReportView | null;
	onClose: () => void;
}) {
	return (
		<Dialog open={view !== null} onOpenChange={(open) => !open && onClose()}>
			<DialogContent className="flex max-h-[calc(100dvh-2rem)] max-w-xl flex-col gap-3">
				{view?.kind === "installed" ? (
					<>
						<DialogHeader className="pr-10">
							<DialogTitle>{t("contentPacks.reportInstalledTitle")}</DialogTitle>
							<DialogDescription>
								{t("contentPacks.reportInstalledDescription", {
									name: view.report.name,
									version: view.report.version,
									count: view.report.entryCount,
								})}
							</DialogDescription>
						</DialogHeader>
						<div className="flex flex-wrap gap-1.5">
							{Object.entries(view.report.countsByType).map(([type, count]) => (
								<Badge key={type} variant="soft" tone="accent" size="sm">
									{type} · {count}
								</Badge>
							))}
							<Badge variant="soft" size="sm">
								{t("contentPacks.assetCount", { count: view.report.assetCount })}
							</Badge>
							{view.report.replacedVersion ? (
								<Badge variant="soft" tone="warning" size="sm">
									{t("contentPacks.replacedVersion", {
										version: view.report.replacedVersion,
									})}
								</Badge>
							) : null}
						</div>
						{view.report.warnings.length > 0 ? (
							<ul className="text-warning-soft-foreground bg-warning-soft flex flex-col gap-1 rounded-xl px-4 py-3 text-body-small">
								{view.report.warnings.map((warning) => (
									<li key={warning}>{warning}</li>
								))}
							</ul>
						) : null}
						{view.report.conversion && (
							<div className="flex flex-col gap-2 text-body-small">
								<p>
									{t("contentPacks.conversionFailures", {
										count: view.report.conversion.failures.length,
									})}
								</p>
								<ul>
									{view.report.conversion.failures.map((entry, index) => (
										<li key={index}>
											{entry.type} · {entry.name} · {entry.reason}
										</li>
									))}
								</ul>
							</div>
						)}
					</>
				) : view?.kind === "rejected" ? (
					<>
						<DialogHeader className="pr-10">
							<DialogTitle>{t("contentPacks.reportRejectedTitle")}</DialogTitle>
							<DialogDescription>{view.message}</DialogDescription>
						</DialogHeader>
						<ul
							aria-label={t("contentPacks.failures")}
							className="flex min-h-0 flex-col gap-2 overflow-y-auto"
						>
							{view.report.failures.map((failure, index) => (
								<li
									// biome-ignore lint/suspicious/noArrayIndexKey: 报告项无稳定 id
									key={index}
									className="bg-md-surface-container-high flex flex-col gap-1 rounded-xl px-4 py-3"
								>
									<span className="text-md-on-surface text-label-large">
										{failure.entryId ?? t("contentPacks.unknownEntry")}
										{failure.type ? ` · ${failure.type}` : ""}
										{failure.line !== null
											? ` · ${t("contentPacks.line", { line: failure.line })}`
											: ""}
									</span>
									{failure.issues.map((issue) => (
										<span
											key={issue}
											className="text-danger font-mono text-label-small"
										>
											{issue}
										</span>
									))}
								</li>
							))}
							{view.report.totalFailures > view.report.failures.length ? (
								<li className="text-md-on-surface-variant text-body-small">
									{t("contentPacks.moreFailures", {
										count:
											view.report.totalFailures - view.report.failures.length,
									})}
								</li>
							) : null}
						</ul>
					</>
				) : null}
				<DialogFooter>
					<Button type="button" variant="primary" onClick={onClose}>
						{t("common.close")}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
