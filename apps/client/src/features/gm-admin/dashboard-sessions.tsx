import type { SessionDto, SessionStatus } from "@cogm/shared";
import { Link } from "@tanstack/react-router";
import {
	ArrowRight,
	BookOpen,
	Copy,
	Ellipsis,
	Link as LinkIcon,
	MessageCircle,
	Pencil,
	SquarePower,
} from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { t } from "@/i18n";
import { sessionPhaseLabel, sessionStatusLabel } from "@/i18n/labels";
import { mediaVariantUrl } from "@/lib/api";
import { formatStamp, nextSessionStatus, statusTone } from "@/lib/format";
import { cn } from "@/lib/utils";
import { getRuleComponent } from "@/rules/registry";
import type { DashboardSession } from "./dashboard-data";
import { ModuleCover } from "./library-art";

type SessionActions = {
	rename: (session: SessionDto) => void;
	end: (session: SessionDto) => void;
	advance: (id: string, status: SessionStatus) => void;
};

function SessionBadges({ session }: { session: SessionDto }) {
	return (
		<div className="flex flex-wrap items-center gap-1.5 @min-[60rem]/dashboard:gap-2">
			<Badge
				variant="soft"
				tone={statusTone(session.status)}
				className={cn(
					"px-2 py-1 @max-[20rem]/dashboard:px-1.5 @min-[60rem]/dashboard:text-label-large-emph",
					session.status === "active" &&
						"bg-md-secondary/5 text-md-secondary ring-1 ring-md-secondary/50 ring-inset",
				)}
			>
				<span className="size-2 rounded-full bg-current" />
				{sessionStatusLabel(session.status)}
			</Badge>
			{session.phase ? (
				<Badge className="bg-md-tertiary/15 px-2 py-1 text-md-on-tertiary-container @max-[20rem]/dashboard:px-1.5 @min-[60rem]/dashboard:text-label-large">
					<MessageCircle
						aria-hidden
						className="size-3.5 @min-[60rem]/dashboard:size-4"
					/>
					{sessionPhaseLabel(session.phase)}
				</Badge>
			) : null}
		</div>
	);
}

async function copy(value: string, success: string) {
	try {
		await navigator.clipboard.writeText(value);
		toast.success(success);
	} catch {
		toast.error(t("play.copyFailed"));
	}
}

function SessionCode({ id }: { id: string }) {
	const code = id.slice(0, 6).toUpperCase();
	return (
		<Button
			variant="ghost"
			size="sm"
			title={id}
			aria-label={t("gm.dashboard.copyCode", { code })}
			className="min-h-11 gap-1.5 px-0 text-label-large-emph text-md-tertiary tabular-nums [&_svg]:size-4 @max-[20rem]/dashboard:text-label-medium-emph @min-[60rem]/dashboard:text-title-medium-emph"
			onClick={() => void copy(code, t("gm.dashboard.copiedCode", { code }))}
		>
			#{code}
			<Copy aria-hidden />
		</Button>
	);
}

function copyLink(id: string) {
	return copy(
		`${location.origin}/join/${encodeURIComponent(id)}`,
		t("play.copied"),
	);
}

function SessionButtons({
	session,
	actions,
	featured,
}: {
	session: SessionDto;
	actions: SessionActions;
	featured?: boolean;
}) {
	const next = nextSessionStatus(session.status);
	const advance = next === "preparing" || next === "active";
	return (
		<div className="flex min-w-0 flex-wrap items-center gap-2">
			{advance ? (
				<Button
					variant="tonal"
					size="sm"
					className="min-h-11 px-2.5"
					onClick={() => actions.advance(session.id, next)}
				>
					{next === "preparing"
						? t("gm.dashboard.startPreparing")
						: t("gm.dashboard.startActive")}
				</Button>
			) : null}
			<Button
				asChild
				variant={featured ? "primary" : "tertiary"}
				size="sm"
				className={cn(
					"min-h-11 px-3",
					featured && "@max-lg/dashboard:flex-1",
					featured && !advance && "gap-3 px-6 text-title-medium-emph",
				)}
			>
				<Link to="/gm/session/$sessionId" params={{ sessionId: session.id }}>
					{session.status === "ended"
						? t("gm.dashboard.view")
						: t("gm.dashboard.enterConsole")}
					{featured && !advance ? <ArrowRight aria-hidden /> : null}
				</Link>
			</Button>
			<DropdownMenu>
				<DropdownMenuTrigger asChild>
					<Button
						type="button"
						variant="tertiary"
						size="icon-sm"
						aria-label={t("gm.dashboard.moreActions", { id: session.id })}
						className="size-11 bg-md-surface-container-highest [&_svg]:size-6"
					>
						<Ellipsis aria-hidden />
					</Button>
				</DropdownMenuTrigger>
				<DropdownMenuContent
					align="end"
					className="[&_[role=menuitem]]:min-h-11"
				>
					<DropdownMenuItem onSelect={() => void copyLink(session.id)}>
						<LinkIcon />
						{t("gm.dashboard.copyLink")}
					</DropdownMenuItem>
					<DropdownMenuItem onSelect={() => actions.rename(session)}>
						<Pencil />
						{t("gm.dashboard.rename")}
					</DropdownMenuItem>
					{session.status === "active" ? (
						<>
							<DropdownMenuSeparator />
							<DropdownMenuItem
								variant="destructive"
								onSelect={() => actions.end(session)}
							>
								<SquarePower />
								{t("gm.dashboard.endSession")}
							</DropdownMenuItem>
						</>
					) : null}
				</DropdownMenuContent>
			</DropdownMenu>
		</div>
	);
}

export function FeaturedSession({
	item: { session, module },
	actions,
}: {
	item: DashboardSession;
	actions: SessionActions;
}) {
	const clip = useId();
	const title =
		session.name ?? module?.name ?? t("gm.dashboard.unnamedSession");
	const rule = getRuleComponent(session.ruleId)?.shortName ?? session.ruleId;
	return (
		<article className="gm-featured-session relative grid min-w-0 overflow-hidden rounded-xl bg-surface @lg/dashboard:rounded-xl-inc">
			<svg aria-hidden className="absolute size-0">
				<defs>
					<clipPath id={clip} clipPathUnits="objectBoundingBox">
						<path d="M0 1C0 .42 .28 0 .66 0H1V1Z" />
					</clipPath>
				</defs>
			</svg>
			<div
				className="relative aspect-[2.7] @lg/dashboard:order-last @lg/dashboard:aspect-auto"
				style={{ clipPath: `url(#${clip})` }}
			>
				<ModuleCover
					src={
						module?.summary?.coverAssetId
							? mediaVariantUrl(module.summary.coverAssetId, "preview")
							: null
					}
					seed={session.moduleId}
					className="absolute inset-0"
				/>
			</div>
			<div className="gm-session-info min-w-0">
				<SessionBadges session={session} />
				<div className="gm-session-code flex items-center gap-2">
					<SessionCode id={session.id} />
					<Button
						variant="ghost"
						size="sm"
						className="hidden h-11 gap-1 px-1 text-md-tertiary @min-[22rem]/dashboard:inline-flex @lg/dashboard:px-3 [&_svg]:size-4.5"
						onClick={() => void copyLink(session.id)}
						aria-label={t("gm.dashboard.copyLink")}
						title={t("gm.dashboard.copyLink")}
					>
						<LinkIcon aria-hidden />
						{t("gm.dashboard.invite")}
					</Button>
				</div>
				<h2
					className="col-span-full line-clamp-2 text-title-large-emph wrap-anywhere select-text @min-[60rem]/dashboard:text-headline-medium-emph @min-[78rem]/dashboard:text-headline-large-emph"
					title={`${title} · ${formatStamp(session.createdAt)}`}
				>
					{title}
				</h2>
				<div className="col-span-full flex min-w-0 items-center gap-2 text-body-medium text-foreground-muted @min-[60rem]/dashboard:text-body-large">
					<BookOpen aria-hidden className="size-4.5 shrink-0" />
					{module ? (
						<Link
							to="/gm/module/$moduleId"
							params={{ moduleId: module.id }}
							search={{ from: "/gm" }}
							className="truncate hover:underline focus-visible:underline"
							title={module.name}
						>
							{module.name}
						</Link>
					) : (
						<span className="truncate">{t("gm.dashboard.deletedModule")}</span>
					)}
					<span
						className="max-w-1/2 shrink-0 truncate border-l border-md-outline-variant pl-2.5"
						title={rule}
					>
						{rule}
					</span>
				</div>
				<div className="gm-session-buttons col-span-full">
					<SessionButtons session={session} actions={actions} featured />
				</div>
			</div>
		</article>
	);
}

const pageSize = 6;

export function OtherSessions({
	items,
	actions,
}: {
	items: DashboardSession[];
	actions: SessionActions;
}) {
	const [limit, setLimit] = useState(pageSize);
	if (!items.length) return null;
	return (
		<section className="min-w-0 rounded-xl bg-surface p-4 @lg/dashboard:px-6">
			<h2 className="text-title-medium-emph">
				{t("gm.dashboard.otherSessions")}
			</h2>
			<ul className="divide-y divide-md-outline-variant/60">
				{items.slice(0, limit).map(({ session, module }) => {
					const title =
						session.name ?? module?.name ?? t("gm.dashboard.unnamedSession");
					return (
						<li key={session.id} className="gm-session-row">
							<div className="min-w-0 @max-lg/dashboard:col-span-full">
								<h3 className="truncate text-title-medium-emph" title={title}>
									{title}
								</h3>
								<p className="truncate text-body-small text-foreground-muted">
									{module?.name ?? t("gm.dashboard.deletedModule")} ·{" "}
									{formatStamp(session.createdAt)}
								</p>
							</div>
							<SessionBadges session={session} />
							<SessionCode id={session.id} />
							<SessionButtons session={session} actions={actions} />
						</li>
					);
				})}
			</ul>
			{items.length > limit ? (
				<Button
					size="sm"
					variant="tertiary"
					className="min-h-11 w-full"
					onClick={() => setLimit(limit + pageSize)}
				>
					{t("gm.dashboard.showMore", {
						count: Math.min(pageSize, items.length - limit),
					})}
				</Button>
			) : null}
		</section>
	);
}
