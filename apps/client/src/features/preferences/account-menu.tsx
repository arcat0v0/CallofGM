import { ChevronDown } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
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
import { ContentLanguageToggle } from "./content-language";

/**
 * 外壳里的用户菜单：头像触发，内含账号信息与配色切换。
 * 外壳可通过 children 将账号操作收进菜单。
 */
function AccountMenu({
	size = "md",
	responsive = false,
	initials,
	side = "bottom",
	align = "end",
	className,
	children,
}: {
	size?: "sm" | "md";
	/** 同一节点同时放进移动端顶栏与桌面侧栏时使用：头像 sm，从 md 断点起放大为 md。 */
	responsive?: boolean;
	/** 头像文字；缺省取用户名首字母，未登录态取角色首字。 */
	initials?: string;
	side?: ComponentProps<typeof PopoverContent>["side"];
	align?: ComponentProps<typeof PopoverContent>["align"];
	className?: string;
	children?: ReactNode;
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
						responsive &&
							"flex min-h-11 min-w-11 items-center justify-center gap-2 lg:pr-2",
						className,
					)}
				>
					<Avatar
						size={responsive ? "sm" : size}
						className={cn(
							"bg-md-tertiary-container",
							responsive && "bg-md-tertiary md:size-10",
						)}
					>
						<AvatarFallback
							className={cn(
								"text-md-on-tertiary-container",
								responsive
									? "text-label-medium-emph text-md-on-tertiary md:text-label-large-emph"
									: "text-label-large-emph",
							)}
						>
							{avatarText}
						</AvatarFallback>
					</Avatar>
					{responsive && (
						<ChevronDown aria-hidden className="hidden size-4 lg:block" />
					)}
				</button>
			</PopoverTrigger>
			<PopoverContent
				side={side}
				align={align}
				className="max-h-(--radix-popover-content-available-height) w-72 max-w-[calc(100vw-1rem)] overflow-y-auto"
			>
				<div className="flex flex-col gap-3 p-2">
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
						<ContentLanguageToggle />
					</div>
					{children}
				</div>
			</PopoverContent>
		</Popover>
	);
}

export { AccountMenu };
