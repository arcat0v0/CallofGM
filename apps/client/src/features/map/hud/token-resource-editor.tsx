import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@/components/ui/popover";
import { t } from "@/i18n";
import { sendSessionCommand } from "@/lib/session-socket";
import { cn } from "@/lib/utils";
import type { RuleTokenBarEdit, RuleTokenBarEditInput } from "@/rules/types";
import { usePlayStore } from "@/stores/play-store";
import type { ResolvedBar } from "../tokens/token-resources";

export function parseResourceEditInput(
	text: string,
): RuleTokenBarEditInput | null {
	const trimmed = text.trim();
	if (!/^[+-]?\d+$/.test(trimmed)) {
		return null;
	}
	const value = Number(trimmed);
	if (!Number.isSafeInteger(value)) {
		return null;
	}
	if (trimmed.startsWith("+") || trimmed.startsWith("-")) {
		return { mode: "delta", amount: value };
	}
	return { mode: "absolute", value };
}

export interface TokenResourceQuickEditorProps {
	bar: ResolvedBar;
	state: unknown;
	edit: RuleTokenBarEdit;
	tokenId: string;
	characterId: string;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onEditState: (tokenId: string, characterId: string) => void;
	isTargetCurrent: () => boolean;
	triggerClassName: string;
	children: ReactNode;
}

export function TokenResourceQuickEditor({
	bar,
	state,
	edit,
	tokenId,
	characterId,
	open,
	onOpenChange,
	onEditState,
	isTargetCurrent,
	triggerClassName,
	children,
}: TokenResourceQuickEditorProps) {
	const connected = usePlayStore((store) => store.connected);
	const [draft, setDraft] = useState("");
	const inputRef = useRef<HTMLInputElement>(null);
	const submittingRef = useRef(false);
	const previewId = useId();

	useEffect(() => {
		if (open) {
			return;
		}
		setDraft("");
		submittingRef.current = false;
	}, [open]);

	const expression = parseResourceEditInput(draft);
	const plan = expression ? edit(state, bar.key, expression) : null;
	const trimmed = draft.trim();
	const invalid = trimmed.length > 0 && expression === null;
	const unchanged = plan !== null && plan.value === bar.current;
	const requested = expression
		? expression.mode === "absolute"
			? expression.value
			: bar.current + expression.amount
		: null;
	const clamped =
		plan !== null && requested !== null && plan.value !== requested;
	const canSubmit = connected && plan !== null && !unchanged;

	let previewText = t("map.fastHud.resourceEdit.current", {
		name: bar.label,
		current: bar.current,
		max: bar.max,
	});
	if (trimmed.length > 0) {
		if (!expression) {
			previewText = t("map.fastHud.resourceEdit.invalid");
		} else if (!plan) {
			previewText = t("map.fastHud.resourceEdit.unsupported", {
				name: bar.label,
			});
		} else if (unchanged) {
			previewText = t("map.fastHud.resourceEdit.unchanged", {
				name: bar.label,
				current: bar.current,
				max: bar.max,
			});
		} else {
			previewText = t("map.fastHud.resourceEdit.preview", {
				name: bar.label,
				current: bar.current,
				next: plan.value,
				max: bar.max,
			});
			if (clamped) {
				previewText += t("map.fastHud.resourceEdit.clamped");
			}
		}
	}

	function submit() {
		if (submittingRef.current) {
			return;
		}
		if (!isTargetCurrent()) {
			onOpenChange(false);
			return;
		}
		if (!expression || !plan || unchanged) {
			return;
		}
		if (!connected) {
			toast.error(t("chat.notConnected"));
			return;
		}
		submittingRef.current = true;
		const sent = sendSessionCommand("state:edit", {
			characterId,
			edit: plan.edit,
		});
		if (!sent) {
			submittingRef.current = false;
			toast.error(t("chat.notConnected"));
			return;
		}
		onOpenChange(false);
	}

	function openFullEditor() {
		if (!isTargetCurrent()) {
			onOpenChange(false);
			return;
		}
		onOpenChange(false);
		onEditState(tokenId, characterId);
	}

	return (
		<Popover open={open} onOpenChange={onOpenChange}>
			<PopoverTrigger asChild>
				<button
					type="button"
					title={t("map.fastHud.resourceEdit.trigger", {
						name: bar.label,
						current: bar.current,
						max: bar.max,
					})}
					aria-label={t("map.fastHud.resourceEdit.trigger", {
						name: bar.label,
						current: bar.current,
						max: bar.max,
					})}
					className={cn(
						triggerClassName,
						"hover:bg-md-surface-container-highest cursor-pointer transition-colors",
					)}
				>
					{children}
				</button>
			</PopoverTrigger>
			<PopoverContent
				data-scheme-island="dark"
				side="top"
				sideOffset={8}
				align="start"
				onOpenAutoFocus={(event) => {
					event.preventDefault();
					inputRef.current?.focus();
					inputRef.current?.select();
				}}
				onKeyDown={(event) => {
					if (event.key === "Escape") {
						event.preventDefault();
						event.stopPropagation();
						onOpenChange(false);
					}
				}}
				className="stage-glass text-md-on-surface flex w-64 max-w-[calc(100vw-1rem)] flex-col gap-2 p-3"
			>
				<div className="flex items-center justify-between gap-2">
					<span className="text-label-large-emph">
						{t("map.fastHud.resourceEdit.title", { name: bar.label })}
					</span>
					<span className="text-md-on-surface-variant text-label-small tabular-nums">
						{bar.current}/{bar.max}
					</span>
				</div>
				<p className="text-md-on-surface-variant text-label-small">
					{t("map.fastHud.resourceEdit.help")}
				</p>
				<Input
					ref={inputRef}
					type="text"
					inputMode="text"
					autoComplete="off"
					spellCheck={false}
					value={draft}
					aria-label={t("map.fastHud.resourceEdit.inputLabel", {
						name: bar.label,
					})}
					placeholder={t("map.fastHud.resourceEdit.placeholder")}
					aria-invalid={invalid || undefined}
					aria-describedby={previewId}
					onChange={(event) => setDraft(event.target.value)}
					onKeyDown={(event) => {
						if (event.key === "Enter") {
							event.preventDefault();
							if (!event.repeat && !event.nativeEvent.isComposing) {
								submit();
							}
						} else if (event.key === "Escape") {
							event.preventDefault();
							event.stopPropagation();
							onOpenChange(false);
						}
					}}
					className="h-9 px-3 text-label-large tabular-nums"
				/>
				<p
					id={previewId}
					aria-live="polite"
					className={cn(
						"text-label-medium",
						invalid ? "text-danger" : "text-md-on-surface",
					)}
				>
					{previewText}
				</p>
				{!connected ? (
					<p role="status" className="text-warning text-label-small">
						{t("map.fastHud.resourceEdit.disconnected")}
					</p>
				) : null}
				<div className="flex items-center justify-between gap-2">
					<Button
						type="button"
						size="xs"
						variant="text"
						className="h-7 px-2 text-label-small"
						onClick={openFullEditor}
					>
						{t("map.fastHud.resourceEdit.fullEditor")}
					</Button>
					<div className="flex items-center gap-1.5">
						<Button
							type="button"
							size="xs"
							variant="tertiary"
							className="h-7 px-2"
							onClick={() => onOpenChange(false)}
						>
							{t("map.fastHud.resourceEdit.cancel")}
						</Button>
						<Button
							type="button"
							size="xs"
							variant="primary"
							className="h-7 px-3"
							disabled={!canSubmit}
							onClick={submit}
						>
							{t("map.fastHud.resourceEdit.apply")}
						</Button>
					</div>
				</div>
				<p className="text-md-on-surface-variant text-label-small">
					{t("map.fastHud.resourceEdit.keyboardHint")}
				</p>
			</PopoverContent>
		</Popover>
	);
}
