import type { GmAdminNavCtx, GmAdminNavItem } from "@cogm/theme-sdk";
import { Link } from "@tanstack/react-router";
import { LogOut, Menu } from "lucide-react";
import { useState } from "react";
import { Logo } from "@/components/brand/logo";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
	Sheet,
	SheetBody,
	SheetContent,
	SheetHeader,
	SheetTitle,
} from "@/components/ui/sheet";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";

const navShapes: Record<string, [string, string]> = {
	sessions: ["fill-seat-teal/80", "M4 25a20 20 0 1 1 40 0 20 20 0 0 1-40 0"],
	modules: [
		"fill-seat-lavender/50",
		"M17 6Q24 0 31 6L42 17Q48 24 42 31L31 42Q24 48 17 42L6 31Q0 24 6 17Z",
	],
	templates: [
		"fill-seat-honey/55",
		"M12 39a11 11 0 0 1-1-22A14 14 0 0 1 37 17a11 11 0 0 1-1 22Z",
	],
	characters: [
		"fill-seat-sky/75",
		"M2 24Q24-8 46 24Q48 27 45 29L27 44Q24 47 21 44L3 29Q0 27 2 24",
	],
	playerAccounts: [
		"fill-seat-coral/75",
		"M4 11Q8 1 18 8Q26 14 38 14Q48 14 45 26C36 57-3 44 4 11",
	],
	music: [
		"fill-seat-mint/55",
		"M30 6C43-1 49 19 38 32C26 48-1 48 4 28C7 13 18 17 30 6",
	],
	blacklist: [
		"fill-seat-coral/75",
		"M15 9Q24-3 33 9Q47 8 43 22Q51 33 37 36Q33 48 23 42Q10 48 9 36Q-3 31 5 21Q2 8 15 9",
	],
	reviews: [
		"fill-seat-lavender/55",
		"M10 17C15 6 25 7 31 12C42 9 52 29 37 32C32 44 19 41 15 36C0 38-4 20 10 17",
	],
	trash: [
		"fill-seat-apricot/55",
		"M10 12Q17 2 29 8Q48 5 45 22L42 36Q40 44 27 41L12 42Q1 43 2 32V21Q2 15 10 12",
	],
};

function NavGlyph({ item }: { item: GmAdminNavItem }) {
	const [fill, path] = navShapes[item.key] ?? [
		"fill-md-tertiary-container",
		"M0 24a24 24 0 1 1 48 0 24 24 0 1 1-48 0",
	];
	const Icon = item.icon;
	return (
		<span
			aria-hidden
			className="relative grid size-10 shrink-0 place-items-center transition-transform duration-350 ease-standard-fast-spatial group-hover:-rotate-6 motion-reduce:transform-none motion-reduce:transition-none xl:size-11"
		>
			<svg
				aria-hidden="true"
				viewBox="0 0 48 48"
				className="absolute inset-0 size-full"
			>
				<path
					d={path}
					className={item.active ? "fill-md-on-secondary-container/15" : fill}
				/>
			</svg>
			<Icon className="relative size-5 xl:size-5.5" />
		</span>
	);
}

function scrollActiveItemIntoView(link: HTMLAnchorElement | null) {
	link?.scrollIntoView({ block: "nearest" });
}

function NavLinks({
	items,
	onSelect,
}: {
	items: GmAdminNavItem[];
	onSelect?: () => void;
}) {
	return items.map((item) => (
		<Link
			key={item.key}
			ref={item.active ? scrollActiveItemIntoView : undefined}
			to={item.to as never}
			aria-current={item.active ? "page" : undefined}
			onClick={onSelect}
			className={cn(
				"group flex min-h-12 shrink-0 items-center gap-3 rounded-full px-2.5 py-1 outline-none transition-colors duration-200 ease-standard-default-effects focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus-ring motion-reduce:transition-none xl:min-h-14",
				!onSelect &&
					"max-lg:flex-col max-lg:gap-0 max-lg:rounded-lg max-lg:px-0 max-lg:text-label-medium",
				item.active
					? "bg-md-secondary-container text-md-on-secondary-container text-title-medium-emph"
					: "text-title-medium text-md-on-surface hover:bg-md-on-surface/8 active:bg-md-on-surface/12",
			)}
		>
			<NavGlyph item={item} />
			<span className="truncate">{item.label}</span>
		</Link>
	));
}

function Brand({ compact }: { compact?: boolean }) {
	return (
		<Link
			to="/gm"
			aria-label={t("app.gmBackstage")}
			className="flex min-h-11 min-w-0 items-center gap-2.5 rounded-md focus-visible:ring-2 focus-visible:ring-focus-ring"
		>
			<Logo alt="" className="size-8 shrink-0 lg:size-10" />
			<span
				className={cn(
					"truncate font-serif text-title-large-emph",
					compact && "max-lg:hidden",
				)}
			>
				{t("app.name")}
			</span>
		</Link>
	);
}

export function GmAdminNav({ items, onLogout, accountMenu }: GmAdminNavCtx) {
	const [drawerOpen, setDrawerOpen] = useState(false);
	const account = accountMenu ?? (
		<Avatar className="bg-md-tertiary">
			<AvatarFallback className="text-label-large-emph text-md-on-tertiary">
				{t("common.gmShort")}
			</AvatarFallback>
		</Avatar>
	);

	return (
		<>
			<header className="flex h-14 shrink-0 items-center gap-2 bg-md-surface px-2 md:hidden">
				<Button
					type="button"
					variant="ghost"
					size="icon-sm"
					aria-label={t("gm.nav.openMenu")}
					className="size-11 text-md-on-surface"
					onClick={() => setDrawerOpen(true)}
				>
					<Menu />
				</Button>
				<Brand />
				<div className="flex-1" />
				{account}
			</header>
			<Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
				<SheetContent
					side="left"
					className="w-72 bg-md-surface-container-low p-0"
				>
					<SheetHeader className="flex-row items-center gap-3 px-5 py-4">
						<Logo className="size-8" alt="" />
						<SheetTitle>{t("app.gmBackstage")}</SheetTitle>
					</SheetHeader>
					<SheetBody className="flex flex-col gap-1 px-3 pb-3">
						<NavLinks items={items} onSelect={() => setDrawerOpen(false)} />
						<Button
							type="button"
							variant="ghost"
							size="sm"
							className="mt-auto h-11 w-full justify-start gap-3 px-3 text-md-on-surface-variant"
							onClick={() => {
								setDrawerOpen(false);
								onLogout();
							}}
						>
							<LogOut />
							{t("gm.nav.logout")}
						</Button>
					</SheetBody>
				</SheetContent>
			</Sheet>
			<nav
				aria-label={t("app.gmBackstage")}
				className="hidden w-20 shrink-0 flex-col bg-md-surface-container-low py-4 md:flex lg:w-44 xl:w-52"
			>
				<div className="mb-5 flex h-12 shrink-0 items-center justify-center lg:justify-start lg:pl-6">
					<Brand compact />
				</div>
				<div className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto overscroll-contain px-1 lg:px-3">
					<NavLinks items={items} />
				</div>
				<div className="shrink-0 px-2 pt-3 lg:px-4">{account}</div>
			</nav>
		</>
	);
}
