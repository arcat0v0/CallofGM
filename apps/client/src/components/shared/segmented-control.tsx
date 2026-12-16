import type * as React from "react";
import { Button } from "@/components/ui/button";
import { SelectionIndicator } from "@/components/ui/selection-indicator";
import { cn } from "@/lib/utils";

type SegmentedOption<T extends string> = {
	value: T;
	label: React.ReactNode;
	disabled?: boolean;
	ariaDisabled?: boolean;
};

type SegmentedControlProps<T extends string> = Omit<
	React.ComponentProps<"div">,
	"onChange"
> & {
	value: T;
	options: readonly SegmentedOption<T>[];
	onValueChange: (value: T) => void;
	variant?: "default" | "subtle";
	itemClassName?: string;
};

function SegmentedControl<T extends string>({
	value,
	options,
	onValueChange,
	variant = "default",
	className,
	itemClassName,
	...props
}: SegmentedControlProps<T>) {
	const subtle = variant === "subtle";
	return (
		<div
			data-slot="segmented-control"
			data-variant={variant}
			role="radiogroup"
			className={cn(
				"relative isolate flex items-center gap-0.5 rounded-full p-1",
				subtle
					? "bg-md-surface-container-low ring-1 ring-inset ring-md-outline-variant/35 [--selection-indicator-bg:color-mix(in_srgb,var(--color-md-primary)_16%,transparent)] [--selection-indicator-ring:inset_0_0_0_1px_color-mix(in_srgb,var(--color-md-primary)_28%,transparent)]"
					: "bg-surface-tertiary",
				className,
			)}
			{...props}
		>
			<SelectionIndicator
				selector='[role="radio"][aria-checked="true"]'
				axis="horizontal"
			/>
			{options.map((option) => {
				const selected = option.value === value;
				return (
					<Button
						key={option.value}
						type="button"
						role="radio"
						aria-checked={selected}
						aria-disabled={option.ariaDisabled || undefined}
						disabled={option.disabled}
						variant="tertiary"
						size="xs"
						onClick={() => onValueChange(option.value)}
						className={cn(
							"relative z-1 h-8 flex-1 rounded-full bg-transparent px-4 [&_svg]:size-4",
							"disabled:bg-transparent! disabled:opacity-60",
							selected
								? subtle
									? "font-semibold text-md-primary hover:bg-transparent disabled:text-md-primary!"
									: "font-semibold text-segment-foreground hover:bg-transparent disabled:text-segment-foreground!"
								: subtle
									? "font-medium text-md-on-surface-variant hover:bg-md-on-surface/6 hover:text-md-on-surface disabled:text-md-on-surface-variant!"
									: "font-medium text-foreground-secondary hover:bg-surface-hover disabled:text-foreground-secondary!",
							itemClassName,
						)}
					>
						{option.label}
					</Button>
				);
			})}
		</div>
	);
}

export type { SegmentedOption };
export { SegmentedControl };
