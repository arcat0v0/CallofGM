import { useRuleContent } from "@/rules/use-rule-content";
import {
	type CharacterDetailDto,
	type CharacterDto,
	type CharacterHistoryResponse,
	type CharacterSheetContextResponse,
	hasUnsafeMultiLineChars,
	hasUnsafeSingleLineChars,
} from "@cogm/shared";
import { BookOpen, ChevronLeft, Save, UserRound } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { SheetSection, TextField } from "@/components/shared/creation-form";
import { EmptyState, ListSkeleton } from "@/components/shared/empty-state";
import { UnsupportedRule } from "@/components/shared/unsupported-rule";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ContentLibraryDialog } from "@/features/content-library/content-library-dialog";
import { CharacterBackgroundSummary } from "@/features/characters/character-background-summary";
import type { PortraitBasePath } from "@/features/characters/expression-manager";
import { ExpressionManager } from "@/features/characters/expression-manager";
import { PortraitGalleryReadOnly } from "@/features/characters/portrait-gallery-readonly";
import { SheetFullEditor } from "@/features/characters/sheet-full-editor";
import { SheetFullViewer } from "@/features/characters/sheet-full-viewer";
import { PrototypeSensesFields, usePrototypeSenses } from "./prototype-senses";
import { t, useI18nVersion } from "@/i18n";
import { api, mediaUrl } from "@/lib/api";
import { errorText } from "@/lib/errors";
import { getRuleComponent } from "@/rules/registry";
import type { RuleComponent } from "@/rules/types";

export function CharacterSheetPage({
	scope,
	characterId,
	backLabel,
	onBack,
}: {
	scope: "pl" | "gm";
	characterId: string;
	backLabel?: string;
	onBack: () => void;
}) {
	useI18nVersion();
	const basePath: PortraitBasePath =
		scope === "gm" ? "/gm/characters" : "/pl/characters";
	const [character, setCharacter] = useState<CharacterDetailDto | null>(null);
	const [loading, setLoading] = useState(true);

	const load = useCallback(async () => {
		setLoading(true);
		try {
			setCharacter(
				await api<CharacterDetailDto>(
					`${basePath}/${encodeURIComponent(characterId)}`,
				),
			);
		} catch (error) {
			setCharacter(null);
			toast.error(errorText(error, "characterSheet.loadFailed"));
		} finally {
			setLoading(false);
		}
	}, [basePath, characterId]);

	useEffect(() => {
		void load();
	}, [load]);

	return (
		<main className="bg-background flex min-h-dvh flex-col">
			{loading ? (
				<div className="mx-auto w-full max-w-6xl px-4 py-6 md:px-6">
					<ListSkeleton rows={3} />
				</div>
			) : character ? (
				<CharacterSheetView
					scope={scope}
					basePath={basePath}
					character={character}
					backLabel={backLabel}
					onCharacterChange={setCharacter}
					onBack={onBack}
				/>
			) : (
				<div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-6 md:px-6">
					<EmptyState
						icon={UserRound}
						title={t("characterSheet.loadFailed")}
						action={
							<div className="flex flex-wrap items-center justify-center gap-2">
								<Button
									type="button"
									variant="primary"
									onClick={() => void load()}
								>
									{t("characterSheet.retry")}
								</Button>
								<Button type="button" variant="tertiary" onClick={onBack}>
									{backLabel ?? t("characterSheet.back")}
								</Button>
							</div>
						}
					/>
				</div>
			)}
		</main>
	);
}

type CharacterSheetViewProps = {
	scope: "pl" | "gm";
	basePath: PortraitBasePath;
	character: CharacterDetailDto;
	backLabel?: string;
	onCharacterChange: (character: CharacterDetailDto) => void;
	onBack: () => void;
};

function CharacterSheetView(props: CharacterSheetViewProps) {
	const rule = getRuleComponent(props.character.ruleId);
	if (!rule) {
		return (
			<main className="mx-auto flex w-full max-w-xl flex-col gap-4 px-4 py-8">
				<UnsupportedRule ruleId={props.character.ruleId} />
				<Button type="button" variant="outline" onClick={props.onBack}>
					{props.backLabel ?? t("characterCreation.back")}
				</Button>
			</main>
		);
	}
	return <CharacterSheetViewContent {...props} rule={rule} />;
}

function CharacterSheetViewContent({
	scope,
	basePath,
	character,
	backLabel,
	onCharacterChange,
	onBack,
	rule,
}: CharacterSheetViewProps & { rule: RuleComponent }) {
	const catalogReady = useRuleContent(rule);
	const canEditCharacter = scope === "pl" || character.ownerKind === "gm";
	const backgroundRequired = scope === "pl";
	const extractDetailedBackground = useCallback(
		(sheet: unknown, raw: string | undefined) =>
			rule.capabilities?.sheetBackground?.extractDetailedBackground?.(
				sheet,
				raw ?? "",
			) ??
			raw ??
			"",
		[rule],
	);
	const prototypeEditable = scope === "gm" && canEditCharacter;
	const prototype = usePrototypeSenses(character);
	const [name, setName] = useState(character.name);
	const [fullSheet, setFullSheet] = useState<unknown>(
		() => rule.parseSheetJson(character.sheetJson) ?? rule.createEmptySheet(),
	);
	const [background, setBackground] = useState(() =>
		extractDetailedBackground(
			rule.parseSheetJson(character.sheetJson) ?? rule.createEmptySheet(),
			character.background,
		),
	);
	const [version, setVersion] = useState(character.version);
	const [activeMainTab, setActiveMainTab] = useState("sheet");
	const [showValidation, setShowValidation] = useState(false);
	const [sheetValid, setSheetValid] = useState(true);
	const [saving, setSaving] = useState(false);
	const [sheetContext, setSheetContext] =
		useState<CharacterSheetContextResponse | null>(null);
	const [libraryOpen, setLibraryOpen] = useState(false);
	const [history, setHistory] = useState<CharacterHistoryResponse | null>(null);

	useEffect(() => {
		const parsed =
			rule.parseSheetJson(character.sheetJson) ?? rule.createEmptySheet();
		setName(character.name);
		setFullSheet(parsed);
		setBackground(extractDetailedBackground(parsed, character.background));
		setVersion(character.version);
		setShowValidation(false);
	}, [
		character.name,
		character.background,
		character.version,
		character.sheetJson,
		extractDetailedBackground,
		rule,
	]);

	useEffect(() => {
		let cancelled = false;
		setSheetContext(null);
		setHistory(null);
		void api<CharacterSheetContextResponse>(
			`${basePath}/${encodeURIComponent(character.id)}/sheet-context`,
		)
			.then((context) => {
				if (!cancelled && context && Array.isArray(context.companions)) {
					setSheetContext(context);
				}
			})
			.catch(() => undefined);
		void api<CharacterHistoryResponse>(
			`${basePath}/${encodeURIComponent(character.id)}/history`,
		)
			.then((nextHistory) => {
				if (
					!cancelled &&
					nextHistory &&
					Array.isArray(nextHistory.growth) &&
					Array.isArray(nextHistory.audits)
				) {
					setHistory(nextHistory);
				}
			})
			.catch(() => undefined);
		return () => {
			cancelled = true;
		};
	}, [basePath, character.id]);

	const overview = catalogReady ? rule.sheetOverview(fullSheet) : [];
	const defaultPortrait =
		character.portraits.find((portrait) => portrait.isDefault === 1) ??
		character.portraits[0];
	const portraitUrl = mediaUrl(defaultPortrait?.portraitAssetId);
	const hasStructuredBackground = Boolean(
		rule.capabilities?.sheetBackground?.renderSummary,
	);

	async function applySheetAction(sheetAction: unknown) {
		const next = await api<CharacterDto>(`${basePath}/${encodeURIComponent(character.id)}`, {
			method: "PATCH", body: JSON.stringify({ sheetAction, expectedVersion: version }),
		});
		setVersion(next.version);
		setFullSheet(rule.parseSheetJson(next.sheetJson) ?? rule.createEmptySheet());
		onCharacterChange({ ...character, ...next });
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
		if (prototypeEditable && !parsedPrototype.success) {
			toast.error("请检查原型棋子的视野及光照属性");
			return;
		}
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
			onCharacterChange({ ...character, ...next });
		} catch (error) {
			toast.error(errorText(error, "characterProfile.saveFailed"));
		} finally {
			setSaving(false);
		}
	}

	async function refreshPortraits() {
		try {
			onCharacterChange(
				await api<CharacterDetailDto>(
					`${basePath}/${encodeURIComponent(character.id)}`,
				),
			);
		} catch (error) {
			toast.error(errorText(error, "characterProfile.refreshFailed"));
		}
	}

	return (
		<>
			<header className="bg-md-surface-container-low sticky top-0 z-10">
				<div className="mx-auto flex w-full max-w-[1080px] items-center gap-2 px-4 sm:gap-3 py-3 md:px-6">
					<Button
						type="button"
						variant="tonal"
						size="sm"
						className="shrink-0"
						aria-label={backLabel ?? t("characterSheet.back")}
						onClick={onBack}
					>
						<ChevronLeft />
						<span className="max-sm:sr-only">{backLabel ?? t("characterSheet.back")}</span>
					</Button>
					<div className="bg-surface-tertiary size-9 shrink-0 overflow-hidden rounded-t-full rounded-b-xl sm:size-14">
						{portraitUrl ? (
							<img
								src={portraitUrl}
								alt={character.name}
								className="size-full object-cover"
							/>
						) : (
							<div className="bg-md-tertiary-container text-md-on-tertiary-container flex size-full items-center justify-center">
								<UserRound />
							</div>
						)}
					</div>
					<div className="flex min-w-0 flex-1 flex-col gap-1">
						<h1 className="truncate font-sans text-title-medium-emph text-foreground sm:text-title-large-emph">
							{character.name}
						</h1>
						<div className="hidden flex-wrap items-center gap-1.5 sm:flex">
							<Badge variant="soft" tone="accent" size="sm">
								{rule.shortName}
							</Badge>
							<Badge variant="soft" tone="default" size="sm">
								{t(character.kind === "npc" ? "common.npc" : "common.pc")}
							</Badge>
							{overview.map(({ label, value }) => (
								<Badge key={label} variant="soft" tone="default" size="sm">
									{value}
								</Badge>
							))}
							<span className="text-foreground-tertiary font-mono text-label-small">
								{t("characterSheet.version", { version })}
							</span>
						</div>
					</div>
					<Button
						type="button"
						variant="tertiarySoft"
						size="icon-sm"
						className="shrink-0"
						aria-label={t("contentLibrary.title")}
						title={t("contentLibrary.title")}
						onClick={() => setLibraryOpen(true)}
					>
						<BookOpen />
					</Button>
					{canEditCharacter ? (
						<Button
							type="button"
							variant="primary"
							className="size-11 shrink-0 px-0 sm:h-auto sm:w-auto sm:px-5"
							aria-label={t("common.save")}
							disabled={saving || !name.trim()}
							onClick={() => void save()}
						>
							<Save />
							<span className="hidden sm:inline">{t("common.save")}</span>
						</Button>
					) : null}
				</div>
			</header>
			<ContentLibraryDialog
				ruleId={character.ruleId}
				open={libraryOpen}
				onOpenChange={setLibraryOpen}
			/>

			<div className="mx-auto flex w-full max-w-[1080px] flex-col gap-5 px-4 py-6 md:px-6 lg:py-8">
				{canEditCharacter ? null : (
					<p
						role="status"
						className="rounded-xl bg-md-tertiary-container px-4 py-3 text-body-medium text-md-on-tertiary-container"
					>
						{t("characterProfile.permanentOnly")}
					</p>
				)}
				<Tabs
					value={activeMainTab}
					onValueChange={setActiveMainTab}
					className="gap-4"
				>
					<div className="flex flex-col gap-2">
						<TabsList>
							<TabsTrigger value="sheet">
								{t("characterProfile.sheetTab")}
							</TabsTrigger>
							<TabsTrigger value="profile">
								{t("characterProfile.profileTab")}
							</TabsTrigger>
						{prototypeEditable ? <TabsTrigger value="token">原型棋子</TabsTrigger> : null}
						</TabsList>
						{activeMainTab === "sheet" ? (
							<p className="text-body-small text-foreground-tertiary">
								{canEditCharacter
									? t("characterProfile.sheetHint")
									: t("characterProfile.sheetReadOnlyHint")}
							</p>
						) : null}
					</div>
					{prototypeEditable ? (
						<TabsContent value="token" className="flex flex-col gap-3">
							<PrototypeSensesFields editor={prototype} senses={rule.senses} />
						</TabsContent>
					) : null}
					<TabsContent value="sheet">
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
								sheetContext={sheetContext}
							/>
						) : (
							<SheetFullViewer
								ruleId={character.ruleId}
								sheet={fullSheet}
								background={background}
								sheetContext={sheetContext}
								history={history}
							/>
						)}
					</TabsContent>
					<TabsContent value="profile" className="flex flex-col gap-4">
						<SheetSection
							title={t("characterProfile.profileTab")}
							description={
								canEditCharacter
									? t("characterProfile.profileSectionHint")
									: t("characterProfile.profileReadOnlyHint")
							}
						>
							<div className="grid gap-4 md:grid-cols-2">
								{canEditCharacter ? (
									<TextField
										label={t("characterProfile.name")}
										value={name}
										required
										showValidation={showValidation}
										maxLength={100}
										onChange={setName}
									/>
								) : (
									<div className="flex min-w-0 flex-col gap-1.5">
										<span className="text-md-on-surface-variant text-label-medium">
											{t("characterProfile.name")}
										</span>
										<p className="text-body-large text-foreground">{name}</p>
									</div>
								)}
								<div className="flex min-w-0 flex-col gap-1.5">
									<span className="text-md-on-surface-variant text-label-medium">
										{t("characterProfile.rule")}
									</span>
									<div>
										<Badge variant="soft" tone="accent">
											{rule.shortName}
										</Badge>
									</div>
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
								<div className="flex min-w-0 flex-col gap-1.5">
									<span className="text-md-on-surface-variant text-label-medium">
										{t("characterProfile.detailedBackground")}
									</span>
									<p className="text-foreground-secondary whitespace-pre-wrap rounded-2xl bg-md-surface-container px-4 py-3 text-body-medium select-text">
										{background.trim() ||
											t("characterProfile.detailedBackgroundEmpty")}
									</p>
								</div>
							)}
						</SheetSection>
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
					</TabsContent>
				</Tabs>
			</div>
		</>
	);
}
