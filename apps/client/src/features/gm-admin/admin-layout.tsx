import { useNavigate, useRouterState } from "@tanstack/react-router";
import {
	AudioLines,
	ClipboardCheck,
	Layers,
	Package,
	Palette,
	ShieldBan,
	Swords,
	Trash2,
	Users,
	VenetianMask,
} from "lucide-react";
import type { ComponentType, ReactNode } from "react";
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

const NAV_ITEMS: {
	key: AdminNavKey;
	labelKey: string;
	icon: ComponentType<{ className?: string }>;
	to: string;
}[] = [
	{ key: "sessions", labelKey: "gm.nav.sessions", icon: Swords, to: "/gm" },
	{
		key: "modules",
		labelKey: "gm.nav.modules",
		icon: Package,
		to: "/gm/modules",
	},
	{
		key: "templates",
		labelKey: "gm.nav.templates",
		icon: Layers,
		to: "/gm/templates",
	},
	{
		key: "characters",
		labelKey: "gm.nav.characters",
		icon: VenetianMask,
		to: "/gm/characters",
	},
	{
		key: "playerAccounts",
		labelKey: "gm.nav.playerAccounts",
		icon: Users,
		to: "/gm/player-accounts",
	},
	{ key: "music", labelKey: "gm.nav.music", icon: AudioLines, to: "/gm/music" },
	{
		key: "blacklist",
		labelKey: "gm.nav.blacklist",
		icon: ShieldBan,
		to: "/gm/blacklist",
	},
	{
		key: "reviews",
		labelKey: "gm.nav.reviews",
		icon: ClipboardCheck,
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
	if (path === "/gm/characters") {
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
					<AccountMenu
						responsive
						initials={t("common.gmShort")}
						side="right"
					/>
				),
			}}
		/>
	);

	const content = (
		<main
			className={cn(
				"bg-md-surface-container-low min-h-0 min-w-0 flex-1 overflow-y-auto",
				!bleed && "px-4 py-6 sm:px-6 md:rounded-tl-xl md:px-10 md:py-9",
			)}
		>
			{children}
			<footer className="flex justify-end px-4 pt-1 pb-4 md:hidden">
				<VersionBadge className="h-7 px-2 text-md-on-surface-variant/80 hover:text-md-on-surface" />
			</footer>
		</main>
	);

	return (
		<GmThemeScope>
			<ThemeSlot
				name="gm-admin.shell"
				ctx={{ nodes: { nav, content }, view: { active: current } }}
			/>
			<div className="fixed bottom-2 left-0 z-40 hidden w-24 justify-center md:flex">
				<VersionBadge className="h-6 px-1.5 text-md-on-surface-variant/80 hover:text-md-on-surface" />
			</div>
		</GmThemeScope>
	);
}

export type { AdminNavKey };
export { AdminLayout };
