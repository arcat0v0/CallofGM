import { daggerheart, type ContentEntryDto } from "@cogm/shared";
import { useEffect, useId, useMemo, useState } from "react";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { searchContentEntries } from "@/features/content-library/content-api";

const types = [
	"class",
	"subclass",
	"ancestry",
	"community",
	"domain",
	"domainCard",
	"weapon",
	"armor",
];

export function useDaggerheartCatalog() {
	const [entries, setEntries] = useState<ContentEntryDto[]>();
	const [failed, setFailed] = useState(false);
	useEffect(() => {
		let active = true;
		Promise.all(
			types.map(async (type) => {
				const rows: ContentEntryDto[] = [];
				let cursor: string | null = null;
				do {
					const page = await searchContentEntries({
						ruleId: "daggerheart",
						type,
						cursor,
						limit: 100,
					});
					rows.push(...page.items);
					cursor = page.nextCursor;
				} while (cursor && active);
				return rows;
			}),
		)
			.then((rows) => {
				if (active) setEntries(rows.flat());
			})
			.catch(() => {
				if (active) setFailed(true);
			});
		return () => {
			active = false;
		};
	}, []);
	const catalog = useMemo(
		() => new Map(entries?.map((row) => [daggerheart.creationKey(row), row])),
		[entries],
	);
	return { entries, catalog, failed };
}

export function Choice({
	label,
	value,
	options,
	onChange,
}: {
	label: string;
	value?: string | undefined;
	options: { value: string; label: string }[];
	onChange: (value: string) => void;
}) {
	const id = useId();
	return (
		<div className="min-w-0 space-y-1">
			<label htmlFor={id}>{label}</label>
			<Select value={value ?? ""} onValueChange={onChange}>
				<SelectTrigger id={id}>
					<SelectValue placeholder="请选择" />
				</SelectTrigger>
				<SelectContent position="popper">
					{options.map((option) => (
						<SelectItem key={option.value} value={option.value}>
							{option.label}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
		</div>
	);
}

export const refOf = ({ packId, entryId }: ContentEntryDto) => ({
	packId,
	entryId,
});
export const refKey = (value: unknown) => {
	const parsed = daggerheart.EntryReference.safeParse(value);
	return parsed.success ? daggerheart.creationKey(parsed.data) : undefined;
};
