import {
	TokenDisplayMode,
	type TokenDisposition,
	type TokenMovementMode,
	type TurnTrackerView,
} from "@cogm/shared";
import {
	ArrowDown,
	ArrowUp,
	ArrowUpDown,
	BookOpen,
	Crosshair,
	Eye,
	EyeOff,
	Feather,
	Footprints,
	HeartPulse,
	Lamp,
	LocateFixed,
	Lock,
	Minus,
	RotateCcw,
	RotateCw,
	SlidersHorizontal,
	Sparkles,
	Swords,
	Trash2,
	Unlock,
	X,
} from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { SegmentedControl } from "@/components/shared/segmented-control";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FilterChip } from "@/components/ui/chip";
import { IconButton } from "@/components/ui/icon-button";
import { Label } from "@/components/ui/label";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@/components/ui/popover";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import type { RuleTokenTone } from "@/rules/types";
import { transformForView } from "../engine/view";
import type { MapViewInfo } from "../engine/layers";
import type { MapSession } from "../map-session";
import { tokenBounds, type TokenDoc } from "../tokens/token-geometry";
import {
	canViewDisplayMode,
	formatElevation,
	nameplateText,
} from "../tokens/token-display";
import { resolveTokenBars, type ResolvedBar } from "../tokens/token-resources";
import { combatantForToken } from "../turn/turn-link";
import { type Size, placeFloatingPanel, placeTokenActions } from "./hud-position";
import { TokenNumberField } from "./token-number-field";
import { TokenResourceQuickEditor } from "./token-resource-editor";
import { TokenStatusPicker } from "./token-status-picker";
import {
	batchToggleStatus,
	clampElevation,
	ELEVATION_MAX,
	ELEVATION_MIN,
	editableTokens,
	stepElevation,
	toggleListItem,
	type TokenPatch,
	updateTokens,
} from "./token-updates";
import { canOpenSheet, useTokenContext } from "./use-token-context";

const DISPOSITIONS: readonly TokenDisposition[] = [
	"friendly",
	"neutral",
	"hostile",
	"secret",
];

/** 阵营色点：与地图上的边框同源（`theme.css` 的 map-disposition token） */
const DISPOSITION_DOT: Record<TokenDisposition, string> = {
	friendly: "bg-map-disposition-friendly",
	neutral: "bg-map-disposition-neutral",
	hostile: "bg-map-disposition-hostile",
	secret: "bg-map-disposition-secret",
};

const BAR_TONE_DOT: Record<RuleTokenTone, string> = {
	danger: "bg-danger",
	warning: "bg-warning",
	success: "bg-success",
	info: "bg-info",
	accent: "bg-md-primary",
	tertiary: "bg-md-tertiary",
};

const MAX_BARS = 3;
const MAX_STATUSES = 24;
const BAR_ESTIMATE: Size = { width: 260, height: 46 };
const PANEL_ESTIMATE: Size = { width: 288, height: 380 };

function normalizeDegrees(value: number): number {
	return ((Math.round(value) % 360) + 360) % 360;
}

export interface TokenHudProps {
	session: MapSession;
	/** 当前选中的 token（至少一个）；表单显示最后选中的那个，修改作用于全部 */
	tokens: readonly TokenDoc[];
	view: MapViewInfo;
	targets: readonly string[];
	expanded: boolean;
	turnTracker?: TurnTrackerView | null;
	canOpenTurnTracker?: boolean;
	canFocusActiveTurn?: boolean;
	onExpandedChange: (open: boolean) => void;
	onOpenSheet: (tokenId: string, characterId: string) => void;
	onEditState: (tokenId: string, characterId: string) => void;
	onEditSenses: (tokenId: string) => void;
	onOpenTurnTracker?: () => void;
	onFocusActiveTurn?: () => void;
	onDelete: (ids: readonly string[]) => void;
	onClose: () => void;
}

/**
 * 桌面 Token HUD：贴着选中 token 的浮动面板。
 * 玩家只能旋转自己的 token（服务端同样限制），其余控件对非 GM 不显示；
 * 所有修改经 `updateTokens` 按权限过滤后批量提交。
 */
export function TokenHud({
	session,
	tokens,
	view,
	targets,
	expanded,
	turnTracker = null,
	canOpenTurnTracker = false,
	canFocusActiveTurn = false,
	onExpandedChange,
	onOpenSheet,
	onEditState,
	onEditSenses,
	onOpenTurnTracker,
	onFocusActiveTurn,
	onDelete,
	onClose,
}: TokenHudProps) {
	const primary = tokens[tokens.length - 1];
	const { character, rule, state } = useTokenContext(primary);
	const panelRef = useRef<HTMLDivElement>(null);
	const [panelSize, setPanelSize] = useState<Size>(
		expanded ? PANEL_ESTIMATE : BAR_ESTIMATE,
	);
	const [inset, setInset] = useState({ left: 0, bottom: 0 });
	const toggleRef = useRef<HTMLButtonElement>(null);
	const focusToggle = useRef(false);
	const [openResourceEditor, setOpenResourceEditor] = useState<{
		tokenId: string;
		characterId: string;
		barKey: string;
	} | null>(null);

	useLayoutEffect(() => {
		const panel = panelRef.current;
		if (!panel) return;
		// 只测量同一画布里的工具坞，不把整个透明覆盖层算作遮挡。
		const host = panel.parentElement;
		const dock = host?.querySelector<HTMLElement>('[data-slot="map-toolbar"] [role="toolbar"]');
		if (focusToggle.current) {
			toggleRef.current?.focus({ preventScroll: true });
			focusToggle.current = false;
		}
		function measure() {
			if (!panel?.offsetWidth || !panel.offsetHeight) return;
			if (host && dock) {
				const frame = host.getBoundingClientRect();
				const rect = dock.getBoundingClientRect();
				const vertical = dock.getAttribute("aria-orientation") === "vertical";
				const left = vertical ? Math.max(0, rect.right - frame.left) : 0;
				const bottom = vertical ? 0 : Math.max(0, frame.bottom - rect.top);
				setInset((current) =>
					current.left === left && current.bottom === bottom ? current : { left, bottom },
				);
			}
			const next = { width: panel.offsetWidth, height: panel.offsetHeight };
			setPanelSize((current) =>
				current.width === next.width && current.height === next.height
					? current
					: next,
			);
		}
		measure();
		if (typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(measure);
		observer.observe(panel);
		if (dock) observer.observe(dock);
		if (host) observer.observe(host);
		return () => observer.disconnect();
	}, [expanded]);

	const grid = session.engine.config.grid;
	const isSession = session.host.kind === "session";
	const isGm = session.store.permissions.isGm;
	const canRotate = editableTokens(session, tokens, ["rotation"]).length > 0;
	const canChangeMovement =
		editableTokens(session, tokens, ["movementMode"]).length > 0;
	const canEdit = editableTokens(session, tokens, ["width"]).length > 0;
	const editableForStatus = useMemo(
		() => (canEdit ? editableTokens(session, tokens, ["statusIds"]) : []),
		[canEdit, session, tokens],
	);
	const allManualStatusIds = useMemo(() => {
		if (editableForStatus.length === 0) {
			return primary?.statusIds ?? [];
		}
		const first = editableForStatus[0]?.statusIds ?? [];
		return first.filter((id) =>
			editableForStatus.every((entry) => entry.statusIds.includes(id)),
		);
	}, [editableForStatus, primary]);
	const partialManualStatusIds = useMemo(() => {
		if (editableForStatus.length <= 1) {
			return [];
		}
		const shared = new Set(allManualStatusIds);
		const mixed = new Set<string>();
		for (const entry of editableForStatus) {
			for (const id of entry.statusIds) {
				if (!shared.has(id)) {
					mixed.add(id);
				}
			}
		}
		return [...mixed];
	}, [editableForStatus, allManualStatusIds]);

	const canViewBars = Boolean(
		primary &&
			(isGm ||
				canViewDisplayMode(primary.displayBars, {
					isOwner: session.store.permissions.ownsToken(primary),
					hovered: true,
					selected: true,
				})),
	);
	const resolvedBars: ResolvedBar[] = useMemo(() => {
		if (
			!primary ||
			tokens.length !== 1 ||
			!character ||
			!canViewBars ||
			!rule?.tokenBars
		) {
			return [];
		}
		const keys =
			primary.bars.length > 0
				? primary.bars
				: isGm
					? rule.tokenBars.defaultKeys()
					: [];
		return resolveTokenBars(rule, state, keys).slice(0, MAX_BARS);
	}, [primary, tokens.length, character, canViewBars, rule, isGm, state]);

	useEffect(() => {
		if (!openResourceEditor) {
			return;
		}
		const edit = rule?.tokenBars?.edit;
		const bar = resolvedBars.find(
			(entry) => entry.key === openResourceEditor.barKey,
		);
		const targetCurrent = Boolean(
			isSession &&
				isGm &&
				primary &&
				character &&
				openResourceEditor.tokenId === primary.id &&
				openResourceEditor.characterId === character.characterId,
		);
		const supported = Boolean(
			edit &&
				bar &&
				edit(state, bar.key, {
					mode: "absolute",
					value: bar.current,
				}) !== null,
		);
		if (!targetCurrent || !supported) {
			setOpenResourceEditor(null);
		}
	}, [
		openResourceEditor,
		isSession,
		isGm,
		primary,
		character,
		rule,
		resolvedBars,
		state,
	]);

	const position = useMemo(() => {
		if (!primary) {
			return null;
		}
		const transform = transformForView(view.view, view.screen);
		// 多选时给棋子下方的名牌预留一行及内边距，随地图缩放。
		const fontSize = Math.max(13, Math.min(40, grid.size * 0.22));
		const plateHeight = !expanded && tokens.length > 1 ? 4 + fontSize * 2 : 0;
		function screenBounds(token: TokenDoc) {
			const bounds = tokenBounds(token, grid.size);
			return {
				x: bounds.x * transform.scale + transform.x - inset.left,
				y: bounds.y * transform.scale + transform.y,
				width: bounds.width * transform.scale,
				height: (bounds.height + plateHeight) * transform.scale,
			};
		}
		const width = view.screen.width - inset.left;
		const height = view.screen.height - inset.bottom;
		const anchor = screenBounds(primary);
		const { left, top } = expanded
			? placeFloatingPanel(anchor, panelSize, { width, height })
			: placeTokenActions(anchor, panelSize, { width, height }, tokens.slice(0, -1).map(screenBounds));
		return { left: left + inset.left, top, maxWidth: width - 16, maxHeight: height - 16 };
	}, [primary, tokens, grid.size, view, panelSize, expanded, inset]);

	if (!primary || !position) {
		return null;
	}

	const canDelete = tokens.some((token) =>
		session.store.permissions.canDelete("tokens", token),
	);
	const targeted = tokens.every((token) => targets.includes(token.id));
	const allHidden = tokens.every((token) => token.hidden);
	const allLocked = tokens.every((token) => token.locked);
	const anyLocked = tokens.some((token) => token.locked);
	const allZeroElevation = tokens.every((token) => token.elevation === 0);
	const allZeroRotation = tokens.every((token) => normalizeDegrees(token.rotation) === 0);
	const primaryMovementMode: TokenMovementMode = primary.movementMode ?? "walk";
	const allFlying = tokens.every((token) => (token.movementMode ?? "walk") === "fly");
	const anyManualStatus = tokens.some((token) => token.statusIds.length > 0);
	const elevationStep =
		Number.isFinite(grid.distance) && grid.distance > 0 ? grid.distance : 5;
	const elevationLabel =
		tokens.length === 1 ? formatElevation(primary.elevation, grid.units) : null;
	const effects = rule?.statusEffects?.list() ?? [];
	const stateStatusIds =
		tokens.length === 1 ? (rule?.statusEffects?.activeIds(state) ?? []) : [];
	const activeStatusCount = new Set([
		...allManualStatusIds,
		...partialManualStatusIds,
		...stateStatusIds,
	]).size;
	const combatant =
		isSession && tokens.length === 1
			? combatantForToken(turnTracker, primary)
			: null;

	const apply = (patch: TokenPatch) => void updateTokens(session, tokens, patch);
	// 整组相对旋转时保留每枚棋子各自的朝向，数值输入仍表示绝对角度。
	const rotate = (degrees: number) =>
		void updateTokens(session, tokens, (token) => ({
			rotation: normalizeDegrees(token.rotation + degrees),
		}));
	// 整组相对高度微调，保留各棋子高度差并按合法区间夹紧。
	const adjustElevation = (delta: number) =>
		void updateTokens(session, tokens, (token) => ({
			elevation: stepElevation(token.elevation, delta),
		}));
	const toggleStatus = (id: string) =>
		void updateTokens(
			session,
			tokens,
			batchToggleStatus(editableForStatus, id, MAX_STATUSES),
		);
	const clearManualStatuses = () => apply({ statusIds: [] });

	const targetLabel = targeted ? t("map.hud.untarget") : t("map.hud.target");
	const actions = (
		<>
			<IconButton
				size="xs"
				variant="text"
				selected={targeted}
				aria-label={targetLabel}
				title={targetLabel}
				onClick={() => {
					const ids = new Set(tokens.map((token) => token.id));
					const current = session.engine.getTargets();
					session.engine.setTargets(
						targeted
							? current.filter((id) => !ids.has(id))
							: [...new Set([...current, ...ids])],
					);
				}}
				className={cn(targeted && "bg-map-target text-md-on-error")}
			>
				<Crosshair />
			</IconButton>
			{character && tokens.length === 1 && canOpenSheet(character, isGm) ? (
				<IconButton
					size="xs"
					variant="text"
					className="text-md-on-surface"
					aria-label={t("map.hud.openSheet")}
					title={t("map.hud.openSheet")}
					onClick={() => onOpenSheet(primary.id, character.characterId)}
				>
					<BookOpen />
				</IconButton>
			) : null}
			{character && tokens.length === 1 && isGm ? (
				<IconButton
					size="xs"
					variant="text"
					className="text-md-on-surface"
					aria-label={t("map.hud.editState")}
					title={t("map.hud.editState")}
					onClick={() => onEditState(primary.id, character.characterId)}
				>
					<HeartPulse />
				</IconButton>
			) : null}
		</>
	);

	const barPills =
		resolvedBars.length > 0 ? (
			<div
				data-slot="token-hud-bars"
				aria-label={t("map.fastHud.barsLabel")}
				className="flex flex-wrap items-center gap-1"
			>
				{resolvedBars.map((bar) => {
					const content = (
						<>
							<span
								aria-hidden
								className={cn("size-2 shrink-0 rounded-full", BAR_TONE_DOT[bar.tone])}
							/>
							<span className="text-md-on-surface-variant">{bar.label}</span>
							<span className="tabular-nums font-medium text-md-on-surface">
								{bar.current}/{bar.max}
							</span>
						</>
					);
					const baseClass =
						"bg-md-surface-container-high/85 border-md-outline-variant/40 inline-flex h-6 items-center gap-1 rounded-full border px-2 text-label-small";
					const barEdit =
						isSession && isGm && character
							? rule?.tokenBars?.edit
							: undefined;
					const quickEditable =
						barEdit !== undefined &&
						barEdit(state, bar.key, {
							mode: "absolute",
							value: bar.current,
						}) !== null;
					if (quickEditable && barEdit && primary && character) {
						const open =
							openResourceEditor?.tokenId === primary.id &&
							openResourceEditor.characterId === character.characterId &&
							openResourceEditor.barKey === bar.key;
						return (
							<TokenResourceQuickEditor
								key={`${bar.key}:${primary.id}:${character.characterId}:${character.ruleId}`}
								bar={bar}
								state={state}
								edit={barEdit}
								tokenId={primary.id}
								characterId={character.characterId}
								open={open}
								onOpenChange={(nextOpen) => {
									setOpenResourceEditor((current) => {
										if (!nextOpen) {
											return current &&
												current.tokenId === primary.id &&
												current.characterId === character.characterId &&
												current.barKey === bar.key
												? null
												: current;
										}
										return {
											tokenId: primary.id,
											characterId: character.characterId,
											barKey: bar.key,
										};
									});
								}}
								onEditState={onEditState}
								isTargetCurrent={() =>
									openResourceEditor?.tokenId === primary.id &&
									openResourceEditor.characterId === character.characterId &&
									openResourceEditor.barKey === bar.key
								}
								triggerClassName={baseClass}
							>
								{content}
							</TokenResourceQuickEditor>
						);
					}
					if (isGm && character) {
						return (
							<button
								key={bar.key}
								type="button"
								title={t("map.fastHud.editBarTitle", { name: bar.label })}
								onClick={() => onEditState(primary.id, character.characterId)}
								className={cn(
									baseClass,
									"hover:bg-md-surface-container-highest cursor-pointer transition-colors",
								)}
							>
								{content}
							</button>
						);
					}
					return (
						<span key={bar.key} className={baseClass}>
							{content}
						</span>
					);
				})}
			</div>
		) : null;

	const elevationSteppers = (
		<div className="flex items-center gap-1">
			<Button
				type="button"
				size="xs"
				variant="tonal"
				aria-label={t("map.fastHud.elevationDown")}
				title={t("map.fastHud.elevationDown")}
				className="h-7 flex-1 gap-1 px-2 tabular-nums"
				onClick={() => adjustElevation(-elevationStep)}
			>
				<ArrowDown className="size-3.5" />
				-{elevationStep}
				{grid.units}
			</Button>
			<Button
				type="button"
				size="xs"
				variant="tonal"
				aria-label={t("map.fastHud.elevationReset")}
				title={t("map.fastHud.elevationReset")}
				disabled={allZeroElevation}
				className="h-7 px-2 tabular-nums"
				onClick={() => apply({ elevation: 0 })}
			>
				0
			</Button>
			<Button
				type="button"
				size="xs"
				variant="tonal"
				aria-label={t("map.fastHud.elevationUp")}
				title={t("map.fastHud.elevationUp")}
				className="h-7 flex-1 gap-1 px-2 tabular-nums"
				onClick={() => adjustElevation(elevationStep)}
			>
				<ArrowUp className="size-3.5" />
				+{elevationStep}
				{grid.units}
			</Button>
		</div>
	);

	function setExpanded(open: boolean) {
		focusToggle.current = true;
		onExpandedChange(open);
	}

	if (!expanded) {
		return (
			<div
				ref={panelRef}
				role="group"
				aria-label={t("map.hud.actions")}
				data-slot="token-actions"
				style={position}
				className="stage-glass shadow-overlay pointer-events-auto absolute z-10 flex w-max flex-wrap items-center justify-center gap-1 overflow-auto overscroll-contain rounded-xl p-1.5"
				onKeyDown={(event) => {
					if (
						event.key === "Escape" &&
						event.currentTarget.contains(event.target as Node)
					) {
						event.stopPropagation();
						onClose();
						session.engine.canvas?.focus({ preventScroll: true });
					}
				}}
			>
				{tokens.length > 1 ? (
					<span className="text-label-medium-emph text-md-secondary px-2 tabular-nums">
						{t("map.hud.multiple", { count: tokens.length })}
					</span>
				) : null}
				{combatant ? (
					<Badge
						variant="soft"
						tone={combatant.acting ? "accent" : undefined}
						size="sm"
						className="tabular-nums"
					>
						{combatant.acting
							? t("map.fastHud.acting")
							: combatant.order !== null
								? t("map.fastHud.order", { order: combatant.order })
								: t("map.fastHud.inCombat")}
					</Badge>
				) : null}
				{!canEdit && anyLocked ? (
					<Lock
						aria-label={t("map.fastHud.lockedBadge")}
						className="text-md-on-surface-variant mx-1 size-3.5"
					/>
				) : null}
				{!canChangeMovement && tokens.length === 1 && primaryMovementMode === "fly" ? (
					<Badge
						variant="soft"
						size="sm"
						data-slot="token-movement-badge"
						className="gap-1"
					>
						<Feather className="size-3" />
						{t("map.movement.fly")}
					</Badge>
				) : null}
				{barPills}
				{actions}
				{canEdit && effects.length > 0 ? (
					<Popover>
						<PopoverTrigger asChild>
							<IconButton
								size="xs"
								variant="text"
								selected={activeStatusCount > 0}
								className="text-md-on-surface relative"
								aria-label={t("map.fastHud.quickStatus")}
								title={t("map.fastHud.quickStatus")}
							>
								<Sparkles />
								{activeStatusCount > 0 ? (
									<span className="bg-md-primary text-md-on-primary absolute -top-0.5 -right-0.5 flex size-4 items-center justify-center rounded-full text-[10px] leading-none font-semibold tabular-nums">
										{activeStatusCount}
									</span>
								) : null}
							</IconButton>
						</PopoverTrigger>
						<PopoverContent
							data-scheme-island="dark"
							side="top"
							sideOffset={8}
							className="stage-glass text-md-on-surface flex w-64 max-w-[calc(100vw-1rem)] flex-col gap-2.5 p-3"
						>
							<div className="flex items-center justify-between gap-2">
								<span className="text-label-large-emph">
									{t("map.hud.statuses")}
								</span>
								{anyManualStatus ? (
									<Button
										type="button"
										size="xs"
										variant="text"
										className="h-6 px-2 text-label-small"
										onClick={clearManualStatuses}
									>
										{t("map.fastHud.clearStatuses")}
									</Button>
								) : null}
							</div>
							{tokens.length > 1 ? (
								<p className="text-md-on-surface-variant text-label-small">
									{t("map.fastHud.mixedHint")}
								</p>
							) : null}
							<TokenStatusPicker
								effects={effects}
								manualIds={allManualStatusIds}
								partialIds={partialManualStatusIds}
								stateIds={stateStatusIds}
								onToggle={toggleStatus}
							/>
						</PopoverContent>
					</Popover>
				) : null}
				{canEdit ? (
					<Popover>
						<PopoverTrigger asChild>
							{elevationLabel ? (
								<Button
									type="button"
									size="xs"
									variant="text"
									aria-label={t("map.fastHud.quickElevation")}
									title={t("map.fastHud.quickElevation")}
									className="text-md-on-surface h-7 gap-1 px-2 tabular-nums"
								>
									<ArrowUpDown className="size-3.5" />
									{elevationLabel}
								</Button>
							) : (
								<IconButton
									size="xs"
									variant="text"
									className="text-md-on-surface"
									aria-label={t("map.fastHud.quickElevation")}
									title={t("map.fastHud.quickElevation")}
								>
									<ArrowUpDown />
								</IconButton>
							)}
						</PopoverTrigger>
						<PopoverContent
							data-scheme-island="dark"
							side="top"
							sideOffset={8}
							className="stage-glass text-md-on-surface flex w-60 max-w-[calc(100vw-1rem)] flex-col gap-2.5 p-3"
						>
							<TokenNumberField
								label={`${t("map.hud.elevation")}${grid.units ? ` (${grid.units})` : ""}`}
								value={primary.elevation}
								min={ELEVATION_MIN}
								max={ELEVATION_MAX}
								step={elevationStep}
								onCommit={(value) => apply({ elevation: clampElevation(value) })}
							/>
							{elevationSteppers}
						</PopoverContent>
					</Popover>
				) : null}
				{canEdit ? (
					<>
						<IconButton
							size="xs"
							variant="text"
							selected={allHidden}
							className={cn(
								"text-md-on-surface",
								allHidden && "bg-warning-soft/80 text-warning-soft-foreground",
							)}
							aria-label={
								allHidden
									? t("map.fastHud.showToken")
									: t("map.fastHud.hideToken")
							}
							title={
								allHidden
									? t("map.fastHud.showToken")
									: t("map.fastHud.hideToken")
							}
							onClick={() => apply({ hidden: !allHidden })}
						>
							{allHidden ? <EyeOff /> : <Eye />}
						</IconButton>
						<IconButton
							size="xs"
							variant="text"
							selected={allLocked}
							className="text-md-on-surface"
							aria-label={
								allLocked
									? t("map.fastHud.unlockToken")
									: t("map.fastHud.lockToken")
							}
							title={
								allLocked
									? t("map.fastHud.unlockToken")
									: t("map.fastHud.lockToken")
							}
							onClick={() => apply({ locked: !allLocked })}
						>
							{allLocked ? <Lock /> : <Unlock />}
						</IconButton>
					</>
				) : null}
				{canChangeMovement ? (
					<Button
						type="button"
						size="xs"
						variant={allFlying ? "tonal" : "text"}
						data-slot="token-movement-toggle"
						aria-pressed={allFlying}
						aria-label={
							allFlying
								? t("map.movement.switchToWalk")
								: t("map.movement.switchToFly")
						}
						title={
							allFlying
								? t("map.movement.switchToWalk")
								: t("map.movement.switchToFly")
						}
						className="text-md-on-surface h-7 gap-1 px-2"
						onClick={() =>
							apply({ movementMode: allFlying ? "walk" : "fly" })
						}
					>
						{allFlying ? (
							<Feather className="size-3.5" />
						) : (
							<Footprints className="size-3.5" />
						)}
						{allFlying ? t("map.movement.fly") : t("map.movement.walk")}
					</Button>
				) : null}
				{canRotate ? (
					<IconButton
						size="xs"
						variant="text"
						className="text-md-on-surface"
						aria-label={t("map.hud.rotateRight")}
						title={t("map.hud.rotateRight")}
						onClick={() => rotate(45)}
					>
						<RotateCw />
					</IconButton>
				) : null}
				{isSession && canFocusActiveTurn && onFocusActiveTurn ? (
					<IconButton
						size="xs"
						variant="text"
						className="text-md-on-surface"
						aria-label={t("map.fastHud.focusActiveTurn")}
						title={t("map.fastHud.focusActiveTurn")}
						onClick={onFocusActiveTurn}
					>
						<LocateFixed />
					</IconButton>
				) : null}
				{isSession && canOpenTurnTracker && onOpenTurnTracker ? (
					<IconButton
						size="xs"
						variant="text"
						selected={Boolean(combatant?.acting)}
						className="text-md-on-surface"
						aria-label={t("map.fastHud.openTurnTracker")}
						title={t("map.fastHud.openTurnTracker")}
						onClick={onOpenTurnTracker}
					>
						<Swords />
					</IconButton>
				) : null}
				<Button
					ref={toggleRef}
					type="button"
					size="xs"
					variant="tonal"
					aria-expanded={false}
					className="gap-1 px-3"
					onClick={() => setExpanded(true)}
				>
					<SlidersHorizontal />
					{t("map.hud.properties")}
				</Button>
			</div>
		);
	}

	const barFields = rule?.tokenBars?.fields() ?? [];
	// 名字遵循名牌显示规则：选中等同悬停，非所有者看不到「仅所有者」的名字
	const nameVisible = canViewDisplayMode(primary.displayName, {
		isOwner: session.store.permissions.ownsToken(primary),
		hovered: true,
		selected: true,
	});
	const title =
		tokens.length > 1
			? t("map.hud.multiple", { count: tokens.length })
			: ((nameVisible ? nameplateText(primary.name) : null) ??
				t("map.token.unnamed"));

	const rotation = (
		<div className="flex items-end gap-1.5">
			<div className="min-w-0 flex-1">
				<TokenNumberField
					label={t("map.hud.rotation")}
					value={normalizeDegrees(primary.rotation)}
					min={0}
					max={359}
					step={15}
					disabled={!canRotate}
					onCommit={(value) => apply({ rotation: normalizeDegrees(value) })}
				/>
			</div>
			<IconButton
				size="xs"
				variant="tonal"
				aria-label={t("map.hud.rotateLeft")}
				title={t("map.hud.rotateLeft")}
				disabled={!canRotate}
				onClick={() => rotate(-45)}
			>
				<RotateCcw />
			</IconButton>
			<Button
				type="button"
				size="xs"
				variant="tonal"
				aria-label={t("map.fastHud.resetRotation")}
				title={t("map.fastHud.resetRotation")}
				disabled={!canRotate || allZeroRotation}
				className="h-8 px-2 tabular-nums"
				onClick={() => apply({ rotation: 0 })}
			>
				0°
			</Button>
			<IconButton
				size="xs"
				variant="tonal"
				aria-label={t("map.hud.rotateRight")}
				title={t("map.hud.rotateRight")}
				disabled={!canRotate}
				onClick={() => rotate(45)}
			>
				<RotateCw />
			</IconButton>
		</div>
	);

	const movementControl = (
		<div className="flex flex-col gap-1">
			<Label className="text-label-medium text-md-on-surface-variant">
				{t("map.movement.label")}
			</Label>
			<SegmentedControl<TokenMovementMode>
				aria-label={t("map.movement.label")}
				value={primaryMovementMode}
				options={[
					{
						value: "walk",
						disabled: !canChangeMovement,
						label: (
							<span className="flex items-center gap-1">
								<Footprints className="size-3.5" />
								{t("map.movement.walk")}
							</span>
						),
					},
					{
						value: "fly",
						disabled: !canChangeMovement,
						label: (
							<span className="flex items-center gap-1">
								<Feather className="size-3.5" />
								{t("map.movement.fly")}
							</span>
						),
					},
				]}
				onValueChange={(movementMode) => apply({ movementMode })}
				itemClassName="px-2 text-label-small"
			/>
		</div>
	);

	return (
		<div
			ref={panelRef}
			role="group"
			aria-label={t("map.hud.label")}
			data-slot="token-hud"
			onKeyDown={(event) => {
				if (event.key === "Escape" && event.currentTarget.contains(event.target as Node)) {
					event.stopPropagation();
					setExpanded(false);
				}
			}}
			style={position}
			className="stage-glass shadow-overlay text-md-on-surface pointer-events-auto absolute z-10 flex w-[min(18rem,calc(100vw-1rem))] flex-col gap-3 overflow-y-auto overscroll-contain rounded-xl p-3"
		>
			<header className="flex items-center gap-2">
				<span
					aria-hidden
					className={cn(
						"size-3 shrink-0 rounded-full",
						DISPOSITION_DOT[primary.disposition],
					)}
				/>
				<h2 className="min-w-0 flex-1 truncate text-title-small-emph">{title}</h2>
				{primary.hidden ? (
					<Badge variant="soft" tone="warning" size="sm">
						{t("map.hud.hidden")}
					</Badge>
				) : null}
				{primary.locked ? (
					<Badge variant="soft" size="sm">
						{t("map.fastHud.lockedBadge")}
					</Badge>
				) : null}
				<IconButton
					ref={toggleRef}
					size="xs"
					variant="tonal"
					aria-label={t("map.hud.collapse")}
					title={t("map.hud.collapse")}
					aria-expanded
					onClick={() => setExpanded(false)}
				>
					<Minus />
				</IconButton>
				<IconButton
					size="xs"
					variant="text"
					aria-label={t("map.hud.close")}
					onClick={onClose}
				>
					<X />
				</IconButton>
			</header>

			<div className="flex flex-wrap items-center gap-1.5">
				{actions}
				{tokens.length === 1 && isGm ? (
					<IconButton
						size="xs"
						variant="tonal"
						aria-label={t("map.hud.senses")}
						title={t("map.hud.senses")}
						onClick={() => onEditSenses(primary.id)}
					>
						<Lamp />
					</IconButton>
				) : null}
				{canDelete ? (
					<IconButton
						size="xs"
						variant="dangerSoft"
						className="ml-auto"
						aria-label={t("map.hud.delete")}
						title={t("map.hud.delete")}
						onClick={() => onDelete(tokens.map((token) => token.id))}
					>
						<Trash2 />
					</IconButton>
				) : null}
			</div>

			{barPills}

			{isSession && tokens.length === 1 && !character && isGm ? (
				<p className="text-md-on-surface-variant text-label-small">
					{t("map.fastHud.unlinkedHint")}
				</p>
			) : null}

			{isSession && (canOpenTurnTracker || canFocusActiveTurn || combatant) ? (
				<div
					data-slot="token-hud-combat"
					className="bg-md-surface-container-high/60 border-md-outline-variant/40 flex flex-col gap-2 rounded-lg border p-2.5"
				>
					<div className="flex items-center justify-between gap-2">
						<span className="text-label-medium text-md-on-surface-variant flex items-center gap-1.5">
							<Swords className="size-3.5" />
							{t("map.fastHud.combatSection")}
						</span>
						{combatant ? (
							<Badge
								variant="soft"
								tone={combatant.acting ? "accent" : undefined}
								size="sm"
								className="tabular-nums"
							>
								{combatant.acting
									? t("map.fastHud.acting")
									: combatant.order !== null
										? t("map.fastHud.order", { order: combatant.order })
										: t("map.fastHud.inCombat")}
							</Badge>
						) : tokens.length === 1 && character ? (
							<Badge variant="soft" size="sm">
								{t("map.fastHud.notInCombat")}
							</Badge>
						) : null}
					</div>
					<div className="flex flex-wrap gap-1.5">
						{canFocusActiveTurn && onFocusActiveTurn ? (
							<Button
								type="button"
								size="xs"
								variant="tonal"
								className="h-7 gap-1 px-2.5"
								onClick={onFocusActiveTurn}
							>
								<LocateFixed className="size-3.5" />
								{t("map.fastHud.focusActiveTurn")}
							</Button>
						) : null}
						{canOpenTurnTracker && onOpenTurnTracker ? (
							<Button
								type="button"
								size="xs"
								variant="tonal"
								className="h-7 gap-1 px-2.5"
								onClick={onOpenTurnTracker}
							>
								<Swords className="size-3.5" />
								{isGm && character && !combatant
									? t("map.fastHud.joinCombat")
									: t("map.fastHud.openTurnTracker")}
							</Button>
						) : null}
					</div>
				</div>
			) : null}

			{!canEdit ? (
				<div className="flex flex-col gap-3">
					{movementControl}
					{rotation}
				</div>
			) : (
				<Tabs defaultValue="basic">
					<TabsList className="w-full">
						<TabsTrigger value="basic">{t("map.hud.tabBasic")}</TabsTrigger>
						<TabsTrigger value="display">{t("map.hud.tabDisplay")}</TabsTrigger>
					</TabsList>
					<TabsContent value="basic" className="flex flex-col gap-3 pt-1">
						{tokens.length > 1 ? (
							<p className="text-md-on-surface-variant text-label-small">
								{t("map.hud.multipleHint")}
							</p>
						) : null}
						{movementControl}
						{rotation}
						<div className="grid grid-cols-2 gap-2">
							<TokenNumberField
								label={t("map.hud.size")}
								value={primary.width}
								min={0.25}
								max={20}
								step={0.25}
								onCommit={(value) => apply({ width: value, height: value })}
							/>
							<TokenNumberField
								label={`${t("map.hud.elevation")}${grid.units ? ` (${grid.units})` : ""}`}
								value={primary.elevation}
								min={ELEVATION_MIN}
								max={ELEVATION_MAX}
								step={elevationStep}
								onCommit={(value) => apply({ elevation: clampElevation(value) })}
							/>
						</div>
						{elevationSteppers}
						<div className="flex flex-col gap-1">
							<Label className="text-label-medium text-md-on-surface-variant">
								{t("map.hud.disposition")}
							</Label>
							<SegmentedControl<TokenDisposition>
								aria-label={t("map.hud.disposition")}
								value={primary.disposition}
								options={DISPOSITIONS.map((value) => ({
									value,
									label: (
										<span className="flex items-center gap-1">
											<span
												aria-hidden
												className={cn("size-2 rounded-full", DISPOSITION_DOT[value])}
											/>
											{t(`map.hud.disposition.${value}`)}
										</span>
									),
								}))}
								onValueChange={(disposition) => apply({ disposition })}
								itemClassName="px-1.5 text-label-small"
							/>
						</div>
						<div className="flex items-center justify-between gap-3">
							<Label className="text-label-large">{t("map.hud.hidden")}</Label>
							<Switch
								size="sm"
								aria-label={t("map.hud.hidden")}
								checked={primary.hidden}
								onCheckedChange={(checked) => apply({ hidden: Boolean(checked) })}
							/>
						</div>
						<div className="flex items-center justify-between gap-3">
							<Label className="text-label-large">{t("map.hud.locked")}</Label>
							<Switch
								size="sm"
								aria-label={t("map.hud.locked")}
								checked={primary.locked}
								onCheckedChange={(checked) => apply({ locked: Boolean(checked) })}
							/>
						</div>
					</TabsContent>
					<TabsContent value="display" className="flex flex-col gap-3 pt-1">
						<DisplayModeSelect
							label={t("map.hud.displayName")}
							value={primary.displayName}
							onChange={(displayName) => apply({ displayName })}
						/>
						<DisplayModeSelect
							label={t("map.hud.displayBars")}
							value={primary.displayBars}
							onChange={(displayBars) => apply({ displayBars })}
						/>
						<div className="flex flex-col gap-1.5">
							<Label className="text-label-medium text-md-on-surface-variant">
								{t("map.hud.bars")}
								<span className="text-md-outline ml-1 text-label-small">
									{t("map.hud.barsHint")}
								</span>
							</Label>
							{barFields.length === 0 ? (
								<p className="text-md-on-surface-variant text-body-small">
									{t("map.hud.noBars")}
								</p>
							) : (
								<div className="flex flex-wrap gap-1.5">
									{barFields.map((field) => (
										<FilterChip
											key={field.key}
											pressed={primary.bars.includes(field.key)}
											onPressedChange={() =>
												apply({
													bars: toggleListItem(primary.bars, field.key, MAX_BARS),
												})
											}
											className="h-7 px-2 text-label-medium"
										>
											{field.label}
										</FilterChip>
									))}
								</div>
							)}
						</div>
						<div className="flex flex-col gap-1.5">
							<div className="flex items-center justify-between gap-2">
								<Label className="text-label-medium text-md-on-surface-variant">
									{t("map.hud.statuses")}
								</Label>
								{anyManualStatus ? (
									<Button
										type="button"
										size="xs"
										variant="text"
										className="h-6 px-2 text-label-small"
										onClick={clearManualStatuses}
									>
										{t("map.fastHud.clearStatuses")}
									</Button>
								) : null}
							</div>
							{tokens.length > 1 ? (
								<p className="text-md-on-surface-variant text-label-small">
									{t("map.fastHud.mixedHint")}
								</p>
							) : null}
							<TokenStatusPicker
								effects={effects}
								manualIds={allManualStatusIds}
								partialIds={partialManualStatusIds}
								stateIds={stateStatusIds}
								onToggle={toggleStatus}
							/>
						</div>
					</TabsContent>
				</Tabs>
			)}
		</div>
	);
}

function DisplayModeSelect({
	label,
	value,
	onChange,
}: {
	label: string;
	value: TokenDisplayMode;
	onChange: (mode: TokenDisplayMode) => void;
}) {
	return (
		<div className="flex flex-col gap-1">
			<Label className="text-label-medium text-md-on-surface-variant">{label}</Label>
			<Select
				value={value}
				onValueChange={(next) => onChange(next as TokenDisplayMode)}
			>
				<SelectTrigger aria-label={label} className="h-9">
					<SelectValue />
				</SelectTrigger>
				<SelectContent data-scheme-island="dark" position="popper">
					{TokenDisplayMode.options.map((mode) => (
						<SelectItem key={mode} value={mode}>
							{t(`map.hud.displayMode.${mode}`)}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
		</div>
	);
}
