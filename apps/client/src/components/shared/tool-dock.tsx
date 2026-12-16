import type { LucideIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

function ToolDock({
	label,
	orientation = "horizontal",
	className,
	children,
}: {
	label: string;
	/** 竖向排列（地图工具栏的左侧竖条） */
	orientation?: "horizontal" | "vertical";
	className?: string;
	children: ReactNode;
}) {
	return (
		<div
			role="toolbar"
			aria-label={label}
			aria-orientation={orientation}
			className={cn(
				"stage-glass flex items-center gap-1",
				orientation === "vertical" ? "flex-col rounded-2xl" : "rounded-full",
				className,
			)}
		>
			{children}
		</div>
	);
}

function ToolDockButton({
	icon: Icon,
	label,
	active,
	badge,
	showLabel = true,
	wideOnlyLabel = false,
	className,
	...props
}: Omit<ComponentProps<"button">, "children"> & {
	icon: LucideIcon;
	label: string;
	active?: boolean;
	badge?: number;
	showLabel?: boolean;
	wideOnlyLabel?: boolean;
}) {
	const expanded = props["aria-expanded"];
	const highlighted = active || expanded === true || expanded === "true";
	return (
		<Button
			type="button"
			variant={highlighted ? "tonal" : "ghost"}
			size="sm"
			aria-label={label}
			title={label}
			{...(active === undefined ? {} : { "aria-pressed": active })}
			className={cn(
				"relative gap-2 rounded-full text-label-medium transition-[background-color,color,border-radius] duration-200 ease-standard-fast-effects",
				showLabel
					? wideOnlyLabel
						? "size-10 px-0 [@media(max-height:430px)]:size-8 min-[1440px]:h-10 min-[1440px]:w-auto min-[1440px]:px-3.5"
						: "h-10 px-3.5"
					: "size-10 px-0 [@media(max-height:430px)]:size-8",
				highlighted
					? "rounded-xl"
					: "text-md-on-surface-variant hover:text-md-on-surface",
				className,
			)}
			{...props}
		>
			<Icon className={cn("size-4", !highlighted && "text-md-tertiary")} />
			{showLabel ? (
				<span
					className={wideOnlyLabel ? "hidden min-[1440px]:inline" : undefined}
				>
					{label}
				</span>
			) : null}
			{badge && badge > 0 ? (
				<span className="bg-accent text-accent-foreground absolute -top-0.5 -right-0.5 grid size-4 place-items-center rounded-full text-label-small leading-none tabular-nums">
					{badge > 9 ? "9+" : badge}
				</span>
			) : null}
		</Button>
	);
}

export { ToolDock, ToolDockButton };
