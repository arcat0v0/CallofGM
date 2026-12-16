import {
	createFileRoute,
	useNavigate,
	useRouterState,
} from "@tanstack/react-router";
import {
	ArrowUpDown,
	LayoutGrid,
	List,
	Plus,
	Search,
	SlidersHorizontal,
	Upload,
	UserPlus,
	Users,
	X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { EmptyState } from "@/components/shared/empty-state";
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
	Sheet,
	SheetBody,
	SheetContent,
	SheetHeader,
	SheetTitle,
} from "@/components/ui/sheet";
import { AdminWorkbench } from "@/features/gm-admin/admin-workbench";
import { CreateCharacterDialog } from "@/features/gm-admin/dialogs/create-character-dialog";
import { ImportCharacterSheetDialog } from "@/features/gm-admin/dialogs/import-character-sheet-dialog";
import { LibraryNavigation } from "@/features/gm-admin/library-navigation";
import { CharacterInspector } from "@/features/gm-characters/character-inspector";
import {
	type LibraryFilters,
	type LibrarySearch,
	parseLibrarySearch,
	useCharacterLibrary,
} from "@/features/gm-characters/library-model";
import {
	LibraryList,
	LibraryWall,
} from "@/features/gm-characters/library-results";
import {
	type LibraryFolderState,
	LibraryFolders,
	LibraryRulePicker,
} from "@/features/gm-characters/library-sidebar";
import { t, useI18nVersion } from "@/i18n";
import { api } from "@/lib/api";
import { backParam, currentRouterHref } from "@/lib/back-navigation";
import { errorText } from "@/lib/errors";
import { requireGmAuth } from "@/lib/identity";
import { useRuleOptions } from "@/lib/rules-api";
import { readGmLibraryRule, writeGmLibraryRule } from "@/lib/storage";
import { useMediaQuery } from "@/lib/use-media-query";
import { getRuleComponent } from "@/rules/registry";

export const Route = createFileRoute("/gm/characters")({
	validateSearch: (search: Record<string, unknown>): LibrarySearch =>
		parseLibrarySearch(search),
	beforeLoad: requireGmAuth,
	component: GmCharactersPage,
});

function isTypingTarget(target: EventTarget | null) {
	return (
		target instanceof HTMLElement &&
		(target.isContentEditable ||
			["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
	);
}

function GmCharactersPage() {
	useI18nVersion();
	const search = Route.useSearch();
	const navigate = useNavigate({ from: Route.fullPath });
	const currentHref = useRouterState({ select: currentRouterHref });
	const wide = useMediaQuery("(min-width: 1024px)", true);
	const { rules } = useRuleOptions();
	const ruleIds = rules.map((rule) => rule.id);
	// URL 优先，其次是上次使用的规则，最后才是列表里的第一个
	const storedRuleId = readGmLibraryRule();
	const ruleId =
		search.rule && ruleIds.includes(search.rule)
			? search.rule
			: storedRuleId && ruleIds.includes(storedRuleId)
				? storedRuleId
				: ruleIds[0];
	useEffect(() => {
		if (ruleId) writeGmLibraryRule(ruleId);
	}, [ruleId]);
	const rule = getRuleComponent(ruleId);
	const view = search.view ?? "list";

	const [query, setQuery] = useState(search.q ?? "");
	const [createOpen, setCreateOpen] = useState(false);
	const [importOpen, setImportOpen] = useState(false);
	const [importTargetId, setImportTargetId] = useState<string | null>(null);
	const [filtersOpen, setFiltersOpen] = useState(false);
	const searchRef = useRef<HTMLInputElement>(null);
	const resultsRef = useRef<HTMLDivElement>(null);
	const showDetailFromTop = useCallback((node: HTMLDivElement | null) => {
		node?.scrollIntoView({ block: "start", behavior: "instant" });
	}, []);

	const setSearch = useCallback(
		(patch: Partial<LibrarySearch>, replace = true) =>
			void navigate({
				search: (prev: LibrarySearch) => ({ ...prev, ...patch }),
				replace,
			}),
		[navigate],
	);

	// 浏览器前进、后退时同步输入框，避免旧的搜索内容再次覆盖 URL。
	useEffect(() => {
		setQuery(search.q ?? "");
	}, [search.q]);

	// 搜索输入防抖后写入 URL
	useEffect(() => {
		const handle = window.setTimeout(() => {
			const next = query.trim() || undefined;
			if (next !== search.q)
				setSearch({ q: next, sel: undefined, detail: undefined });
		}, 200);
		return () => window.clearTimeout(handle);
	}, [query, search.q, setSearch]);

	const filters = useMemo<LibraryFilters | null>(
		() =>
			ruleId
				? {
						ruleId,
						kind: search.kind,
						ownerKind: search.owner,
						moduleId: search.module,
						q: search.q,
						sort: search.sort ?? "updated",
					}
				: null,
		[ruleId, search.kind, search.owner, search.module, search.q, search.sort],
	);
	const library = useCharacterLibrary(filters);
	const { facets } = library;
	// 立绘墙将无立绘的人物收在末尾，键盘选择与首项预览也要遵循显示顺序。
	const items = useMemo(
		() =>
			view === "wall"
				? [
						...library.items.filter((item) => item.portraitAssetId),
						...library.items.filter((item) => !item.portraitAssetId),
					]
				: library.items,
		[library.items, view],
	);

	const ruleCounts = new Map(
		(facets?.rules ?? []).map((entry) => [entry.ruleId, entry.count]),
	);
	const ruleOptions = ruleIds.map((id) => ({
		id,
		count: ruleCounts.get(id) ?? 0,
	}));
	const selected =
		items.find((item) => item.id === search.sel) ?? (wide ? items[0] : null);
	const selectedId = selected?.id ?? null;

	const folderState: LibraryFolderState = {
		kind: search.kind,
		owner: search.owner,
		module: search.module,
	};
	const activeFolderCount = [search.kind, search.owner, search.module].filter(
		Boolean,
	).length;
	const scopeParts = [
		search.kind === "pc"
			? t("gm.library.kindPc")
			: search.kind === "npc"
				? t("gm.library.kindNpc")
				: null,
		search.owner === "gm"
			? t("gm.library.ownerMine")
			: search.owner === "pl"
				? t("gm.library.ownerPlayers")
				: null,
		search.module === "none"
			? t("gm.library.unlinked")
			: search.module
				? (facets?.modules.find((module) => module.id === search.module)
						?.name ?? null)
				: null,
	].filter((part): part is string => Boolean(part));
	const scopeTitle =
		scopeParts.length > 0 ? scopeParts.join(" · ") : t("gm.library.all");

	const select = useCallback(
		(id: string) => setSearch({ sel: id, detail: wide ? undefined : true }),
		[setSearch, wide],
	);
	const openSheet = useCallback(
		(id: string) => {
			const backFrom = backParam(currentHref, "/gm/characters");
			void navigate({
				to: "/gm/characters/$characterId",
				params: { characterId: id },
				...(backFrom ? { search: { from: backFrom } } : {}),
			});
		},
		[currentHref, navigate],
	);

	// biome-ignore lint/correctness/useExhaustiveDependencies: 切换视图或从详情返回时，选中 ID 未变但列表已经重新挂载
	useEffect(() => {
		if (!selectedId) return;
		resultsRef.current
			?.querySelector(`[data-character-id="${CSS.escape(selectedId)}"]`)
			?.scrollIntoView({ block: "nearest" });
	}, [selectedId, view, search.detail]);

	// 键盘：/ 聚焦搜索；↑↓ 在结果中移动选中
	useEffect(() => {
		function onKey(event: KeyboardEvent) {
			if (
				event.defaultPrevented ||
				event.metaKey ||
				event.ctrlKey ||
				event.altKey
			) {
				return;
			}
			if (
				isTypingTarget(event.target) ||
				document.querySelector("[role=dialog],[role=menu],[role=listbox]")
			)
				return;
			if (event.key === "/" && searchRef.current) {
				event.preventDefault();
				searchRef.current?.focus();
				return;
			}
			if (
				!wide ||
				(event.target instanceof Element &&
					event.target.closest("[role=combobox]"))
			)
				return;
			if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
			const index = items.findIndex((item) => item.id === selectedId);
			const nextIndex =
				event.key === "ArrowDown"
					? Math.min(items.length - 1, index + 1)
					: Math.max(0, index - 1);
			const next = items[nextIndex];
			if (!next || next.id === selectedId) return;
			event.preventDefault();
			setSearch({ sel: next.id });
			if (resultsRef.current?.contains(document.activeElement)) {
				resultsRef.current
					.querySelector<HTMLButtonElement>(
						`[data-character-id="${CSS.escape(next.id)}"] button`,
					)
					?.focus({ preventScroll: true });
			}
		}
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [items, selectedId, setSearch, wide]);

	const changeRule = (next: string) =>
		setSearch(
			{
				rule: next,
				kind: undefined,
				owner: undefined,
				module: undefined,
				sel: undefined,
				detail: undefined,
			},
			false,
		);
	const changeFolders = (next: LibraryFolderState) =>
		setSearch({
			kind: next.kind,
			owner: next.owner,
			module: next.module,
			sel: undefined,
			detail: undefined,
		});
	const clearAll = () => {
		setQuery("");
		setSearch({
			kind: undefined,
			owner: undefined,
			module: undefined,
			q: undefined,
			sel: undefined,
			detail: undefined,
		});
	};

	const canImport = Boolean(rule?.capabilities?.excelImport);
	const resultProps = {
		items,
		selectedId,
		onSelect: select,
		onOpen: openSheet,
		hasMore: library.hasMore,
		loadingMore: library.loadingMore,
		onLoadMore: library.loadMore,
	};

	const results =
		library.error && items.length === 0 ? (
			<EmptyState
				icon={Users}
				title={errorText(library.error, "gm.library.loadFailed")}
				action={
					<Button
						type="button"
						variant="outline"
						size="sm"
						onClick={() => void library.reload()}
					>
						{t("gm.library.retry")}
					</Button>
				}
				className="bg-md-surface-container-low"
			/>
		) : library.loading && items.length === 0 ? (
			<div
				aria-busy
				className="flex flex-col gap-1 rounded-xl bg-md-surface-container-low p-1"
			>
				{[0, 1, 2, 3, 4, 5, 6, 7].map((index) => (
					<div
						key={index}
						className="h-16 rounded-lg bg-surface motion-safe:animate-pulse lg:h-11"
					/>
				))}
			</div>
		) : library.total === 0 ? (
			activeFolderCount > 0 || search.q ? (
				<EmptyState
					icon={Search}
					title={t("gm.library.noResultsTitle")}
					action={
						<div className="flex gap-2">
							{search.q ? (
								<Button
									type="button"
									variant="text"
									size="sm"
									onClick={() => setQuery("")}
								>
									{t("gm.library.clearSearch")}
								</Button>
							) : null}
							{activeFolderCount > 0 ? (
								<Button
									type="button"
									variant="outline"
									size="sm"
									onClick={clearAll}
								>
									{t("gm.library.clearFilters")}
								</Button>
							) : null}
						</div>
					}
					className="bg-md-surface-container-low"
				/>
			) : (
				<EmptyState
					icon={UserPlus}
					title={t("gm.library.emptyRuleTitle")}
					description={t("gm.library.emptyRuleHint")}
					action={
						<Button
							type="button"
							variant="tertiarySoft"
							size="sm"
							onClick={() => setCreateOpen(true)}
						>
							<Plus />
							{t("gm.library.create")}
						</Button>
					}
					className="bg-md-surface-container-low"
				/>
			)
		) : view === "wall" ? (
			<LibraryWall {...resultProps} />
		) : (
			<LibraryList {...resultProps} />
		);

	const inspector = selected ? (
		<CharacterInspector
			key={selected.id}
			item={selected}
			facets={facets}
			onBack={wide ? undefined : () => setSearch({ detail: undefined }, false)}
			onOpenSheet={openSheet}
			onImportUpdate={(id) => {
				setImportTargetId(id);
				setImportOpen(true);
			}}
			onChanged={() => void library.reload()}
			onDeleted={() => {
				setSearch({ sel: undefined, detail: undefined });
				void library.reload();
			}}
		/>
	) : null;

	const folders = (
		<LibraryFolders
			key={ruleId}
			ruleTotal={ruleId ? (ruleCounts.get(ruleId) ?? 0) : 0}
			facets={facets}
			state={folderState}
			onChange={changeFolders}
		/>
	);
	const sortOptions = [
		{ value: "updated", label: t("gm.library.sortUpdated") },
		{ value: "name", label: t("gm.library.sortName") },
		{ value: "portrait", label: t("gm.library.sortPortrait") },
	];
	const sortLabel = sortOptions.find(
		({ value }) => value === (search.sort ?? "updated"),
	)?.label;
	const sort = (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<Button
					type="button"
					variant={
						search.sort && search.sort !== "updated" ? "tonal" : "outline"
					}
					size="sm"
					className="shrink-0 max-lg:h-11 max-lg:justify-start lg:px-3 @max-[33rem]/library:lg:size-10 @max-[33rem]/library:lg:px-0"
					aria-label={t("gm.library.sortAria")}
					title={sortLabel}
				>
					<ArrowUpDown />
					<span className="lg:@max-[33rem]/library:sr-only">{sortLabel}</span>
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align={wide ? "end" : "start"}>
				<DropdownMenuRadioGroup
					value={search.sort ?? "updated"}
					onValueChange={(value) =>
						setSearch({
							sort:
								value === "name" || value === "portrait" ? value : undefined,
						})
					}
				>
					{sortOptions.map(({ value, label }) => (
						<DropdownMenuRadioItem key={value} value={value}>
							{label}
						</DropdownMenuRadioItem>
					))}
				</DropdownMenuRadioGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);

	const rulePicker = (
		<LibraryRulePicker
			rules={ruleOptions}
			activeRuleId={ruleId ?? ""}
			onSelect={changeRule}
		/>
	);
	const viewControls = (
		<SegmentedControl
			aria-label={t("gm.library.viewAria")}
			value={view}
			onValueChange={(value) =>
				setSearch({ view: value === "wall" ? "wall" : undefined })
			}
			className="shrink-0 bg-surface p-0 ring-1 ring-inset ring-md-outline-variant"
			itemClassName="min-h-10 px-4 text-label-large max-lg:min-h-11 @max-[29rem]/library:w-11 @max-[29rem]/library:px-0"
			options={[
				{
					value: "list",
					label: (
						<>
							<List aria-hidden />
							<span className="@max-[29rem]/library:sr-only">
								{t("gm.library.viewList")}
							</span>
						</>
					),
				},
				{
					value: "wall",
					label: (
						<>
							<LayoutGrid aria-hidden />
							<span className="@max-[29rem]/library:sr-only">
								{t("gm.library.viewWall")}
							</span>
						</>
					),
				},
			]}
		/>
	);
	const searchBar = (
		<InputGroup className="min-w-0 flex-1 rounded-full border-transparent bg-md-surface-container-high max-lg:h-11">
			<InputGroupAddon>
				<Search aria-hidden />
			</InputGroupAddon>
			<InputGroupInput
				ref={searchRef}
				type="search"
				className="min-w-0 max-lg:text-body-large [&::-webkit-search-cancel-button]:hidden"
				value={query}
				maxLength={100}
				onChange={(event) => setQuery(event.target.value)}
				onKeyDown={(event) => {
					if (event.key === "Escape") setQuery("");
				}}
				placeholder={t("gm.library.searchPlaceholder")}
				aria-label={t("gm.library.searchAria")}
				aria-keyshortcuts="/"
			/>
			{query ? (
				<InputGroupAddon>
					<Button
						type="button"
						variant="ghost"
						size="icon-sm"
						className="size-9 max-lg:size-11"
						aria-label={t("gm.library.clearSearch")}
						onClick={() => {
							setQuery("");
							searchRef.current?.focus();
						}}
					>
						<X aria-hidden />
					</Button>
				</InputGroupAddon>
			) : (
				<InputGroupAddon className="hidden @min-[33rem]/library:lg:flex">
					<kbd className="rounded-sm bg-md-on-surface/10 px-2 py-0.5 font-sans text-label-medium">
						/
					</kbd>
				</InputGroupAddon>
			)}
		</InputGroup>
	);
	const showCount = Boolean(search.q || activeFolderCount);
	const title = wide ? scopeTitle : t("gm.library.title");
	return (
		<AdminWorkbench>
			{!wide && search.detail && inspector ? (
				<div ref={showDetailFromTop} className="scroll-mt-4">
					{inspector}
				</div>
			) : (
				<div className="flex min-w-0 gap-3 lg:h-[calc(100dvh-2.5rem)] lg:min-h-96 xl:gap-4">
					{wide ? (
						<LibraryNavigation>
							{rulePicker}
							{folders}
						</LibraryNavigation>
					) : null}
					<section
						aria-label={t("gm.library.title")}
						className="@container/library flex min-h-0 min-w-0 flex-1 flex-col gap-3"
					>
						<header className="flex min-w-0 flex-col gap-2 lg:gap-3">
							<div className="flex min-w-0 items-center justify-between gap-2 lg:pl-1">
								<div className="flex min-w-0 items-baseline gap-2">
									<h1
										className="truncate text-headline-small-emph @min-[45rem]/library:text-headline-medium-emph"
										title={title}
									>
										{title}
									</h1>
									{wide && showCount ? (
										<span
											role="status"
											className="shrink-0 text-label-large tabular-nums text-foreground-muted"
										>
											{t("gm.library.count", { count: library.total })}
										</span>
									) : null}
								</div>
								<div className="flex shrink-0 items-center gap-2 [&_button]:min-h-11">
									{canImport ? (
										<Button
											type="button"
											variant="tertiarySoft"
											size="sm"
											className="gm-import-action @max-[32rem]/library:gap-1 @max-[32rem]/library:px-2 @max-[20rem]/library:[&_svg]:hidden"
											onClick={() => {
												setImportTargetId(null);
												setImportOpen(true);
											}}
											aria-label={t("gm.library.import")}
											title={t("gm.library.import")}
										>
											<Upload />
											<span className="@max-[32rem]/library:hidden">
												{t("gm.library.import")}
											</span>
											<span className="@min-[32rem]/library:hidden">
												{t("gm.library.importShort")}
											</span>
										</Button>
									) : null}
									<Button
										type="button"
										size="sm"
										onClick={() => setCreateOpen(true)}
									>
										<Plus />
										{t("gm.library.create")}
									</Button>
								</div>
							</div>
							<div className="flex min-w-0 items-center gap-2">
								{searchBar}
								{wide ? (
									<>
										{sort}
										{viewControls}
									</>
								) : null}
							</div>
						</header>
						{!wide ? (
							<fieldset
								aria-label={t("gm.library.foldersAria")}
								className="sticky top-0 z-20 -my-1 flex min-w-0 items-center gap-2 bg-background py-1"
							>
								{rulePicker}
								<Button
									type="button"
									variant={
										activeFolderCount || search.sort ? "tonal" : "outline"
									}
									size="sm"
									className="h-11 px-3"
									onClick={() => setFiltersOpen(true)}
									aria-label={
										activeFolderCount > 0
											? t("gm.library.filtersActive", {
													count: activeFolderCount,
												})
											: t("gm.library.filters")
									}
								>
									<SlidersHorizontal />
									<span className="max-sm:sr-only">
										{t("gm.library.filters")}
									</span>
									{activeFolderCount > 0 ? (
										<span className="tabular-nums">{activeFolderCount}</span>
									) : null}
								</Button>
								{viewControls}
							</fieldset>
						) : null}
						<div
							ref={resultsRef}
							data-scroll
							aria-busy={library.loading}
							className="@container/results min-h-0 min-w-0 flex-1 lg:overflow-y-auto"
						>
							{results}
						</div>
					</section>
					{wide && inspector ? (
						<aside
							key={selectedId}
							data-scroll
							className="max-h-full w-64 shrink-0 self-start overflow-y-auto rounded-xl min-[1152px]:w-72 xl:w-[clamp(18rem,23vw,24rem)]"
						>
							{inspector}
						</aside>
					) : null}
					{!wide ? (
						<Sheet open={filtersOpen} onOpenChange={setFiltersOpen}>
							<SheetContent side="bottom" className="max-h-[85dvh]">
								<SheetHeader>
									<SheetTitle>{t("gm.library.filters")}</SheetTitle>
								</SheetHeader>
								<SheetBody>
									<div className="mb-2 flex items-center justify-between gap-2">
										{sort}
										{showCount ? (
											<Button
												type="button"
												size="sm"
												variant="ghost"
												className="h-11"
												onClick={clearAll}
											>
												{t("gm.library.clearFilters")}
											</Button>
										) : null}
									</div>
									{folders}
								</SheetBody>
							</SheetContent>
						</Sheet>
					) : null}
				</div>
			)}
			<CreateCharacterDialog
				open={createOpen}
				onOpenChange={setCreateOpen}
				fixedRuleId={ruleId}
				defaultKind={search.kind ?? "pc"}
				onCreated={(created) => {
					// 在某个模组的视图里新建，直接归入该模组
					const moduleId =
						search.module && search.module !== "none" ? search.module : null;
					void (
						moduleId
							? api(`/gm/modules/${encodeURIComponent(moduleId)}/characters`, {
									method: "POST",
									body: JSON.stringify({ characterId: created.id }),
								}).catch(() => undefined)
							: Promise.resolve()
					).then(() => openSheet(created.id));
				}}
			/>
			<ImportCharacterSheetDialog
				open={importOpen}
				onOpenChange={(open) => {
					setImportOpen(open);
					if (!open) setImportTargetId(null);
				}}
				onImported={() => void library.reload()}
				updateCharacterId={importTargetId}
				ruleId={ruleId}
			/>
		</AdminWorkbench>
	);
}
