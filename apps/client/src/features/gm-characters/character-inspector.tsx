import type {
	CharacterDetailDto,
	GmCharacterLibraryFacets,
	GmCharacterLibraryItemDto,
} from "@cogm/shared";
import {
	BookOpen,
	ChevronLeft,
	Clock3,
	Ellipsis,
	FileSpreadsheet,
	ImageIcon,
	Link2,
	PencilLine,
	Plus,
	ScrollText,
	Trash2,
	X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { UnsupportedRule } from "@/components/shared/unsupported-rule";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@/components/ui/popover";
import { CharacterProfileEditorDialog } from "@/features/characters/character-profile-editor-dialog";
import { t } from "@/i18n";
import { api, mediaUrl, mediaVariantUrl } from "@/lib/api";
import { errorText } from "@/lib/errors";
import { expressionLabel } from "@/lib/format";
import { cn } from "@/lib/utils";
import { getRuleComponent } from "@/rules/registry";
import { useRuleContent } from "@/rules/use-rule-content";
import { CharacterKindBadge } from "./library-results";
import { PortraitFrame } from "./portrait-frame";

function formatFull(epochMs: number) {
	const date = new Date(epochMs);
	const pad = (value: number) => String(value).padStart(2, "0");
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** 人物检视器展示资料、模组与规则组件提供的摘要。 */
export function CharacterInspector({
	item,
	facets,
	onBack,
	onOpenSheet,
	onImportUpdate,
	onChanged,
	onDeleted,
	className,
}: {
	item: GmCharacterLibraryItemDto;
	facets: GmCharacterLibraryFacets | null;
	onBack?: () => void;
	onOpenSheet: (id: string) => void;
	onImportUpdate: (id: string) => void;
	onChanged: () => void;
	onDeleted: (id: string) => void;
	className?: string;
}) {
	const [detail, setDetail] = useState<CharacterDetailDto | null>(null);
	const [detailFailed, setDetailFailed] = useState(false);
	const [expression, setExpression] = useState<string | null>(null);
	const [failedPortrait, setFailedPortrait] = useState<string | null>(null);
	const [profileOpen, setProfileOpen] = useState(false);
	const [deleteOpen, setDeleteOpen] = useState(false);
	const [linking, setLinking] = useState<string | null>(null);
	const rule = getRuleComponent(item.ruleId);
	const catalogReady = useRuleContent(rule);
	const editable = item.ownedByMe;

	// biome-ignore lint/correctness/useExhaustiveDependencies: 人物保存后即使 ID 未变也需要用新的更新时间触发刷新
	useEffect(() => {
		const controller = new AbortController();
		const { signal } = controller;
		setDetail(null);
		setDetailFailed(false);
		setExpression(null);
		setFailedPortrait(null);
		void api<CharacterDetailDto>(
			`/gm/characters/${encodeURIComponent(item.id)}`,
			{ signal },
		)
			.then((next) => {
				if (!signal.aborted) setDetail(next);
			})
			.catch(() => {
				if (!signal.aborted) setDetailFailed(true);
			});
		return () => controller.abort();
	}, [item.id, item.updatedAt]);

	const portraits = useMemo(
		() =>
			[...(detail?.portraits ?? [])].sort(
				(a, b) => b.isDefault - a.isDefault || a.sortOrder - b.sortOrder,
			),
		[detail?.portraits],
	);
	const shown =
		portraits.find((portrait) => portrait.id === expression) ?? portraits[0];
	const heroSrc = shown
		? mediaUrl(shown.portraitAssetId)
		: mediaUrl(item.portraitAssetId);
	const showPortrait = heroSrc && heroSrc !== failedPortrait;

	const summary = useMemo(() => {
		if (!detail || !catalogReady || !rule) return [];
		const sheet = rule.parseSheetJson(detail.sheetJson);
		if (!sheet) return [];
		const overview = rule.sheetOverview(sheet);
		const metrics = rule
			.summaryMetrics(sheet)
			.filter(
				(metric) =>
					!overview.some(
						(entry) =>
							entry.label === metric.label && entry.value === metric.value,
					),
			);
		return [...overview, ...metrics];
	}, [detail, rule, catalogReady]);

	const linkedIds = new Set(item.modules.map((module) => module.id));
	const ruleModules = facets?.modules ?? [];

	async function setLinked(moduleId: string, linked: boolean) {
		setLinking(moduleId);
		try {
			await api(
				linked
					? `/gm/modules/${encodeURIComponent(moduleId)}/characters`
					: `/gm/modules/${encodeURIComponent(moduleId)}/characters/${encodeURIComponent(item.id)}`,
				linked
					? { method: "POST", body: JSON.stringify({ characterId: item.id }) }
					: { method: "DELETE" },
			);
			onChanged();
		} catch (error) {
			toast.error(errorText(error, "gm.library.linkFailed"));
		} finally {
			setLinking(null);
		}
	}

	return (
		<article
			aria-label={item.name}
			className={cn(
				"flex min-w-0 flex-col rounded-xl bg-md-surface-container-low",
				className,
			)}
		>
			{onBack ? (
				<div className="sticky top-0 z-10 flex h-12 items-center rounded-t-xl bg-md-surface-container-low px-2">
					<Button
						type="button"
						variant="text"
						size="sm"
						onClick={onBack}
						className="h-11 text-foreground"
					>
						<ChevronLeft />
						{t("gm.library.back")}
					</Button>
				</div>
			) : null}
			<div className="@container flex min-w-0 flex-col gap-3 p-3 xl:p-4">
				{showPortrait ? (
					<div
						className="mx-auto w-full max-w-lg"
						onErrorCapture={() => setFailedPortrait(heroSrc)}
					>
						<PortraitFrame
							name={item.name}
							src={heroSrc}
							size="hero"
							className="max-h-[clamp(11rem,29dvh,18rem)]"
						/>
					</div>
				) : null}
				{portraits.length > 1 ? (
					<fieldset
						aria-label={t("gm.library.expressionsTitle")}
						className="flex min-w-0 gap-2 overflow-x-auto p-1"
					>
						{portraits.map((portrait) => {
							const active = portrait.id === shown?.id;
							const label = expressionLabel(
								portrait.expressionKey,
								portrait.label,
							);
							return (
								<button
									key={portrait.id}
									type="button"
									aria-pressed={active}
									aria-label={label}
									title={label}
									onClick={() => setExpression(portrait.id)}
									className={cn(
										"size-11 shrink-0 overflow-hidden rounded-t-arch rounded-b-xs bg-surface ring-2 outline-none focus-visible:ring-4 focus-visible:ring-focus-ring",
										active
											? "ring-md-secondary"
											: "ring-surface hover:ring-md-tertiary",
									)}
								>
									<PortraitFrame
										name={label}
										src={mediaVariantUrl(portrait.portraitAssetId, "thumb")}
									/>
								</button>
							);
						})}
					</fieldset>
				) : null}
				<header className="flex min-w-0 items-center gap-3">
					{!showPortrait ? (
						<PortraitFrame
							name={item.name}
							src={null}
							className="size-16 rounded-b-sm text-headline-small-emph"
						/>
					) : null}
					<div className="min-w-0">
						<h2 className="wrap-anywhere text-headline-small-emph text-foreground">
							{item.name}
						</h2>
						<div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-body-medium text-foreground-muted">
							<CharacterKindBadge kind={item.kind} />
							<span className="min-w-0 wrap-anywhere">
								{editable
									? t("gm.library.ownerMine")
									: item.ownerName
										? t("gm.library.ownerPlayer", { name: item.ownerName })
										: t("gm.library.readOnly")}
							</span>
						</div>
					</div>
				</header>

				<div className="flex min-w-0 items-center gap-1.5">
					<Button
						type="button"
						size="sm"
						className="min-w-0 flex-1 gap-1.5 px-1.5 max-lg:h-11 [&_svg]:size-4.5"
						onClick={() => onOpenSheet(item.id)}
					>
						{editable ? (
							<PencilLine className="@max-[17rem]:hidden" />
						) : (
							<ScrollText />
						)}
						{editable ? t("gm.library.edit") : t("gm.library.view")}
					</Button>
					{editable ? (
						<>
							<Button
								type="button"
								variant="tertiarySoft"
								size="sm"
								className="min-w-0 flex-1 gap-1.5 px-1.5 max-lg:h-11 [&_svg]:size-4.5"
								disabled={!detail}
								onClick={() => setProfileOpen(true)}
							>
								<ImageIcon className="@max-[17rem]:hidden" />
								{t("gm.library.profile")}
							</Button>
							<DropdownMenu>
								<DropdownMenuTrigger asChild>
									<Button
										type="button"
										variant="ghost"
										size="icon-sm"
										className="text-foreground-muted max-lg:size-11"
										aria-label={t("gm.library.more", { name: item.name })}
									>
										<Ellipsis />
									</Button>
								</DropdownMenuTrigger>
								<DropdownMenuContent align="end">
									{rule?.capabilities?.excelImport ? (
										<DropdownMenuItem onSelect={() => onImportUpdate(item.id)}>
											<FileSpreadsheet />
											{t("gm.library.importUpdate")}
										</DropdownMenuItem>
									) : null}
									<DropdownMenuItem
										variant="destructive"
										onSelect={() => setDeleteOpen(true)}
									>
										<Trash2 />
										{t("gm.library.delete")}
									</DropdownMenuItem>
								</DropdownMenuContent>
							</DropdownMenu>
						</>
					) : null}
				</div>

				<section className="min-w-0 rounded-lg bg-surface px-3 py-2">
					<header className="flex flex-wrap items-center justify-between gap-x-2">
						<h3 className="flex items-center gap-2 text-title-small-emph">
							<BookOpen aria-hidden className="size-4 text-md-tertiary" />
							{t("gm.library.modulesTitle")}
						</h3>
						<Popover>
							<PopoverTrigger asChild>
								<Button
									type="button"
									variant="text"
									size="xs"
									className="gap-1 px-2 max-lg:h-11 [&_svg]:size-4"
								>
									<Plus aria-hidden />
									{t("gm.library.linkModule")}
								</Button>
							</PopoverTrigger>
							<PopoverContent
								align="end"
								collisionPadding={12}
								className="w-72 max-w-[calc(100vw-2rem)] p-2"
							>
								<h3 className="px-2 py-1 text-title-small-emph">
									{t("gm.library.linkModule")}
								</h3>
								{ruleModules.length === 0 ? (
									<p className="px-2 py-3 text-body-medium text-foreground-muted">
										{t("gm.library.linkNone")}
									</p>
								) : (
									<ul className="flex max-h-72 flex-col overflow-y-auto">
										{ruleModules.map((module) => {
											const checked = linkedIds.has(module.id);
											const inputId = `link-${item.id}-${module.id}`;
											return (
												<li key={module.id}>
													<label
														htmlFor={inputId}
														className="flex min-h-11 cursor-pointer items-center gap-3 rounded-sm px-2 py-2 text-body-medium hover:bg-md-surface-container-high"
													>
														<Checkbox
															id={inputId}
															checked={checked}
															disabled={
																linking !== null || (!editable && checked)
															}
															onCheckedChange={(next) =>
																void setLinked(module.id, next === true)
															}
														/>
														<span className="min-w-0 flex-1 wrap-anywhere">
															{module.name}
														</span>
													</label>
												</li>
											);
										})}
									</ul>
								)}
							</PopoverContent>
						</Popover>
					</header>
					{item.modules.length === 0 ? (
						<p className="py-1 text-body-medium text-foreground-muted">
							{t("gm.library.noModules")}
						</p>
					) : (
						<ul>
							{item.modules.map((module) => (
								<li
									key={module.id}
									className="flex min-h-8 items-center gap-2 text-body-medium"
								>
									<Link2
										aria-hidden
										className="size-4 shrink-0 text-foreground-muted"
									/>
									<span className="min-w-0 flex-1 wrap-anywhere">
										{module.name}
									</span>
									{editable ? (
										<Button
											type="button"
											variant="ghost"
											size="icon-sm"
											className="size-8 text-foreground-muted max-lg:size-11 [&_svg]:size-4"
											disabled={linking !== null}
											onClick={() => void setLinked(module.id, false)}
											aria-label={t("gm.library.unlinkAria", {
												name: module.name,
											})}
										>
											<X />
										</Button>
									) : null}
								</li>
							))}
						</ul>
					)}
				</section>

				<section className="min-w-0 rounded-lg bg-surface p-3">
					<header className="mb-2 flex flex-wrap items-center justify-between gap-2">
						<h3 className="flex items-center gap-2 text-title-small-emph">
							<ScrollText aria-hidden className="size-4 text-md-tertiary" />
							{t("gm.library.summaryTitle")}
						</h3>
						<span className="wrap-anywhere text-label-medium text-foreground-muted">
							{rule?.shortName ?? item.ruleId}
						</span>
					</header>
					{detailFailed ? (
						<p className="text-body-medium text-md-error">
							{t("gm.library.detailFailed")}
						</p>
					) : !rule ? (
						<UnsupportedRule ruleId={item.ruleId} />
					) : !detail || !catalogReady ? (
						<div className="grid grid-cols-2 gap-x-6 gap-y-3" aria-busy>
							{[0, 1, 2, 3].map((index) => (
								<div
									key={index}
									className="h-10 rounded-sm bg-md-surface-container-high motion-safe:animate-pulse"
								/>
							))}
						</div>
					) : summary.length === 0 ? (
						<p className="text-body-medium text-md-on-surface-variant">
							{t("gm.library.summaryEmpty")}
						</p>
					) : (
						<dl className="grid grid-cols-2 gap-x-4 gap-y-2">
							{summary.map((entry, index) => (
								<div
									key={`${entry.label}-${entry.value}`}
									className={cn(
										"min-w-0 wrap-anywhere",
										index === summary.length - 1 &&
											summary.length % 2 === 1 &&
											"col-span-2",
									)}
								>
									<dt className="text-label-medium text-foreground-muted">
										{entry.label}
									</dt>
									<dd className="text-title-medium-emph tabular-nums text-foreground">
										{entry.value}
									</dd>
								</div>
							))}
						</dl>
					)}
				</section>
				<p className="flex items-center gap-1.5 px-1 text-label-medium tabular-nums text-foreground-muted">
					<Clock3 aria-hidden className="size-3.5" />
					{t("gm.library.updatedAt", { time: formatFull(item.updatedAt) })}
				</p>
			</div>

			{detail && editable ? (
				<CharacterProfileEditorDialog
					scope="gm"
					character={detail}
					open={profileOpen}
					onClose={() => setProfileOpen(false)}
					onSaved={(next) => {
						setDetail(next);
						onChanged();
					}}
				/>
			) : null}
			<ConfirmDialog
				open={deleteOpen}
				onOpenChange={setDeleteOpen}
				icon={Trash2}
				confirmIcon={Trash2}
				title={t("gm.library.delete")}
				description={t("gm.library.deleteDescription", { name: item.name })}
				confirmLabel={t("common.delete")}
				onConfirm={() => {
					setDeleteOpen(false);
					void api(`/gm/characters/${encodeURIComponent(item.id)}`, {
						method: "DELETE",
					})
						.then(() => {
							toast.success(t("gm.library.deleted", { name: item.name }));
							onDeleted(item.id);
						})
						.catch((error) =>
							toast.error(errorText(error, "gm.library.deleteFailed")),
						);
				}}
			/>
		</article>
	);
}
