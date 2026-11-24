import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/**
 * 深色孤岛：子树内颜色角色回到深色值，不随站点明暗切换（舞台等美术层）。
 * 默认 display: contents，不参与布局，仅承载 data-scheme-island 与继承属性。
 */
function SchemeIsland({ className, ...props }: ComponentProps<"div">) {
	return (
		<div
			data-scheme-island="dark"
			className={cn("contents", className)}
			{...props}
		/>
	);
}

export { SchemeIsland };
