import { ChevronDown, ChevronUp, X } from "lucide-react";
import { type ReactNode, useState } from "react";
import { IconButton } from "@/components/ui/icon-button";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";

/**
 * 测量面板的共同外壳：贴在工具条上方的浮动面板（标尺 / 模板共用），标题 + 折叠 + 关闭 + 内容。
 * 关闭回到选择模式。窄屏（手机上地图区域只有屏幕上半部分）可折叠成一行，免得面板盖住整张地图；
 * `footer` 不随折叠隐藏（如触屏上待确认的「放置 / 取消」）。
 */
export function MeasurePanel({
	title,
	onClose,
	headerExtra,
	collapsible = false,
	defaultCollapsed = false,
	footer,
	className,
	children,
}: {
	title: string;
	onClose: () => void;
	headerExtra?: ReactNode;
	collapsible?: boolean;
	defaultCollapsed?: boolean;
	footer?: ReactNode;
	className?: string;
	children: ReactNode;
}) {
	const [collapsed, setCollapsed] = useState(defaultCollapsed);
	const folded = collapsible && collapsed;
	const toggleLabel = folded ? t("map.measure.expand") : t("map.measure.collapse");
	return (
		<div
			role="group"
			aria-label={title}
			data-slot="measure-panel"
			className={cn(
				"stage-glass shadow-overlay text-md-on-surface pointer-events-auto absolute bottom-20 left-1/2 z-10 flex max-h-[calc(100%-6rem)] w-[min(22rem,calc(100%-16px))] -translate-x-1/2 flex-col gap-3 overflow-y-auto overscroll-contain rounded-xl p-3",
				className,
			)}
		>
			<header className="flex items-center gap-2">
				<h2 className="min-w-0 flex-1 truncate text-title-small-emph">{title}</h2>
				{headerExtra}
				{collapsible ? (
					<IconButton
						size="xs"
						variant="text"
						aria-label={toggleLabel}
						title={toggleLabel}
						aria-expanded={!folded}
						onClick={() => setCollapsed(!collapsed)}
					>
						{folded ? <ChevronUp /> : <ChevronDown />}
					</IconButton>
				) : null}
				<IconButton
					size="xs"
					variant="text"
					aria-label={t("map.measure.exit")}
					title={t("map.measure.exit")}
					onClick={onClose}
				>
					<X />
				</IconButton>
			</header>
			{folded ? null : children}
			{footer}
		</div>
	);
}
