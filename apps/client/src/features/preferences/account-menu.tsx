import type { ComponentProps } from "react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@/components/ui/popover";
import { t } from "@/i18n";
import { initialsOf } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useIdentityStore } from "@/stores/identity-store";
import { ColorSchemeControl } from "./color-scheme-control";

/**
 * 外壳里的用户菜单：头像触发，内含账号信息与配色切换。
 * 退出登录仍由各外壳自己的按钮提供。
 */
function AccountMenu({
	size = "md",
	initials,
	side = "bottom",
	align = "end",
	className,
}: {
	size?: "sm" | "md";
	/** 头像文字；缺省取用户名首字母，未登录态取角色首字。 */
	initials?: string;
	side?: ComponentProps<typeof PopoverContent>["side"];
	align?: ComponentProps<typeof PopoverContent>["align"];
	className?: string;
}) {
	const account = useIdentityStore((state) => state.account);
	const roleLabel = account ? t(`role.${account.role}`) : "";
	const avatarText =
		initials ??
		(account ? initialsOf(account.username) : roleLabel.slice(0, 1));

	return (
		<Popover>
			<PopoverTrigger asChild>
				<button
					type="button"
					aria-label={t("account.menu")}
					className={cn(
						"focus-visible:ring-focus-ring/50 shrink-0 cursor-pointer rounded-full outline-none focus-visible:ring-4",
						className,
					)}
				>
					<Avatar size={size} className="bg-md-primary-container">
						<AvatarFallback
							className={cn(
								"text-md-on-primary-container",
								size === "sm"
									? "text-label-medium-emph"
									: "text-label-large-emph",
							)}
						>
							{avatarText}
						</AvatarFallback>
					</Avatar>
				</button>
			</PopoverTrigger>
			<PopoverContent
				side={side}
				align={align}
				className="flex w-72 flex-col gap-3 p-4"
			>
				{account ? (
					<div className="flex min-w-0 flex-col">
						<span className="text-md-on-surface truncate text-title-small-emph">
							{account.username}
						</span>
						<span className="text-md-on-surface-variant text-label-small">
							{roleLabel}
						</span>
					</div>
				) : null}
				<div className="flex flex-col gap-1.5">
					<span className="text-md-on-surface-variant text-label-medium">
						{t("colorScheme.label")}
					</span>
					<ColorSchemeControl />
				</div>
			</PopoverContent>
		</Popover>
	);
}

export { AccountMenu };
