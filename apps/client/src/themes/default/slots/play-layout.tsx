import type { PlayLayoutCtx } from "@cogm/theme-sdk";
import { ChevronDown, ChevronUp, MessagesSquare } from "lucide-react";
import { type CSSProperties, useState } from "react";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";

function ExpandChatButton({
	onExpand,
	compact = false,
	className,
}: {
	onExpand: () => void;
	compact?: boolean;
	className?: string;
}) {
	return (
		<div className={cn("absolute z-20", className)}>
			<Button
				type="button"
				variant="tertiary"
				size={compact ? "icon-sm" : "sm"}
				onClick={onExpand}
				aria-label={t("play.expandChat")}
				title={t("play.expandChat")}
				className={cn(
					"stage-glass text-md-on-surface-variant shadow-overlay animate-in fade-in rounded-full duration-350",
					compact ? "size-11 px-0" : "h-11 gap-2 px-4 text-label-large",
				)}
			>
				<MessagesSquare className={compact ? "size-5" : "size-4"} />
				{compact ? null : <span>{t("play.expandChat")}</span>}
			</Button>
		</div>
	);
}

export function PlayLayout({ viewport, nodes, view, actions }: PlayLayoutCtx) {
	const chatOpen = view.chatOpen ?? view.landscapeChatOpen;
	const setChatOpen = actions.setChatOpen ?? actions.setLandscapeChatOpen;
	const mapMode = view.mapMode === true;
	// 手机竖屏的地图模式：聊天记录收进底部面板，默认收起，把屏幕留给地图
	const [sheetOpen, setSheetOpen] = useState(false);

	if (viewport === "portrait" && mapMode) {
		return (
			<div className="bg-md-surface-container-lowest relative flex h-full w-full flex-col gap-2 overflow-hidden p-2">
				{nodes.connection}
				<div className="relative min-h-0 flex-1 overflow-hidden rounded-xl">
					{nodes.stage}
				</div>
				<div className="stage-glass shadow-overlay relative flex shrink-0 flex-col overflow-hidden rounded-xl">
					<button
						type="button"
						aria-expanded={sheetOpen}
						aria-label={sheetOpen ? t("play.mapSheet.collapse") : t("play.mapSheet.expand")}
						title={sheetOpen ? t("play.mapSheet.collapse") : t("play.mapSheet.expand")}
						className="text-md-on-surface-variant hover:bg-md-on-surface/8 flex h-6 w-full items-center justify-center outline-none transition-colors focus-visible:ring-4 focus-visible:ring-focus-ring/50"
						onClick={() => setSheetOpen((open) => !open)}
					>
						{sheetOpen ? (
							<ChevronDown className="size-4" />
						) : (
							<ChevronUp className="size-4" />
						)}
					</button>
					<div
						className={cn(
							"min-h-0 flex-col",
							sheetOpen ? "flex h-[min(42dvh,360px)]" : "hidden",
						)}
					>
						{nodes.chat}
					</div>
					<div className="flex shrink-0 justify-center px-2.5 pb-1">
						{nodes.dock}
					</div>
					{nodes.composer}
				</div>
				{nodes.overlays}
			</div>
		);
	}

	if (viewport === "portrait") {
		return (
			<div className="bg-md-surface-container-lowest relative flex h-full w-full flex-col gap-2 overflow-hidden p-2">
				{nodes.connection}
				<div className="relative h-[clamp(160px,40dvh,410px)] w-full shrink-0 overflow-hidden rounded-xl">
					{nodes.stage}
				</div>
				<div className="stage-glass shadow-overlay relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl">
					{nodes.chat}
					<div className="flex shrink-0 justify-center px-2.5 pb-1">
						{nodes.dock}
					</div>
					{nodes.composer}
				</div>
				{nodes.overlays}
			</div>
		);
	}

	if (viewport === "landscape") {
		const chatInset = chatOpen
			? "calc(clamp(256px, 38vw, 320px) + 1rem)"
			: "0px";
		// 地图模式：地图是嵌在主区域里的卡片，避开右侧聊天栏（变量缺省为 0，地图铺满）
		const mapInset = chatOpen
			? "0.5rem calc(clamp(256px, 38vw, 320px) + 1rem) 0.5rem 0.5rem"
			: "0.5rem";
		return (
			<div
				className="bg-background relative h-full w-full overflow-hidden"
				style={
					{
						"--play-chat-inset": chatInset,
						...(mapMode ? { "--map-stage-inset": mapInset } : {}),
					} as CSSProperties
				}
			>
				{nodes.connection}
				<div className="absolute inset-0">{nodes.stage}</div>
				{chatOpen ? (
					<div className="stage-glass shadow-overlay animate-in fade-in absolute top-2 right-2 bottom-2 z-20 flex w-[clamp(256px,38vw,320px)] flex-col duration-350 ease-expressive-fast-effects overflow-hidden rounded-xl">
						{nodes.chat}
						<div className="flex shrink-0 justify-center px-2.5 pb-1 [@media(max-height:430px)]:pb-0.5">
							{nodes.dock}
						</div>
						{nodes.composer}
					</div>
				) : (
					<>
						{/* 地图模式下左侧是工具栏竖条，工具栏 dock 挪到右下角避开它 */}
						<div
							className={cn(
								"absolute bottom-3 z-30",
								mapMode ? "right-3" : "left-3",
							)}
						>
							{nodes.dock}
						</div>
						<ExpandChatButton
							compact
							className="top-14 right-2"
							onExpand={() => setChatOpen(true)}
						/>
					</>
				)}
				{nodes.overlays}
			</div>
		);
	}

	const chatInset = chatOpen ? "calc(clamp(344px, 26vw, 400px) + 2rem)" : "0px";
	// 地图模式：地图是嵌在主区域里的卡片，避开右侧聊天栏；骰子 / 回合追踪的 dock 一并收进侧栏
	const mapInset = `1rem ${chatOpen ? "calc(clamp(344px, 26vw, 400px) + 2rem)" : "1rem"} 1rem 1rem`;
	return (
		<div
			className="bg-background relative h-full w-full overflow-hidden"
			style={
				{
					"--play-chat-inset": chatInset,
					...(mapMode ? { "--map-stage-inset": mapInset } : {}),
				} as CSSProperties
			}
		>
			{nodes.connection}
			<div className="absolute inset-0">{nodes.stage}</div>
			{mapMode ? null : (
				<div className="pointer-events-none absolute inset-y-0 left-0 right-[var(--play-chat-inset,0px)] z-30 transition-[right] duration-500 ease-expressive-default-spatial">
					<div className="pointer-events-auto absolute top-4 left-1/2 -translate-x-1/2">
						{nodes.dock}
					</div>
				</div>
			)}
			{chatOpen ? (
				<div className="stage-glass shadow-overlay animate-in fade-in absolute top-4 right-4 bottom-4 z-20 flex w-[clamp(344px,26vw,400px)] flex-col duration-350 ease-expressive-fast-effects overflow-hidden rounded-xl">
					{mapMode ? (
						<div className="flex shrink-0 justify-center px-2 pt-2">
							{nodes.dock}
						</div>
					) : null}
					{nodes.chat}
					{nodes.composer ? (
						<div className="pointer-events-none absolute inset-x-0 bottom-0 z-10">
							{nodes.composer}
						</div>
					) : null}
				</div>
			) : mapMode ? (
				<div className="absolute top-4 right-4 z-30 flex items-center gap-2">
					{nodes.dock}
					<ExpandChatButton
						className="static"
						onExpand={() => setChatOpen(true)}
					/>
				</div>
			) : (
				<ExpandChatButton
					className="top-4 right-4"
					onExpand={() => setChatOpen(true)}
				/>
			)}
			{nodes.overlays}
		</div>
	);
}
