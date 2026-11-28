import { dnd5e } from "@cogm/shared";
import { t } from "@/i18n";

export function DndSourceCredit() {
	return (
		<div className="flex flex-col gap-2 text-body-small">
			<a
				href={dnd5e.SRD_URL}
				target="_blank"
				rel="noreferrer"
				className="text-accent underline underline-offset-4"
			>
				{t("dnd5e.source.srd")}
			</a>
			<p>{dnd5e.SRD_ATTRIBUTION}</p>
		</div>
	);
}
