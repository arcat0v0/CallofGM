import type {
	ModuleDto,
	ModuleSummaryDto,
	ModuleThemeOption,
} from "@cogm/shared";
import {
	createFileRoute,
	useNavigate,
	useRouterState,
} from "@tanstack/react-router";
import { Package, Plus, Search, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import {
	InputGroup,
	InputGroupAddon,
	InputGroupInput,
} from "@/components/ui/input-group";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import {
	AdminLibraryHeader,
	AdminWorkbench,
} from "@/features/gm-admin/admin-workbench";
import { CreateModuleDialog } from "@/features/gm-admin/dialogs/create-module-dialog";
import {
	type EnrichedModule,
	enrichModules,
	filterAndSortModules,
	type ModulesSearch,
	type ModulesSort,
	parseModulesSearch,
} from "@/features/gm-modules/module-model";
import {
	ModuleGallery,
	ModuleGallerySkeleton,
	ModuleLedger,
} from "@/features/gm-modules/module-results";
import { ModuleToolbar } from "@/features/gm-modules/module-sidebar";
import { t, useI18nVersion } from "@/i18n";
import { api, fetchAllPages } from "@/lib/api";
import { backParam, currentRouterHref } from "@/lib/back-navigation";
import { errorText } from "@/lib/errors";
import { requireGmAuth } from "@/lib/identity";
import { useRuleOptions } from "@/lib/rules-api";
import { listModuleThemes } from "@/themes/themes-api";

export const Route = createFileRoute("/gm/modules")({
	validateSearch: (search: Record<string, unknown>): ModulesSearch =>
		parseModulesSearch(search),
	beforeLoad: requireGmAuth,
	component: GmModulesPage,
});

function isTypingTarget(target: EventTarget | null) {
	return (
		target instanceof HTMLElement &&
		(target.isContentEditable ||
			["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
	);
}

function GmModulesPage() {
	useI18nVersion();
	const search = Route.useSearch();
	const navigate = useNavigate({ from: Route.fullPath });
	const currentHref = useRouterState({ select: currentRouterHref });
	const backFrom = backParam(currentHref, "/gm/modules");
	const { rules } = useRuleOptions();
	const ruleIds = useMemo(() => rules.map((rule) => rule.id), [rules]);

	const [modules, setModules] = useState<ModuleDto[]>([]);
	const [themes, setThemes] = useState<ModuleThemeOption[]>([]);
	const [summaries, setSummaries] = useState<ModuleSummaryDto[]>([]);
	const [loading, setLoading] = useState(true);
	const [loadError, setLoadError] = useState<unknown>(null);

	const [query, setQuery] = useState(search.q ?? "");
	const [createOpen, setCreateOpen] = useState(false);
	const [deleteTarget, setDeleteTarget] = useState<EnrichedModule | null>(null);
	const [themeTarget, setThemeTarget] = useState<EnrichedModule | null>(null);
	const [themeDraft, setThemeDraft] = useState<string>("default");
	const [themeSaving, setThemeSaving] = useState(false);
	const searchRef = useRef<HTMLInputElement>(null);

	const view = search.view ?? "gallery";
	const currentSort: ModulesSort = search.sort ?? "updated";

	const setSearch = useCallback(
		(patch: Partial<ModulesSearch>, replace = true) =>
			void navigate({
				search: (prev: ModulesSearch) => ({ ...prev, ...patch }),
				replace,
			}),
		[navigate],
	);

	const reload = useCallback(async () => {
		setLoading(true);
		setLoadError(null);
		try {
			const [nextModules, nextSummaries] = await Promise.all([
				fetchAllPages<ModuleDto>("/gm/modules"),
				api<ModuleSummaryDto[]>("/gm/modules/summaries"),
			]);
			setModules(nextModules);
			setSummaries(Array.isArray(nextSummaries) ? nextSummaries : []);
		} catch (error) {
			setLoadError(error);
			toast.error(errorText(error, "gm.modules.loadFailed"));
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		void reload();
		void listModuleThemes()
			.then((list) => setThemes(Array.isArray(list) ? list : []))
			.catch(() => undefined);
	}, [reload]);

	// 搜索输入防抖后同步 URL
	useEffect(() => {
		const handle = window.setTimeout(() => {
			const next = query.trim() || undefined;
			if (next !== search.q) setSearch({ q: next });
		}, 180);
		return () => window.clearTimeout(handle);
	}, [query, search.q, setSearch]);

	// 键盘快捷键：/ 聚焦搜索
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
			if (event.key === "/" && !isTypingTarget(event.target)) {
				event.preventDefault();
				searchRef.current?.focus();
			}
		}
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, []);

	const enriched = useMemo(
		() => enrichModules(modules, summaries, themes),
		[modules, summaries, themes],
	);
	const visible = useMemo(
		() => filterAndSortModules(enriched, search),
		[enriched, search],
	);

	const hasFilters = Boolean(search.rule || search.status);

	const clearAll = () => {
		setQuery("");
		setSearch({ rule: undefined, status: undefined, q: undefined });
	};

	const setSortValue = (value: ModulesSort) =>
		setSearch({
			sort: value === "updated" ? undefined : value,
		});

	async function commitTheme() {
		if (!themeTarget) return;
		setThemeSaving(true);
		try {
			await api(`/gm/modules/${encodeURIComponent(themeTarget.module.id)}`, {
				method: "PATCH",
				body: JSON.stringify({
					themeId: themeDraft === "default" ? null : themeDraft,
				}),
			});
			toast.success(t("gm.modules.themeUpdated"));
			setThemeTarget(null);
			await reload();
		} catch (error) {
			toast.error(errorText(error, "gm.modules.themeUpdateFailed"));
		} finally {
			setThemeSaving(false);
		}
	}

	const resultProps = {
		items: visible,
		from: backFrom,
		onOpenTheme: (entry: EnrichedModule) => {
			setThemeTarget(entry);
			setThemeDraft(entry.module.themeId ?? "default");
		},
		onDelete: setDeleteTarget,
	};

	const results =
		loadError && modules.length === 0 ? (
			<EmptyState
				icon={Package}
				title={errorText(loadError, "gm.modules.loadFailed")}
				action={
					<Button
						type="button"
						variant="outline"
						size="sm"
						onClick={() => void reload()}
					>
						{t("gm.library.retry")}
					</Button>
				}
				className="rounded-t-none rounded-b-xl bg-surface [&_button]:max-lg:h-11"
			/>
		) : loading && modules.length === 0 ? (
			<ModuleGallerySkeleton />
		) : modules.length === 0 ? (
			<EmptyState
				icon={Package}
				title={t("gm.modules.empty")}
				description={t("gm.modules.emptyHint")}
				action={
					<Button
						type="button"
						variant="tertiarySoft"
						size="sm"
						onClick={() => setCreateOpen(true)}
					>
						<Plus />
						{t("gm.modules.new")}
					</Button>
				}
				className="rounded-t-none rounded-b-xl bg-surface [&_button]:max-lg:h-11"
			/>
		) : visible.length === 0 ? (
			<EmptyState
				icon={Search}
				title={t("gm.modules.noResultsTitle")}
				action={
					<div className="flex flex-wrap justify-center gap-2">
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
						{hasFilters ? (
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
				className="rounded-t-none rounded-b-xl bg-surface [&_button]:max-lg:h-11"
			/>
		) : view === "ledger" ? (
			<ModuleLedger
				{...resultProps}
				sort={currentSort}
				onChangeSort={setSortValue}
			/>
		) : (
			<ModuleGallery {...resultProps} />
		);

	return (
		<AdminWorkbench>
			<div className="flex min-w-0 flex-col gap-4">
				<AdminLibraryHeader
					title={t("gm.modules.scopeRoot")}
					search={
						<InputGroup>
							<InputGroupAddon>
								<Search aria-hidden />
							</InputGroupAddon>
							<InputGroupInput
								ref={searchRef}
								type="search"
								value={query}
								maxLength={100}
								onChange={(event) => setQuery(event.target.value)}
								onKeyDown={(event) => {
									if (event.key === "Escape") setQuery("");
								}}
								placeholder={t("gm.modules.searchPlaceholder")}
								aria-label={t("gm.modules.searchAria")}
								aria-keyshortcuts="/"
							/>
						</InputGroup>
					}
					actions={
						<Button type="button" size="sm" onClick={() => setCreateOpen(true)}>
							<Plus aria-hidden />
							{t("gm.modules.new")}
						</Button>
					}
				/>
				<section className="@container min-w-0">
					<ModuleToolbar
						items={enriched}
						ruleIds={ruleIds}
						search={search}
						resultCount={visible.length}
						onChange={setSearch}
					/>
					{results}
				</section>
			</div>

			<CreateModuleDialog
				open={createOpen}
				onOpenChange={setCreateOpen}
				themes={themes}
				onCreated={() => void reload()}
			/>

			<Dialog
				open={themeTarget !== null}
				onOpenChange={(open) => !open && setThemeTarget(null)}
			>
				<DialogContent className="max-w-md">
					<DialogHeader>
						<DialogTitle>{t("gm.modules.themeDialogTitle")}</DialogTitle>
						<DialogDescription className="wrap-anywhere">
							{t("gm.modules.themeDialogDescription", {
								name: themeTarget?.module.name ?? "",
							})}
						</DialogDescription>
					</DialogHeader>
					<Select value={themeDraft} onValueChange={setThemeDraft}>
						<SelectTrigger
							className="w-full"
							aria-label={t("gm.modules.themeAria", {
								name: themeTarget?.module.name ?? "",
							})}
						>
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							<SelectItem value="default">
								{t("gm.modules.themeDefault")}
							</SelectItem>
							{themes.map((theme) => (
								<SelectItem key={theme.id} value={theme.id}>
									{theme.name} ({theme.version})
								</SelectItem>
							))}
						</SelectContent>
					</Select>
					<DialogFooter>
						<Button
							type="button"
							variant="tertiary"
							onClick={() => setThemeTarget(null)}
						>
							{t("common.cancel")}
						</Button>
						<Button
							type="button"
							variant="primary"
							disabled={themeSaving}
							onClick={() => void commitTheme()}
						>
							{t("gm.module.save")}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			<ConfirmDialog
				open={deleteTarget !== null}
				onOpenChange={(open) => !open && setDeleteTarget(null)}
				icon={Trash2}
				confirmIcon={Trash2}
				title={t("gm.modules.deleteTitle")}
				description={t("gm.modules.deleteDescription")}
				confirmLabel={t("gm.modules.deleteConfirm")}
				onConfirm={() => {
					const target = deleteTarget;
					setDeleteTarget(null);
					if (!target) return;
					void api(`/gm/modules/${encodeURIComponent(target.module.id)}`, {
						method: "DELETE",
					})
						.then(() => reload())
						.catch((error) =>
							toast.error(errorText(error, "gm.modules.deleteFailed")),
						);
				}}
			/>
		</AdminWorkbench>
	);
}
