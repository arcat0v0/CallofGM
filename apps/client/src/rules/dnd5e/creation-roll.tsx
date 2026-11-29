import { dnd5e } from "@cogm/shared";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldLabel } from "@/components/ui/field";
import { t } from "@/i18n";
import type {
	RuleCreationOptionsEditorProps,
	RuleCreationReviewProps,
} from "../types";

export function DndCreationOptionsEditor({
	value,
	onChange,
	disabled,
}: RuleCreationOptionsEditorProps) {
	return (
		<Field orientation="horizontal">
			<Checkbox
				id="dnd5e-invite-roll"
				checked={dnd5e.CreationOptions.safeParse(value).success}
				onCheckedChange={(checked) =>
					onChange(checked ? { method: "rolled" } : null)
				}
				disabled={disabled}
			/>
			<FieldLabel htmlFor="dnd5e-invite-roll">
				{t("dnd5e.creation.rolled")}
			</FieldLabel>
		</Field>
	);
}
export function describeOptions(value: unknown) {
	return dnd5e.CreationOptions.safeParse(value).success
		? t("dnd5e.creation.rolled")
		: null;
}
export function DndCreationReview({ roll }: RuleCreationReviewProps) {
	const parsed = dnd5e.CreationRoll.safeParse(roll.result);
	return parsed.success ? (
		<p>
			{t("dnd5e.creation.rollResult", {
				scores: parsed.data.scores.join(" / "),
			})}
		</p>
	) : null;
}
