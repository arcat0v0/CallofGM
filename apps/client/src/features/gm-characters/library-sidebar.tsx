import type { GmCharacterLibraryFacets } from "@cogm/shared";
import {
	Check,
	ChevronDown,
	Dice5,
	FolderMinus,
	Layers,
	Library,
	Search,
	UserRound,
	UserRoundCheck,
	Users,
	VenetianMask,
} from "lucide-react";
import { useRef, useState } from "react";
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
import {
	FolderGroup,
	FolderItem,
} from "@/features/gm-admin/library-navigation";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { getRuleComponent } from "@/rules/registry";

export type LibraryFolderState = {
	kind?: "pc" | "npc";
	owner?: "gm" | "pl";
	module?: string;
};

export type LibraryRuleOption = { id: string; count: number };

/** 规则选择器：一个触发器 + 可搜索的弹层，规则再多也只占一行 */
export function LibraryRulePicker({
	rules,
	activeRuleId,
	onSelect,
}: {
	rules: LibraryRuleOption[];
	activeRuleId: string;
	onSelect: (ruleId: string) => void;
}) {
	const [open, setOpen] = useState(false);
	const [query, setQuery] = useState("");
	const listRef = useRef<HTMLFieldSetElement>(null);
	const active = rules.find((rule) => rule.id === activeRuleId);
	const activeComponent = activeRuleId ? getRuleComponent(activeRuleId) : null;
	const searchable = rules.length > SEARCH_THRESHOLD;

	const needle = query.trim().toLowerCase();
	// 客户端没有对应规则实现的规则不可选
	const matches = rules
		.flatMap((rule) => {
			const component = getRuleComponent(rule.id);
			return component ? [{ ...rule, component }] : [];
		})
		.filter(
			({ id, component }) =>
				!needle ||
				[id, component.shortName, component.metadata.name].some((text) =>
					text.toLowerCase().includes(needle),
				),
		);
	const used = matches
		.filter((rule) => rule.count > 0)
		.sort((a, b) => b.count - a.count);
	const unused = matches
		.filter((rule) => rule.count === 0)
		.sort((a, b) =>
			libraryRuleCollator.compare(a.component.shortName, b.component.shortName),
		);
	const showGroupLabels = used.length > 0 && unused.length > 0;

	const focusOption = (delta: number) => {
		const options = Array.from(
			listRef.current?.querySelectorAll<HTMLButtonElement>(
				"[data-rule-option]",
			) ?? [],
		);
		if (options.length === 0) return;
		const index = options.indexOf(document.activeElement as HTMLButtonElement);
		const next =
			index === -1
				? delta > 0
					? 0
					: options.length - 1
				: (index + delta + options.length) % options.length;
		options[next]?.focus();
	};

	const choose = (ruleId: string) => {
		setOpen(false);
		setQuery("");
		if (ruleId !== activeRuleId) onSelect(ruleId);
	};

	const renderOption = (rule: (typeof matches)[number]) => {
		const selected = rule.id === activeRuleId;
		return (
			<button
				key={rule.id}
				type="button"
				data-rule-option
				aria-current={selected ? "true" : undefined}
				onClick={() => choose(rule.id)}
				className={cn(
					"flex min-h-11 w-full items-center gap-3 rounded-md px-3 py-2 text-left outline-none transition-colors duration-150 ease-standard-fast-effects motion-reduce:transition-none",
					selected
						? "bg-md-secondary-container text-md-on-secondary-container"
						: "text-md-on-surface hover:bg-md-surface-container-high",
					"focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus-ring",
				)}
			>
				<span className="flex min-w-0 flex-1 flex-col">
					<span className="truncate text-title-small">
						{rule.component.shortName}
					</span>
					<span
						className={cn(
							"truncate text-body-small",
							!selected && "text-md-on-surface-variant",
						)}
					>
						{rule.component.metadata.name}
					</span>
				</span>
				<span
					className={cn(
						"text-label-large tabular-nums",
						!selected && "text-md-on-surface-variant",
					)}
				>
					{rule.count}
				</span>
				<Check
					aria-hidden
					className={cn("size-4 shrink-0", !selected && "invisible")}
				/>
			</button>
		);
	};

	return (
		<Popover
			open={open}
			onOpenChange={(next) => {
				setOpen(next);
				if (!next) setQuery("");
			}}
		>
			<PopoverTrigger asChild>
				<button
					type="button"
					aria-label={t("gm.library.rulePickerAria", {
						rule: activeComponent?.shortName ?? "",
					})}
					className="flex h-11 min-w-0 flex-1 items-center justify-between gap-2 rounded-full border border-md-outline-variant px-3.5 text-left text-body-medium outline-none transition-colors duration-150 ease-standard-fast-effects hover:bg-field-hover focus-visible:ring-2 focus-visible:ring-focus-ring motion-reduce:transition-none lg:h-auto lg:w-full lg:flex-none lg:rounded-lg-inc lg:border-transparent lg:bg-md-tertiary-container lg:p-3 lg:text-md-on-tertiary-container lg:hover:bg-md-tertiary-container/80"
					title={activeComponent?.metadata.name}
				>
					<span className="flex min-w-0 flex-1 flex-col gap-0.5">
						<span className="hidden items-center gap-1.5 text-label-medium lg:flex">
							<Dice5 aria-hidden className="size-4" />
							{t("gm.library.rulesAria")}
						</span>
						<span className="truncate lg:text-title-large-emph">
							{activeComponent?.shortName}
						</span>
						<span className="hidden truncate text-body-small lg:block">
							{activeComponent?.metadata.name}
						</span>
					</span>
					<span className="shrink-0 text-label-medium tabular-nums text-md-tertiary lg:hidden">
						{t("gm.library.count", { count: active?.count ?? 0 })}
					</span>
					<ChevronDown aria-hidden className="size-4 shrink-0 lg:size-5" />
				</button>
			</PopoverTrigger>
			<PopoverContent
				align="start"
				sideOffset={6}
				className="flex max-h-(--radix-popover-content-available-height) w-72 max-w-[calc(100vw-2rem)] flex-col gap-1 p-1.5"
				onOpenAutoFocus={(event) => {
					if (searchable) return;
					event.preventDefault();
					listRef.current
						?.querySelector<HTMLButtonElement>("[aria-current=true]")
						?.focus();
				}}
				onKeyDown={(event) => {
					if (event.key === "ArrowDown") {
						event.preventDefault();
						focusOption(1);
					} else if (event.key === "ArrowUp") {
						event.preventDefault();
						focusOption(-1);
					}
				}}
			>
				{searchable ? (
					<InputGroup className="h-9">
						<InputGroupAddon>
							<Search aria-hidden />
						</InputGroupAddon>
						<InputGroupInput
							value={query}
							type="search"
							onInput={(event) => setQuery(event.currentTarget.value)}
							onKeyDown={(event) => {
								const first = used[0] ?? unused[0];
								if (event.key === "Enter" && first) {
									event.preventDefault();
									choose(first.id);
								}
							}}
							placeholder={t("gm.library.ruleSearchPlaceholder")}
							aria-label={t("gm.library.ruleSearchPlaceholder")}
						/>
					</InputGroup>
				) : null}
				<fieldset
					ref={listRef}
					aria-label={t("gm.library.rulesAria")}
					className="flex max-h-80 min-w-0 flex-col overflow-y-auto"
				>
					{matches.length === 0 ? (
						<p className="px-3 py-6 text-center text-body-medium text-md-on-surface-variant">
							{t("gm.library.ruleNoMatch")}
						</p>
					) : null}
					{showGroupLabels ? (
						<RuleGroupLabel label={t("gm.library.ruleGroupUsed")} />
					) : null}
					{used.map(renderOption)}
					{showGroupLabels ? (
						<RuleGroupLabel label={t("gm.library.ruleGroupEmpty")} />
					) : null}
					{unused.map(renderOption)}
				</fieldset>
			</PopoverContent>
		</Popover>
	);
}

/** 规则超过这个数量时，弹层顶部出现搜索框 */
const SEARCH_THRESHOLD = 6;
const libraryRuleCollator = new Intl.Collator("zh-Hans-CN-u-co-pinyin");

function RuleGroupLabel({ label }: { label: string }) {
	return (
		<div className="px-3 pt-2 pb-1 text-label-medium text-md-on-surface-variant">
			{label}
		</div>
	);
}

/** 当前规则下的筛选文件夹：类型 / 归属 / 模组，各组单选、组间叠加，计数为分面计数 */
export function LibraryFolders({
	facets,
	ruleTotal,
	state,
	onChange,
}: {
	facets: GmCharacterLibraryFacets | null;
	ruleTotal: number;
	state: LibraryFolderState;
	onChange: (next: LibraryFolderState) => void;
}) {
	const [moduleQuery, setModuleQuery] = useState("");
	const modules = facets?.modules ?? [];
	const searchable = modules.length > 8;
	const needle = searchable ? moduleQuery.trim().toLowerCase() : "";
	const matches = needle
		? modules.filter((module) => module.name.toLowerCase().includes(needle))
		: modules;
	const none = !state.kind && !state.owner && !state.module;
	const toggle = <K extends keyof LibraryFolderState>(
		key: K,
		value: LibraryFolderState[K],
	) => onChange({ ...state, [key]: state[key] === value ? undefined : value });
	return (
		<nav aria-label={t("gm.library.foldersAria")} className="flex flex-col">
			<FolderGroup>
				<FolderItem
					label={t("gm.library.all")}
					icon={<Library aria-hidden />}
					count={ruleTotal}
					active={none}
					onClick={() => onChange({})}
				/>
			</FolderGroup>
			<FolderGroup label={t("gm.library.groupKind")}>
				<FolderItem
					label={t("gm.library.kindPc")}
					icon={<UserRound aria-hidden />}
					hint={t("gm.library.kindPcFull")}
					count={facets?.kinds.pc ?? 0}
					active={state.kind === "pc"}
					onClick={() => toggle("kind", "pc")}
				/>
				<FolderItem
					label={t("gm.library.kindNpc")}
					icon={<VenetianMask aria-hidden />}
					hint={t("gm.library.kindNpcFull")}
					count={facets?.kinds.npc ?? 0}
					active={state.kind === "npc"}
					onClick={() => toggle("kind", "npc")}
				/>
			</FolderGroup>
			<FolderGroup label={t("gm.library.groupOwner")}>
				<FolderItem
					label={t("gm.library.ownerMine")}
					icon={<UserRoundCheck aria-hidden />}
					count={facets?.owners.gm ?? 0}
					active={state.owner === "gm"}
					onClick={() => toggle("owner", "gm")}
				/>
				<FolderItem
					label={t("gm.library.ownerPlayers")}
					icon={<Users aria-hidden />}
					count={facets?.owners.pl ?? 0}
					active={state.owner === "pl"}
					onClick={() => toggle("owner", "pl")}
				/>
			</FolderGroup>
			<FolderGroup label={t("gm.library.groupModule")}>
				{searchable ? (
					<InputGroup className="mb-1 h-9 rounded-full border-transparent bg-field max-lg:h-11">
						<InputGroupAddon>
							<Search aria-hidden />
						</InputGroupAddon>
						<InputGroupInput
							type="search"
							value={moduleQuery}
							onInput={(event) => setModuleQuery(event.currentTarget.value)}
							onKeyDown={(event) => {
								if (event.key === "Escape" && moduleQuery) {
									event.stopPropagation();
									setModuleQuery("");
								}
							}}
							aria-label={t("gm.modules.searchAria")}
							placeholder={t("gm.modules.searchPlaceholder")}
						/>
					</InputGroup>
				) : null}
				{needle && !matches.length ? (
					<p className="px-3 py-2 text-body-small text-foreground-muted">
						{t("gm.modules.noResultsTitle")}
					</p>
				) : null}
				{matches.map((module) => (
					<FolderItem
						key={module.id}
						label={module.name}
						icon={<Layers aria-hidden />}
						count={module.count}
						active={state.module === module.id}
						onClick={() => toggle("module", module.id)}
					/>
				))}
				<FolderItem
					label={t("gm.library.unlinked")}
					icon={<FolderMinus aria-hidden />}
					count={facets?.unlinked ?? 0}
					active={state.module === "none"}
					onClick={() => toggle("module", "none")}
				/>
			</FolderGroup>
		</nav>
	);
}
