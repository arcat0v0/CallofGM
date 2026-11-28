import {
	type CharacterDetailDto,
	type CharacterDto,
	hasUnsafeMultiLineChars,
	hasUnsafeSingleLineChars,
} from "@cogm/shared";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { TextField } from "@/components/shared/creation-form";
import { UnsupportedRuleDialog } from "@/components/shared/unsupported-rule";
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
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CharacterBackgroundSummary } from "@/features/characters/character-background-summary";
import type { PortraitBasePath } from "@/features/characters/expression-manager";
import { ExpressionManager } from "@/features/characters/expression-manager";
import { PortraitGalleryReadOnly } from "@/features/characters/portrait-gallery-readonly";
import { SheetFullEditor } from "@/features/characters/sheet-full-editor";
import { SheetFullViewer } from "@/features/characters/sheet-full-viewer";
import { PrototypeSensesFields, usePrototypeSenses } from "./prototype-senses";
import { t } from "@/i18n";
import { api } from "@/lib/api";
import { errorText } from "@/lib/errors";
import { getRuleComponent } from "@/rules/registry";
import type { RuleComponent } from "@/rules/types";

type CharacterProfileEditorDialogProps = {
	scope: "gm" | "pl";
	character: CharacterDetailDto;
	open: boolean;
	onClose: () => void;
	onSaved: (character: CharacterDetailDto) => void;
};

export function CharacterProfileEditorDialog(
	props: CharacterProfileEditorDialogProps,
) {
	const rule = getRuleComponent(props.character.ruleId);
	if (!rule) {
		return (
			<UnsupportedRuleDialog
				open={props.open}
				onClose={props.onClose}
				ruleId={props.character.ruleId}
			/>
		);
	}
	return <CharacterProfileEditorDialogContent {...props} rule={rule} />;
}

function CharacterProfileEditorDialogContent({
	scope,
	character,
	open,
	onClose,
	onSaved,
	rule,
}: CharacterProfileEditorDialogProps & { rule: RuleComponent }) {
	const basePath: PortraitBasePath =
		scope === "gm" ? "/gm/characters" : "/pl/characters";
	const canEditCharacter = scope === "pl" || character.ownerKind === "gm";
	const backgroundRequired = scope === "pl";
	const extractDetailedBackground = (sheet: unknown, raw: string | undefined) =>
		rule.capabilities?.sheetBackground?.extractDetailedBackground?.(
			sheet,
			raw ?? "",
		) ??
		raw ??
		"";
	const initialSheet =
		rule.parseSheetJson(character.sheetJson) ?? rule.createEmptySheet();
	const prototype = usePrototypeSenses(character);
	const prototypeEditable = scope === "gm" && canEditCharacter;
	const [name, setName] = useState(character.name);
	const [background, setBackground] = useState(() =>
		extractDetailedBackground(initialSheet, character.background),
	);
	const [version, setVersion] = useState(character.version);
	const [saving, setSaving] = useState(false);
	const [showValidation, setShowValidation] = useState(false);
	const [sheetValid, setSheetValid] = useState(true);
	const characterRef = useRef(character);
	const [fullSheet, setFullSheet] = useState<unknown>(initialSheet);
	const hasStructuredBackground = Boolean(
		rule.capabilities?.sheetBackground?.renderSummary,
	);

	useEffect(() => {
		const parsed =
			rule.parseSheetJson(character.sheetJson) ?? rule.createEmptySheet();
		setName(character.name);
		setBackground(
			rule.capabilities?.sheetBackground?.extractDetailedBackground?.(
				parsed,
				character.background ?? "",
			) ??
				character.background ??
				"",
		);
		setVersion(character.version);
		setShowValidation(false);
		setFullSheet(parsed);
	}, [
		character.version,
		character.name,
		character.background,
		character.sheetJson,
		rule,
	]);

	useEffect(() => {
		characterRef.current = character;
	}, [character]);

	async function applySheetAction(sheetAction: unknown) {
		const next = await api<CharacterDto>(`${basePath}/${encodeURIComponent(character.id)}`, {
			method: "PATCH", body: JSON.stringify({ sheetAction, expectedVersion: version }),
		});
		setVersion(next.version);
		setFullSheet(rule.parseSheetJson(next.sheetJson) ?? rule.createEmptySheet());
		onSaved({ ...character, ...next });
	}

	async function save() {
		if (saving || !canEditCharacter) {
			return;
		}
		if (!name.trim() || hasUnsafeSingleLineChars(name)) {
			setShowValidation(true);
			toast.error(
				hasUnsafeSingleLineChars(name)
					? t("characterCreation.unsafeText")
					: t("characterCreation.requiredText"),
			);
			return;
		}
		if (
			(backgroundRequired && !background.trim()) ||
			hasUnsafeMultiLineChars(background)
		) {
			setShowValidation(true);
			toast.error(
				hasUnsafeMultiLineChars(background)
					? t("characterCreation.unsafeText")
					: t("characterProfile.detailedBackgroundRequired"),
			);
			return;
		}
		const sheetData = canEditCharacter ? rule.parseSheet(fullSheet) : undefined;
		if (canEditCharacter && (!sheetData || !sheetValid)) {
			setShowValidation(true);
			toast.error(t("characterCreation.ruleValidationSummary"));
			return;
		}
		const parsedPrototype = prototype.patch();
		if (prototypeEditable && !parsedPrototype.success) { toast.error("请检查原型棋子的视野及光照属性"); return; }
		setSaving(true);
		try {
			const next = await api<CharacterDto>(
				`${basePath}/${encodeURIComponent(character.id)}`,
				{
					method: "PATCH",
					body: JSON.stringify({
						name: name.trim(),
						background: background.trim(),
						...(sheetData === undefined ? {} : { sheetData }),
						expectedVersion: version,
						...(prototypeEditable ? { prototypeToken: parsedPrototype.data } : {}),
					}),
				},
			);
			toast.success(t("characterProfile.saved"));
			onSaved({
				...characterRef.current,
				...next,
			});
		} catch (error) {
			toast.error(errorText(error, "characterProfile.saveFailed"));
		} finally {
			setSaving(false);
		}
	}

	async function refreshPortraits() {
		try {
			const detail = await api<CharacterDetailDto>(
				`${basePath}/${encodeURIComponent(character.id)}`,
			);
			onSaved(detail);
		} catch (error) {
			toast.error(errorText(error, "characterProfile.refreshFailed"));
		}
	}

	return (
		<Dialog open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
			<DialogContent
				className="flex max-h-[calc(100dvh-2rem)] max-w-6xl flex-col gap-0 overflow-hidden p-0"
				onEscapeKeyDown={(event) => {
					const active = document.activeElement;
					if (
						active instanceof HTMLElement &&
						active.dataset.slot === "expression-rename-input"
					) {
						event.preventDefault();
					}
				}}
			>
				<DialogHeader className="border-separator-secondary/50 shrink-0 border-b px-6 pt-6 pb-4">
					<DialogTitle>{t("characterProfile.editTitle")}</DialogTitle>
					<DialogDescription>
						{t("characterProfile.description")}
					</DialogDescription>
				</DialogHeader>
				<Tabs defaultValue="sheet" className="min-h-0 flex-1 gap-0">
					<TabsList className="mx-6 mt-4 shrink-0">
						<TabsTrigger value="sheet">
							{t("characterProfile.sheetTab")}
						</TabsTrigger>
						<TabsTrigger value="profile">
							{t("characterProfile.profileTab")}
						</TabsTrigger>
					{prototypeEditable ? <TabsTrigger value="token">原型棋子</TabsTrigger> : null}
					</TabsList>
					{prototypeEditable ? <TabsContent value="token" className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-6 py-5">
						<PrototypeSensesFields editor={prototype} senses={rule.senses} />
					</TabsContent> : null}
					<TabsContent
						value="profile"
						className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6 py-5"
					>
						<div className="flex items-end gap-3">
							<div className="flex min-w-0 flex-1 flex-col gap-1.5">
								<span className="text-md-on-surface-variant text-label-medium">
									{t("characterProfile.name")}
								</span>
								<Input
									value={name}
									maxLength={100}
									readOnly={!canEditCharacter}
									onChange={(event) => setName(event.target.value)}
								/>
							</div>
							<div className="flex flex-col gap-1.5">
								<span className="text-md-on-surface-variant text-label-medium">
									{t("characterProfile.rule")}
								</span>
								<Badge variant="soft" tone="accent">
									{character.ruleId}
								</Badge>
							</div>
						</div>
						{hasStructuredBackground ? (
							<CharacterBackgroundSummary
								ruleId={character.ruleId}
								sheet={fullSheet}
							/>
						) : null}
						{canEditCharacter ? (
							<TextField
								label={t("characterProfile.detailedBackground")}
								value={background}
								multiline
								required={backgroundRequired}
								requiredMessage={t(
									"characterProfile.detailedBackgroundRequired",
								)}
								showValidation={showValidation}
								maxLength={4000}
								placeholder={t("characterProfile.detailedBackgroundHint")}
								onChange={setBackground}
							/>
						) : (
							<div className="flex flex-col gap-1.5">
								<span className="text-md-on-surface-variant text-label-medium">
									{t("characterProfile.detailedBackground")}
								</span>
								<p className="text-foreground-secondary whitespace-pre-wrap rounded-2xl bg-md-surface-container px-4 py-3 text-body-medium select-text">
									{background.trim() ||
										t("characterProfile.detailedBackgroundEmpty")}
								</p>
							</div>
						)}
						{canEditCharacter ? (
							<ExpressionManager
								characterId={character.id}
								portraits={character.portraits}
								basePath={basePath}
								onChange={() => void refreshPortraits()}
							/>
						) : (
							<PortraitGalleryReadOnly portraits={character.portraits} />
						)}
						{canEditCharacter ? null : (
							<p className="text-foreground-secondary text-body-medium">
								{t("characterProfile.permanentOnly")}
							</p>
						)}
						<Separator />
					</TabsContent>
					<TabsContent
						value="sheet"
						className="min-h-0 flex-1 overflow-y-auto px-6 py-5"
					>
						{canEditCharacter ? (
							<SheetFullEditor
								ruleId={character.ruleId}
								sheet={fullSheet}
								onChange={setFullSheet}
								onSheetAction={applySheetAction}
								background={background}
								onBackgroundChange={setBackground}
								backgroundRequired={backgroundRequired}
								showValidation={showValidation}
								onValidityChange={setSheetValid}
							/>
						) : (
							<SheetFullViewer
								ruleId={character.ruleId}
								sheet={fullSheet}
								background={background}
							/>
						)}
					</TabsContent>
				</Tabs>
				<DialogFooter className="border-separator-secondary/50 shrink-0 border-t px-6 py-4">
					<Button type="button" variant="tertiary" onClick={onClose}>
						{t("common.close")}
					</Button>
					{canEditCharacter ? (
						<Button
							type="button"
							variant="primary"
							disabled={saving || !name.trim()}
							onClick={() => void save()}
						>
							{t("common.save")}
						</Button>
					) : null}
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
