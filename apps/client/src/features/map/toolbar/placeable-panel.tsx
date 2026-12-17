import { ChevronDown, ChevronUp, LocateFixed, Search } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { levelOfDoc, type MapPoint, sceneLevelExists } from "@cogm/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
	InputGroup,
	InputGroupAddon,
	InputGroupInput,
} from "@/components/ui/input-group";
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { t, useI18nVersion } from "@/i18n";
import { cn } from "@/lib/utils";
import { type ViewState, clampView, sceneToScreen } from "../engine/view";
import type { MapSession } from "../map-session";
import { useCollectionVersion } from "../scene-tools/use-observable";
import { PalettePanel } from "./palette-panel";
import {
	collectPlaceables,
	filterPlaceables,
	isPlaceableKindHidden,
	locateFocusPoint,
	normalizePlaceableLevelFilter,
	PLACEABLE_KINDS,
	type PlaceableFilterOptions,
	type PlaceableHiddenFilter,
	type PlaceableItem,
	type PlaceableKindFilter,
	type PlaceableLevelFilter,
	type PlaceableLockedFilter,
	type PlaceableRect,
	PLACEABLE_PROPERTY_OPTIONS,
	panelOverlayInset,
	placeablePoint,
	readPlaceableDocs,
} from "./placeable-search";
import { useHiddenLayers } from "./use-toolbar";

const PAGE_SIZE = 60;

interface DirectoryProps {
	session: MapSession;
	onLocate?: (point: MapPoint, covered: boolean) => void;
}

function isFiniteRect(rect: PlaceableRect | undefined): rect is PlaceableRect {
	return (
		rect !== undefined &&
		Number.isFinite(rect.x) &&
		Number.isFinite(rect.y) &&
		Number.isFinite(rect.width) &&
		Number.isFinite(rect.height)
	);
}

function readViewportRect(session: MapSession): PlaceableRect | null {
	const engine = session.engine;
	if (typeof engine.viewInfo !== "function") return null;
	try {
		const rect = engine.viewInfo()?.visible;
		return isFiniteRect(rect) ? rect : null;
	} catch {
		return null;
	}
}

function useViewportVisibleRect(
	session: MapSession,
	active: boolean,
): PlaceableRect | null {
	const [visible, setVisible] = useState<PlaceableRect | null>(() =>
		active ? readViewportRect(session) : null,
	);
	useEffect(() => {
		if (!active) {
			setVisible(null);
			return;
		}
		setVisible(readViewportRect(session));
		return session.engine.events.on("viewport", (info) => {
			const rect = info?.visible;
			setVisible(isFiniteRect(rect) ? rect : readViewportRect(session));
		});
	}, [session, active]);
	if (!active) return null;
	return visible ?? readViewportRect(session);
}

export function PlaceableDirectory({ session, onLocate }: DirectoryProps) {
	useI18nVersion();
	const version = useCollectionVersion(session, ...PLACEABLE_KINDS);
	const hiddenLayers = useHiddenLayers(session);
	const [tab, setTab] = useState("find");
	const [query, setQuery] = useState("");
	const [kind, setKind] = useState<PlaceableKindFilter>("all");
	const [levelFilter, setLevelFilter] = useState<PlaceableLevelFilter>("current");
	const [advancedOpen, setAdvancedOpen] = useState(false);
	const [viewportOnly, setViewportOnly] = useState(false);
	const [hiddenFilter, setHiddenFilter] = useState<PlaceableHiddenFilter>("any");
	const [lockedFilter, setLockedFilter] = useState<PlaceableLockedFilter>("any");
	const [propertyFilter, setPropertyFilter] = useState("any");
	const [limit, setLimit] = useState(PAGE_SIZE);
	const advancedPanelId = useId();
	const [selectedKeys, setSelectedKeys] = useState<ReadonlySet<string>>(
		() => new Set(),
	);
	const [feedback, setFeedback] = useState("");
	const containerRef = useRef<HTMLDivElement>(null);
	const config = session.store.getMapConfig();
	const levels = config?.levels ?? [];
	const effectiveLevel = normalizePlaceableLevelFilter(levelFilter, levels);
	const visibleRect = useViewportVisibleRect(session, viewportOnly);
	const items = useMemo(
		() =>
			collectPlaceables(session.store, hiddenLayers, {
				level: effectiveLevel,
			}),
		[session, hiddenLayers, effectiveLevel, version, config],
	);
	const filterOptions = useMemo<PlaceableFilterOptions>(
		() => ({
			hidden: hiddenFilter,
			locked: lockedFilter,
			property: kind === "all" ? "any" : propertyFilter,
			visibleRect: viewportOnly ? visibleRect : null,
		}),
		[
			hiddenFilter,
			lockedFilter,
			kind,
			propertyFilter,
			viewportOnly,
			visibleRect,
		],
	);
	const filtered = useMemo(
		() => filterPlaceables(items, query, kind, filterOptions),
		[items, query, kind, filterOptions],
	);
	const filteredKeys = useMemo(
		() => new Set(filtered.map((item) => item.key)),
		[filtered],
	);
	useEffect(() => {
		setSelectedKeys((previous) => {
			if (previous.size === 0) return previous;
			let changed = false;
			const next = new Set<string>();
			for (const key of previous) {
				if (filteredKeys.has(key)) next.add(key);
				else changed = true;
			}
			return changed ? next : previous;
		});
	}, [filteredKeys]);
	if (!session.store.permissions.isGm) return null;
	const visible = filtered.slice(0, limit);
	const remaining = filtered.length - visible.length;
	const propertyOptions =
		kind === "all" ? [] : PLACEABLE_PROPERTY_OPTIONS[kind];
	const advancedFilterCount =
		(hiddenFilter === "any" ? 0 : 1) +
		(lockedFilter === "any" ? 0 : 1) +
		(kind !== "all" && propertyFilter !== "any" ? 1 : 0) +
		(viewportOnly ? 1 : 0);
	const anyFilterActive =
		query.trim().length > 0 ||
		kind !== "all" ||
		effectiveLevel !== "current" ||
		advancedFilterCount > 0;

	function resetFilters() {
		setQuery("");
		setKind("all");
		setLevelFilter("current");
		setAdvancedOpen(false);
		setViewportOnly(false);
		setHiddenFilter("any");
		setLockedFilter("any");
		setPropertyFilter("any");
		setLimit(PAGE_SIZE);
		setFeedback("");
	}

	function toggleSelection(key: string, selected: boolean) {
		setSelectedKeys((current) => {
			const next = new Set(current);
			if (selected) next.add(key);
			else next.delete(key);
			return next;
		});
	}

	function dropSelection(keys: readonly string[]) {
		if (keys.length === 0) return;
		const drop = new Set(keys);
		setSelectedKeys((current) => {
			const next = new Set(current);
			for (const key of drop) next.delete(key);
			return next;
		});
	}

	function locate(item: PlaceableItem) {
		const { engine, store } = session;
		if (engine.isDestroyed || !store.permissions.isGm) {
			setFeedback(t("map.placeables.locateUnavailable"));
			return;
		}
		const currentConfig = store.getMapConfig();
		if (!currentConfig) {
			setFeedback(t("map.placeables.locateUnavailable"));
			return;
		}
		if (isPlaceableKindHidden(item.kind, engine.getHiddenLayers())) {
			setFeedback(t("map.placeables.locateUnavailable"));
			return;
		}
		const doc = readPlaceableDocs(store, item.kind).find(
			(candidate) => candidate.id === item.id,
		);
		if (!doc) {
			setFeedback(t("map.placeables.locateUnavailable"));
			return;
		}
		const point = placeablePoint(item.kind, doc, currentConfig.grid.size);
		if (!point) {
			setFeedback(t("map.placeables.locateUnavailable"));
			return;
		}
		const docLevel = levelOfDoc(currentConfig, doc);
		const rawLevel = store.getLevelId?.() ?? null;
		const currentLevel = sceneLevelExists(currentConfig, rawLevel)
			? rawLevel
			: null;
		if (docLevel !== currentLevel) {
			if (!store.setLevelId) {
				setFeedback(t("map.placeables.locateUnavailable"));
				return;
			}
			store.setLevelId(docLevel);
		}
		const scale = engine.getView().scale;
		const panelElement =
			containerRef.current?.closest('[data-slot="scene-tool-panel"]') ??
			containerRef.current;
		const panelRect = panelElement?.getBoundingClientRect();
		const canvasRect = engine.canvas?.getBoundingClientRect();
		const inset =
			panelRect && canvasRect
				? panelOverlayInset(panelRect, canvasRect)
				: { left: 0, bottom: 0 };
		const focusCenter = locateFocusPoint(point, scale, inset);
		engine.focusOn(focusCenter, { scale });
		let covered = false;
		if (
			canvasRect &&
			canvasRect.width > 0 &&
			canvasRect.height > 0 &&
			Number.isFinite(scale) &&
			scale > 0 &&
			engine.canvasBounds
		) {
			const viewport = { width: canvasRect.width, height: canvasRect.height };
			const clamped: ViewState = clampView(
				{ center: focusCenter, scale },
				viewport,
				engine.canvasBounds,
			);
			const target = sceneToScreen(point, clamped, viewport);
			const insidePanel =
				!!panelRect &&
				panelRect.width > 0 &&
				panelRect.height > 0 &&
				target.x >= panelRect.left - canvasRect.left &&
				target.x <= panelRect.right - canvasRect.left &&
				target.y >= panelRect.top - canvasRect.top &&
				target.y <= panelRect.bottom - canvasRect.top;
			const outsideCanvas =
				target.x < 0 ||
				target.x > viewport.width ||
				target.y < 0 ||
				target.y > viewport.height;
			covered = insidePanel || outsideCanvas;
		}
		onLocate?.(point, covered);
		setFeedback(
			t(
				covered
					? "map.placeables.locatedNearEdge"
					: "map.placeables.located",
				{ name: item.title },
			),
		);
	}

	return (
		<div ref={containerRef} className="flex min-h-0 min-w-0 flex-col gap-2">
			<p className="text-md-on-surface-variant text-label-small">
				{t("map.placeables.hint")}
			</p>
			<InputGroup className="h-10 shrink-0">
				<InputGroupAddon>
					<Search />
				</InputGroupAddon>
				<InputGroupInput
					type="search"
					value={query}
					aria-label={t("map.placeables.search")}
					placeholder={t("map.placeables.search")}
					onInput={(event) => {
						setQuery(event.currentTarget.value);
						setLimit(PAGE_SIZE);
					}}
				/>
			</InputGroup>
			<div
				className={cn(
					"grid min-w-0 gap-2",
					levels.length > 0 ? "grid-cols-2" : "grid-cols-1",
				)}
			>
				<Select
					value={kind}
					onValueChange={(value) => {
						setKind(value as PlaceableKindFilter);
						setPropertyFilter("any");
						setLimit(PAGE_SIZE);
					}}
				>
					<SelectTrigger aria-label={t("map.placeables.kindFilter")}>
						<SelectValue />
					</SelectTrigger>
					<SelectContent data-scheme-island="dark">
						<SelectGroup>
							<SelectItem value="all">{t("map.placeables.allKinds")}</SelectItem>
							{PLACEABLE_KINDS.map((entry) => (
								<SelectItem key={entry} value={entry}>
									{t(`map.placeables.kind.${entry}`)}
								</SelectItem>
							))}
						</SelectGroup>
					</SelectContent>
				</Select>
				{levels.length > 0 ? (
					<Select
						value={effectiveLevel}
						onValueChange={(value) => {
							setLevelFilter(value as PlaceableLevelFilter);
							setLimit(PAGE_SIZE);
						}}
					>
						<SelectTrigger aria-label={t("map.placeables.levelFilter")}>
							<SelectValue />
						</SelectTrigger>
						<SelectContent data-scheme-island="dark">
							<SelectGroup>
								<SelectItem value="current">{t("map.level.current")}</SelectItem>
								<SelectItem value="all">{t("map.placeables.allLevels")}</SelectItem>
								<SelectItem value="ground">{t("map.level.ground")}</SelectItem>
								{levels.map((level) => (
									<SelectItem key={level.id} value={`level:${level.id}`}>
										{level.name}
									</SelectItem>
								))}
							</SelectGroup>
						</SelectContent>
					</Select>
				) : null}
			</div>
			<div className="flex min-w-0 items-center gap-1.5">
				<Button
					type="button"
					size="sm"
					variant="outline"
					className="h-10 min-w-0 flex-1 justify-start gap-1.5 px-3"
					aria-expanded={advancedOpen}
					aria-controls={advancedPanelId}
					onClick={() => setAdvancedOpen((current) => !current)}
				>
					{advancedOpen ? <ChevronUp aria-hidden /> : <ChevronDown aria-hidden />}
					<span className="min-w-0 truncate">
						{t("map.placeables.advancedFilters")}
					</span>
					{advancedFilterCount > 0 ? (
						<Badge variant="soft" tone="accent" size="sm">
							{t("map.placeables.advancedCount", { count: advancedFilterCount })}
						</Badge>
					) : null}
				</Button>
				{anyFilterActive ? (
					<Button
						type="button"
						size="sm"
						variant="text"
						className="h-10 shrink-0 px-2"
						onClick={resetFilters}
					>
						{t("map.placeables.resetFilters")}
					</Button>
				) : null}
			</div>
			{advancedOpen ? (
				<div
					id={advancedPanelId}
					role="group"
					aria-label={t("map.placeables.advancedFilters")}
					className="grid min-w-0 grid-cols-2 gap-2 rounded-lg bg-field/50 p-2"
				>
					<label className="col-span-full flex min-h-10 min-w-0 items-center gap-2 text-label-medium">
						<Checkbox
							checked={viewportOnly}
							aria-label={t("map.placeables.viewportOnly")}
							onCheckedChange={(checked) => {
								setViewportOnly(checked === true);
								setLimit(PAGE_SIZE);
							}}
						/>
						<span className="min-w-0">{t("map.placeables.viewportOnly")}</span>
					</label>
					<Select
						value={hiddenFilter}
						onValueChange={(value) => {
							setHiddenFilter(value as PlaceableHiddenFilter);
							setLimit(PAGE_SIZE);
						}}
					>
						<SelectTrigger aria-label={t("map.placeables.hiddenFilter")}>
							<SelectValue />
						</SelectTrigger>
						<SelectContent data-scheme-island="dark">
							<SelectGroup>
								<SelectItem value="any">{t("map.placeables.hiddenAny")}</SelectItem>
								<SelectItem value="hidden">{t("map.placeables.onlyHidden")}</SelectItem>
								<SelectItem value="visible">{t("map.placeables.onlyVisible")}</SelectItem>
							</SelectGroup>
						</SelectContent>
					</Select>
					<Select
						value={lockedFilter}
						onValueChange={(value) => {
							setLockedFilter(value as PlaceableLockedFilter);
							setLimit(PAGE_SIZE);
						}}
					>
						<SelectTrigger aria-label={t("map.placeables.lockedFilter")}>
							<SelectValue />
						</SelectTrigger>
						<SelectContent data-scheme-island="dark">
							<SelectGroup>
								<SelectItem value="any">{t("map.placeables.lockedAny")}</SelectItem>
								<SelectItem value="locked">{t("map.placeables.onlyLocked")}</SelectItem>
								<SelectItem value="unlocked">{t("map.placeables.onlyUnlocked")}</SelectItem>
							</SelectGroup>
						</SelectContent>
					</Select>
					{kind !== "all" ? (
						<div className="col-span-full min-w-0">
							<Select
								value={propertyFilter}
								onValueChange={(value) => {
									setPropertyFilter(value);
									setLimit(PAGE_SIZE);
								}}
							>
								<SelectTrigger aria-label={t("map.placeables.propertyFilter")}>
									<SelectValue />
								</SelectTrigger>
								<SelectContent data-scheme-island="dark">
									<SelectGroup>
										<SelectItem value="any">
											{t("map.placeables.anyProperty")}
										</SelectItem>
										{propertyOptions.map((option) => (
											<SelectItem key={option.value} value={option.value}>
												{t(option.labelKey)}
											</SelectItem>
										))}
									</SelectGroup>
								</SelectContent>
							</Select>
						</div>
					) : null}
				</div>
			) : null}
			<Tabs value={tab} onValueChange={setTab} className="min-h-0 min-w-0 gap-2">
				<TabsList className="w-full min-w-0 justify-start">
					<TabsTrigger value="find" className="min-w-0 flex-1">
						{t("map.palette.tabFind")}
					</TabsTrigger>
					<TabsTrigger value="palette" className="min-w-0 flex-1">
						{t("map.palette.tabEdit")}
					</TabsTrigger>
				</TabsList>
				<TabsContent value="find" className="min-w-0">
					<div className="flex min-w-0 flex-col gap-2">
						{items.length === 0 || filtered.length === 0 ? (
							<p role="status" className="text-foreground-muted text-body-small">
								{t(
									items.length === 0
										? effectiveLevel === "current"
											? "map.placeables.empty"
											: effectiveLevel === "all"
												? "map.placeables.emptyAll"
												: "map.placeables.floorEmpty"
										: "map.placeables.noMatch",
								)}
							</p>
						) : (
							<>
								<p role="status" className="text-foreground-muted text-label-small">
									{t("map.placeables.count", { count: filtered.length })}
								</p>
								<ul
									aria-label={t("map.placeables.listLabel")}
									className="flex max-h-[min(16rem,45dvh)] min-h-24 min-w-0 shrink-0 flex-col gap-1 overflow-y-auto overscroll-contain pr-0.5"
								>
									{visible.map((item) => (
										<li key={item.key}>
											<Button
												type="button"
												size="sm"
												shape="square"
												variant="tertiary"
												className="h-auto min-h-12 w-full min-w-0 justify-start gap-2 bg-field px-2 py-2 text-left whitespace-normal focus-visible:ring-inset focus-visible:ring-offset-0"
												aria-label={t("map.placeables.locateItem", { name: item.title })}
												onClick={() => locate(item)}
											>
												<span className="flex min-w-0 flex-1 flex-col gap-0.5">
													<span className="flex min-w-0 items-center gap-1.5">
														<span
															className="min-w-0 flex-1 truncate text-label-large-emph"
															title={item.title}
														>
															{item.title}
														</span>
														{item.hidden ? (
															<Badge variant="soft" tone="warning" size="sm">
																{t("map.placeables.hidden")}
															</Badge>
														) : null}
														{item.locked ? (
															<Badge variant="soft" tone="warning" size="sm">
																{t("map.placeables.locked")}
															</Badge>
														) : null}
													</span>
													<span className="flex min-w-0 flex-wrap items-center gap-1 text-foreground-muted text-label-small">
														<Badge variant="secondary" tone="default" size="sm">
															{t(`map.placeables.kind.${item.kind}`)}
														</Badge>
														{levels.length > 0 ? (
															<span className="min-w-0 truncate">
																{item.levelId === null
																	? t("map.level.ground")
																	: (levels.find((entry) => entry.id === item.levelId)
																			?.name ?? item.levelId)}
															</span>
														) : null}
														<span className="min-w-0 truncate">{item.detail}</span>
													</span>
												</span>
												<LocateFixed aria-hidden className="text-accent" />
											</Button>
										</li>
									))}
								</ul>
								{remaining > 0 ? (
									<Button
										type="button"
										size="xs"
										variant="outline"
										onClick={() => setLimit((current) => current + PAGE_SIZE)}
									>
										{t("map.placeables.showMore", { remaining })}
									</Button>
								) : null}
							</>
						)}
					</div>
				</TabsContent>
				<TabsContent value="palette" className="min-w-0">
					<PalettePanel
						session={session}
						items={filtered}
						selectedKeys={selectedKeys}
						onToggle={toggleSelection}
						onSelectAll={() => setSelectedKeys(new Set(filtered.map((item) => item.key)))}
						onClearSelection={() => setSelectedKeys(new Set())}
						onDropSelection={dropSelection}
					/>
				</TabsContent>
			</Tabs>
			{feedback ? (
				<p role="status" className="text-foreground-muted text-label-small">
					{feedback}
				</p>
			) : null}
		</div>
	);
}

/** 定位标记只在本机短暂显示，随平移与缩放更新，不写入公共指向提示通道。 */
export function PlaceableMarker({ session, point }: { session: MapSession; point: MapPoint }) {
	const [info, setInfo] = useState(() => session.engine.viewInfo());
	useEffect(() => session.engine.events.on("viewport", setInfo), [session]);
	const screen = sceneToScreen(point, info.view, info.screen);
	return (
		<div
			aria-hidden
			data-slot="map-locate-marker"
			className="pointer-events-none absolute z-20 size-12 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-accent ring-2 ring-background shadow-overlay"
			style={{ left: screen.x, top: screen.y }}
		>
			<span className="absolute inset-0 rounded-full border-2 border-accent motion-safe:animate-ping" />
		</div>
	);
}
