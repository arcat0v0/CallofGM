import {
	TokenDisplayMode,
	type TokenDisposition,
} from "@cogm/shared";
import {
	BookOpen,
	Crosshair,
	EyeOff,
	HeartPulse,
	Lamp,
	Minus,
	RotateCcw,
	RotateCw,
	SlidersHorizontal,
	Trash2,
	X,
} from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { SegmentedControl } from "@/components/shared/segmented-control";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FilterChip } from "@/components/ui/chip";
import { IconButton } from "@/components/ui/icon-button";
import { Label } from "@/components/ui/label";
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
import { transformForView } from "../engine/view";
import type { MapViewInfo } from "../engine/layers";
import type { MapSession } from "../map-session";
import { tokenBounds, type TokenDoc } from "../tokens/token-geometry";
import { canViewDisplayMode, nameplateText } from "../tokens/token-display";
import { type Size, placeFloatingPanel, placeTokenActions } from "./hud-position";
import { TokenNumberField } from "./token-number-field";
import { TokenStatusPicker } from "./token-status-picker";
import {
	editableTokens,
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

const MAX_BARS = 3;
const MAX_STATUSES = 24;
const BAR_ESTIMATE: Size = { width: 230, height: 46 };
const PANEL_ESTIMATE: Size = { width: 288, height: 360 };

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
	onExpandedChange: (open: boolean) => void;
	onOpenSheet: (tokenId: string, characterId: string) => void;
	onEditState: (tokenId: string, characterId: string) => void;
	onEditSenses: (tokenId: string) => void;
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
	onExpandedChange,
	onOpenSheet,
	onEditState,
	onEditSenses,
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

	const canRotate = editableTokens(session, tokens, ["rotation"]).length > 0;
	const canEdit = editableTokens(session, tokens, ["width"]).length > 0;
	const canDelete = tokens.some((token) =>
		session.store.permissions.canDelete("tokens", token),
	);
	const targeted = tokens.every((token) => targets.includes(token.id));
	const apply = (patch: TokenPatch) => void updateTokens(session, tokens, patch);
	// 整组相对旋转时保留每枚棋子各自的朝向，数值输入仍表示绝对角度。
	const rotate = (degrees: number) =>
		void updateTokens(session, tokens, (token) => ({
			rotation: normalizeDegrees(token.rotation + degrees),
		}));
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
			{character && tokens.length === 1 && canOpenSheet(character, session.store.permissions.isGm) ? (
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
			{character && tokens.length === 1 && session.store.permissions.isGm ? (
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
					if (event.key === "Escape") {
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
				) : primary.hidden ? (
					<EyeOff aria-label={t("map.hud.hidden")} className="text-warning mx-1 size-4" />
				) : null}
				{actions}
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

	const effects = rule?.statusEffects?.list() ?? [];
	const barFields = rule?.tokenBars?.fields() ?? [];
	const stateStatusIds = rule?.statusEffects?.activeIds(state) ?? [];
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
		<div className="flex items-end gap-2">
			<div className="min-w-0 flex-1">
				<TokenNumberField
					label={t("map.hud.rotation")}
					value={normalizeDegrees(primary.rotation)}
					min={0}
					max={359}
					step={15}
					disabled={!canRotate}
					onCommit={(value) => apply({ rotation: value })}
				/>
			</div>
			<IconButton
				size="xs"
				variant="tonal"
				aria-label={t("map.hud.rotateLeft")}
				disabled={!canRotate}
				onClick={() => rotate(-45)}
			>
				<RotateCcw />
			</IconButton>
			<IconButton
				size="xs"
				variant="tonal"
				aria-label={t("map.hud.rotateRight")}
				disabled={!canRotate}
				onClick={() => rotate(45)}
			>
				<RotateCw />
			</IconButton>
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
			className="stage-glass shadow-overlay text-md-on-surface pointer-events-auto absolute z-10 flex w-72 flex-col gap-3 overflow-y-auto overscroll-contain rounded-xl p-3"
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

			<div className="flex items-center gap-1.5">
				{actions}
				{tokens.length === 1 && session.store.permissions.isGm ? (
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

			{!canEdit ? (
				rotation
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
								min={-10000}
								max={10000}
								step={grid.distance}
								onCommit={(value) => apply({ elevation: value })}
							/>
						</div>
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
							<Label className="text-label-medium text-md-on-surface-variant">
								{t("map.hud.statuses")}
							</Label>
							<TokenStatusPicker
								effects={effects}
								manualIds={primary.statusIds}
								stateIds={stateStatusIds}
								onToggle={(id) =>
									apply({
										statusIds: toggleListItem(primary.statusIds, id, MAX_STATUSES),
									})
								}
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
				<SelectContent position="popper">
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
