import { useNavigate, useRouterState } from "@tanstack/react-router";
import {
	Ban,
	FileText,
	Layers,
	LogOut,
	Music,
	ShieldCheck,
	Trash2,
	UserRound,
	Users,
} from "lucide-react";
import type { ComponentType, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { AccountProfile } from "@/features/accounts/account-profile";
import { AccountMenu } from "@/features/preferences/account-menu";
import { VersionBadge } from "@/features/version/version-badge";
import { t } from "@/i18n";
import { logoutAccount } from "@/lib/identity";
import { cn } from "@/lib/utils";
import { GmThemeScope } from "@/themes/runtime/gm-theme-scope";
import { ThemeSlot } from "@/themes/runtime/theme-slot";

type AdminNavKey =
	| "sessions"
	| "modules"
	| "templates"
	| "characters"
	| "playerAccounts"
	| "music"
	| "blacklist"
	| "trash"
	| "reviews";

function DieIcon({ className }: { className?: string }) {
	return (
		<svg
			aria-hidden="true"
			className={className}
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.6"
			strokeLinejoin="round"
		>
			<path d="M12 1.5 22 7v10l-10 5.5L2 17V7Z M2 7l10-1.5L22 7l-4.5 8.5L12 22.5l-5.5-7L2 7Z M6.5 15.5 12 5.5l5.5 10Z M12 1.5v4 M2 17l4.5-1.5 M22 17l-4.5-1.5" />
		</svg>
	);
}

const NAV_ITEMS: {
	key: AdminNavKey;
	labelKey: string;
	icon: ComponentType<{ className?: string }>;
	to: string;
}[] = [
	{ key: "sessions", labelKey: "gm.nav.sessions", icon: DieIcon, to: "/gm" },
	{
		key: "modules",
		labelKey: "gm.nav.modules",
		icon: Layers,
		to: "/gm/modules",
	},
	{
		key: "templates",
		labelKey: "gm.nav.templates",
		icon: FileText,
		to: "/gm/templates",
	},
	{
		key: "characters",
		labelKey: "gm.nav.characters",
		icon: UserRound,
		to: "/gm/characters",
	},
	{
		key: "playerAccounts",
		labelKey: "gm.nav.playerAccounts",
		icon: Users,
		to: "/gm/player-accounts",
	},
	{ key: "music", labelKey: "gm.nav.music", icon: Music, to: "/gm/music" },
	{
		key: "blacklist",
		labelKey: "gm.nav.blacklist",
		icon: Ban,
		to: "/gm/blacklist",
	},
	{
		key: "reviews",
		labelKey: "gm.nav.reviews",
		icon: ShieldCheck,
		to: "/gm/reviews",
	},
	{ key: "trash", labelKey: "gm.nav.trash", icon: Trash2, to: "/gm/trash" },
];

export function adminNavCurrentKey(pathname: string): AdminNavKey | null {
	const path =
		pathname.length > 1 && pathname.endsWith("/")
			? pathname.slice(0, -1)
			: pathname;
	if (path === "/gm") {
		return "sessions";
	}
	if (path === "/gm/modules" || path.startsWith("/gm/module/")) {
		return "modules";
	}
	if (path === "/gm/characters" || path.startsWith("/gm/characters/")) {
		return "characters";
	}
	if (path === "/gm/player-accounts") {
		return "playerAccounts";
	}
	if (path === "/gm/music") {
		return "music";
	}
	if (path === "/gm/blacklist") {
		return "blacklist";
	}
	if (path === "/gm/templates") {
		return "templates";
	}
	if (path === "/gm/trash") {
		return "trash";
	}
	if (path === "/gm/reviews") {
		return "reviews";
	}
	return null;
}

function AdminLayout({
	children,
	bleed = false,
}: {
	children: ReactNode;
	/** 内容区去掉内边距，由页面自行铺满（多栏工作台类页面） */
	bleed?: boolean;
}) {
	const navigate = useNavigate();
	const pathname = useRouterState({
		select: (state) => state.location.pathname,
	});
	const current = adminNavCurrentKey(pathname);

	async function handleLogout() {
		await logoutAccount();
		await navigate({ to: "/login" });
	}

	const items = NAV_ITEMS.map((item) => ({
		key: item.key,
		label: t(item.labelKey),
		to: item.to,
		active: item.key === current,
		icon: item.icon,
	}));

	const nav = (
		<ThemeSlot
			name="gm-admin.nav"
			ctx={{
				items,
				onNavigate: (to) => void navigate({ to: to as never }),
				onLogout: () => void handleLogout(),
				accountMenu: (
					<div className="flex items-center gap-1 md:flex-col lg:flex-row lg:justify-between">
						<AccountMenu responsive initials={t("common.gmShort")}>
							<div className="flex flex-col border-t border-md-outline-variant/60 pt-1 [&_button]:min-h-11 [&_button]:justify-start">
								<AccountProfile label={t("account.profile")} />
								<Button variant="ghost" size="sm" onClick={handleLogout}>
									<LogOut />
									{t("gm.nav.logout")}
								</Button>
							</div>
						</AccountMenu>
						<VersionBadge className="hidden h-11 px-2 font-sans text-label-medium tabular-nums text-md-on-surface-variant md:inline-flex" />
					</div>
				),
			}}
		/>
	);

	const content = (
		<main
			className={cn(
				"bg-md-surface min-h-0 min-w-0 flex-1 overflow-y-auto",
				!bleed && "px-4 py-6 sm:px-6 md:rounded-tl-xl md:px-10 md:py-9",
			)}
		>
			{children}
			<footer className="flex justify-end px-4 pt-1 pb-4 md:hidden">
				<VersionBadge className="h-11 px-2 font-sans text-label-medium tabular-nums text-md-on-surface-variant" />
			</footer>
		</main>
	);

	return (
		<GmThemeScope>
			<ThemeSlot
				name="gm-admin.shell"
				ctx={{ nodes: { nav, content }, view: { active: current } }}
			/>
		</GmThemeScope>
	);
}

export type { AdminNavKey };
export { AdminLayout };
