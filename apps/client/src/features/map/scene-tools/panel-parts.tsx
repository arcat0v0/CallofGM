import { ChevronLeft, X } from "lucide-react";
import type * as React from "react";
import { createContext, type ReactNode, useContext } from "react";
import { IconButton } from "@/components/ui/icon-button";
import { Label } from "@/components/ui/label";
import { PopoverContent } from "@/components/ui/popover";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";

export interface PanelNavigation {
	label: string;
	onBack: () => void;
}

const PanelNavigationContext = createContext<PanelNavigation | null>(null);

export function PanelNavigationProvider({
	value,
	children,
}: {
	value: PanelNavigation | null;
	children: ReactNode;
}) {
	return (
		<PanelNavigationContext.Provider value={value}>
			{children}
		</PanelNavigationContext.Provider>
	);
}

/**
 * 场景工具选项面板的外壳：玻璃面板。它不负责定位——由工具栏的面板宿主
 * （`MapToolbar`）摆在竖条旁边或底部抽屉上方，宽度占满宿主给的空间。
 * 标题行的返回按钮来自宿主工具栏的导航上下文；传 `onClose` 时另带关闭按钮。
 */
export function PanelShell({
	title,
	label,
	actions,
	onClose,
	closeLabel,
	footer,
	className,
	children,
}: {
	title: string;
	label: string;
	actions?: ReactNode;
	onClose?: () => void;
	closeLabel?: string;
	footer?: ReactNode;
	className?: string;
	children: ReactNode;
}) {
	const navigation = useContext(PanelNavigationContext);
	return (
		<section
			role="group"
			aria-label={label}
			data-slot="scene-tool-panel"
			className={cn(
				"stage-glass shadow-overlay text-md-on-surface pointer-events-auto flex max-h-full min-h-0 w-full flex-col gap-3 overflow-clip rounded-xl p-3",
				className,
			)}
		>
			<div className="flex min-h-0 flex-1 flex-col gap-[inherit] overflow-y-auto overscroll-contain">
				<header className="flex items-center gap-2">
					<h2 className="min-w-0 flex-1 truncate text-title-small-emph">
						{title}
					</h2>
					{actions}
					{navigation ? (
						<IconButton
							size="xs"
							variant="text"
							aria-label={navigation.label}
							title={navigation.label}
							onClick={navigation.onBack}
						>
							<ChevronLeft />
						</IconButton>
					) : null}
					{onClose ? (
						<IconButton
							size="xs"
							variant="text"
							aria-label={closeLabel ?? t("map.tools.closePanel")}
							title={closeLabel ?? t("map.tools.closePanel")}
							onClick={onClose}
						>
							<X />
						</IconButton>
					) : null}
				</header>
				{children}
				{footer}
			</div>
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
				size="sm"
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
	onValueCommit,
}: {
	label: string;
	value: number;
	min: number;
	max: number;
	step: number;
	format?: (value: number) => string;
	disabled?: boolean;
	onValueChange: (value: number) => void;
	/** 松手时触发（拖动过程中不触发）；改动代价高的设置（如整份场景配置）用它提交 */
	onValueCommit?: (value: number) => void;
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
				onValueCommit={
					onValueCommit
						? ([next]) => {
								if (next !== undefined) {
									onValueCommit(next);
								}
							}
						: undefined
				}
			/>
		</div>
	);
}

/** 面板里的一行按钮（等宽排列，窄屏自动换行） */
export function ButtonRow({ children }: { children: ReactNode }) {
	return <div className="flex flex-wrap items-center gap-1.5">{children}</div>;
}
