import { ArrowUpDown, ChevronDown, Image, Search, Table2 } from "lucide-react";
import { useMemo, useState } from "react";
import { SegmentedControl } from "@/components/shared/segmented-control";
import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
	InputGroup,
	InputGroupAddon,
	InputGroupInput,
} from "@/components/ui/input-group";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@/components/ui/popover";
import { FolderItem } from "@/features/gm-admin/library-navigation";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { getRuleComponent } from "@/rules/registry";
import {
	type EnrichedModule,
	type ModulesSearch,
	type ModulesSort,
	moduleFacets,
} from "./module-model";

const RULE_SEARCH_THRESHOLD = 6;

type FilterOption<T extends string> = {
	value: T;
	label: string;
	hint?: string;
	count: number;
};

function ModuleFilter<T extends string>({
	label,
	allLabel = label,
	count,
	options,
	value,
	onChange,
}: {
	label: string;
	allLabel?: string;
	count: number;
	options: FilterOption<T>[];
	value?: T;
	onChange: (next?: T) => void;
}) {
	const [open, setOpen] = useState(false);
	const [query, setQuery] = useState("");
	const current = options.find((option) => option.value === value);
	const needle = query.trim().toLowerCase();
	const matches = options.filter(
		(option) =>
			!needle ||
			[option.label, option.value, option.hint].some((text) =>
				text?.toLowerCase().includes(needle),
			),
	);

	function choose(next?: T) {
		setOpen(false);
		setQuery("");
		onChange(value === next ? undefined : next);
	}

	return (
		<Popover
			open={open}
			onOpenChange={(next) => {
				setOpen(next);
				if (!next) setQuery("");
			}}
		>
			<PopoverTrigger asChild>
				<Button
					type="button"
					size="sm"
					variant={value ? "tonal" : "outline"}
					className={cn(
						"min-w-0 shrink justify-between px-3 max-lg:h-11 @max-xl:flex-1 @xl:max-w-52",
						!value && "border-md-outline-variant text-foreground",
					)}
					title={current?.hint}
				>
					<span className="truncate">{current?.label ?? value ?? label}</span>
					<ChevronDown aria-hidden />
				</Button>
			</PopoverTrigger>
			<PopoverContent
				align="start"
				aria-label={label}
				collisionPadding={12}
				className="flex max-h-(--radix-popover-content-available-height) w-60 max-w-(--radix-popover-content-available-width) flex-col gap-1 p-1.5"
			>
				{options.length > RULE_SEARCH_THRESHOLD ? (
					<InputGroup className="shrink-0 rounded-full max-lg:h-11">
						<InputGroupAddon>
							<Search aria-hidden />
						</InputGroupAddon>
						<InputGroupInput
							type="search"
							value={query}
							onChange={(event) => setQuery(event.target.value)}
							placeholder={t("gm.library.ruleSearchPlaceholder")}
							aria-label={t("gm.library.ruleSearchPlaceholder")}
						/>
					</InputGroup>
				) : null}
				<div className="flex min-h-0 max-h-80 flex-col gap-0.5 overflow-y-auto [&>button]:shrink-0">
					<FolderItem
						label={allLabel}
						count={count}
						active={!value}
						onClick={() => choose()}
					/>
					{matches.map((option) => (
						<FolderItem
							key={option.value}
							label={option.label}
							hint={option.hint}
							count={option.count}
							active={value === option.value}
							onClick={() => choose(option.value)}
						/>
					))}
					{!matches.length && needle ? (
						<p className="px-3 py-4 text-body-medium text-foreground-muted">
							{t("gm.library.ruleNoMatch")}
						</p>
					) : null}
				</div>
			</PopoverContent>
		</Popover>
	);
}

export function ModuleToolbar({
	items,
	ruleIds,
	search,
	resultCount,
	onChange,
}: {
	items: EnrichedModule[];
	ruleIds: string[];
	search: ModulesSearch;
	resultCount: number;
	onChange: (patch: Partial<ModulesSearch>) => void;
}) {
	const { rules, allRules, statuses } = useMemo(
		() => moduleFacets(items, search),
		[items, search],
	);
	const ruleOptions = useMemo(() => {
		const ids = new Set([
			...ruleIds,
			...items.map((entry) => entry.module.ruleId),
		]);
		return Array.from(ids, (id) => {
			const component = getRuleComponent(id);
			return {
				value: id,
				label: component?.shortName ?? id,
				hint: component?.metadata.name,
				count: rules.get(id) ?? 0,
			};
		}).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
	}, [items, ruleIds, rules]);
	const sort = search.sort ?? "updated";
	const sorts: Record<ModulesSort, string> = {
		updated: t("gm.modules.sortUpdated"),
		name: t("gm.modules.sortName"),
		assets: t("gm.modules.sortAssets"),
	};

	return (
		<fieldset
			aria-label={t("gm.modules.filtersAria")}
			className={cn(
				"flex min-w-0 flex-col gap-2 rounded-t-xl bg-surface p-3 @xl:flex-row @xl:items-center @xl:gap-3 @xl:px-4 @xl:py-3.5",
				resultCount > 0 &&
					search.view !== "ledger" &&
					"mb-3 rounded-b-xl @3xl:mb-4",
			)}
		>
			<div className="flex min-w-0 gap-2 @xl:gap-3">
				<ModuleFilter
					label={t("gm.modules.allRules")}
					value={search.rule}
					options={ruleOptions}
					count={allRules}
					onChange={(rule) => onChange({ rule })}
				/>
				<ModuleFilter
					label={t("gm.modules.groupPrep")}
					allLabel={t("gm.module.filterAll")}
					value={search.status}
					count={statuses.ready + statuses.empty}
					options={[
						{
							value: "ready",
							label: t("gm.modules.statusReady"),
							count: statuses.ready,
						},
						{
							value: "empty",
							label: t("gm.modules.statusEmpty"),
							count: statuses.empty,
						},
					]}
					onChange={(status) => onChange({ status })}
				/>
			</div>
			<div className="flex shrink-0 items-center gap-2 @xl:ml-auto">
				<span
					role="status"
					className={cn(
						"mr-auto text-body-medium tabular-nums text-foreground-muted",
						!search.q && !search.rule && !search.status && "@xl:sr-only",
					)}
				>
					{t("gm.modules.count", { count: resultCount })}
				</span>
				<DropdownMenu>
					<DropdownMenuTrigger asChild>
						<Button
							type="button"
							size="icon-sm"
							variant={sort === "updated" ? "ghost" : "tonal"}
							className="max-lg:size-11"
							aria-label={t("gm.modules.sortAria")}
							title={sorts[sort]}
						>
							<ArrowUpDown aria-hidden />
						</Button>
					</DropdownMenuTrigger>
					<DropdownMenuContent align="end">
						<DropdownMenuRadioGroup
							value={sort}
							onValueChange={(value) =>
								onChange({
									sort:
										value === "updated" ? undefined : (value as ModulesSort),
								})
							}
						>
							{Object.entries(sorts).map(([value, label]) => (
								<DropdownMenuRadioItem
									key={value}
									value={value}
									className="max-lg:h-11"
								>
									{label}
								</DropdownMenuRadioItem>
							))}
						</DropdownMenuRadioGroup>
					</DropdownMenuContent>
				</DropdownMenu>
				<SegmentedControl
					aria-label={t("gm.modules.viewAria")}
					className="bg-transparent p-0 ring-1 ring-inset ring-md-outline-variant"
					itemClassName="min-h-10 px-3 text-label-large max-lg:min-h-11 @xl:px-4"
					value={search.view ?? "gallery"}
					onValueChange={(value) =>
						onChange({ view: value === "ledger" ? "ledger" : undefined })
					}
					options={[
						{
							value: "gallery",
							label: (
								<>
									<Image aria-hidden />
									{t("gm.modules.viewGallery")}
								</>
							),
						},
						{
							value: "ledger",
							label: (
								<>
									<Table2 aria-hidden />
									{t("gm.modules.viewLedger")}
								</>
							),
						},
					]}
				/>
			</div>
		</fieldset>
	);
}
