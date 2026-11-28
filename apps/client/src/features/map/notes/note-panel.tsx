import { NOTE_ICONS } from "@cogm/shared";
import { Trash2 } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { t } from "@/i18n";
import { errorText } from "@/lib/errors";
import { useExternalList } from "../host/use-external-list";
import type { MapSession } from "../map-session";
import { PanelShell, ToggleRow } from "../scene-tools/panel-parts";
import {
	useCollectionVersion,
	useObservable,
} from "../scene-tools/use-observable";
import { NOTE_ICON_COMPONENTS } from "./note-icons";

const NO_HANDOUT = "__none__";

/** 输入框草稿：停手片刻再提交，避免每个字符都发一条命令；外部值变化时同步回来 */
function useDraft(value: string, commit: (next: string) => void, delayMs = 400) {
	const [draft, setDraft] = useState(value);
	const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
	const committed = useRef(value);
	const commitRef = useRef(commit);
	commitRef.current = commit;

	useEffect(() => {
		// 自己提交后回来的值不必覆盖草稿（用户可能已经接着输入）
		if (value === committed.current) {
			return;
		}
		// 外部值变化（切换选中的笔记、他人修改）：丢弃尚未提交的草稿，避免写到别的笔记上
		if (timer.current !== null) {
			clearTimeout(timer.current);
			timer.current = null;
		}
		committed.current = value;
		setDraft(value);
	}, [value]);
	useEffect(
		() => () => {
			if (timer.current !== null) {
				clearTimeout(timer.current);
			}
		},
		[],
	);

	function flush(next: string) {
		if (timer.current !== null) {
			clearTimeout(timer.current);
			timer.current = null;
		}
		if (next !== committed.current) {
			committed.current = next;
			commitRef.current(next);
		}
	}
	return {
		value: draft,
		onChange(next: string) {
			setDraft(next);
			if (timer.current !== null) {
				clearTimeout(timer.current);
			}
			timer.current = setTimeout(() => flush(next), delayMs);
		},
		onBlur: () => flush(draft),
	};
}

/** 笔记选项（仅 GM）：图标、标题、说明、关联情报、隐藏；选中笔记时即时编辑它，否则设置新笔记的默认值 */
export function NotePanel({ session }: { session: MapSession }) {
	const settings = useObservable(session.sceneTools.note);
	useCollectionVersion(session, "notes");
	const catalog = useExternalList(session.host.handouts.catalog);
	const { store } = session;
	const labelId = useId();
	const textId = useId();

	const selected =
		settings.selectedId === null
			? undefined
			: store.getDoc("notes", settings.selectedId);
	const view = selected ?? {
		icon: settings.icon,
		label: settings.label,
		text: settings.text,
		handoutId: settings.handoutId,
		hidden: settings.hidden,
	};

	function report(error: unknown) {
		toast.error(errorText(error, "map.note.failed"));
	}

	function apply(
		patch: Partial<{
			icon: (typeof NOTE_ICONS)[number];
			label: string;
			text: string;
			handoutId: string | null;
			hidden: boolean;
		}>,
	) {
		if (selected) {
			store.update("notes", [{ id: selected.id, ...patch }]).catch(report);
		} else {
			settings.update(patch);
		}
	}

	const label = useDraft(view.label, (next) => apply({ label: next.trim() }));
	const text = useDraft(view.text, (next) => apply({ text: next }));

	return (
		<PanelShell title={t("map.note.title")} label={t("map.note.title")}>
			<div
				role="radiogroup"
				aria-label={t("map.note.icon")}
				className="flex flex-wrap gap-1.5"
			>
				{NOTE_ICONS.map((icon) => {
					const Icon = NOTE_ICON_COMPONENTS[icon];
					return (
						<IconButton
							key={icon}
							role="radio"
							aria-checked={view.icon === icon}
							size="sm"
							variant="tonal"
							selected={view.icon === icon}
							aria-label={t(`map.note.icon.${icon}`)}
							title={t(`map.note.icon.${icon}`)}
							onClick={() => apply({ icon })}
						>
							<Icon />
						</IconButton>
					);
				})}
			</div>

			<div className="flex flex-col gap-1.5">
				<Label htmlFor={labelId} className="text-label-medium text-md-on-surface-variant">
					{t("map.note.label")}
				</Label>
				<Input
					id={labelId}
					value={label.value}
					maxLength={80}
					placeholder={t("map.note.labelPlaceholder")}
					onChange={(event) => label.onChange(event.target.value)}
					onBlur={label.onBlur}
				/>
			</div>
			<div className="flex flex-col gap-1.5">
				<Label htmlFor={textId} className="text-label-medium text-md-on-surface-variant">
					{t("map.note.text")}
				</Label>
				<Textarea
					id={textId}
					className="min-h-16"
					rows={3}
					value={text.value}
					maxLength={2000}
					placeholder={t("map.note.textPlaceholder")}
					onChange={(event) => text.onChange(event.target.value)}
					onBlur={text.onBlur}
				/>
			</div>

			<div className="flex flex-col gap-1.5">
				<span className="text-label-medium text-md-on-surface-variant">
					{t("map.note.handout")}
				</span>
				<Select
					value={view.handoutId ?? NO_HANDOUT}
					onValueChange={(value) =>
						apply({ handoutId: value === NO_HANDOUT ? null : value })
					}
				>
					<SelectTrigger aria-label={t("map.note.handout")}>
						<SelectValue />
					</SelectTrigger>
					<SelectContent data-scheme-island="dark">
						<SelectItem value={NO_HANDOUT}>{t("map.note.noHandout")}</SelectItem>
						{catalog.map((handout) => (
							<SelectItem key={handout.id} value={handout.id}>
								{handout.title}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
				<p className="text-md-on-surface-variant text-label-small">
					{t("map.note.handoutHint")}
				</p>
			</div>

			<ToggleRow
				label={t("map.note.hidden")}
				description={t("map.note.hiddenHint")}
				checked={view.hidden}
				onCheckedChange={(hidden) => apply({ hidden })}
			/>

			{selected ? (
				<Button
					type="button"
					variant="tonal"
					size="sm"
					onClick={() => {
						settings.update({ selectedId: null });
						store.remove("notes", [selected.id]).catch(report);
					}}
				>
					<Trash2 />
					{t("map.note.delete")}
				</Button>
			) : (
				<p className="text-md-on-surface-variant text-label-small">
					{t("map.note.hint")}
				</p>
			)}
		</PanelShell>
	);
}
