import type { MapLevel, SceneLevelId } from "@cogm/shared";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { t } from "@/i18n";

export function LevelSelect({ label, levels, value, onChange, className, sameLevel }: {
	label: string;
	levels: readonly MapLevel[];
	value: SceneLevelId | undefined;
	onChange: (levelId: SceneLevelId | undefined) => void;
	className?: string;
	sameLevel?: boolean;
}) {
	return (
		<Select value={value === undefined && sameLevel ? "current" : value == null ? "ground" : `level:${value}`}
			onValueChange={(key) => onChange(key === "current" ? undefined : key === "ground" ? null : key.slice(6))}>
			<SelectTrigger aria-label={label} className={className}><SelectValue /></SelectTrigger>
			<SelectContent data-scheme-island="dark"><SelectGroup>
				{sameLevel && <SelectItem value="current">{t("map.level.same")}</SelectItem>}
				<SelectItem value="ground">{t("map.level.ground")}</SelectItem>
				{levels.map(({ id, name }) => <SelectItem key={id} value={`level:${id}`}>{name}</SelectItem>)}
			</SelectGroup></SelectContent>
		</Select>
	);
}
