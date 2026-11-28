import {
	CharacterCreationRollDto,
	type CharacterInviteInfoResponse,
	hasUnsafeMultiLineChars,
	hasUnsafeSingleLineChars,
	type RuleMetadata,
} from "@cogm/shared";
import {
	AlertTriangle,
	CheckCircle2,
	ChevronLeft,
	RotateCcw,
	Save,
	Trash2,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { ImageCropDialog } from "@/components/shared/image-crop-dialog";
import { UnsupportedRule } from "@/components/shared/unsupported-rule";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { t } from "@/i18n";
import { api } from "@/lib/api";
import { errorText } from "@/lib/errors";
import { getRuleComponent } from "@/rules/registry";
import type { RuleCreationRollContext } from "@/rules/types";
import {
	clearCharacterCreationDraft,
	createEmptyCharacterSheet,
	hasInvalidCharacterCreationDraft,
	loadCharacterCreationDraft,
	saveCharacterCreationDraft,
} from "./character-creation-draft";

export type CharacterCreationMode = "independent" | "invite";

export type CharacterCreationSubmission = {
	mode: CharacterCreationMode;
	characterId: string | null;
};

export type CharacterCreationPageViewProps = {
	accountId: string;
	mode: CharacterCreationMode;
	inviteToken: string | null;
	inviteRuleId?: string | undefined;
	inviteTargetName?: string | undefined;
	initialName?: string;
	rules: ReadonlyArray<RuleMetadata>;
	backLabel?: string;
	onDone: (submission: CharacterCreationSubmission) => void;
	onNavigateBack?: (() => void) | undefined;
};

export function CharacterCreationPageView({
	accountId,
	mode,
	inviteToken,
	inviteRuleId,
	inviteTargetName,
	initialName,
	rules,
	backLabel,
	onDone,
	onNavigateBack,
}: CharacterCreationPageViewProps) {
	const context = useMemo(
		() => (mode === "invite" ? `invite:${inviteToken}` : "independent"),
		[mode, inviteToken],
	);
	const [initial] = useState(() => {
		const invalid = hasInvalidCharacterCreationDraft(accountId, context);
		const draft = loadCharacterCreationDraft(accountId, context);
		if (invalid) {
			clearCharacterCreationDraft(accountId, context);
		}
		return { draft, invalid };
	});
	const [name, setName] = useState(initial.draft?.name ?? initialName ?? "");
	const [background, setBackground] = useState(initial.draft?.background ?? "");
	const [ruleId, setRuleId] = useState(
		mode === "invite"
			? (inviteRuleId ?? initial.draft?.ruleId ?? "")
			: (initial.draft?.ruleId ?? ""),
	);
	const [sheet, setSheet] = useState<unknown>(() =>
		initial.draft
			? initial.draft.sheet
			: mode === "invite" && inviteRuleId
				? createEmptyCharacterSheet(inviteRuleId)
				: null,
	);
	const [showValidation, setShowValidation] = useState(false);
	const [ruleValid, setRuleValid] = useState(true);
	const [warningCount, setWarningCount] = useState(0);
	const [warningConfirmOpen, setWarningConfirmOpen] = useState(false);
	const [pending, setPending] = useState(false);
	const [draftSaved, setDraftSaved] = useState(Boolean(initial.draft));
	const [draftFailed, setDraftFailed] = useState(false);
	const [restoredNotice, setRestoredNotice] = useState(Boolean(initial.draft));
	const [clearOpen, setClearOpen] = useState(false);
	const [leaveOpen, setLeaveOpen] = useState(false);
	const [done, setDone] = useState(false);
	const [cropSourceUrl, setCropSourceUrl] = useState<string | null>(null);
	const [cropFileName, setCropFileName] = useState("portrait.png");
	const [pendingPortraitBlob, setPendingPortraitBlob] = useState<Blob | null>(
		null,
	);
	const [pendingPortraitUrl, setPendingPortraitUrl] = useState<string | null>(
		null,
	);
	const [invite, setInvite] = useState<CharacterInviteInfoResponse | null>(
		inviteRuleId && inviteToken
			? {
					scope: "module",
					targetId: "",
					targetName: inviteTargetName ?? "",
					ruleId: inviteRuleId,
					expiresAt: 0,
					creationOptions: null,
					creationRoll: null,
					ownedCharacters: [],
				}
			: null,
	);
	const [inviteLoading, setInviteLoading] = useState(
		mode === "invite" && !inviteRuleId,
	);
	const [inviteError, setInviteError] = useState(false);
	const [errorMessage, setErrorMessage] = useState("");
	const [rollPending, setRollPending] = useState(false);
	const dirty = useRef(false);

	useEffect(() => {
		if (mode !== "invite" || !inviteToken) {
			return;
		}
		let cancelled = false;
		void api<CharacterInviteInfoResponse>(
			`/pl/invites/${encodeURIComponent(inviteToken)}`,
		)
			.then((value) => {
				if (cancelled) {
					return;
				}
				setInvite(value);
				if (inviteRuleId) {
					return;
				}
				setRuleId(value.ruleId);
				setSheet(
					initial.draft?.ruleId === value.ruleId
						? initial.draft.sheet
						: createEmptyCharacterSheet(value.ruleId),
				);
			})
			.catch(() => {
				if (!cancelled) {
					setInviteError(true);
				}
			})
			.finally(() => {
				if (!cancelled) {
					setInviteLoading(false);
				}
			});
		return () => {
			cancelled = true;
		};
	}, [mode, inviteToken, inviteRuleId, initial.draft]);

	useEffect(() => {
		return () => {
			if (cropSourceUrl) {
				URL.revokeObjectURL(cropSourceUrl);
			}
		};
	}, [cropSourceUrl]);

	useEffect(() => {
		return () => {
			if (pendingPortraitUrl) {
				URL.revokeObjectURL(pendingPortraitUrl);
			}
		};
	}, [pendingPortraitUrl]);

	useEffect(() => {
		if (!dirty.current) {
			return;
		}
		const timer = setTimeout(() => {
			const saved = saveCharacterCreationDraft({
				accountId,
				context,
				name,
				background,
				ruleId,
				sheet,
			});
			setDraftFailed(!saved);
			setDraftSaved(saved);
			setRestoredNotice(false);
		}, 250);
		return () => clearTimeout(timer);
	}, [accountId, context, name, background, ruleId, sheet]);

	function markDirty() {
		dirty.current = true;
		setErrorMessage("");
	}

	function updateName(value: string) {
		markDirty();
		setName(value);
	}

	function updateBackground(value: string) {
		markDirty();
		setBackground(value);
	}

	function updateRuleId(value: string) {
		markDirty();
		setRuleId(value);
		setSheet(createEmptyCharacterSheet(value));
	}

	function updateSheet(value: typeof sheet) {
		markDirty();
		setSheet(value);
	}

	async function requestCreationRoll(
		path: string,
		body?: unknown,
	): Promise<CharacterCreationRollDto | null> {
		if (!inviteToken || rollPending) {
			return null;
		}
		setRollPending(true);
		try {
			const roll = CharacterCreationRollDto.parse(
				await api<unknown>(
					`/pl/invites/${encodeURIComponent(inviteToken)}/${path}`,
					{
						method: "POST",
						...(body === undefined ? {} : { body: JSON.stringify(body) }),
					},
				),
			);
			setInvite((current) =>
				current ? { ...current, creationRoll: roll } : current,
			);
			return roll;
		} catch (error) {
			toast.error(errorText(error, "characterCreation.method.rollFailed"));
			return null;
		} finally {
			setRollPending(false);
		}
	}

	const creation: RuleCreationRollContext | null =
		mode === "invite" && invite?.creationOptions
			? {
					options: invite.creationOptions,
					roll: invite.creationRoll,
					pending: rollPending || inviteLoading,
					onRoll: () => requestCreationRoll("creation-roll"),
					onChoose: (index) =>
						requestCreationRoll("creation-roll/choice", { index }),
				}
			: null;

	const rule = getRuleComponent(ruleId || undefined);
	const CreationEditor = rule?.creationEditor;
	const nameError = name.trim() === "" || hasUnsafeSingleLineChars(name);
	const backgroundError =
		background.trim() === "" || hasUnsafeMultiLineChars(background);
	const ruleError = ruleId.trim() === "";
	const valid = !nameError && !backgroundError && !ruleError && ruleValid;

	function pickPortraitFile(file: File) {
		setCropFileName(file.name || "portrait.png");
		setCropSourceUrl(URL.createObjectURL(file));
	}

	function clearPendingPortrait() {
		setPendingPortraitBlob(null);
		setPendingPortraitUrl(null);
	}

	async function uploadPendingPortrait(characterId: string) {
		if (!pendingPortraitBlob) {
			return;
		}
		try {
			const body = new FormData();
			body.append("file", pendingPortraitBlob, cropFileName);
			body.append("purpose", "portrait");
			body.append("filename", cropFileName);
			const asset = await api<{ id: string }>("/media/upload", {
				method: "POST",
				body,
			});
			await api(`/pl/characters/${encodeURIComponent(characterId)}/portraits`, {
				method: "POST",
				body: JSON.stringify({
					label: t("expressions.defaultLabel"),
					portraitAssetId: asset.id,
					isDefault: true,
				}),
			});
		} catch (error) {
			toast.error(
				t("characterCreation.portraitUploadFailed", {
					reason: errorText(error, "error.fallback"),
				}),
			);
		}
	}

	async function submit(bypassWarnings = false) {
		if (pending || done) {
			return;
		}
		setShowValidation(true);
		if (!valid || inviteLoading || inviteError) {
			const invalidFields = [
				...(nameError ? [t("characterCreation.name")] : []),
				...(backgroundError ? [t("characterProfile.detailedBackground")] : []),
			];
			setErrorMessage(rule?.unfinishedCreationText
				? [
					...invalidFields.length ? [t("characterCreation.invalidFields", { fields: invalidFields.join("、") })] : [],
					...ruleValid ? [] : [rule.unfinishedCreationText()],
					...inviteLoading || inviteError ? [t("characterCreation.inviteInvalid")] : [],
				].join(" ")
				: t("characterCreation.validationSummary"));
			return;
		}
		const parsed = rule?.parseSheet(sheet);
		if (!rule || !parsed) {
			setErrorMessage(t("characterCreation.ruleValidationSummary"));
			return;
		}
		if (!bypassWarnings && warningCount > 0) {
			setWarningConfirmOpen(true);
			return;
		}
		setWarningConfirmOpen(false);
		const trimmedBackground = background.trim();
		setPending(true);
		setErrorMessage("");
		try {
			if (mode === "independent") {
				const result = await api<{ id?: string }>("/pl/characters", {
					method: "POST",
					body: JSON.stringify({
						name: name.trim(),
						background: trimmedBackground,
						ruleId,
						sheetData: parsed,
					}),
				});
				if (result?.id) {
					await uploadPendingPortrait(result.id);
				}
				clearCharacterCreationDraft(accountId, context);
				toast.success(t("characterCreation.created"));
				onDone({ mode, characterId: result?.id ?? null });
			} else {
				const result = await api<{ characterId?: string }>(
					`/pl/invites/${encodeURIComponent(inviteToken ?? "")}/submissions`,
					{
						method: "POST",
						body: JSON.stringify({
							mode: "new",
							name: name.trim(),
							background: trimmedBackground,
							sheetData: parsed,
						}),
					},
				);
				if (result?.characterId) {
					await uploadPendingPortrait(result.characterId);
				}
				clearCharacterCreationDraft(accountId, context);
				toast.success(t("characterCreation.submitted"));
				onDone({ mode, characterId: null });
			}
			setDone(true);
		} catch (error) {
			setErrorMessage(
				errorText(
					error,
					mode === "independent"
						? "characterCreation.saveFailed"
						: "characterCreation.submitFailed",
				),
			);
		} finally {
			setPending(false);
		}
	}

	function clearDraft() {
		clearCharacterCreationDraft(accountId, context);
		setName("");
		setBackground("");
		const nextRuleId =
			mode === "invite"
				? (inviteRuleId ?? invite?.ruleId ?? initial.draft?.ruleId ?? "")
				: "";
		setRuleId(nextRuleId);
		setSheet(nextRuleId ? createEmptyCharacterSheet(nextRuleId) : null);
		clearPendingPortrait();
		setShowValidation(false);
		setErrorMessage("");
		setRestoredNotice(false);
		setDraftSaved(false);
		dirty.current = false;
		setClearOpen(false);
	}

	function leave() {
		if (!dirty.current || done) {
			onNavigateBack?.();
			return;
		}
		setLeaveOpen(true);
	}

	if (done) {
		return (
			<main className="bg-background flex min-h-dvh flex-col items-center justify-center gap-5 px-6 py-12">
				<CheckCircle2 className="text-success size-12" />
				<h1 className="font-sans text-headline-small-emph text-foreground">
					{t(
						mode === "independent"
							? "characterCreation.created"
							: "submit.doneTitle",
					)}
				</h1>
				<p className="max-w-md text-pretty text-body-medium text-md-on-surface-variant">
					{t(mode === "independent" ? "pl.characters.hint" : "submit.doneBody")}
				</p>
				<Button
					type="button"
					variant="tertiary"
					onClick={() => onNavigateBack?.()}
				>
					{mode === "invite"
						? t("nav.back.aria", {
								target: backLabel ?? t("nav.back.submit"),
							})
						: t("characterCreation.backToLibrary")}
				</Button>
			</main>
		);
	}

	const ruleSelectorSlot =
		mode === "independent" ? (
			<div className="flex min-w-0 flex-col gap-1.5">
				<Label htmlFor="creation-rule">{t("rules.label")}</Label>
				<Select value={ruleId} onValueChange={updateRuleId}>
					<SelectTrigger id="creation-rule" aria-label={t("rules.label")}>
						<SelectValue placeholder={t("characterCreation.ruleRequired")} />
					</SelectTrigger>
					<SelectContent position="popper">
						{rules.map((item) => (
							<SelectItem key={item.id} value={item.id}>
								{item.name}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
				{showValidation && ruleError ? (
					<p className="text-body-small text-danger">
						{t("characterCreation.ruleRequired")}
					</p>
				) : null}
			</div>
		) : (
			<div className="flex min-w-0 flex-col gap-1.5">
				<Label>{t("rules.label")}</Label>
				<div className="flex h-10 items-center rounded-md border border-field-border bg-field px-3.5">
					<Badge variant="soft" tone="default" size="sm">
						{rule?.shortName ?? t("common.unknown")}
					</Badge>
				</div>
				<p className="text-body-small text-foreground-tertiary">
					{t("characterCreation.ruleLocked")}
				</p>
			</div>
		);

	const submitLabel = t(
		mode === "independent"
			? "characterCreation.create"
			: "characterCreation.submit",
	);

	return (
		<main className="bg-background min-h-dvh">
			<header className="border-separator-secondary/60 bg-background sticky top-0 z-10 border-b">
				<div className="mx-auto flex h-16 w-full max-w-[1080px] items-center gap-3 px-4 md:px-6">
					<Button
						type="button"
						variant="ghost"
						size="sm"
						className="shrink-0"
						aria-label={backLabel ?? t("characterCreation.back")}
						onClick={leave}
					>
						<ChevronLeft />
						<span className="max-sm:sr-only">
							{backLabel ?? t("characterCreation.back")}
						</span>
					</Button>
					<div className="flex min-w-0 flex-1 flex-col">
						<h1 className="truncate font-sans text-title-medium-emph text-foreground">
							{ruleId
								? rule
									? (rule.creationTitle?.() ??
										t("characterCreation.pageTitleForRule", {
											rule: rule.metadata.name,
										}))
									: t("rules.unsupported")
								: t("characterCreation.pageTitleUnselected")}
						</h1>
						<p className="text-label-small text-foreground-tertiary">
							{draftFailed
								? t("characterCreation.draftFailed")
								: restoredNotice
									? t("characterCreation.draftRestored")
									: draftSaved
										? t("characterCreation.draftSaved")
										: t("characterCreation.pageDescription")}
						</p>
					</div>
					<Button
						type="button"
						variant="primary"
						disabled={pending || inviteLoading}
						onClick={() => void submit()}
					>
						<Save />
						{submitLabel}
					</Button>
				</div>
			</header>

			<div className="mx-auto flex w-full max-w-[1080px] flex-col gap-5 px-4 py-6 md:px-6 md:py-8">
				{initial.invalid ? (
					<p
						role="status"
						className="rounded-xl bg-warning-soft px-4 py-3 text-body-medium text-warning-soft-foreground"
					>
						{t("characterCreation.invalidDraft")}
					</p>
				) : null}
				{inviteError ? (
					<p
						role="alert"
						className="rounded-xl bg-danger-soft px-4 py-3 text-body-medium text-danger-soft-foreground"
					>
						{t("characterCreation.inviteInvalid")}
					</p>
				) : null}
				{inviteLoading ? (
					<p className="text-body-medium text-foreground-secondary">
						{t("characterCreation.loadingInvite")}
					</p>
				) : null}
				{invite ? (
					<p className="text-body-medium text-foreground-secondary">
						{t("characterCreation.inviteTarget", { name: invite.targetName })} ·{" "}
						{getRuleComponent(invite.ruleId)?.shortName ?? t("common.unknown")}
					</p>
				) : null}
				{restoredNotice ? (
					<div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-md-surface-container px-4 py-3">
						<span className="text-body-medium text-foreground-secondary">
							{t("characterCreation.draftRestored")}
						</span>
						<Button
							type="button"
							variant="outline"
							size="sm"
							onClick={() => setClearOpen(true)}
						>
							{t("characterCreation.clearDraft")}
						</Button>
					</div>
				) : null}
				{errorMessage ? (
					<p
						role="alert"
						className="rounded-xl bg-danger-soft px-4 py-3 text-body-medium text-danger-soft-foreground"
					>
						{errorMessage}
					</p>
				) : null}

				{ruleId && !rule ? (
					<UnsupportedRule ruleId={ruleId} />
				) : ruleId && sheet !== null && CreationEditor ? (
					<CreationEditor
						guidedCreation
						onDraftInteraction={() => { setShowValidation(false); setErrorMessage(""); }}
						creation={creation}
						sheet={sheet}
						onChange={updateSheet}
						showValidation={showValidation}
						onValidityChange={setRuleValid}
						onWarningsChange={setWarningCount}
						characterName={name}
						onCharacterNameChange={updateName}
						background={background}
						onBackgroundChange={updateBackground}
						backgroundRequired
						portraitPreviewUrl={pendingPortraitUrl}
						portraitPending={Boolean(pendingPortraitBlob)}
						onPickPortraitFile={pickPortraitFile}
						onClearPendingPortrait={clearPendingPortrait}
						identityHeaderSlot={ruleSelectorSlot}
						onSubmitAction={() => void submit()}
						submitLabel={submitLabel}
						submitPending={pending || inviteLoading}
					/>
				) : (
					<section className="flex flex-col gap-4 rounded-2xl bg-md-surface-container-low p-5 md:p-6">
						<div className="flex flex-col gap-1.5">
							<h2 className="font-sans text-title-large-emph text-foreground">
								{t("characterCreation.chooseRuleTitle")}
							</h2>
							<p className="text-body-medium text-foreground-secondary">
								{t("characterCreation.chooseRuleDescription")}
							</p>
						</div>
						{ruleSelectorSlot}
					</section>
				)}
			</div>

			<ImageCropDialog
				open={cropSourceUrl !== null}
				onOpenChange={(next) => {
					if (!next) {
						setCropSourceUrl(null);
					}
				}}
				imageUrl={cropSourceUrl}
				title={t("characterCreation.portraitCropTitle")}
				confirmLabel={t("characterCreation.portraitCropConfirm")}
				onConfirm={(blob) => {
					setPendingPortraitBlob(blob);
					setPendingPortraitUrl(URL.createObjectURL(blob));
					setCropSourceUrl(null);
				}}
			/>

			<ConfirmDialog
				open={warningConfirmOpen}
				onOpenChange={setWarningConfirmOpen}
				icon={AlertTriangle}
				variant="warning"
				title={t("characterCreation.reviewConfirmTitle", {
					count: warningCount,
				})}
				description={t("characterCreation.reviewConfirmBody")}
				confirmLabel={t("characterCreation.reviewConfirmProceed")}
				onConfirm={() => void submit(true)}
			/>

			<ConfirmDialog
				open={clearOpen}
				onOpenChange={setClearOpen}
				icon={Trash2}
				title={t("characterCreation.clearDraftTitle")}
				description={t("characterCreation.clearDraftDescription")}
				confirmLabel={t("characterCreation.confirmClear")}
				onConfirm={clearDraft}
			/>

			<ConfirmDialog
				open={leaveOpen}
				onOpenChange={setLeaveOpen}
				icon={RotateCcw}
				variant="warning"
				title={t("characterCreation.leaveTitle")}
				description={t("characterCreation.leaveDescription")}
				confirmLabel={t("characterCreation.confirmLeave")}
				onConfirm={() => onNavigateBack?.()}
			/>
		</main>
	);
}
