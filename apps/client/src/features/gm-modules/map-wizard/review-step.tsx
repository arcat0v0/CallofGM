import { useId } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { t } from "@/i18n";
import type { WizardDraft } from "./wizard-model";

function SummaryRow({ label, value }: { label: string; value: string }) {
	return (
		<div className="flex items-baseline justify-between gap-3 py-1.5">
			<dt className="text-body-small text-md-on-surface-variant">{label}</dt>
			<dd className="text-body-medium tabular-nums">{value}</dd>
		</div>
	);
}

/** 步骤三：命名并核对设置；创建之后在地图编辑器里放置 NPC、贴图、笔记与迷雾 */
export function ReviewStep({
	draft,
	disabled,
	onNameChange,
	inSession = false,
}: {
	draft: WizardDraft;
	disabled: boolean;
	inSession?: boolean;
	onNameChange: (name: string) => void;
}) {
	const nameId = useId();
	const { background, grid } = draft;
	const gridless = grid.type === "gridless";
	return (
		<div className="flex flex-col gap-4">
			<div className="flex flex-col gap-1.5">
				<Label htmlFor={nameId}>{t("gm.module.mapWizard.review.name")}</Label>
				<Input
					id={nameId}
					value={draft.name}
					maxLength={80}
					disabled={disabled}
					autoFocus
					placeholder={t("gm.module.mapWizard.review.namePlaceholder")}
					onChange={(event) => onNameChange(event.target.value)}
				/>
			</div>
			<dl
				aria-label={t("gm.module.mapWizard.review.summary")}
				className="border-md-outline-variant/60 bg-md-surface-container-low divide-md-outline-variant/40 divide-y rounded-lg border px-3"
			>
				{draft.blank ? (
					<SummaryRow
						label={t("gm.module.mapWizard.review.background")}
						value={t("gm.workbench.blankGrid")}
					/>
				) : background ? (
					<SummaryRow
						label={t("gm.module.mapWizard.review.background")}
						value={`${t(`gm.module.mapWizard.background.kind.${background.kind}`)} · ${background.width} × ${background.height} px`}
					/>
				) : null}
				<SummaryRow
					label={t("gm.module.mapWizard.review.grid")}
					value={
						gridless
							? t("gm.module.mapWizard.grid.type.gridless")
							: `${t(`gm.module.mapWizard.grid.type.${grid.type}`)} · ${grid.size} px`
					}
				/>
				{gridless ? null : (
					<SummaryRow
						label={t("gm.module.mapWizard.review.scale")}
						value={`${grid.distance} ${grid.units}`}
					/>
				)}
			</dl>
			<p className="text-body-small text-md-on-surface-variant">
				{t(
					inSession
						? "gm.workbench.mapReview"
						: "gm.module.mapWizard.review.next",
				)}
			</p>
		</div>
	);
}
