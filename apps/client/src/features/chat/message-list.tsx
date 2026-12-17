import { Smile } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DiceAnimationHost } from "@/features/dice-animation/dice-animation-host";
import { useDiceEventStore } from "@/features/dice-animation/dice-event-store";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import type { ChatMessage } from "./types";

type MessageMeta = {
	self: boolean;
	continued: boolean;
	isSystem: boolean;
};

function isSystemMessage(message: ChatMessage): boolean {
	return message.isSystem === true;
}

function MessageList({
	messages,
	className,
	showRoleBadge = true,
	selfName,
	onLoadOlder,
	hasOlderHistory = false,
	loadingOlder = false,
	olderLoads = 0,
	renderMessage,
	stickToBottom = false,
}: {
	messages: ChatMessage[];
	className?: string;
	showRoleBadge?: boolean;
	selfName?: string;
	onLoadOlder?: () => void;
	hasOlderHistory?: boolean;
	loadingOlder?: boolean;
	olderLoads?: number;
	renderMessage?: (message: ChatMessage, meta: MessageMeta) => ReactNode;
	stickToBottom?: boolean;
}) {
	const activeDiceId = useDiceEventStore((state) => state.activeId);
	const animated =
		activeDiceId === null
			? undefined
			: messages.find((message) => message.eventId === activeDiceId);
	const containerRef = useRef<HTMLDivElement | null>(null);
	const contentRef = useRef<HTMLDivElement | null>(null);
	const anchor = useRef<{
		firstId: string | undefined;
		height: number;
		top: number;
	} | null>(null);
	const stick = useRef(stickToBottom);
	const firstIdRef = useRef<string | undefined>(messages[0]?.id);
	const loadingOlderRef = useRef(loadingOlder);
	firstIdRef.current = messages[0]?.id;
	loadingOlderRef.current = loadingOlder;

	const rememberPosition = useCallback(() => {
		const container = containerRef.current;
		if (!container) {
			return;
		}
		anchor.current = {
			firstId: firstIdRef.current,
			height: container.scrollHeight,
			top: container.scrollTop,
		};
		stick.current =
			container.scrollHeight - container.scrollTop - container.clientHeight <
			48;
	}, []);

	const scrollToBottomIfStuck = useCallback(() => {
		const container = containerRef.current;
		if (
			!container ||
			!stickToBottom ||
			!stick.current ||
			loadingOlderRef.current
		) {
			return;
		}
		const maxScrollTop = Math.max(
			0,
			container.scrollHeight - container.clientHeight,
		);
		if (container.scrollTop < maxScrollTop) {
			container.scrollTop = maxScrollTop;
		}
		anchor.current = {
			firstId: firstIdRef.current,
			height: container.scrollHeight,
			top: container.scrollTop,
		};
	}, [stickToBottom]);

	useLayoutEffect(() => {
		const container = containerRef.current;
		if (!container) {
			return;
		}
		const previous = anchor.current;
		const firstId = messages[0]?.id;
		const prepended =
			previous !== null &&
			previous.firstId !== undefined &&
			firstId !== undefined &&
			firstId !== previous.firstId &&
			messages.some((message) => message.id === previous.firstId);
		if (prepended) {
			const grown = container.scrollHeight - previous.height;
			if (grown > 0) {
				container.scrollTop = previous.top + grown;
			}
		} else if (stickToBottom && stick.current) {
			container.scrollTop = Math.max(
				0,
				container.scrollHeight - container.clientHeight,
			);
		}
		rememberPosition();
	}, [messages, stickToBottom, rememberPosition]);

	useEffect(() => {
		if (!stickToBottom || typeof ResizeObserver === "undefined") {
			return;
		}
		const container = containerRef.current;
		const content = contentRef.current;
		if (!container || !content) {
			return;
		}
		const observer = new ResizeObserver(() => {
			scrollToBottomIfStuck();
		});
		observer.observe(content);
		observer.observe(container);
		return () => {
			observer.disconnect();
		};
	}, [stickToBottom, scrollToBottomIfStuck]);

	const grouped = new Set(messages.flatMap((message) => message.groupedRequestIds ?? []));
	const visibleMessages = messages.filter((message) => !message.requestId || !grouped.has(message.requestId));

	const showOlderControl =
		Boolean(onLoadOlder) && (hasOlderHistory || olderLoads > 0);

	return (
		<div
			data-slot="message-list"
			ref={containerRef}
			onScroll={rememberPosition}
			className={cn("flex flex-col", className)}
		>
			<div
				data-slot="message-list-content"
				ref={contentRef}
				className="flex min-w-0 shrink-0 flex-col gap-3"
			>
			{showOlderControl ? (
				<div className="flex shrink-0 justify-center">
					{hasOlderHistory ? (
						<Button
							variant="tonal"
							size="xs"
							className="h-8 px-3.5 text-label-medium"
							disabled={loadingOlder}
							onClick={onLoadOlder}
						>
							{loadingOlder ? t("common.loading") : t("chat.loadMore")}
						</Button>
					) : (
						<span className="text-label-small text-md-outline font-sans">
							{t("chat.historyStart")}
						</span>
					)}
				</div>
			) : null}
			{visibleMessages.map((message, index) => {
				if (animated && message.id === animated.id) return null;
				const system = isSystemMessage(message);
				const self = Boolean(selfName) && message.speakerName === selfName;
				const previous = visibleMessages[index - 1];
				const continued =
					!system &&
					previous !== undefined &&
					!isSystemMessage(previous) &&
					previous.speakerName === message.speakerName;
				const meta: MessageMeta = { self, continued, isSystem: system };

				if (renderMessage) {
					return (
						<div key={message.id} className="w-full shrink-0">
							{renderMessage(message, meta)}
						</div>
					);
				}

				if (system) {
					return (
						<div
							key={message.id}
							className="animate-in fade-in slide-in-from-bottom-2 duration-350 ease-expressive-fast-spatial flex w-full shrink-0 flex-col items-center gap-0.5 text-center"
						>
							<span className="text-label-medium text-md-on-surface-variant font-sans">
								{message.speakerName} · {message.body}
							</span>
							<span className="text-label-small text-md-outline">
								{message.time}
							</span>
						</div>
					);
				}
				return (
					<div
						key={message.id}
						className={cn(
							"animate-in fade-in slide-in-from-bottom-2 duration-350 ease-expressive-fast-spatial flex w-full shrink-0 gap-2.5",
							self && "flex-row-reverse",
							continued && "-mt-2",
						)}
					>
						{self ? null : continued ? (
							<span className="size-8 shrink-0" />
						) : (
							<Avatar size="sm" className={cn("shrink-0", message.avatarBg)}>
								<AvatarFallback
									className={cn(
										"font-sans text-label-medium",
										message.avatarFg,
									)}
								>
									{message.avatarInitials}
								</AvatarFallback>
							</Avatar>
						)}
						<div
							className={cn(
								"flex min-w-0 max-w-[85%] flex-col gap-0.5",
								self ? "items-end" : "items-start",
							)}
						>
							{!continued ? (
								<div
									className={cn(
										"flex items-center gap-1.5",
										self && "flex-row-reverse",
									)}
								>
									<span className="text-md-on-surface font-sans text-label-large">
										{message.speakerName}
									</span>
									{showRoleBadge && message.speakerRoleLabel ? (
										<Badge variant="soft" tone="accent" size="sm">
											{message.speakerRoleLabel}
										</Badge>
									) : null}
									{message.expressionLabel ? (
										<Badge variant="soft" tone="default" size="sm">
											<Smile className="size-3" />
											{message.expressionLabel}
										</Badge>
									) : null}
									<span className="text-label-small text-md-outline">
										{message.time}
									</span>
								</div>
							) : null}
							<p
								className={cn(
									"w-fit rounded-2xl px-3.5 py-2 font-sans text-body-medium select-text",
									self
										? "bg-md-primary-container text-md-on-primary-container"
										: cn(
												"bg-md-surface-container-high",
												message.tone === "ooc"
													? "text-md-on-surface-variant"
													: "text-md-on-surface",
											),
								)}
							>
								{message.body}
							</p>
						</div>
					</div>
				);
			})}
			<DiceAnimationHost
				result={
					animated && renderMessage
						? renderMessage(animated, {
								self: Boolean(selfName) && animated.speakerName === selfName,
								continued: false,
								isSystem: isSystemMessage(animated),
							})
						: undefined
				}
			/>
			</div>
		</div>
	);
}

export type { MessageMeta };
export { isSystemMessage, MessageList };
