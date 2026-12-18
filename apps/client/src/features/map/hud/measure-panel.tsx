import type { ReactNode } from "react";
import { t } from "@/i18n";
import { PanelShell } from "../scene-tools/panel-parts";

/**
 * 测量面板的共同外壳：标尺 / 模板共用，复用场景工具面板的标题栏与返回 / 关闭操作。
 * `footer` 固定在内容末尾（如触屏上待确认的「放置 / 取消」）。
 */
export function MeasurePanel({
	title,
	onClose,
	headerExtra,
	footer,
	className,
	children,
}: {
	title: string;
	onClose: () => void;
	headerExtra?: ReactNode;
	footer?: ReactNode;
	className?: string;
	children: ReactNode;
}) {
	return (
		<PanelShell
			title={title}
			label={title}
			actions={headerExtra}
			onClose={onClose}
			closeLabel={t("map.measure.exit")}
			footer={footer}
			className={className}
		>
			{children}
		</PanelShell>
	);
}
