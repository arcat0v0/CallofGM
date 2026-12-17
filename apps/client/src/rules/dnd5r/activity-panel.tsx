import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
	Field,
	FieldDescription,
	FieldLabel,
} from "@/components/ui/field";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Choice } from "./guided-creation";
import { activityLabel } from "./labels";
import {
	ProjectileAllocator,
	seedProjectileAllocations,
	toProjectileList,
} from "./projectile-allocator";
import { dnd5r, type TemplateGeometry } from "@cogm/shared";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
	Sheet,
	SheetContent,
	SheetDescription,
	SheetHeader,
	SheetTitle,
} from "@/components/ui/sheet";
import { useActiveMapSession } from "@/features/map/active-session";
import { useEngineTargets } from "@/features/map/map-session";
import { createMeasureContext } from "@/features/map/measure/measure-context";
import { placeTemplate } from "@/features/map/measure/template-actions";
import { coveredTokens } from "@/features/map/measure/template-model";
import { t } from "@/i18n";
import { sendSessionCommand } from "@/lib/session-socket";
import type { RuleSessionSheetProps } from "../types";

type Context = Pick<
	RuleSessionSheetProps,
	"target" | "characters" | "canPerform"
> & Partial<Pick<RuleSessionSheetProps, "isGm">>;

export function activityCost(choice: dnd5r.ActivityChoice, slot?: number, resources?: Record<string, { name: string }>) {
	const args = (choice.activity.consumption ?? []).map((cost) => {
		const kind =
			cost.type === "spellSlot"
				? t("dnd5r.activity.slot") +
					" " +
					(cost.level ?? slot ?? choice.spellLevel)
				: cost.type === "resource"
					? resources?.[cost.resourceId]?.name ?? t("dnd5r.activity.resource")
					: t("dnd5r.activity." + cost.type);
		return cost.amount + " × " + kind;
	});
	const activation = choice.activity.activation;
	if (activation && ["action", "bonusAction", "reaction", "legendary", "lair"].includes(activation.type))
		args.unshift((activation.cost ?? 1) + " × " + t("dnd5r.activity.activation." + activation.type));
	return args.join(" · ");
}

export function DndActivityPanel({
	sheet,
	catalog,
	context,
}: {
	sheet: dnd5r.CharacterSheet;
	catalog: dnd5r.DndCatalog;
	context?: Context;
}) {
	const choices = useMemo(
		() => dnd5r.sheetActivities(sheet, catalog),
		[sheet, catalog],
	);
	const [selected, select] = useState<dnd5r.ActivityChoice>();
	const [manual, setManual] = useState<string[] | undefined>();
	const [projectileAllocations, setProjectileAllocations] = useState<
		Record<string, number>
	>({});
	const [slot, setSlot] = useState<number>();
	const [pool, setPool] = useState<"spell" | "pact">("spell");
	const [mode, setMode] = useState<dnd5r.RollMode>("normal");
	const [distance, setDistance] = useState("");
	const [cover, setCover] = useState<dnd5r.Cover>("none");
	const [replaceConcentration, confirmReplacement] = useState(false);
	const [overrideCosts, setOverrideCosts] = useState(false);
	const [busy, setBusy] = useState(false);
	const map = useActiveMapSession();
	const tokens = useEngineTargets(map);
	const chosenTokens = [
		...new Set(
			tokens.flatMap(
				(id) => map?.store.getDoc("tokens", id)?.characterId ?? [],
			),
		),
	];
	const template = selected && dnd5r.activityTemplate(selected.activity);
	const state = dnd5r.SessionState.safeParse(context?.target.state).data;
	const replaces = !!state?.concentration && selected?.spellLevel !== undefined
		&& selected.activity.duration?.concentration === true;
	const selectedCost = selected && activityCost(selected, slot, state?.resources);
	const slots = (["spell", "pact"] as const).flatMap((pool) =>
		((pool === "spell" ? state?.spellSlots : state?.pactSlots) ?? []).flatMap((count, index) =>
			count > 0 && index + 1 >= (selected?.spellLevel ?? 0) ? [{ pool, rank: index + 1 }] : []));
	const requiresSlot =
		selected?.activity.consumption?.some(({ type }) => type === "spellSlot") ===
		true;
	const targets = manual ?? chosenTokens;
	const needsTarget =
		selected?.activity.type === "save" &&
		selected.activity.target?.type !== "self" &&
		!(map && template);
	const range = selected ? dnd5r.rangeInFeet(selected.activity.range) : undefined;
	const distanceFeet = distance.trim() === "" ? undefined : Number(distance);
	const validDistance =
		distanceFeet === undefined ||
		(Number.isFinite(distanceFeet) && distanceFeet >= 0 && distanceFeet <= 10000);
	const maxRange = range ? (range.long ?? range.normal) : undefined;
	const outOfRange =
		validDistance &&
		distanceFeet !== undefined &&
		maxRange !== undefined &&
		distanceFeet > maxRange;
	const supportsCover =
		selected !== undefined &&
		selected.activity.target?.type !== "self" &&
		(selected.activity.type === "attack" ||
			selected.activity.type === "damage" ||
			(selected.activity.type === "save" &&
				selected.activity.save.abilities.includes("dex")));
	const directTotalCoverBlocked =
		supportsCover && !(map && template) && cover === "total";
	const ammoCost = selected?.activity.consumption?.find(
		(cost): cost is Extract<typeof cost, { type: "ammo" }> => cost.type === "ammo",
	);
	const ammoStatus = useMemo(() => {
		if (!ammoCost?.item || !selected) return undefined;
		const row = catalog.entries.get(
			(ammoCost.item.packId ?? selected.row.packId) + "/" + ammoCost.item.entryId,
		);
		if (!row) return undefined;
		const original = row.originalName ?? row.name;
		const remaining = dnd5r
			.remainingInventory(sheet, catalog, state?.ammoSpent)
			.filter(({ name }) => name === row.name || name === original)
			.reduce((sum, item) => sum + item.quantity, 0);
		const required =
			ammoCost.amount *
			(selected.activity.type === "attack" ? Math.max(1, targets.length) : 1);
		return { name: row.name, remaining, required, sufficient: remaining >= required };
	}, [ammoCost, catalog, selected, sheet, state?.ammoSpent, targets.length]);
	const projectileProfile = selected
		? dnd5r.activityProjectiles(selected, {
				characterLevel: sheet.level,
				slotLevel: slot,
			})
		: undefined;
	const allocatedProjectiles = Object.values(projectileAllocations).reduce(
		(sum, count) => sum + count,
		0,
	);
	const targetLimit = selected?.activity.target?.count;
	const tooManyTargets =
		!(map && template) &&
		(projectileProfile
			? allocatedProjectiles > projectileProfile.count
			: targetLimit !== undefined && targets.length > targetLimit);
	const lifecycleStatus = selected
		? dnd5r.activityLifecycleStatus(selected, state)
		: undefined;

	function open(choice: dnd5r.ActivityChoice) {
		setManual(undefined);
		setMode("normal");
		setDistance("");
		setCover("none");
		setOverrideCosts(false);
		confirmReplacement(false);
		const level = choice.spellLevel ?? 0;
		const available = (["spell", "pact"] as const).map((pool) => ({
			pool,
			rank: ((pool === "pact" ? state?.pactSlots : state?.spellSlots) ?? [])
				.findIndex((count, index) => count > 0 && index + 1 >= level) + 1,
		})).find(({ rank }) => rank > 0);
		const initialSlot =
			level > 0 && choice.activity.consumption?.some(({ type }) => type === "spellSlot")
				? available?.rank || level
				: undefined;
		setSlot(initialSlot);
		setPool(available?.pool ?? "spell");
		const initialProjectiles = dnd5r.activityProjectiles(choice, {
			characterLevel: sheet.level,
			slotLevel: initialSlot,
		});
		setProjectileAllocations(
			initialProjectiles
				? seedProjectileAllocations(chosenTokens, initialProjectiles.count)
				: {},
		);
		select(choice);
	}

	async function use() {
		if (!selected || !context?.canPerform || busy) return;
		setBusy(true);
		try {
			let templateId: string | null = null;
			if (template && map) {
				const measure = createMeasureContext(
					map.engine.config,
					map.measure.getPolicy(),
				);
				const factor = /^(m|meters?|metres?|米)$/i.test(measure.units)
					? 0.3048
					: 1;
				const center = map.engine.getView().center;
				const anchor = template.shape === "circle" && tokens.length
					? map.store.getDoc("tokens", tokens[0]!)
					: undefined;
				const geometry: TemplateGeometry = {
					x: anchor ? anchor.x + anchor.width * measure.grid.size / 2 : center.x,
					y: anchor ? anchor.y + anchor.height * measure.grid.size / 2 : center.y,
					shape: template.shape,
					distance: template.distance * factor,
					width: (template.width ?? (template.shape === "rect" ? template.distance : 5)) * factor,
					direction: template.direction ?? map.measure.templates.getSnapshot().direction,
					angle: template.angle ?? 90,
				};
				if (selected.activity.type === "save" && selected.activity.target?.type !== "self"
					&& !coveredTokens(measure, geometry, map.store.getDocs("tokens")).some(({ characterId }) => characterId)) {
					toast.error(t("dnd5r.activity.templateNoTargets"));
					return;
				}
				templateId = await placeTemplate(
					{ engine: map.engine, store: map.store, onError: map.measure.onError },
					measure, geometry, { color: "#ff6b35" },
				);
				if (!templateId) return;
			}
			const allocationList =
				projectileProfile && !templateId
					? toProjectileList(projectileAllocations)
					: undefined;
			const sent = sendSessionCommand("rule:action", {
				action: "activity-use",
				characterId: context.target.characterId,
				input: {
					source: {
						packId: selected.row.packId,
						entryId: selected.row.entryId,
					},
					activityId: selected.id,
					targetIds: templateId
						? []
						: projectileProfile
							? (allocationList?.map(({ characterId }) => characterId) ?? [])
							: targets,
					...(allocationList?.length ? { allocations: allocationList } : {}),
					slotLevel: slot,
					slotPool: pool === "pact" ? pool : undefined,
					templateId: templateId ?? undefined,
					...(selected.activity.type === "attack" && mode !== "normal" ? { mode } : {}),
					...(validDistance && distanceFeet !== undefined ? { distanceFeet } : {}),
					...(supportsCover && cover !== "none" ? { cover } : {}),
					overrideCosts: overrideCosts || undefined,
					replaceConcentration: replaceConcentration || undefined,
				},
			});
			if (!sent) toast.error(t("chat.notConnected"));
			else select(undefined);
		} finally {
			setBusy(false);
		}
	}

	if (!choices.length) return null;
	return (
		<section className="flex flex-col gap-2">
			<h3 className="text-label-large">{t("dnd5r.activity.title")}</h3>
			<div className="flex flex-wrap gap-2">
				{choices.map((choice) => {
					const cost = activityCost(choice, undefined, state?.resources);
					return <Button
						key={choice.row.packId + "/" + choice.row.entryId + "/" + choice.id}
						type="button"
						size="sm"
						variant="outline"
						onClick={() => open(choice)}
					>
						{choice.row.name} ·{" "}
						{activityLabel(choice.activity.type, choice.activity.name)}
						{cost && " · " + cost}
					</Button>;
				})}
			</div>
			<Sheet
				open={selected !== undefined}
				onOpenChange={(value) => {
					if (!value && !busy) select(undefined);
				}}
			>
				<SheetContent
					side="bottom"
					className="inset-x-0 bottom-0 mx-auto max-h-[85dvh] max-w-2xl overflow-y-auto rounded-t-3xl p-5"
				>
					<SheetHeader>
						<SheetTitle>{selected?.row.name}</SheetTitle>
						<SheetDescription>
							{selected && activityLabel(selected.activity.type, selected.activity.name)}
						</SheetDescription>
					</SheetHeader>
					<div className="flex flex-col gap-3">
						{selected?.activity.description && (
							<p>{selected.activity.description}</p>
						)}
						{selected?.activity.type === "summon" ||
						selected?.id === "srd-gm-adjudicate" ? (
							<p className="text-body-small text-foreground-secondary">
								{t(
									selected.activity.type === "summon"
										? "dndManualCast.hint.summon"
										: "dndManualCast.hint.gmAdjudication",
								)}
							</p>
						) : null}
						{selectedCost && <p>{selectedCost}</p>}
						{lifecycleStatus && (
							<p
								className={
									lifecycleStatus.ready
										? "text-body-small text-foreground-secondary"
										: "text-body-small text-danger"
								}
							>
								{lifecycleStatus.ready
									? t(
											`dnd5rSpellLifecycle.status.${lifecycleStatus.kind}` as const,
											{
												current: lifecycleStatus.current,
												max: lifecycleStatus.max,
											},
										)
									: t(
											`dnd5rSpellLifecycle.${lifecycleStatus.reason ?? "requiresCast"}` as const,
											{
												current: lifecycleStatus.current,
												max: lifecycleStatus.max,
											},
										)}
							</p>
						)}
						{ammoStatus && (
							<p className={ammoStatus.sufficient ? "text-body-small text-foreground-secondary" : "text-body-small text-danger"}>
								{t(ammoStatus.sufficient ? "dndCombat.ammoRemaining" : "dndCombat.ammoInsufficient", {
									name: ammoStatus.name,
									remaining: ammoStatus.remaining,
									required: ammoStatus.required,
								})}
							</p>
						)}
						{context && requiresSlot && selected?.spellLevel && slots.length > 0 ? (
							<Choice label={t("dnd5r.activity.slot")} value={pool + ":" + slot}
								options={slots.map(({ pool, rank }) => ({
									value: pool + ":" + rank,
									label: rank + (pool === "pact" ? " · " + t("dnd5r.actions.pactSlots") : ""),
								}))}
								onChange={(value) => {
									const choice = slots.find(({ pool, rank }) => pool + ":" + rank === value);
									if (choice) { setSlot(choice.rank); setPool(choice.pool); }
								}} />
						) : null}
						{context && selected?.activity.type === "attack" ? (
							<Field>
								<FieldLabel>{t("dndCombat.rollMode")}</FieldLabel>
								<ToggleGroup
									type="single"
									value={mode}
									onValueChange={(value) => value && setMode(value as dnd5r.RollMode)}
									className="w-full"
								>
									{(["normal", "advantage", "disadvantage"] as const).map((value) => (
										<ToggleGroupItem key={value} value={value} className="min-h-10 flex-1">
											{t(`dndCombat.rollMode.${value}`)}
										</ToggleGroupItem>
									))}
								</ToggleGroup>
							</Field>
						) : null}
						{context && range && selected?.activity.range?.type !== "self" ? (
							<Field data-invalid={!validDistance || outOfRange}>
								<FieldLabel htmlFor="dnd5r-activity-distance">{t("dndCombat.distance")}</FieldLabel>
								<Input
									id="dnd5r-activity-distance"
									type="text"
									inputMode="numeric"
									value={distance}
									placeholder={t("dndCombat.distancePlaceholder")}
									aria-invalid={!validDistance || outOfRange}
									onInput={(event) => setDistance(event.currentTarget.value)}
									onChange={(event) => setDistance(event.target.value)}
								/>
								<FieldDescription>
									{outOfRange && maxRange !== undefined
										? t("dndCombat.outOfRange", { max: maxRange })
										: range.long !== undefined
											? t("dndCombat.rangeHint", { normal: range.normal, long: range.long })
											: t("dndCombat.rangeSingleHint", { normal: range.normal })}
								</FieldDescription>
								<FieldDescription>
									{t("dndMapMeasure.distanceNote")}
								</FieldDescription>
							</Field>
						) : null}
						{context && supportsCover ? (
							<div className="flex flex-col gap-1">
								<Choice
									label={t("dndCombat.cover")}
									value={cover}
									options={dnd5r.Cover.options.map((value) => ({
										value,
										label: t(`dndCombat.cover.${value}`),
									}))}
									onChange={(value) => setCover(value as dnd5r.Cover)}
								/>
								<p className="text-body-small text-foreground-secondary">
									{t("dndMapMeasure.coverNote")}
								</p>
							</div>
						) : null}
						{context &&
						!(map && template) &&
						selected?.activity.target?.type !== "self" ? (
							projectileProfile ? (
								<ProjectileAllocator
									profile={projectileProfile}
									characters={context.characters}
									allocations={projectileAllocations}
									onChange={setProjectileAllocations}
								/>
							) : (
							<fieldset className="flex flex-col gap-1">
								<legend>
									{t("dnd5r.activity.targets")}
									{targetLimit !== undefined ? ` · ${t("dndCombat.targetLimit", { count: targetLimit })}` : ""}
								</legend>
								{context.characters.map((character) => (
									<label
										key={character.characterId}
										className="flex min-h-9 items-center gap-2"
									>
										<Checkbox
											aria-label={character.name}
											checked={targets.includes(character.characterId)}
											onCheckedChange={(checked) => {
												const next = checked === true
													? [...targets, character.characterId]
													: targets.filter(
															(id) => id !== character.characterId,
														);
												setManual(next);
											}}
										/>
										{character.name}
									</label>
								))}
							</fieldset>
							)
						) : null}
						{context && map && template ? (
							<p>{t("dnd5r.activity.templateCenter")}</p>
						) : null}
						{replaces && <label className="flex items-center gap-2">
							<Checkbox aria-label={t("dnd5r.concentration.replace", { spell: state?.concentration?.name ?? "" })} checked={replaceConcentration} onCheckedChange={(checked) => confirmReplacement(checked === true)} />
							{t("dnd5r.concentration.replace", { spell: state?.concentration?.name ?? "" })}
						</label>}
						{context?.isGm && selected?.activity.consumption?.length ? (
							<label className="flex items-center gap-2">
								<Checkbox aria-label={t("dnd5r.activity.overrideCosts")} checked={overrideCosts} onCheckedChange={(checked) => setOverrideCosts(checked === true)} />
								{t("dnd5r.activity.overrideCosts")}
							</label>
						) : null}
						{context?.canPerform ? (
							<Button
								type="button"
								disabled={
									busy ||
									!validDistance ||
									outOfRange ||
									directTotalCoverBlocked ||
									tooManyTargets ||
									(ammoStatus !== undefined && !ammoStatus.sufficient && !overrideCosts) ||
									(lifecycleStatus !== undefined && !lifecycleStatus.ready) ||
									(replaces && !replaceConcentration) ||
									(needsTarget && !targets.length) ||
									(requiresSlot && !slots.length && !overrideCosts)
								}
								onClick={() => void use()}
							>
								{t(
									map && template
										? "dnd5r.activity.placeAndUse"
										: "dnd5r.activity.use",
								)}
							</Button>
						) : null}
					</div>
				</SheetContent>
			</Sheet>
		</section>
	);
}
