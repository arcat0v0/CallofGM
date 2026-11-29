import type { ReactNode } from "react";
import type { ChatMessage } from "@/features/chat/types";
import { PortraitLayer } from "@/features/session-stage/portrait-layer";
import { cn } from "@/lib/utils";
import { usePlayStore } from "@/stores/play-store";
import { MapCanvas } from "../map-canvas";
import type { MapToolbarCapabilities } from "../toolbar/toolbar-model";
import { MapFloatingDialogue } from "./map-floating-dialogue";
import {
	isFramedMap,
	type MapLayoutMode,
	toolbarVariantFor,
} from "./map-layout";
import { shouldShowMapPortraits } from "./map-dialogue";

/**
 * 团内地图模式的「舞台」：玩家视图与 GM 控制台共用，放进布局的 `stage` 节点即可。
 *
 * - 桌面（`map-sidebar`）：地图是嵌在主区域里的圆角卡片，四周留白由布局经 CSS 变量 `--map-stage-inset`
 *   （padding 简写，如 `1rem 25rem 1rem 1rem`）声明，画布因此避开侧栏；变量缺省为 0，
 *   不认识它的自定义主题布局得到铺满主区域的地图。
 * - 手机竖屏（`map-compact`）：地图铺满布局给的区域，工具栏是底部抽屉。
 * - 演绎发言以浮动对话框显示在地图底部；立绘默认隐藏，团设置 `showMapPortraits` 打开后叠在画布之上。
 */
export function MapStage({
	layout,
	capabilities,
	renderDialogue,
	portraitVariant = "play",
	showNameplate = true,
	className,
}: {
	layout: Exclude<MapLayoutMode, "stage">;
	capabilities?: MapToolbarCapabilities;
	/** 不传则不显示浮动对话框（如玩家在显示设置里关掉了对话框） */
	renderDialogue?: (message: ChatMessage) => ReactNode;
	portraitVariant?: "play" | "gm";
	showNameplate?: boolean;
	className?: string;
}) {
	const showPortraits = usePlayStore((state) =>
		shouldShowMapPortraits(state.settings),
	);
	const framed = isFramedMap(layout);
	const compact = layout === "map-compact";

	return (
		<div
			data-slot="map-stage"
			data-layout={layout}
			className={cn(
				"absolute inset-0",
				framed && "p-[var(--map-stage-inset,0px)]",
				className,
			)}
		>
			<div
				className={cn(
					"relative size-full overflow-hidden",
					framed && "shadow-overlay rounded-xl",
				)}
			>
				<MapCanvas
					variant={toolbarVariantFor(layout)}
					capabilities={capabilities}
					portraits={
						showPortraits ? (
							<PortraitLayer
								compact={compact}
								variant={portraitVariant}
								showNameplate={showNameplate}
								className="top-[10%] bottom-0"
							/>
						) : null
					}
					dialogue={
						renderDialogue ? (
							<MapFloatingDialogue render={renderDialogue} compact={compact} />
						) : null
					}
				/>
			</div>
		</div>
	);
}
