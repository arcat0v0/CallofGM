import { X } from "lucide-react";
import { Fragment, type ReactNode, useEffect, useRef, useState } from "react";
import { IconButton } from "@/components/ui/icon-button";
import type { ChatMessage } from "@/features/chat/types";
import { latestStageDialogue } from "@/features/session-stage/stage-dialogue";
import { t, useI18nVersion } from "@/i18n";
import { cn } from "@/lib/utils";
import { usePlayStore } from "@/stores/play-store";
import { dialogueDisplayMs } from "./map-dialogue";

/**
 * 地图模式下的浮动对话框：演绎发言（舞台对话队列的最新一句）浮在地图底部，沿用舞台的对话框组件
 * （由调用方通过 `render` 决定用主题插槽还是默认组件）。
 *
 * 新的一句话到来时出现，按字数显示一段时间后自动收起，点它或右上角的按钮可立即收起，
 * 以免长期挡住地图；进入地图时已有的旧句子不会弹出来。
 */
export function MapFloatingDialogue({
	render,
	compact = false,
	className,
}: {
	render: (message: ChatMessage) => ReactNode;
	compact?: boolean;
	className?: string;
}) {
	useI18nVersion();
	const latest = usePlayStore((state) => latestStageDialogue(state.messages));
	const initialId = useRef(latest?.id ?? null);
	const [shownId, setShownId] = useState<string | null>(null);
	const latestId = latest?.id ?? null;
	const latestBody = latest?.body ?? "";

	useEffect(() => {
		if (latestId === null || latestId === initialId.current) {
			return;
		}
		setShownId(latestId);
		const timer = setTimeout(
			() => setShownId((current) => (current === latestId ? null : current)),
			dialogueDisplayMs(latestBody),
		);
		return () => clearTimeout(timer);
	}, [latestId, latestBody]);

	if (!latest || shownId !== latest.id) {
		return null;
	}
	return (
		<div
			data-slot="map-floating-dialogue"
			className={cn(
				"pointer-events-auto relative w-full max-w-[min(46rem,100%)] pt-4",
				compact ? "[--stage-dialogue-lines:3]" : "[--stage-dialogue-lines:5]",
				className,
			)}
		>
			<Fragment key={latest.id}>{render(latest)}</Fragment>
			<div className="absolute top-6 right-2">
				<IconButton
					size="xs"
					variant="text"
					aria-label={t("map.dialogue.dismiss")}
					title={t("map.dialogue.dismiss")}
					onClick={() => setShownId(null)}
				>
					<X />
				</IconButton>
			</div>
		</div>
	);
}
