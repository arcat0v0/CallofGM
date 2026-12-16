import type { ContentAttributionDto, ContentEntryDto } from "@cogm/shared";
import { BookOpen } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { EmptyState } from "@/components/shared/empty-state";
import { UnsupportedRule } from "@/components/shared/unsupported-rule";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { List } from "@/components/ui/list";
import { SearchBar } from "@/components/ui/search";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import {
	Sheet,
	SheetBody,
	SheetContent,
	SheetDescription,
	SheetHeader,
	SheetTitle,
} from "@/components/ui/sheet";
import { ContentLanguageToggle, useContentOriginal } from "@/features/preferences/content-language";
import { getActiveLocale, t, useI18nVersion } from "@/i18n";
import { errorText } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { getRuleComponent } from "@/rules/registry";
import {
	fetchContentAttributions,
	searchContentEntries,
} from "./content-api";
import { ContentEntryFields } from "./content-entry-fields";

const PAGE_SIZE = 30;
const ALL_TYPES = "__all__";

function useDebounced<T>(value: T, delayMs: number): T {
	const [debounced, setDebounced] = useState(value);
	useEffect(() => {
		const timer = window.setTimeout(() => setDebounced(value), delayMs);
		return () => window.clearTimeout(timer);
	}, [value, delayMs]);
	return debounced;
}

function useContentAttributions(): ContentAttributionDto[] {
	const [packs, setPacks] = useState<ContentAttributionDto[]>([]);
	useEffect(() => {
		let cancelled = false;
		void fetchContentAttributions()
			.then((items) => {
				if (cancelled) return;
				setPacks(items);
			})
			.catch(() => {
				if (!cancelled) setPacks([]);
			});
		return () => {
			cancelled = true;
		};
	}, []);
	return packs;
}

function EntryDetail({
	entry,
	onClose,
}: {
	entry: ContentEntryDto | null;
	onClose: () => void;
}) {
	const View = entry ? getRuleComponent(entry.ruleId)?.contentEntryView : null;
	return (
		<Sheet open={entry !== null} onOpenChange={(open) => !open && onClose()}>
			<SheetContent side="right" className="w-full sm:max-w-lg">
				{entry ? (
					<>
						<SheetHeader>
							<SheetTitle className="font-sans text-title-large-emph">
								{entry.name}
							</SheetTitle>
							<SheetDescription>
								{entry.nameAlt ?? t("contentLibrary.entryDescription")}
							</SheetDescription>
						</SheetHeader>
						<SheetBody className="flex flex-col gap-4">
							{entry.imgUrl ? (
								<img
									src={entry.imgUrl}
									alt={entry.name}
									className="bg-md-surface-container max-h-72 w-full rounded-xl object-contain"
								/>
							) : null}
							<div className="flex flex-wrap items-center gap-1.5">
								<Badge variant="soft" size="sm" className="bg-md-tertiary-container text-md-on-tertiary-container">
									{entry.type}
								</Badge>
								{entry.tags.map((tag) => (
									<Badge key={tag} variant="soft" size="sm">
										{tag}
									</Badge>
								))}
							</div>
							{View ? (
								<View entry={entry} />
							) : (
								<ContentEntryFields data={entry.data} />
							)}
						</SheetBody>
					</>
				) : null}
			</SheetContent>
		</Sheet>
	);
}

/**
 * 通用资料库：搜索 + 类型筛选 + 列表 + 详情抽屉。
 * 条目详情由规则的 RuleComponent.contentEntryView 渲染，缺省为字段表。
 * 桌面与移动端共用同一布局（抽屉在窄屏全宽）。
 */
function ContentLibrary({
	ruleId,
	className,
}: {
	ruleId: string;
	className?: string;
}) {
	useI18nVersion();
	const [query, setQuery] = useState("");
	const original = useContentOriginal();
	const [type, setType] = useState(ALL_TYPES);
	const [items, setItems] = useState<ContentEntryDto[]>([]);
	const [nextCursor, setNextCursor] = useState<string | null>(null);
	const [loading, setLoading] = useState(true);
	const [failed, setFailed] = useState<string | null>(null);
	const [selected, setSelected] = useState<ContentEntryDto | null>(null);
	const q = useDebounced(query, 250);
	const packs = useContentAttributions();
	const types = useMemo(() => [
		...new Set(packs
			.filter((pack) => pack.ruleId === ruleId && pack.kind === "content")
			.flatMap((pack) => pack.entryTypes)),
	].sort(), [packs, ruleId]);
	const lang = getActiveLocale();
	const hasOverlay = packs.some((pack) =>
		pack.ruleId === ruleId && pack.kind === "language-overlay" &&
		pack.language.toLowerCase() === lang.toLowerCase(),
	);
	const typeFilter = type === ALL_TYPES ? undefined : type;

	useEffect(() => {
		let cancelled = false;
		setLoading(true);
		setFailed(null);
		void searchContentEntries({
			ruleId,
			type: typeFilter,
			q,
			lang,
			original,
			limit: PAGE_SIZE,
		})
			.then((page) => {
				if (cancelled) return;
				setItems(page.items);
				setNextCursor(page.nextCursor);
			})
			.catch((error) => {
				if (!cancelled) setFailed(errorText(error, "contentLibrary.loadFailed"));
			})
			.finally(() => {
				if (!cancelled) setLoading(false);
			});
		return () => {
			cancelled = true;
		};
	}, [ruleId, typeFilter, q, lang, original]);

	const loadMore = useCallback(async () => {
		if (!nextCursor) return;
		setLoading(true);
		try {
			const page = await searchContentEntries({
				ruleId,
				type: typeFilter,
				q,
				lang,
				original,
				cursor: nextCursor,
				limit: PAGE_SIZE,
			});
			setItems((current) => [...current, ...page.items]);
			setNextCursor(page.nextCursor);
		} catch (error) {
			setFailed(errorText(error, "contentLibrary.loadFailed"));
		} finally {
			setLoading(false);
		}
	}, [ruleId, typeFilter, q, lang, nextCursor, original]);

	const typeOptions = useMemo(
		() => [
			{ value: ALL_TYPES, label: t("contentLibrary.allTypes") },
			...types.map((value) => ({ value, label: value })),
		],
		[types],
	);

	if (!getRuleComponent(ruleId)) return <UnsupportedRule ruleId={ruleId} />;

	return (
		<section
			aria-label={t("contentLibrary.title")}
			className={cn("flex min-h-0 flex-col gap-3", className)}
		>
			<div className="flex flex-col gap-2 sm:flex-row">
				<SearchBar
					className="flex-1"
					label={t("contentLibrary.search")}
					value={query}
					onChange={(event) => setQuery(event.target.value)}
					onInput={(event) => setQuery(event.currentTarget.value)}
				/>
				{types.length > 1 ? (
					<Select value={type} onValueChange={setType}>
						<SelectTrigger
							aria-label={t("contentLibrary.typeFilter")}
							className="sm:w-44"
						>
							<SelectValue />
						</SelectTrigger>
						<SelectContent position="popper">
							{typeOptions.map((option) => (
								<SelectItem key={option.value} value={option.value}>
									{option.label}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				) : null}
				{hasOverlay ? <ContentLanguageToggle disabled={loading} /> : null}
			</div>

			{failed ? (
				<p role="alert" className="text-danger text-body-medium">
					{failed}
				</p>
			) : null}

			{items.length === 0 && !loading && !failed ? (
				<EmptyState
					icon={BookOpen}
					title={t("contentLibrary.emptyTitle")}
					description={
						q.trim()
							? t("contentLibrary.emptySearch")
							: t("contentLibrary.emptyDescription")
					}
				/>
			) : (
				<List
					aria-busy={loading}
					aria-label={t("contentLibrary.results")}
					className="min-h-0 flex-1 overflow-y-auto"
				>
					{items.map((entry) => (
						<li key={`${entry.packId}/${entry.entryId}`}>
							<button
								type="button"
								onClick={() => setSelected(entry)}
								className="bg-md-surface-container hover:bg-md-surface-container-high focus-visible:ring-focus-ring flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset"
							>
								{entry.imgUrl ? (
									<img
										src={entry.imgUrl}
										alt=""
										className="bg-md-surface-container-high size-10 shrink-0 rounded-lg object-cover"
									/>
								) : null}
								<span className="flex min-w-0 flex-1 flex-col">
									<span className="text-md-on-surface truncate text-body-large">
										{entry.name}
									</span>
									{entry.nameAlt ? (
										<span className="text-md-on-surface-variant truncate text-body-small">
											{entry.nameAlt}
										</span>
									) : null}
								</span>
								<Badge variant="soft" size="sm" className="bg-md-tertiary-container text-md-on-tertiary-container">
									{entry.type}
								</Badge>
							</button>
						</li>
					))}
				</List>
			)}

			{nextCursor ? (
				<Button
					type="button"
					variant="outline"
					size="sm"
					disabled={loading}
					onClick={() => void loadMore()}
				>
					{loading ? t("common.loading") : t("contentLibrary.loadMore")}
				</Button>
			) : null}

			<EntryDetail entry={selected} onClose={() => setSelected(null)} />
		</section>
	);
}

export { ContentLibrary };
