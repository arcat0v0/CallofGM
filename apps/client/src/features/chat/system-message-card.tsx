import { AUTOMATION_RESPONSE_ACTION, AutomationWindowPrompt } from "@cogm/shared";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { sendSessionCommand } from "@/lib/session-socket";
import type { SnapshotCharacter } from "@cogm/shared";
import type {
	ChatCheckView,
	ChatMessage,
	ChatRollView,
} from "@/features/chat/types";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { getRuleComponent } from "@/rules/registry";
import { usePlayStore } from "@/stores/play-store";
import { PaperSheet as Sheet } from "./paper-sheet";

type SystemMessageView = Omit<ChatMessage, "sortKey"> & {
	sortKey?: number;
};

function ornamentMask(src: string): React.CSSProperties {
	const maskImage = `url("${src}")`;
	return {
		maskImage,
		WebkitMaskImage: maskImage,
		maskRepeat: "no-repeat",
		WebkitMaskRepeat: "no-repeat",
		maskPosition: "center",
		WebkitMaskPosition: "center",
		maskSize: "100% 100%",
		WebkitMaskSize: "100% 100%",
	};
}

function PhaseDivider({
	message,
	compact,
	className,
}: {
	message: SystemMessageView;
	compact: boolean;
	className?: string;
}) {
	if (compact) {
		return (
			<div
				className={cn(
					"bg-md-surface-container/75 border-md-outline-variant/45 w-full rounded-md border px-3 py-2",
					className,
				)}
			>
				<div className="text-md-on-surface-variant flex items-center justify-between gap-2 text-label-small">
					<span>{t("chat.phaseRecordShort")}</span>
					<span className="shrink-0 font-mono">{message.time}</span>
				</div>
				<div className="flex items-center gap-1.5">
					<span
						aria-hidden="true"
						data-phase-ornament="sigil"
						className="bg-md-on-surface-variant size-4 shrink-0"
						style={ornamentMask("/cthulhu/sigil.svg")}
					/>
					<h2 className="text-md-on-surface text-title-small-emph">
						{message.phase?.label ?? message.body}
					</h2>
				</div>
			</div>
		);
	}

	return (
		<div
			className={cn(
				"flex w-full flex-col items-center gap-2 rounded-xl border border-paper-edge/35 bg-phase-card/78 px-3 py-4 text-phase-olive shadow-phase-card backdrop-blur-sm",
				className,
			)}
			data-scheme-island="dark"
		>
			<span
				aria-hidden="true"
				data-phase-ornament="sigil"
				className="block size-11 bg-phase-olive opacity-90"
				style={ornamentMask("/cthulhu/sigil.svg")}
			/>
			<div className="flex w-full items-center gap-2 text-phase-ink-2">
				<span
					aria-hidden="true"
					data-phase-ornament="divider"
					className="block h-3 min-w-0 flex-1 bg-phase-ink-2 opacity-90"
					style={ornamentMask("/cthulhu/divider-ornament.svg")}
				/>
				<span className="shrink-0 rounded-full border border-paper-edge/45 bg-phase-chip/90 px-2.5 py-1 font-mono text-label-small font-semibold tracking-[0.14em] text-phase-ink shadow-phase-chip">
					{t("chat.phaseRecord")}
				</span>
				<span
					aria-hidden="true"
					data-phase-ornament="divider"
					className="block h-3 min-w-0 flex-1 bg-phase-ink-2 opacity-90"
					style={ornamentMask("/cthulhu/divider-ornament.svg")}
				/>
			</div>
			<h2 className="text-center font-serif text-headline-small-emph tracking-[0.22em] text-phase-olive drop-shadow-phase-title">
				{message.phase?.label ?? message.body}
			</h2>
			<p className="font-mono text-label-small text-phase-ink-2">
				{message.time}
			</p>
		</div>
	);
}

function DiceTicket({
	message,
	roll,
	className,
}: {
	message: SystemMessageView;
	roll: ChatRollView;
	className?: string;
}) {
	const diceFaces = /^(\d+)d(\d+)/i.exec(roll.expression);
	const dieLabel = diceFaces
		? `d${diceFaces[2] ?? ""}`
		: t("message.diceFallback");
	const chips =
		roll.dice.length > 0 || roll.modifier !== undefined
			? [
					...roll.dice.map((value, index) => ({
						key: `die-${index}`,
						label: String(value),
					})),
					...(roll.modifier !== undefined
						? [
								{
									key: "modifier",
									label:
										roll.modifier >= 0
											? `+${roll.modifier}`
											: String(roll.modifier),
								},
							]
						: []),
				]
			: [{ key: "single", label: t("chat.singleNoModifier") }];
	return (
		<Sheet>
			<div className={cn("relative z-1 flex flex-col gap-2", className)}>
				<div className="flex items-center gap-2 border-b border-paper-line pb-2">
					<span className="truncate font-mono text-label-large-emph">
						{message.speakerName}
					</span>
					<span className="font-mono text-label-small text-paper-ink-2">
						{message.hidden ? t("chat.rollPrivate") : t("chat.rollPublic")}
					</span>
					<span className="ml-auto shrink-0 font-mono text-label-small text-paper-ink-2">
						{message.time}
					</span>
				</div>
				<div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
					<span className="whitespace-pre-wrap break-all font-mono text-body-medium">
						{roll.expression}
					</span>
					<span
						className={cn(
							"break-all leading-none tabular-nums",
							roll.total === null
								? "font-mono text-body-medium"
								: "font-serif text-ticket-total",
						)}
					>
						{roll.resultText ?? roll.total}
					</span>
					{roll.resultText === undefined && !roll.detail ? (
						<span className="-rotate-3 border border-paper-line px-1.5 py-0.5 font-serif text-body-medium text-paper-ink-2">
							{dieLabel}
						</span>
					) : null}
				</div>
				{roll.detail ? (
					<p className="break-all font-mono text-label-small text-paper-ink-2">
						{roll.detail}
					</p>
				) : roll.resultText === undefined ? (
					<div className="flex flex-wrap items-center gap-1.5">
						{chips.map((chip) => (
							<span
								key={chip.key}
								className="border border-paper-line bg-paper-sheen/32 px-2 py-0.5 font-mono text-label-small text-paper-ink-2"
							>
								{chip.label}
							</span>
						))}
					</div>
				) : null}
				{roll.comment ? (
					<p className="break-words font-mono text-label-small text-paper-ink-2">
						{roll.comment}
					</p>
				) : null}
				<span className="-rotate-3 self-end border border-ink-olive px-2 py-0.5 font-mono text-label-small text-ink-olive opacity-80">
					{message.hidden ? t("chat.private") : t("chat.public")}
				</span>
			</div>
		</Sheet>
	);
}

function CheckVerdict({
	message,
	check,
	allowLuckSpend,
	className,
}: {
	message: SystemMessageView;
	check: ChatCheckView;
	allowLuckSpend: boolean;
	className?: string;
}) {
	const characters = usePlayStore((state) => state.characters);
	const viewer = usePlayStore((state) => state.viewer);
	const messages = usePlayStore((state) => state.messages);
	const sessionRuleId = usePlayStore((state) => state.ruleId);
	const target = characters.find(
		(character) =>
			character.characterId === (check.characterId ?? message.characterId),
	);
	const rule = getRuleComponent(
		message.ruleId ?? target?.ruleId ?? sessionRuleId,
	);
	const CheckCard = rule?.renderCheckCardExtra;
	let luckCharacter: SnapshotCharacter | undefined;
	if (
		allowLuckSpend &&
		rule?.capabilities?.luck &&
		check.characterId &&
		target?.claim?.role === "pc" &&
		target.claim.holderKind === viewer.holderKind &&
		target.claim.holderId === viewer.holderId &&
		message.sortKey !== undefined
	) {
		let latest = -Infinity;
		for (const item of messages)
			if (item.check?.characterId === check.characterId)
				latest = Math.max(latest, item.sortKey);
		if (latest === message.sortKey) luckCharacter = target;
	}
	return CheckCard ? (
		<Sheet>
			<CheckCard
				check={check}
				speakerName={message.speakerName}
				time={message.time}
				eventId={message.eventId}
				className={className}
				luckCharacter={luckCharacter}
			/>
		</Sheet>
	) : (
		<LegacySystemMessage message={message} className={className} />
	);
}

function Sealed({
	message,
	className,
}: {
	message: SystemMessageView;
	className?: string;
}) {
	return (
		<div
			className={cn(
				"flex w-full min-w-0 items-center gap-3 rounded-md border-[1.5px] border-dashed border-sealed-line bg-sealed-fill px-3 py-2.5 text-ink-red",
				className,
			)}
		>
			<img
				src="/cthulhu/wax-seal.svg"
				alt=""
				aria-hidden="true"
				className="size-8 shrink-0"
			/>
			<div className="flex min-w-0 flex-col">
				<span className="truncate text-body-medium text-md-on-surface">
					<b>{message.speakerName}</b> {t("chat.sealedRoll")}
				</span>
				<span className="font-mono text-label-small text-md-on-surface-variant">
					SEALED · {t("chat.sealedOnlyGM")}
				</span>
			</div>
			<span className="ml-auto shrink-0 font-mono text-label-small text-md-on-surface-variant">
				{message.time}
			</span>
		</div>
	);
}

function LegacySystemMessage({
	message,
	className,
}: {
	message: SystemMessageView;
	className?: string;
}) {
	const accent =
		message.outcome === "failure"
			? "text-danger border-l-danger"
			: message.outcome === "success"
				? "text-md-primary border-l-md-primary"
				: "text-md-on-surface-variant border-l-md-outline";
	return (
		<div
			className={cn(
				"bg-md-surface-container-high border border-md-outline-variant/40 flex w-full flex-col gap-2 rounded-lg border-l-2 p-3.5",
				accent,
				className,
			)}
		>
			<div className="flex items-center gap-2">
				<span className="min-w-0 flex-1 truncate text-label-medium">
					{message.speakerName} · {message.speakerRoleLabel}
				</span>
				<span className="text-md-outline shrink-0 font-mono text-label-small">
					{message.time}
				</span>
			</div>
			<p className="text-md-on-surface text-body-medium font-semibold whitespace-pre-wrap text-pretty break-words select-text">
				{message.body}
			</p>
		</div>
	);
}

function AutomationPromptCard({ prompt }: { prompt: AutomationWindowPrompt }) {
	const [remaining, setRemaining] = useState(() => prompt.expiresAt - Date.now());
	const [sent, setSent] = useState(false);
	const closed = usePlayStore((state) => state.messages.some(({ ruleEvent }) =>
		ruleEvent?.kind === "automation-window-closed" &&
		(ruleEvent.payload as { id?: string } | null)?.id === prompt.id));
	useEffect(() => {
		if (closed || sent) return;
		const refresh = () => setRemaining(prompt.expiresAt - Date.now());
		refresh();
		const timer = setInterval(refresh, 250);
		const timeout = setTimeout(() => clearInterval(timer), Math.max(0, prompt.expiresAt - Date.now()) + 300);
		return () => { clearInterval(timer); clearTimeout(timeout); };
	}, [prompt.expiresAt, closed, sent]);
	function respond(accept: boolean) {
		if (sendSessionCommand("rule:action", {
			action: AUTOMATION_RESPONSE_ACTION, characterId: prompt.characterId, input: { id: prompt.id, accept },
		})) setSent(true);
	}
	return <article className="flex flex-wrap items-center gap-2 rounded-xl bg-md-surface-container p-3 text-body-medium">
		<strong>{prompt.label}</strong>
		{remaining > 0 && !closed && !sent ? <>
			<span>{Math.ceil(remaining / 1000)} s</span>
			<Button type="button" size="sm" onClick={() => respond(true)}>{t("automation.accept")}</Button>
			<Button type="button" size="sm" variant="outline" onClick={() => respond(false)}>{t("automation.skip")}</Button>
		</> : <span>{t("automation.closed")}</span>}
	</article>;
}

function RuleCardMessage({ event }: { event: NonNullable<ChatMessage["ruleEvent"]> }) {
	const isGm = usePlayStore((state) => state.viewer.isGm);
	const messages = usePlayStore((state) => state.messages);
	const pending = usePlayStore((state) => state.pendingChecks);
	if (event.kind === "automation-window-closed") return null;
	if (event.kind === "automation-window") {
		const prompt = AutomationWindowPrompt.safeParse(event.payload);
		return prompt.success ? <AutomationPromptCard prompt={prompt.data} /> : null;
	}
	const Card = getRuleComponent(event.ruleId)?.ruleEventCard;
	if (!Card) return null;
	const results = new Map(messages.flatMap((message) => message.requestId
		? [[message.requestId, message.body] as const] : []));
	return <Card event={event} isGm={isGm} results={results} pendingIds={new Set(pending.map(({ id }) => id))}
		respond={(requestId) => { sendSessionCommand("check:respond", { requestId }); }} />;
}

function SystemMessageCard({
	message,
	compact = false,
	allowLuckSpend = false,
	className,
}: {
	message: SystemMessageView;
	compact?: boolean;
	allowLuckSpend?: boolean;
	className?: string;
}) {
	const ruleEvent = usePlayStore((state) =>
		message.ruleEvent ?? (message.eventId === undefined ? undefined
			: state.messages.find(({ eventId }) => eventId === message.eventId)?.ruleEvent),
	);
	if (message.hidden && !message.gmVisible)
		return <Sealed message={message} className={className} />;
	if (ruleEvent) return <RuleCardMessage event={ruleEvent} />;
	if (message.phase)
		return (
			<PhaseDivider message={message} compact={compact} className={className} />
		);
	if (message.roll)
		return (
			<DiceTicket message={message} roll={message.roll} className={className} />
		);
	if (message.check)
		return (
			<CheckVerdict
				message={message}
				check={message.check}
				allowLuckSpend={allowLuckSpend}
				className={className}
			/>
		);
	return <LegacySystemMessage message={message} className={className} />;
}

export type { SystemMessageView };
export { SystemMessageCard };
