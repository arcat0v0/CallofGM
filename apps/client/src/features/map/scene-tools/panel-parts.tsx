import { ChevronDown, ChevronUp } from "lucide-react";
import type * as React from "react";
import { type ReactNode, useState } from "react";
import { IconButton } from "@/components/ui/icon-button";
import { Label } from "@/components/ui/label";
import { PopoverContent } from "@/components/ui/popover";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";

/** 场景工具选项面板的外壳：玻璃面板，在底部居中的场景工具条上方（手机占满宽度） */
export function PanelShell({
	title,
	label,
	actions,
	className,
	children,
}: {
	title: string;
	label: string;
	actions?: ReactNode;
	className?: string;
	children: ReactNode;
}) {
	// 窄屏的地图区域很小：面板可以收起，只留标题行，把地图让出来
	const [collapsed, setCollapsed] = useState(false);
	return (
		<section
			role="group"
			aria-label={label}
			data-slot="scene-tool-panel"
			className={cn(
				"stage-glass shadow-overlay text-md-on-surface pointer-events-auto absolute z-10 flex flex-col gap-3 overflow-y-auto overscroll-contain rounded-xl p-3",
				"bottom-[8.5rem] left-1/2 max-h-[calc(100%-11rem)] w-[min(20rem,calc(100%-1.5rem))] -translate-x-1/2",
				className,
			)}
		>
			<header className="flex items-center gap-2">
				<h2 className="min-w-0 flex-1 truncate text-title-small-emph">{title}</h2>
				{actions}
				<IconButton
					size="xs"
					variant="text"
					aria-label={collapsed ? t("map.tools.expand") : t("map.tools.collapse")}
					aria-expanded={!collapsed}
					onClick={() => setCollapsed((current) => !current)}
				>
					{collapsed ? <ChevronUp /> : <ChevronDown />}
				</IconButton>
			</header>
			{collapsed ? null : children}
		</section>
	);
}

/**
 * 面板里的 popover：它挂在 body 上，跳出了地图的深色孤岛，所以自己带上 `data-scheme-island`，
 * 与所在的深色面板保持同一套颜色。
 */
export function IslandPopoverContent({
	...props
}: React.ComponentProps<typeof PopoverContent>) {
	return <PopoverContent data-scheme-island="dark" {...props} />;
}

export function ToggleRow({
	label,
	description,
	checked,
	disabled,
	onCheckedChange,
}: {
	label: string;
	description?: string;
	checked: boolean;
	disabled?: boolean;
	onCheckedChange: (checked: boolean) => void;
}) {
	return (
		<div className="flex items-center justify-between gap-3">
			<div className="flex min-w-0 flex-col">
				<span className="text-label-large">{label}</span>
				{description ? (
					<span className="text-md-on-surface-variant text-label-small">
						{description}
					</span>
				) : null}
			</div>
			<Switch
				aria-label={label}
				checked={checked}
				disabled={disabled}
				onCheckedChange={(next) => onCheckedChange(Boolean(next))}
			/>
		</div>
	);
}

export function SliderRow({
	label,
	value,
	min,
	max,
	step,
	format,
	disabled,
	onValueChange,
}: {
	label: string;
	value: number;
	min: number;
	max: number;
	step: number;
	format?: (value: number) => string;
	disabled?: boolean;
	onValueChange: (value: number) => void;
}) {
	return (
		<div className="flex flex-col gap-1.5">
			<div className="flex items-center justify-between gap-2">
				<Label className="text-label-medium text-md-on-surface-variant">{label}</Label>
				<span className="text-label-medium tabular-nums">
					{format ? format(value) : value}
				</span>
			</div>
			<Slider
				size="sm"
				aria-label={label}
				min={min}
				max={max}
				step={step}
				value={[value]}
				disabled={disabled}
				onValueChange={([next]) => {
					if (next !== undefined) {
						onValueChange(next);
					}
				}}
			/>
		</div>
	);
}

/** 面板里的一行按钮（等宽排列，窄屏自动换行） */
export function ButtonRow({ children }: { children: ReactNode }) {
	return <div className="flex flex-wrap items-center gap-1.5">{children}</div>;
}
