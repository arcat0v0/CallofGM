import type { GmCharacterLibraryItemDto } from "@cogm/shared";
import { ChevronRight } from "lucide-react";
import { useEffect, useRef } from "react";
import { t } from "@/i18n";
import { mediaVariantUrl } from "@/lib/api";
import { cn } from "@/lib/utils";
import { formatUpdated } from "./library-model";
import { PortraitFrame } from "./portrait-frame";

type ResultsProps = {
	items: GmCharacterLibraryItemDto[];
	selectedId: string | null;
	onSelect: (id: string) => void;
	onOpen: (id: string) => void;
	hasMore: boolean;
	loadingMore: boolean;
	onLoadMore: () => void;
};

export function CharacterKindBadge({
	kind,
	className,
}: {
	kind: GmCharacterLibraryItemDto["kind"];
	className?: string;
}) {
	return (
		<span
			className={cn(
				"inline-flex min-w-10 shrink-0 justify-center rounded-sm px-2 py-0.5 text-label-medium-emph ring-1 ring-inset",
				kind === "npc"
					? "bg-md-tertiary-container text-md-on-tertiary-container ring-md-tertiary/35"
					: "bg-segment text-segment-foreground ring-md-secondary/40",
				className,
			)}
		>
			{kind === "npc" ? t("gm.library.kindNpc") : t("gm.library.kindPc")}
		</span>
	);
}

export function ModulesText({ item }: { item: GmCharacterLibraryItemDto }) {
	const first = item.modules[0];
	return (
		<span
			className="flex min-w-0 items-center gap-1"
			title={item.modules.map((module) => module.name).join("、")}
		>
			<span className="truncate">
				{first?.name ?? t("gm.library.unlinked")}
			</span>
			{item.modules.length > 1 ? (
				<span className="shrink-0 tabular-nums">
					{t("gm.library.moreModules", { count: item.modules.length - 1 })}
				</span>
			) : null}
		</span>
	);
}

function OwnerText({ item }: { item: GmCharacterLibraryItemDto }) {
	return (
		<span className="shrink-0" title={item.ownerName ?? undefined}>
			{item.ownedByMe
				? t("gm.library.ownerMine")
				: t("gm.library.ownerPlayers")}
		</span>
	);
}

function updatedLabel(item: GmCharacterLibraryItemDto) {
	return t("gm.library.updatedAt", { time: formatUpdated(item.updatedAt) });
}

/** 列表底部哨兵：进入视口时加载下一页 */
function LoadMoreSentinel({
	hasMore,
	loadingMore,
	onLoadMore,
}: Pick<ResultsProps, "hasMore" | "loadingMore" | "onLoadMore">) {
	const ref = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const node = ref.current;
		if (!node || !hasMore || typeof IntersectionObserver === "undefined") {
			return;
		}
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting)) onLoadMore();
			},
			{ rootMargin: "400px" },
		);
		observer.observe(node);
		return () => observer.disconnect();
	}, [hasMore, onLoadMore]);
	if (!hasMore) return null;
	return (
		<div ref={ref} className="flex justify-center py-4">
			<button
				type="button"
				onClick={onLoadMore}
				disabled={loadingMore}
				className="rounded-xs px-3 py-1.5 text-label-large text-md-on-surface-variant outline-none hover:text-md-on-surface focus-visible:ring-2 focus-visible:ring-focus-ring"
			>
				{loadingMore ? t("gm.library.loadingMore") : t("gm.library.loadMore")}
			</button>
		</div>
	);
}

/** 桌面按中栏可用宽度增减归属列，手机将模组和归属收为副行。 */
export function LibraryList(props: ResultsProps) {
	const { items, selectedId, onSelect, onOpen } = props;
	return (
		<div className="isolate overflow-clip rounded-lg-inc bg-md-surface-container-low max-sm:rounded-xl max-sm:bg-surface max-sm:p-2">
			<table className="w-full table-fixed border-separate border-spacing-0 text-left">
				<thead className="sticky top-0 z-10 bg-surface max-lg:top-13 max-sm:hidden">
					<tr className="text-label-medium-emph text-foreground-muted [&>th]:h-9 [&>th]:border-b [&>th]:border-md-outline-variant/60">
						<th scope="col" className="pl-3 @lg/results:pl-4">
							{t("gm.library.colName")}
						</th>
						<th
							scope="col"
							className="w-[27%] @lg/results:w-1/3 @xl/results:w-[29%]"
						>
							{t("gm.library.colModules")}
						</th>
						<th scope="col" className="hidden w-[17%] @xl/results:table-cell">
							{t("gm.library.colOwner")}
						</th>
						<th
							scope="col"
							className="w-22 pr-3 text-right @lg/results:w-24 @lg/results:pr-4"
						>
							{t("gm.library.colUpdated")}
						</th>
					</tr>
				</thead>
				<tbody>
					{items.map((item) => {
						const selected = item.id === selectedId;
						return (
							<tr
								key={item.id}
								data-character-id={item.id}
								aria-selected={selected}
								title={updatedLabel(item)}
								onClick={() => onSelect(item.id)}
								onDoubleClick={() => onOpen(item.id)}
								className={cn(
									"cursor-pointer scroll-mt-9 align-middle text-body-medium motion-safe:transition-colors motion-safe:duration-150 motion-safe:ease-standard-fast-effects max-lg:scroll-mt-24 max-sm:scroll-mt-14 sm:[&:not(:last-child)>td]:border-b sm:[&:not(:last-child)>td]:border-md-outline-variant/35",
									selected
										? "bg-segment/60 text-segment-foreground max-sm:bg-segment"
										: "text-foreground-muted hover:bg-md-surface-container-high focus-within:bg-md-surface-container-high max-sm:odd:bg-md-surface-container-high/70",
								)}
							>
								<td className="relative pr-2 pl-3 max-sm:rounded-lg max-sm:px-2 @lg/results:pl-4">
									{selected ? (
										<span
											aria-hidden
											className="absolute inset-y-2.5 left-1 w-0.5 rounded-full bg-md-secondary max-sm:hidden"
										/>
									) : null}
									<button
										type="button"
										aria-pressed={selected}
										onClick={(event) => {
											event.stopPropagation();
											onSelect(item.id);
										}}
										className="flex min-h-16 w-full min-w-0 items-center gap-3 rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-focus-ring sm:min-h-11 sm:gap-2"
									>
										<PortraitFrame
											name={item.name}
											src={
												item.portraitAssetId
													? mediaVariantUrl(item.portraitAssetId, "thumb")
													: null
											}
											className="sm:size-8 sm:text-title-small-emph"
										/>
										<span className="flex min-w-0 flex-1 flex-col gap-1">
											<span className="flex min-w-0 items-center gap-2 sm:gap-1.5">
												<span
													className={cn(
														"truncate text-title-medium-emph sm:text-title-small-emph",
														!selected && "text-foreground",
													)}
													title={item.name}
												>
													{item.name}
												</span>
												<CharacterKindBadge
													kind={item.kind}
													className="sm:min-w-0 sm:rounded-xs sm:px-1.5 sm:py-0 sm:text-label-small-emph"
												/>
											</span>
											<span className="flex min-w-0 items-center gap-1.5 sm:hidden">
												<ModulesText item={item} />
												<span aria-hidden>·</span>
												<OwnerText item={item} />
											</span>
										</span>
										<ChevronRight
											aria-hidden
											className={cn(
												"size-5 shrink-0 sm:hidden",
												!selected && "text-md-tertiary",
											)}
										/>
									</button>
								</td>
								<td className="pr-2 max-sm:hidden">
									<ModulesText item={item} />
								</td>
								<td className="hidden truncate pr-2 sm:@xl/results:table-cell">
									<OwnerText item={item} />
								</td>
								<td className="pr-3 text-right text-body-small whitespace-nowrap tabular-nums max-sm:hidden @lg/results:pr-4">
									{formatUpdated(item.updatedAt)}
								</td>
							</tr>
						);
					})}
				</tbody>
			</table>
			<LoadMoreSentinel {...props} />
		</div>
	);
}

/** 路由已将无立绘的人物排在末尾，保持 DOM 顺序与方向键选择一致。 */
export function LibraryWall(props: ResultsProps) {
	const { items, selectedId, onSelect, onOpen } = props;
	const firstWithoutArt = items.findIndex((item) => !item.portraitAssetId);
	return (
		<div className="p-1 max-sm:p-2">
			<ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,8.5rem),1fr))] gap-3 max-sm:gap-2">
				{items.map((item, index) => {
					const selected = item.id === selectedId;
					return (
						<li key={item.id} className="contents">
							{firstWithoutArt > 0 && index === firstWithoutArt ? (
								<h3 className="col-span-full mt-2 flex items-center gap-3 text-label-large text-foreground-muted">
									{t("gm.library.noPortraitGroup")}
									<span className="tabular-nums">{items.length - index}</span>
									<span
										aria-hidden
										className="h-px flex-1 bg-md-outline-variant/60"
									/>
								</h3>
							) : null}
							<div
								data-character-id={item.id}
								className="min-w-0 scroll-my-1 max-lg:scroll-mt-14"
							>
								<button
									type="button"
									aria-pressed={selected}
									title={updatedLabel(item)}
									onClick={() => onSelect(item.id)}
									onDoubleClick={() => onOpen(item.id)}
									className={cn(
										"relative flex h-full w-full min-w-0 items-center overflow-hidden text-left outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring motion-safe:transition-colors motion-safe:duration-150 motion-safe:ease-standard-fast-effects",
										item.portraitAssetId
											? "rounded-lg-inc"
											: "min-h-14 gap-2 rounded-md p-2",
										selected
											? "bg-segment text-segment-foreground ring-2 ring-md-secondary"
											: "bg-md-surface-container-low hover:bg-surface hover:ring-1 hover:ring-md-outline-variant",
									)}
								>
									<WallContent item={item} selected={selected} />
								</button>
							</div>
						</li>
					);
				})}
			</ul>
			<LoadMoreSentinel {...props} />
		</div>
	);
}

function WallContent({
	item,
	selected,
}: {
	item: GmCharacterLibraryItemDto;
	selected: boolean;
}) {
	const portrait = item.portraitAssetId;
	return (
		<>
			<PortraitFrame
				name={item.name}
				src={portrait ? mediaVariantUrl(portrait, "thumb") : null}
				size={portrait ? "tile" : "thumb"}
				className={portrait ? "rounded-none" : "size-8 text-title-small-emph"}
			/>
			{portrait ? (
				<CharacterKindBadge
					kind={item.kind}
					className="absolute top-2.5 left-2.5"
				/>
			) : null}
			<span
				className={cn(
					"flex min-w-0 flex-1 flex-col gap-0.5",
					portrait &&
						"absolute inset-x-0 bottom-0 bg-linear-to-t via-60% to-transparent px-2.5 pt-10 pb-2",
					portrait &&
						(selected
							? "from-segment via-segment/95"
							: "from-surface via-surface/95"),
				)}
			>
				<span className="truncate text-title-small-emph" title={item.name}>
					{item.name}
				</span>
				<span
					className={cn(
						"flex min-w-0 items-center gap-1.5 text-body-small",
						!selected && "text-foreground-muted",
					)}
				>
					{!portrait ? (
						<CharacterKindBadge
							kind={item.kind}
							className="min-w-0 rounded-xs px-1 py-0 text-label-small-emph"
						/>
					) : null}
					<ModulesText item={item} />
					<span className="sr-only">
						<OwnerText item={item} />
					</span>
				</span>
			</span>
		</>
	);
}
