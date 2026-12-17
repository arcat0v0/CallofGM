import { ChevronDown, type LucideIcon } from "lucide-react";
import type { ReactNode, Ref } from "react";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { PanelShell } from "../scene-tools/panel-parts";

export interface ToolAction {
	icon: LucideIcon;
	label: string;
	active?: boolean;
	disabled?: boolean;
	title?: string;
	onClick: () => void;
}

function ToolGroup({ title, actions }: { title: string; actions: ToolAction[] }) {
	if (!actions.length) return null;
	return (
		<fieldset aria-label={title} className="flex flex-col gap-1">
			<h3 className="text-foreground-muted text-label-medium-emph">{title}</h3>
			<div className="grid grid-cols-[repeat(auto-fit,minmax(min(7.5rem,100%),1fr))] gap-1">
				{actions.map(({ icon: Icon, label, active, disabled, title, onClick }) => (
					<Button
						key={label}
						size="sm"
						shape="square"
						variant={active ? "tonal" : "tertiary"}
						aria-label={label}
						aria-pressed={active}
						disabled={disabled}
						title={title}
						className="min-h-11 min-w-0 justify-start px-2"
						onClick={onClick}
					>
						<Icon />
						<span className="truncate">{label}</span>
					</Button>
				))}
			</div>
		</fieldset>
	);
}

export function ToolGroups({
	markup,
	edit,
	display,
	level,
	hint,
	onClose,
}: {
	markup: ToolAction[];
	edit: ToolAction[];
	display: ToolAction[];
	level: ReactNode;
	hint: string;
	onClose: () => void;
}) {
	const title = t("map.toolbar.more");
	return (
		<PanelShell title={title} label={title} onClose={onClose}>
			{level}
			<ToolGroup title={t("map.toolbar.markup")} actions={markup} />
			<ToolGroup title={t("map.toolbar.edit")} actions={edit} />
			<ToolGroup title={t("map.toolbar.display")} actions={display} />
			<p className="text-foreground-muted text-body-small">{hint}</p>
		</PanelShell>
	);
}

export function DockAction({
	action,
	caption,
	title,
	expanded,
	primary,
	rail,
	description,
	ref,
}: {
	action: ToolAction;
	ref?: Ref<HTMLButtonElement>;
	caption?: string;
	title?: string;
	expanded?: boolean;
	primary?: boolean;
	rail: boolean;
	description?: string;
}) {
	const { icon: Icon, label, active, disabled, onClick } = action;
	return (
		<Button
			size="sm"
			variant={active || expanded ? "tonal" : primary ? "accentSoft" : "ghost"}
			shape="square"
			aria-label={label}
			aria-description={description ?? title}
			title={title ?? label}
			aria-pressed={active}
			aria-expanded={expanded}
			disabled={disabled}
			ref={ref}
			className={cn(
				"min-h-12 min-w-11 flex-col gap-0 px-0 text-label-medium-emph focus-visible:inset-ring-2 focus-visible:inset-ring-focus-ring",
				rail ? "w-full" : "basis-0 grow",
				primary && rail && "min-w-18",
				!active && !expanded && !primary && "text-foreground-muted",
			)}
			onClick={onClick}
		>
			<span className="flex">
				<Icon />
				{active && expanded !== undefined && !primary && <ChevronDown />}
			</span>
			<span className="max-w-full truncate">{caption ?? label}</span>
		</Button>
	);
}
