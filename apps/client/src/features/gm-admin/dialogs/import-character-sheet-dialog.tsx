import type { CharacterImportPreviewResponse } from "@cogm/shared";
import {
	ArrowLeft,
	Check,
	CircleCheck,
	Info,
	TriangleAlert,
	X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { FilePicker } from "@/components/shared/file-picker";
import { Alert, AlertDescription, AlertIcon } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { t } from "@/i18n";
import { api } from "@/lib/api";
import { errorText } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { getRuleComponent, listRuleComponents } from "@/rules/registry";

function ImportCharacterSheetDialog({
	open,
	onOpenChange,
	onImported,
	updateCharacterId,
	expectedVersion,
	ruleId: requestedRuleId,
	scope = "gm",
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onImported?: () => void;
	updateCharacterId?: string | null;
	expectedVersion?: number | undefined;
	ruleId?: string;
	scope?: "gm" | "pl";
}) {
	// 未指定规则时（如 GM 首页入口）取第一个声明 Excel 导入能力的规则
	const ruleId =
		requestedRuleId ??
		listRuleComponents().find((component) => component.capabilities?.excelImport)
			?.metadata.id ??
		"";
	const [file, setFile] = useState<File | null>(null);
	const [preview, setPreview] = useState<CharacterImportPreviewResponse | null>(
		null,
	);
	const [kind, setKind] = useState<"pc" | "npc">("pc");
	const [pending, setPending] = useState(false);
	const generationRef = useRef(0);
	const previewRequestRef = useRef(0);
	const lifecycleKey = JSON.stringify([
		open,
		scope,
		ruleId,
		updateCharacterId ?? null,
	]);

	useEffect(() => {
		void lifecycleKey;
		generationRef.current += 1;
		previewRequestRef.current += 1;
		setFile(null);
		setPreview(null);
		setPending(false);
	}, [lifecycleKey]);

	function handleOpenChange(nextOpen: boolean) {
		if (!nextOpen) {
			generationRef.current += 1;
			previewRequestRef.current += 1;
			setFile(null);
			setPreview(null);
			setPending(false);
		}
		onOpenChange(nextOpen);
	}

	async function uploadPreview(next: File) {
		const generation = generationRef.current;
		const requestId = ++previewRequestRef.current;
		setFile(next);
		setPreview(null);
		setPending(true);
		try {
			const body = new FormData();
			body.append("file", next);
			body.append("ruleId", ruleId);
			const query = updateCharacterId
				? `?characterId=${encodeURIComponent(updateCharacterId)}`
				: "";
			const result = await api<CharacterImportPreviewResponse>(
				`/${scope}/characters/import/preview${query}`,
				{ method: "POST", body },
			);
			if (
				generationRef.current !== generation ||
				previewRequestRef.current !== requestId
			) {
				return;
			}
			setPreview(result);
		} catch (error) {
			if (
				generationRef.current !== generation ||
				previewRequestRef.current !== requestId
			) {
				return;
			}
			toast.error(errorText(error, "gm.importSheet.parseFailed"));
		} finally {
			if (
				generationRef.current === generation &&
				previewRequestRef.current === requestId
			) {
				setPending(false);
			}
		}
	}

	async function confirm() {
		if (!preview) {
			return;
		}
		if (preview.preview.errors.length > 0) {
			toast.error(t("gm.importSheet.errors"));
			return;
		}
		const generation = generationRef.current;
		setPending(true);
		try {
			await api(`/${scope}/characters/import/confirm`, {
				method: "POST",
				body: JSON.stringify({
					importToken: preview.importToken,
					kind: scope === "pl" ? "pc" : kind,
					...(updateCharacterId ? { characterId: updateCharacterId } : {}),
					...(expectedVersion === undefined ? {} : { expectedVersion }),
				}),
			});
			if (generationRef.current !== generation) {
				return;
			}
			toast.success(
				updateCharacterId
					? t("gm.importSheet.updated")
					: t("gm.importSheet.imported"),
			);
			generationRef.current += 1;
			previewRequestRef.current += 1;
			setPreview(null);
			setFile(null);
			setPending(false);
			onOpenChange(false);
			onImported?.();
		} catch (error) {
			if (generationRef.current !== generation) {
				return;
			}
			toast.error(errorText(error, "gm.importSheet.importFailed"));
		} finally {
			if (generationRef.current === generation) {
				setPending(false);
			}
		}
	}

	const rule = getRuleComponent(ruleId);
	const sheet = preview && rule ? rule.parseSheet(preview.preview.sheetData) : null;
	const excelImport = rule?.capabilities?.excelImport;
	const attributes = sheet ? (excelImport?.previewAttributes(sheet) ?? []) : [];
	const skills = (sheet && rule ? rule.skillEntries(sheet) : []).slice(0, 6);
	const hasErrors = (preview?.preview.errors.length ?? 0) > 0;

	if (!rule || !excelImport) {
		return null;
	}
	return (
		<Dialog open={open} onOpenChange={handleOpenChange}>
			<DialogContent className="max-w-160 gap-0 p-0" showCloseButton={false}>
				<DialogHeader className="flex-row items-center justify-between px-5 py-[18px]">
					<div className="flex flex-col gap-0.5">
						<DialogTitle>
							{updateCharacterId
								? t("gm.importSheet.updateTitle")
								: t("gm.importSheet.title")}
						</DialogTitle>
						<DialogDescription>
							{updateCharacterId
								? t("gm.importSheet.updateDescription")
								: t("gm.importSheet.description")}
						</DialogDescription>
					</div>
					<Button
						variant="ghost"
						size="icon-sm"
						aria-label={t("gm.importSheet.close")}
						onClick={() => handleOpenChange(false)}
					>
						<X />
					</Button>
				</DialogHeader>
				<div className="flex flex-col gap-4 px-5 py-5">
					<div className="flex flex-col gap-1.5">
						<FilePicker
							name="sheet"
							accept=".xlsx"
							label={t("gm.importSheet.chooseFile")}
							value={file?.name ?? ""}
							className="w-full max-w-none"
							onChange={(event) => {
								const next = event.target.files?.[0];
								event.currentTarget.value = "";
								if (next) {
									void uploadPreview(next);
								}
							}}
						/>
						<p className="text-foreground-tertiary text-label-small">
							{t("gm.importSheet.formatHint")}
						</p>
					</div>
					{preview ? (
						<>
							<div className="flex items-center gap-2">
								<span className="text-foreground font-sans text-title-medium-emph">
									{preview.preview.characterName}
								</span>
								<Badge
									variant="soft"
									tone={kind === "pc" ? "accent" : "default"}
									size="sm"
								>
									{kind.toUpperCase()}
								</Badge>
								<Button
									type="button"
									size="sm"
									variant="tertiary"
									className="h-7"
									disabled={scope === "pl"}
									onClick={() => setKind(kind === "pc" ? "npc" : "pc")}
								>
									{t("gm.importSheet.switchKind", {
										kind: kind === "pc" ? "NPC" : "PC",
									})}
								</Button>
							</div>
							<p className="text-foreground-secondary text-body-small">
								{attributes
									.map(({ label, value }) => `${label} ${value}`)
									.join(" / ")}
							</p>
							<p className="text-foreground-secondary text-body-small">
								{skills
									.map(({ key, value }) => `${rule.skillLabel(key)} ${value}`)
									.join(" · ")}
							</p>
							{preview.preview.providedFields.length > 0 ? (
								<p className="text-foreground-tertiary text-label-small">
									{t("gm.importSheet.providedFields", {
										count: preview.preview.providedFields.length,
									})}
								</p>
							) : null}
							{preview.preview.errors.length > 0 ? (
								<Alert>
									<AlertIcon>
										<TriangleAlert />
									</AlertIcon>
									<AlertDescription>
										{preview.preview.errors
											.map((error) => error.message)
											.join("；")}
									</AlertDescription>
								</Alert>
							) : (
								<Alert>
									<AlertIcon>
										<CircleCheck />
									</AlertIcon>
									<AlertDescription>
										{t("gm.importSheet.noErrors")}
									</AlertDescription>
								</Alert>
							)}
							{preview.preview.warnings.length > 0 ? (
								<Alert>
									<AlertIcon>
										<Info />
									</AlertIcon>
									<AlertDescription>
										{preview.preview.warnings
											.map((warning) => warning.message)
											.join("；")}
									</AlertDescription>
								</Alert>
							) : null}
						</>
					) : null}
				</div>
				<div className="bg-md-surface-container-low flex items-center justify-between rounded-b-xl px-5 py-4">
					<Button
						variant="ghost"
						size="sm"
						onClick={() => handleOpenChange(false)}
					>
						<ArrowLeft />
						{t("common.cancel")}
					</Button>
					<Button
						variant="primary"
						size="sm"
						disabled={!preview || pending || hasErrors}
						onClick={() => void confirm()}
					>
						<Check className={cn("size-4", pending && "opacity-50")} />
						{updateCharacterId
							? t("gm.importSheet.confirmUpdate")
							: t("gm.importSheet.confirm")}
					</Button>
				</div>
			</DialogContent>
		</Dialog>
	);
}

export { ImportCharacterSheetDialog };
