import type { GmCharacterLibraryItemDto } from "@cogm/shared";
import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PortraitFrame } from "@/features/gm-characters/portrait-frame";
import { t } from "@/i18n";
import { mediaVariantUrl } from "@/lib/api";
import { errorText } from "@/lib/errors";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { DashboardModule } from "./dashboard-data";
import { ModuleCover } from "./library-art";

const panel =
	"min-w-0 rounded-xl bg-surface px-4 pt-2 pb-4 @min-[60rem]/dashboard:rounded-xl-inc @min-[60rem]/dashboard:px-6 @min-[60rem]/dashboard:pt-3 @min-[60rem]/dashboard:pb-5";

function LibraryHeading({
	to,
	label,
}: {
	to: "/gm/modules" | "/gm/characters";
	label: string;
}) {
	return (
		<h2 className="mb-2 text-title-medium-emph @min-[60rem]/dashboard:text-title-large-emph">
			<Link
				to={to}
				className="inline-flex min-h-11 items-center gap-2 rounded-sm hover:text-md-tertiary focus-visible:outline-2"
			>
				{label}
				<ArrowRight aria-hidden className="size-5" />
			</Link>
		</h2>
	);
}

export function DashboardLibrary({
	modules,
	characters,
	error,
	retry,
}: {
	modules: DashboardModule[];
	characters?: GmCharacterLibraryItemDto[];
	error: unknown;
	retry: () => void;
}) {
	return (
		<div className="grid min-w-0 gap-4 @min-[46rem]/dashboard:grid-cols-[minmax(0,52fr)_minmax(0,48fr)]">
			<section className={panel}>
				<LibraryHeading to="/gm/modules" label={t("gm.modules.scopeRoot")} />
				<div className="grid grid-cols-2 gap-3">
					{modules.slice(0, 4).map(({ id, name, summary, description }) => (
						<Link
							key={id}
							to="/gm/module/$moduleId"
							params={{ moduleId: id }}
							search={{ from: "/gm" }}
							className="group flex min-w-0 flex-col gap-1 rounded-md only:col-span-full text-title-small-emph hover:text-md-tertiary focus-visible:outline-2 @min-[60rem]/dashboard:text-title-medium-emph"
							title={[
								name,
								description,
								summary &&
									t("gm.dashboard.moduleStats", {
										scenes: summary.sceneCount,
										handouts: summary.handoutCount,
										tracks: summary.trackCount,
										characters: summary.characterCount,
									}),
								summary &&
									t("gm.dashboard.moduleUpdated", {
										time: formatDateTime(summary.updatedAt),
									}),
							]
								.filter(Boolean)
								.join("\n")}
						>
							<ModuleCover
								src={
									summary?.coverAssetId
										? mediaVariantUrl(summary.coverAssetId, "thumb")
										: null
								}
								seed={id}
								className={cn(
									"aspect-[1.93] h-auto rounded-md group-hover:ring-2 group-hover:ring-md-tertiary @min-[60rem]/dashboard:rounded-lg-inc",
									modules.length === 1 &&
										(characters?.length ?? 0) <= 4 &&
										"aspect-[2.5] @min-[46rem]/dashboard:aspect-[3.3]",
								)}
							/>
							<span className="truncate pl-1">{name}</span>
						</Link>
					))}
					{modules.length === 0 ? (
						<p className="col-span-full py-6 text-body-medium text-foreground-muted">
							{t("gm.modules.empty")}
						</p>
					) : null}
				</div>
			</section>
			<section className={panel}>
				<LibraryHeading to="/gm/characters" label={t("gm.nav.characters")} />
				{error ? (
					<div
						role="alert"
						className="flex items-center gap-2 text-body-medium"
					>
						{errorText(error, "gm.library.loadFailed")}
						<Button size="sm" variant="tertiary" onClick={retry}>
							{t("common.retry")}
						</Button>
					</div>
				) : !characters?.length ? (
					<p className="py-6 text-body-medium text-foreground-muted">
						{characters ? t("gm.dashboard.noCharacters") : t("common.loading")}
					</p>
				) : (
					<div className="grid grid-cols-4 gap-x-2 gap-y-4 @min-[60rem]/dashboard:gap-x-3 @min-[60rem]/dashboard:gap-y-5">
						{characters.map(({ id, name, portraitAssetId, ruleId }) => (
							<Link
								key={id}
								to="/gm/characters"
								search={{ rule: ruleId, sel: id, detail: true }}
								title={name}
								className="group flex min-w-0 flex-col gap-1 rounded-md text-center text-title-small hover:text-md-tertiary focus-visible:outline-2 @min-[60rem]/dashboard:text-title-medium"
							>
								<PortraitFrame
									name={name}
									src={
										portraitAssetId
											? mediaVariantUrl(portraitAssetId, "thumb")
											: null
									}
									className="aspect-[8/9] h-auto w-full rounded-b-sm text-headline-small-emph group-hover:ring-2 group-hover:ring-md-tertiary"
								/>
								<span className="truncate">{name}</span>
							</Link>
						))}
					</div>
				)}
			</section>
		</div>
	);
}
