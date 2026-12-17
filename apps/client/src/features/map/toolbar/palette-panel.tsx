import type { SceneDoc } from "@cogm/shared";
import { useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { t, useI18nVersion } from "@/i18n";
import { errorText } from "@/lib/errors";
import { cn } from "@/lib/utils";
import type { MapSession } from "../map-session";
import {
	PALETTE_FIELDS,
	isPaletteKind,
	paletteFieldDefinition,
	planPalettePropertyUpdate,
	planPaletteVisibilityUpdate,
	validatePaletteFieldInput,
	type PaletteFieldDefinition,
	type PaletteFieldErrorReason,
	type PaletteKind,
	type PalettePlanError,
} from "./palette-model";
import {
	readPlaceableDocs,
	type PlaceableItem,
	type PlaceableKind,
} from "./placeable-search";

export interface PalettePanelProps {
	session: MapSession;
	items: readonly PlaceableItem[];
	selectedKeys: ReadonlySet<string>;
	onToggle: (key: string, selected: boolean) => void;
	onSelectAll: () => void;
	onClearSelection: () => void;
	onDropSelection: (keys: readonly string[]) => void;
}

interface PaletteStatus {
	tone: "info" | "success" | "error";
	text: string;
}

function fieldReasonText(reason: PaletteFieldErrorReason): string {
	switch (reason) {
		case "empty":
			return t("map.palette.required");
		case "range":
			return t("map.palette.range");
		case "integer":
			return t("map.palette.integer");
		case "option":
			return t("map.palette.optionInvalid");
		default:
			return t("map.palette.invalidInput");
	}
}

function describePlanError(
	error: PalettePlanError,
	kind: PaletteKind | null,
): string {
	switch (error.code) {
		case "FIELD_INPUT": {
			const def = kind ? paletteFieldDefinition(kind, error.fieldId) : undefined;
			const label = def ? t(def.labelKey) : error.fieldId;
			return `${label}：${fieldReasonText(error.reason)}`;
		}
		case "NO_FIELDS":
			return t("map.palette.noFields");
		case "NO_SELECTION":
			return t("map.palette.noSelection");
		case "MISSING_DOC":
			return t("map.palette.missing");
		case "FORBIDDEN":
			return t("map.palette.forbidden");
		case "INVALID_DATA":
			return t("map.palette.invalidData");
		case "LIMIT_EXCEEDED":
			return t("map.palette.limitExceeded", {
				count: error.count,
				limit: error.limit,
			});
	}
}

function fieldOptions(
	def: PaletteFieldDefinition,
): readonly { readonly value: string; readonly labelKey: string }[] {
	if (def.type === "boolean") {
		return [
			{ value: "true", labelKey: "map.palette.yes" },
			{ value: "false", labelKey: "map.palette.no" },
		];
	}
	return def.options ?? [];
}

export function PalettePanel({
	session,
	items,
	selectedKeys,
	onToggle,
	onSelectAll,
	onClearSelection,
	onDropSelection,
}: PalettePanelProps) {
	useI18nVersion();
	const { store } = session;
	const isGm = store.permissions.isGm;
	const [enabledFields, setEnabledFields] = useState<ReadonlySet<string>>(
		() => new Set(),
	);
	const [drafts, setDrafts] = useState<Readonly<Record<string, string>>>({});
	const [status, setStatus] = useState<PaletteStatus | null>(null);
	const [busy, setBusy] = useState(false);
	const selectedItems = useMemo(
		() => items.filter((item) => selectedKeys.has(item.key)),
		[items, selectedKeys],
	);
	const selectedKinds = useMemo(
		() => new Set(selectedItems.map((item) => item.kind)),
		[selectedItems],
	);
	const uniformKind =
		selectedKinds.size === 1 ? (selectedItems[0]?.kind ?? null) : null;
	const targetKind =
		uniformKind !== null && isPaletteKind(uniformKind) ? uniformKind : null;
	const allSelected = items.length > 0 && selectedItems.length === items.length;
	const someSelected = selectedItems.length > 0 && !allSelected;
	const selectedRefs = useMemo(
		() => selectedItems.map(({ kind, id }) => ({ kind, id })),
		[selectedItems],
	);
	const docsByKind = useMemo(() => {
		const map = new Map<PlaceableKind, readonly SceneDoc[]>();
		for (const item of selectedItems) {
			if (!map.has(item.kind)) {
				map.set(item.kind, readPlaceableDocs(store, item.kind));
			}
		}
		return map;
	}, [store, selectedItems]);
	const fieldsForKind = targetKind ? PALETTE_FIELDS[targetKind] : [];
	const hidePlan = planPaletteVisibilityUpdate({
		selected: selectedRefs,
		docsByKind,
		targetHidden: true,
		permissions: store.permissions,
	});
	const showPlan = planPaletteVisibilityUpdate({
		selected: selectedRefs,
		docsByKind,
		targetHidden: false,
		permissions: store.permissions,
	});
	const propertyPlan =
		targetKind === null
			? null
			: planPalettePropertyUpdate({
					kind: targetKind,
					selectedIds: selectedItems.map((item) => item.id),
					docs: docsByKind.get(targetKind) ?? [],
					enabledFieldIds: enabledFields,
					drafts,
					permissions: store.permissions,
				});
	const levels = store.getMapConfig()?.levels ?? [];

	useEffect(() => {
		setEnabledFields(new Set());
		setDrafts({});
		setStatus(null);
	}, [targetKind]);

	function keysForIds(ids: readonly string[], kind?: PlaceableKind): string[] {
		const idSet = new Set(ids);
		return selectedItems
			.filter(
				(item) =>
					idSet.has(item.id) && (kind === undefined || item.kind === kind),
			)
			.map((item) => item.key);
	}

	function toggleField(fieldId: string, enabled: boolean) {
		if (busy) return;
		setEnabledFields((current) => {
			const next = new Set(current);
			if (enabled) next.add(fieldId);
			else next.delete(fieldId);
			return next;
		});
		setStatus(null);
	}

	function updateDraft(fieldId: string, value: string) {
		if (busy) return;
		setDrafts((current) => ({ ...current, [fieldId]: value }));
		setStatus(null);
	}

	function cancelEdits() {
		if (busy) return;
		setEnabledFields(new Set());
		setDrafts({});
		setStatus(null);
	}

	async function applyProperty() {
		if (busy || targetKind === null) return;
		if (!store.permissions.isGm) {
			setStatus({ tone: "error", text: t("map.palette.forbidden") });
			return;
		}
		const kind = targetKind;
		const plan = planPalettePropertyUpdate({
			kind,
			selectedIds: selectedItems.map((item) => item.id),
			docs: readPlaceableDocs(store, kind),
			enabledFieldIds: enabledFields,
			drafts,
			permissions: store.permissions,
		});
		if (!plan.ok) {
			if (plan.error.code === "MISSING_DOC") {
				onDropSelection(keysForIds(plan.error.ids, kind));
			}
			setStatus({
				tone: "error",
				text: describePlanError(plan.error, kind),
			});
			return;
		}
		if (plan.affectedCount === 0) {
			setStatus({ tone: "info", text: t("map.palette.noChanges") });
			return;
		}
		setBusy(true);
		try {
			await store.update(kind, plan.patches);
			setStatus({
				tone: "success",
				text: t("map.palette.changed", { count: plan.patches.length }),
			});
			setEnabledFields(new Set());
			setDrafts({});
		} catch (error) {
			setStatus({
				tone: "error",
				text: errorText(error, "map.palette.applyFailed"),
			});
		} finally {
			setBusy(false);
		}
	}

	async function applyVisibility(targetHidden: boolean) {
		if (busy) return;
		if (!store.permissions.isGm) {
			setStatus({ tone: "error", text: t("map.palette.forbidden") });
			return;
		}
		if (selectedItems.length === 0) {
			setStatus({ tone: "error", text: t("map.palette.noSelection") });
			return;
		}
		setBusy(true);
		try {
			const freshDocs = new Map<PlaceableKind, readonly SceneDoc[]>();
			for (const item of selectedItems) {
				if (!freshDocs.has(item.kind)) {
					freshDocs.set(item.kind, readPlaceableDocs(store, item.kind));
				}
			}
			const plan = planPaletteVisibilityUpdate({
				selected: selectedRefs,
				docsByKind: freshDocs,
				targetHidden,
				permissions: store.permissions,
			});
			if (plan.missingIds.length > 0) {
				setStatus({ tone: "error", text: t("map.palette.missing") });
				onDropSelection(keysForIds(plan.missingIds));
				return;
			}
			if (plan.forbiddenIds.length > 0) {
				setStatus({ tone: "error", text: t("map.palette.forbidden") });
				return;
			}
			const exceeded = plan.overLimit[0];
			if (exceeded) {
				setStatus({
					tone: "error",
					text: t("map.palette.limitExceeded", {
						count: exceeded.count,
						limit: exceeded.limit,
					}),
				});
				return;
			}
			if (plan.affectedCount === 0) {
				setStatus({ tone: "info", text: t("map.palette.noChanges") });
				return;
			}
			let updated = 0;
			for (const group of plan.groups) {
				if (group.patches.length === 0) continue;
				await store.update(group.kind, group.patches);
				updated += group.patches.length;
			}
			setStatus({
				tone: "success",
				text: t("map.palette.changed", { count: updated }),
			});
		} catch (error) {
			setStatus({
				tone: "error",
				text: errorText(error, "map.palette.applyFailed"),
			});
		} finally {
			setBusy(false);
		}
	}

	if (!isGm) return null;

	const visibilityMissing =
		hidePlan.missingIds.length > 0 || showPlan.missingIds.length > 0;
	const visibilityForbidden =
		hidePlan.forbiddenIds.length > 0 || showPlan.forbiddenIds.length > 0;
	const hideOverLimit = hidePlan.overLimit[0] ?? null;
	const showOverLimit = showPlan.overLimit[0] ?? null;
	const visibilityLimit = hideOverLimit ?? showOverLimit;
	const visibilityAlert =
		selectedItems.length === 0
			? null
			: visibilityMissing
				? t("map.palette.missing")
				: visibilityForbidden
					? t("map.palette.forbidden")
					: visibilityLimit
						? t("map.palette.limitExceeded", {
								count: visibilityLimit.count,
								limit: visibilityLimit.limit,
							})
						: null;
	const hideBlocked =
		busy ||
		visibilityMissing ||
		visibilityForbidden ||
		hideOverLimit !== null ||
		hidePlan.affectedCount === 0;
	const showBlocked =
		busy ||
		visibilityMissing ||
		visibilityForbidden ||
		showOverLimit !== null ||
		showPlan.affectedCount === 0;
	const canApplyProperty =
		propertyPlan !== null &&
		propertyPlan.ok &&
		propertyPlan.affectedCount > 0 &&
		!busy;

	return (
		<div
			className="flex min-h-0 min-w-0 flex-col gap-2"
			aria-busy={busy}
		>
			<p className="text-md-on-surface-variant text-label-small">
				{t("map.palette.hint")}
			</p>
			{items.length === 0 ? (
				<p role="status" className="text-foreground-muted text-body-small">
					{t("map.palette.noItems")}
				</p>
			) : (
				<>
					<div className="flex min-w-0 flex-wrap items-center gap-2">
						<label className="flex min-h-9 min-w-0 items-center gap-2 text-label-large">
							<Checkbox
								checked={
									allSelected ? true : someSelected ? "indeterminate" : false
								}
								disabled={busy}
								aria-label={t("map.palette.selectAll")}
								onCheckedChange={(checked) => {
									if (busy) return;
									if (checked === true) onSelectAll();
									else onClearSelection();
								}}
							/>
							<span className="min-w-0 truncate">
								{t("map.palette.selectAll")}
							</span>
						</label>
						<Button
							type="button"
							size="xs"
							variant="outline"
							disabled={busy || selectedItems.length === 0}
							onClick={() => {
								if (busy) return;
								onClearSelection();
							}}
						>
							{t("map.palette.clearSelection")}
						</Button>
					</div>
					<p role="status" className="text-foreground-muted text-label-small">
						{t("map.palette.selectedCount", { count: selectedItems.length })}
					</p>
					<ul
						aria-label={t("map.palette.listLabel")}
						className="flex max-h-[min(14rem,35dvh)] min-h-16 min-w-0 shrink-0 flex-col gap-1 overflow-y-auto overscroll-contain pr-0.5"
					>
						{items.map((item) => {
							const selected = selectedKeys.has(item.key);
							const floorName =
								item.levelId === null
									? t("map.level.ground")
									: (levels.find((level) => level.id === item.levelId)?.name ??
										item.levelId);
							return (
								<li
									key={item.key}
									className={cn(
										"flex min-w-0 items-start gap-2 rounded-md px-2 py-1.5",
										selected && "bg-md-secondary-container/60",
									)}
								>
									<Checkbox
										className="mt-0.5"
										checked={selected}
										disabled={busy}
										aria-label={t("map.palette.selectItem", {
											name: item.title,
										})}
										onCheckedChange={(checked) => {
											if (busy) return;
											onToggle(item.key, checked === true);
										}}
									/>
									<div className="flex min-w-0 flex-1 flex-col gap-0.5">
										<span className="min-w-0 break-words text-label-large-emph">
											{item.title}
										</span>
										<span className="flex min-w-0 flex-wrap items-center gap-1 text-foreground-muted text-label-small">
											<Badge variant="secondary" tone="default" size="sm">
												{t(`map.placeables.kind.${item.kind}`)}
											</Badge>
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
											{levels.length > 0 ? (
												<Badge variant="secondary" tone="default" size="sm">
													{t("map.placeables.floorLabel", {
														name: floorName,
													})}
												</Badge>
											) : null}
											<span className="min-w-0 truncate">
												{item.detail}
											</span>
										</span>
									</div>
								</li>
							);
						})}
					</ul>
					{selectedItems.length > 0 ? (
						<section
							aria-label={t("map.palette.visibilityLabel")}
							className="flex min-w-0 flex-col gap-1.5 rounded-lg bg-field px-2 py-2"
						>
							<p className="text-foreground-muted text-label-small">
								{t("map.palette.visibilityPreview", {
									hide: hidePlan.affectedCount,
									show: showPlan.affectedCount,
								})}
							</p>
							<div className="flex min-w-0 flex-wrap gap-2">
								<Button
									type="button"
									size="xs"
									variant="outline"
									disabled={hideBlocked}
									onClick={() => void applyVisibility(true)}
								>
									{t("map.palette.hideSelected", {
										count: hidePlan.affectedCount,
									})}
								</Button>
								<Button
									type="button"
									size="xs"
									variant="outline"
									disabled={showBlocked}
									onClick={() => void applyVisibility(false)}
								>
									{t("map.palette.showSelected", {
										count: showPlan.affectedCount,
									})}
								</Button>
							</div>
							{visibilityAlert ? (
								<p role="alert" className="text-danger text-label-small">
									{visibilityAlert}
								</p>
							) : null}
						</section>
					) : null}
					{selectedItems.length === 0 ? (
						<p role="status" className="text-foreground-muted text-label-small">
							{t("map.palette.noSelection")}
						</p>
					) : targetKind === null ? (
						<p className="text-foreground-muted text-body-small">
							{t(
								selectedKinds.size > 1
									? "map.palette.mixedKinds"
									: "map.palette.unsupportedKind",
							)}
						</p>
					) : (
						<section
							aria-label={t("map.palette.fieldsLabel")}
							className="flex min-w-0 flex-col gap-2"
						>
							<p className="text-label-large-emph">
								{t("map.palette.fieldsLabel")}
							</p>
							<p className="text-foreground-muted text-label-small">
								{t("map.palette.fieldsHint")}
							</p>
							<div className="flex max-h-[min(20rem,45dvh)] min-w-0 flex-col gap-2 overflow-y-auto overscroll-contain pr-0.5">
								{fieldsForKind.map((def) => {
									const enabled = enabledFields.has(def.id);
									const label = t(def.labelKey);
									const draft = drafts[def.id] ?? "";
									const validation = enabled
										? validatePaletteFieldInput(targetKind, def.id, draft)
										: null;
									const options = fieldOptions(def);
									return (
										<div
											key={def.id}
											className={cn(
												"flex min-w-0 flex-col gap-1.5 rounded-lg bg-field px-2 py-2",
												enabled && "ring-1 ring-accent",
											)}
										>
											<label className="flex min-h-9 min-w-0 items-center gap-2 text-label-large">
												<Checkbox
													checked={enabled}
													disabled={busy}
													aria-label={t("map.palette.enableField", {
														field: label,
													})}
													onCheckedChange={(checked) => {
														toggleField(def.id, checked === true);
													}}
												/>
												<span className="min-w-0 flex-1 break-words">
													{label}
												</span>
											</label>
											{def.type === "number" ? (
												<Input
													type="number"
													value={draft}
													disabled={busy || !enabled}
													aria-label={t("map.palette.valueFor", { field: label })}
													aria-invalid={
														enabled && validation && !validation.ok
															? true
															: undefined
													}
													min={def.min}
													max={def.max}
													step={
														def.step === undefined || def.step === "any"
															? "any"
															: def.step
													}
													placeholder={
														def.nullable
															? t("map.palette.emptyMeansNone")
															: t("map.palette.enterValue")
													}
													onInput={(event) => {
														updateDraft(def.id, event.currentTarget.value);
													}}
												/>
											) : (
												<Select
													value={draft}
													onValueChange={(value) => updateDraft(def.id, value)}
													disabled={busy || !enabled}
												>
													<SelectTrigger
														aria-label={t("map.palette.valueFor", {
															field: label,
														})}
														aria-invalid={
															enabled && validation && !validation.ok
																? true
																: undefined
														}
													>
														<SelectValue
															placeholder={t("map.palette.chooseValue")}
														/>
													</SelectTrigger>
													<SelectContent data-scheme-island="dark">
														<SelectGroup>
															{options.map((option) => (
																<SelectItem
																	key={option.value}
																	value={option.value}
																>
																	{t(option.labelKey)}
																</SelectItem>
															))}
														</SelectGroup>
													</SelectContent>
												</Select>
											)}
											{enabled && validation && !validation.ok ? (
												<p
													role="alert"
													className="text-danger text-label-small"
												>
													{fieldReasonText(validation.reason)}
												</p>
											) : null}
										</div>
									);
								})}
							</div>
							<div className="flex min-w-0 flex-wrap gap-2">
								<Button
									type="button"
									size="sm"
									disabled={!canApplyProperty}
									onClick={() => void applyProperty()}
								>
									{t("map.palette.apply")}
								</Button>
								<Button
									type="button"
									size="sm"
									variant="outline"
									disabled={busy}
									onClick={cancelEdits}
								>
									{t("map.palette.cancel")}
								</Button>
							</div>
							{enabledFields.size === 0 ? (
								<p
									role="status"
									className="text-foreground-muted text-label-small"
								>
									{t("map.palette.noFields")}
								</p>
							) : propertyPlan && !propertyPlan.ok ? (
								<p role="alert" className="text-danger text-label-small">
									{describePlanError(propertyPlan.error, targetKind)}
								</p>
							) : propertyPlan && propertyPlan.ok ? (
								<p
									role="status"
									className="text-foreground-muted text-label-small"
								>
									{t("map.palette.affected", {
										count: propertyPlan.affectedCount,
										selected: propertyPlan.selectedCount,
									})}
								</p>
							) : null}
						</section>
					)}
				</>
			)}
			{status ? (
				<p
					role={status.tone === "error" ? "alert" : "status"}
					className={cn(
						"break-words text-label-small",
						status.tone === "error"
							? "text-danger"
							: status.tone === "success"
								? "text-success"
								: "text-foreground-muted",
					)}
				>
					{status.text}
				</p>
			) : null}
		</div>
	);
}
