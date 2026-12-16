import { ChevronDown, Pencil, X } from "lucide-react";
import type { ReactNode } from "react";
import { PanelHeading } from "@/components/shared/panel-heading";
import { Button } from "@/components/ui/button";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { useInFloatingToolSlot } from "./gm-floating-window";

function GmPanelShell({
	title,
	subtitle,
	onClose,
	children,
	footer,
	className,
}: {
	title: string;
	subtitle: string;
	onClose: () => void;
	children: ReactNode;
	footer?: ReactNode;
	className?: string;
}) {
	const inFloatingToolSlot = useInFloatingToolSlot();

	if (inFloatingToolSlot) {
		return (
			<div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
				{subtitle ? (
					<p className="text-md-on-surface-variant shrink-0 text-label-medium">
						{subtitle}
					</p>
				) : null}
				<div className="-m-1.5 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain p-1.5 pr-2">
					{children}
				</div>
				{footer ? (
					<div className="border-separator-secondary/60 shrink-0 border-t pt-3 pr-5">
						{footer}
					</div>
				) : null}
			</div>
		);
	}

	return (
		<section
			aria-label={title}
			className={cn(
				"stage-glass animate-in fade-in slide-in-from-top-2 shadow-overlay flex max-h-[calc(100dvh_-_132px)] w-[584px] max-w-[calc(100vw-24px)] flex-col gap-3 overflow-hidden rounded-xl p-4 duration-350 ease-standard-default-spatial sm:p-5 lg:max-h-[calc(100dvh_-_220px)] lg:p-6 2xl:gap-4",
				className,
			)}
		>
			<header className="shrink-0">
				<PanelHeading
					title={title}
					description={subtitle}
					descriptionClassName="2xl:text-label-large"
					actions={
						<Button
							type="button"
							variant="tertiary"
							size="icon-sm"
							className="bg-md-surface-container-highest size-10 shrink-0"
							aria-label={t("common.close")}
							onClick={onClose}
						>
							<X />
						</Button>
					}
				/>
			</header>
			<div className="-m-1.5 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain p-1.5 pr-2 2xl:gap-5">
				{children}
			</div>
			{footer ? (
				<div className="border-separator-secondary/60 shrink-0 border-t pt-4">
					{footer}
				</div>
			) : null}
		</section>
	);
}

function GmField({
	label,
	children,
	className,
}: {
	label: string;
	children: ReactNode;
	className?: string;
}) {
	return (
		<div
			className={cn(
				"bg-md-surface-container-high border-field-border flex min-w-0 flex-1 flex-col gap-0.5 rounded-lg border px-3 py-2 inset-shadow-2xs inset-shadow-field-highlight transition-[background-color,border-color,box-shadow] duration-200 ease-standard-fast-effects hover:border-field-border-hover focus-within:border-field-border-focus focus-within:ring-4 focus-within:ring-focus-ring/35 2xl:px-3.5 2xl:py-2.5",
				className,
			)}
		>
			<span className="text-md-on-surface-variant text-label-small">
				{label}
			</span>
			<div className="flex min-w-0 items-center justify-between gap-2">
				{children}
			</div>
		</div>
	);
}

function GmSelectField({
	label,
	value,
	onValueChange,
	children,
	className,
	placeholder,
	disabled,
}: {
	label: string;
	value: string;
	onValueChange: (value: string) => void;
	children: ReactNode;
	className?: string;
	placeholder?: string;
	disabled?: boolean;
}) {
	return (
		<Select value={value} onValueChange={onValueChange} disabled={disabled}>
			<SelectTrigger
				aria-label={label}
				className={cn(
					"group bg-md-surface-container-high border-field-border text-md-on-surface focus-visible:border-field-border-focus focus-visible:ring-focus-ring/35 flex h-auto w-full min-w-0 flex-col items-start justify-center gap-0.5 rounded-lg border px-3 py-2 text-left inset-shadow-2xs inset-shadow-field-highlight transition-[background-color,border-color,box-shadow] duration-200 ease-standard-fast-effects hover:border-field-border-hover focus-visible:ring-4 data-[state=open]:border-field-border-focus data-[state=open]:ring-4 data-[state=open]:ring-focus-ring/35 2xl:px-3.5 2xl:py-2.5 [&>svg]:hidden",
					className,
				)}
			>
				<span className="text-md-on-surface-variant text-label-small">
					{label}
				</span>
				<span className="text-md-on-surface flex w-full min-w-0 items-center justify-between gap-2 text-label-large">
					<SelectValue placeholder={placeholder} className="truncate" />
					<ChevronDown className="text-md-on-surface-variant size-4 shrink-0" />
				</span>
			</SelectTrigger>
			<SelectContent
				position="popper"
				align="start"
				sideOffset={6}
				className="bg-md-surface-container-highest border-md-outline-variant/60 min-w-[var(--radix-select-trigger-width)] w-[var(--radix-select-trigger-width)] border"
			>
				{children}
			</SelectContent>
		</Select>
	);
}

function GmValueField({
	label,
	value,
	onClick,
	disabled,
	actionLabel,
	className,
}: {
	label: string;
	value: string;
	onClick?: () => void;
	disabled?: boolean;
	actionLabel?: string;
	className?: string;
}) {
	return (
		<button
			type="button"
			disabled={disabled}
			aria-label={actionLabel ?? label}
			onClick={onClick}
			className={cn(
				"bg-md-surface-container-high border-field-border flex min-w-0 flex-1 flex-col gap-0.5 rounded-lg border px-3 py-2 text-left inset-shadow-2xs inset-shadow-field-highlight outline-none transition-[background-color,border-color,box-shadow] duration-200 ease-standard-fast-effects hover:border-field-border-hover focus-visible:border-field-border-focus focus-visible:ring-4 focus-visible:ring-focus-ring/35 disabled:pointer-events-none disabled:opacity-60 2xl:px-3.5 2xl:py-2.5",
				className,
			)}
		>
			<span className="text-md-on-surface-variant text-label-small">
				{label}
			</span>
			<span className="text-md-on-surface flex w-full min-w-0 items-center justify-between gap-2 text-label-large">
				<span className="truncate">{value}</span>
				{onClick ? (
					<span className="bg-md-surface-container-highest grid size-6 shrink-0 place-items-center rounded-full">
						<Pencil className="text-md-tertiary size-3.5" />
					</span>
				) : null}
			</span>
		</button>
	);
}

function GmSelectItem({
	value,
	children,
}: {
	value: string;
	children: ReactNode;
}) {
	return <SelectItem value={value}>{children}</SelectItem>;
}

const gmWidePanelClass =
	"w-[min(880px,calc(100vw-24px))] max-h-[calc(100dvh-132px)] lg:max-h-[var(--gm-dock-panel-max-h,calc(100dvh-176px))] xl:max-h-[var(--gm-dock-panel-max-h,calc(100dvh-112px))]";

export {
	GmField,
	GmPanelShell,
	GmSelectField,
	GmSelectItem,
	GmValueField,
	gmWidePanelClass,
};
