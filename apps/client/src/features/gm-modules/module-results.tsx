import { Link } from "@tanstack/react-router";
import {
	ArrowDown,
	ArrowRight,
	ArrowUp,
	ArrowUpRight,
	Ellipsis,
	FileText,
	Image,
	Music,
	Palette,
	Trash2,
	UserRound,
} from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ModuleCover } from "@/features/gm-admin/library-art";
import { formatUpdated } from "@/features/gm-characters/library-model";
import { t } from "@/i18n";
import { mediaVariantUrl } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { EnrichedModule, ModulesSort } from "./module-model";

type ModuleResultsProps = {
	items: EnrichedModule[];
	from?: string;
	onOpenTheme: (entry: EnrichedModule) => void;
	onDelete: (entry: EnrichedModule) => void;
};

type ModuleLedgerProps = ModuleResultsProps & {
	sort: ModulesSort;
	onChangeSort: (sort: ModulesSort) => void;
};

function CoverPlate({
	entry,
	compact = false,
}: {
	entry: EnrichedModule;
	compact?: boolean;
}) {
	const assetId = entry.summary?.coverAssetId;
	return (
		<ModuleCover
			src={
				assetId ? mediaVariantUrl(assetId, compact ? "thumb" : "preview") : null
			}
			seed={entry.module.id}
			alt={t("gm.modules.coverAlt", { name: entry.module.name })}
		/>
	);
}

function ResourceCounts({ entry }: { entry: EnrichedModule }) {
	const { summary } = entry;
	if (!summary) return null;
	if (entry.assetTotal === 0) {
		return (
			<span className="text-body-medium text-foreground-muted">
				{t("gm.modules.noAssetsYet")}
			</span>
		);
	}
	const stats = [
		{
			icon: Image,
			color: "[--metric-tint:var(--color-seat-sky)]",
			label: t("gm.modules.statScenes"),
			count: summary.sceneCount,
		},
		{
			icon: FileText,
			color: "[--metric-tint:var(--color-seat-honey)]",
			label: t("gm.modules.statHandouts"),
			count: summary.handoutCount,
		},
		{
			icon: Music,
			color: "[--metric-tint:var(--color-seat-mint)]",
			label: t("gm.modules.statTracks"),
			count: summary.trackCount,
		},
		{
			icon: UserRound,
			color: "[--metric-tint:var(--color-seat-lavender)]",
			label: t("gm.modules.statCharacters"),
			count: summary.characterCount,
		},
	];

	return (
		<div className="flex flex-wrap items-center gap-x-1.5 gap-y-1.5 text-body-medium @xs:gap-x-3 tabular-nums text-foreground @4xl:gap-x-6 @6xl:gap-x-8">
			{stats.map(({ icon: Icon, color, label, count }) =>
				count > 0 ? (
					<span
						key={label}
						className="inline-flex items-center gap-1 whitespace-nowrap @xs:gap-1.5"
					>
						<Icon
							className={cn("size-4 text-metric-icon @4xl:size-5", color)}
							aria-hidden
						/>
						{count} {label}
					</span>
				) : null,
			)}
		</div>
	);
}

function ModuleActionsMenu({
	entry,
	from,
	onOpenTheme,
	onDelete,
}: {
	entry: EnrichedModule;
	from?: string;
	onOpenTheme: (entry: EnrichedModule) => void;
	onDelete: (entry: EnrichedModule) => void;
}) {
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<Button
					type="button"
					variant="ghost"
					size="icon-sm"
					className="relative z-1 text-foreground max-lg:size-11"
					aria-label={t("gm.modules.moreActions", { name: entry.module.name })}
				>
					<Ellipsis aria-hidden />
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent
				align="end"
				className="max-lg:[&_[role=menuitem]]:h-11"
			>
				<DropdownMenuItem asChild>
					<Link
						to="/gm/module/$moduleId"
						params={{ moduleId: entry.module.id }}
						search={from ? { from } : undefined}
					>
						<ArrowUpRight />
						{t("gm.modules.openWorkspace")}
					</Link>
				</DropdownMenuItem>
				<DropdownMenuItem onClick={() => onOpenTheme(entry)}>
					<Palette />
					{t("gm.modules.changeTheme")}
				</DropdownMenuItem>
				<DropdownMenuSeparator />
				<DropdownMenuItem variant="destructive" onClick={() => onDelete(entry)}>
					<Trash2 />
					{t("gm.modules.deleteTitle")}
				</DropdownMenuItem>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

// 三条轨道按 7:2:7 分宽，较宽的一侧跨中间轨道，每行交换一次。
const galleryGrid =
	"grid grid-cols-1 gap-3 @3xl:grid-cols-[7fr_2fr_7fr] @3xl:gap-4";
const galleryCard =
	"min-w-0 overflow-hidden rounded-xl bg-surface @3xl:[&:nth-child(4n+1)]:col-span-2 @3xl:[&:nth-child(4n)]:col-span-2";
const galleryCover =
	"aspect-2/1 max-h-72 overflow-hidden rounded-lg-inc rounded-tr-2xl @3xl:aspect-auto @3xl:h-[clamp(10rem,min(21cqw,27dvh),19rem)] @3xl:max-h-none";

export function ModuleGallerySkeleton() {
	return (
		<div className={galleryGrid} role="status" aria-label={t("common.loading")}>
			{[0, 1, 2, 3].map((index) => (
				<div
					key={index}
					className={cn(galleryCard, "pb-24 motion-safe:animate-pulse")}
				>
					<div className={cn(galleryCover, "bg-field")} />
				</div>
			))}
		</div>
	);
}

export function ModuleGallery({
	items,
	from,
	onOpenTheme,
	onDelete,
}: ModuleResultsProps) {
	const moduleSearch = from ? { from } : undefined;
	return (
		<ul className={galleryGrid}>
			{items.map((entry) => (
				<li key={entry.module.id} className={galleryCard}>
					<article className="relative h-full transition-colors duration-150 ease-standard-fast-effects hover:bg-field focus-within:bg-field motion-reduce:transition-none">
						<div className={galleryCover}>
							<CoverPlate entry={entry} />
						</div>
						<div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-3 pt-2.5 pb-3 @4xl:gap-y-1.5 @4xl:pl-5 @4xl:pb-4">
							<div className="col-span-full flex min-w-0 items-center gap-2.5 @4xl:col-span-1">
								<h2 className="line-clamp-2 min-w-0 text-title-medium-emph wrap-anywhere text-foreground @5xl:text-title-large-emph">
									{entry.module.name}
								</h2>
								<span
									title={entry.ruleFullName}
									className="max-w-1/2 shrink-0 truncate rounded-full bg-md-surface-container-highest px-2.5 py-0.5 text-label-medium text-foreground @5xl:text-label-large"
								>
									{entry.ruleShortName}
								</span>
							</div>
							<div className="col-span-full row-start-2">
								<ResourceCounts entry={entry} />
							</div>
							<div className="col-span-full flex items-center gap-2 @4xl:col-start-2 @4xl:row-start-1">
								<Link
									to="/gm/module/$moduleId"
									params={{ moduleId: entry.module.id }}
									search={moduleSearch}
									title={entry.module.name}
									aria-label={t("gm.modules.manageNamed", {
										name: entry.module.name,
									})}
									className={cn(
										buttonVariants({ variant: "tertiarySoft", size: "xs" }),
										"min-h-11 flex-1 bg-md-tertiary text-md-on-tertiary after:absolute after:inset-0 @4xl:flex-none @4xl:min-h-8",
									)}
								>
									{t("gm.modules.manage")}
									<ArrowRight aria-hidden />
								</Link>
								<ModuleActionsMenu
									entry={entry}
									from={from}
									onOpenTheme={onOpenTheme}
									onDelete={onDelete}
								/>
							</div>
						</div>
					</article>
				</li>
			))}
		</ul>
	);
}

function LedgerStatCell({ count }: { count: number }) {
	return (
		<td className="hidden w-14 pr-3 text-right tabular-nums @3xl:table-cell">
			{count > 0 ? (
				<span className="text-label-large-emph text-md-on-surface">
					{count}
				</span>
			) : (
				<span className="text-label-medium text-md-on-surface-variant/80">
					–
				</span>
			)}
		</td>
	);
}

export function ModuleLedger({
	items,
	from,
	sort,
	onChangeSort,
	onOpenTheme,
	onDelete,
}: ModuleLedgerProps) {
	const moduleSearch = from ? { from } : undefined;
	return (
		<div className="isolate overflow-clip rounded-b-xl bg-md-surface-container-low">
			<table className="w-full table-fixed border-separate border-spacing-0 text-left">
				<thead className="sticky top-0 z-10 bg-md-surface-container">
					<tr className="text-label-medium-emph text-foreground-muted [&>th]:h-10 [&_button]:min-h-10 max-lg:[&_button]:min-h-11">
						<th
							scope="col"
							className="pl-3"
							aria-sort={sort === "name" ? "ascending" : undefined}
						>
							<button
								type="button"
								onClick={() => onChangeSort("name")}
								className={cn(
									"inline-flex cursor-pointer items-center gap-1 transition-colors hover:text-md-on-surface",
									sort === "name" && "text-md-on-surface",
								)}
							>
								<span>{t("gm.modules.colName")}</span>
								{sort === "name" ? (
									<ArrowUp className="size-3 text-md-secondary" aria-hidden />
								) : null}
							</button>
						</th>
						<th scope="col" className="hidden w-36 @xl:table-cell">
							{t("gm.modules.colRule")}
						</th>
						<th
							scope="col"
							className="hidden w-16 pr-3 text-right @3xl:table-cell"
							aria-sort={sort === "assets" ? "descending" : undefined}
						>
							<button
								type="button"
								onClick={() => onChangeSort("assets")}
								className={cn(
									"inline-flex cursor-pointer items-center justify-end gap-1 transition-colors hover:text-md-on-surface",
									sort === "assets" && "text-md-on-surface",
								)}
							>
								<span>{t("gm.modules.colAssets")}</span>
								{sort === "assets" ? (
									<ArrowDown className="size-3 text-md-secondary" aria-hidden />
								) : null}
							</button>
						</th>
						<th
							scope="col"
							className="hidden w-14 pr-3 text-right @3xl:table-cell"
						>
							{t("gm.modules.statScenes")}
						</th>
						<th
							scope="col"
							className="hidden w-14 pr-3 text-right @3xl:table-cell"
						>
							{t("gm.modules.statCharacters")}
						</th>
						<th
							scope="col"
							className="hidden w-14 pr-3 text-right @3xl:table-cell"
						>
							{t("gm.modules.statHandouts")}
						</th>
						<th
							scope="col"
							className="hidden w-14 pr-3 text-right @3xl:table-cell"
						>
							{t("gm.modules.statTracks")}
						</th>
						<th scope="col" className="hidden w-36 pl-6 @5xl:table-cell">
							{t("gm.modules.colTheme")}
						</th>
						<th
							scope="col"
							className="hidden w-24 pr-3 text-right @sm:table-cell"
							aria-sort={sort === "updated" ? "descending" : undefined}
						>
							<button
								type="button"
								onClick={() => onChangeSort("updated")}
								className={cn(
									"inline-flex cursor-pointer items-center justify-end gap-1 transition-colors hover:text-md-on-surface",
									sort === "updated" && "text-md-on-surface",
								)}
							>
								<span>{t("gm.modules.colUpdated")}</span>
								{sort === "updated" ? (
									<ArrowDown className="size-3 text-md-secondary" aria-hidden />
								) : null}
							</button>
						</th>
						<th
							scope="col"
							className="w-14 pr-4"
							aria-label={t("gm.dashboard.actions")}
						/>
					</tr>
				</thead>
				<tbody>
					{items.map((entry) => (
						<tr
							key={entry.module.id}
							className="group align-middle [&>td]:transition-colors [&>td]:duration-150 [&>td]:ease-standard-fast-effects motion-reduce:[&>td]:transition-none hover:[&>td]:bg-md-surface-container focus-within:[&>td]:bg-md-surface-container [&>td:first-child]:rounded-l-md [&>td:last-child]:rounded-r-md"
						>
							<td className="p-3">
								<Link
									to="/gm/module/$moduleId"
									params={{ moduleId: entry.module.id }}
									search={moduleSearch}
									title={entry.module.name}
									className="flex min-h-11 min-w-0 items-center gap-3 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
								>
									<div className="h-10 w-14 shrink-0 overflow-hidden rounded-sm bg-md-surface-container-lowest @sm:w-18">
										<CoverPlate entry={entry} compact />
									</div>
									<div className="flex min-w-0 flex-1 flex-col gap-0.5">
										<span className="truncate text-title-small-emph text-md-on-surface">
											{entry.module.name}
										</span>
										<span className="truncate text-body-small text-foreground-muted">
											<span className="@xl:hidden">
												{entry.ruleShortName} ·{" "}
											</span>
											<span className="@sm:hidden">
												{formatUpdated(entry.updatedAt)}
											</span>
											<span className="hidden @sm:inline">
												{entry.module.description ||
													t("gm.modules.noDescription")}
											</span>
										</span>
									</div>
								</Link>
							</td>
							<td
								title={entry.ruleFullName}
								className="hidden truncate pr-2 text-label-large text-foreground-muted @xl:table-cell"
							>
								{entry.ruleShortName}
							</td>
							<LedgerStatCell count={entry.assetTotal} />
							<LedgerStatCell count={entry.summary?.sceneCount ?? 0} />
							<LedgerStatCell count={entry.summary?.characterCount ?? 0} />
							<LedgerStatCell count={entry.summary?.handoutCount ?? 0} />
							<LedgerStatCell count={entry.summary?.trackCount ?? 0} />
							<td className="hidden truncate pr-2 pl-6 text-body-medium text-foreground-muted @5xl:table-cell">
								{entry.themeName ?? "–"}
							</td>
							<td className="hidden pr-3 text-right text-body-small tabular-nums text-foreground-muted @sm:table-cell">
								{formatUpdated(entry.updatedAt)}
							</td>
							<td className="pr-3 text-right">
								<ModuleActionsMenu
									entry={entry}
									from={from}
									onOpenTheme={onOpenTheme}
									onDelete={onDelete}
								/>
							</td>
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}
