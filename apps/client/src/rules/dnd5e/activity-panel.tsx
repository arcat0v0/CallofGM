import { Checkbox } from "@/components/ui/checkbox";
import { DndSelectField as Choice } from "./editor-controls";
import { dnd5e, type TemplateGeometry } from "@cogm/shared";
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
> &
	Partial<Pick<RuleSessionSheetProps, "isGm">>;

export function activityCost(choice: dnd5e.ActivityChoice, slot?: number) {
	const args = (choice.activity.consumption ?? []).map((cost) => {
		const kind =
			cost.type === "spellSlot"
				? t("dnd5e.activity.slot") +
					" " +
					(cost.level ?? slot ?? choice.spellLevel)
				: cost.type === "resource"
					? cost.resourceId
					: t("dnd5e.activity." + cost.type);
		return cost.amount + " × " + kind;
	});
	const activation = choice.activity.activation;
	if (
		activation &&
		["action", "bonusAction", "reaction", "legendary", "lair"].includes(
			activation.type,
		)
	)
		args.unshift(
			(activation.cost ?? 1) +
				" × " +
				t("dnd5e.activity.activation." + activation.type),
		);
	return args.join(" · ");
}

export function DndActivityPanel({
	sheet,
	catalog,
	context,
}: {
	sheet: dnd5e.CharacterSheet;
	catalog: dnd5e.DndCatalog;
	context?: Context;
}) {
	const choices = useMemo(
		() => dnd5e.sheetActivities(sheet, catalog),
		[sheet, catalog],
	);
	const [selected, select] = useState<dnd5e.ActivityChoice>();
	const [manual, setManual] = useState<string[] | undefined>();
	const [slot, setSlot] = useState<number>();
	const [pool, setPool] = useState<"spell" | "pact">("spell");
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
	const template = selected && dnd5e.activityTemplate(selected.activity);
	const state = dnd5e.SessionState.safeParse(context?.target.state).data;
	const replaces =
		!!state?.concentration &&
		selected?.spellLevel !== undefined &&
		selected.activity.duration?.concentration === true;
	const slots = (["spell", "pact"] as const).flatMap((pool) =>
		((pool === "spell" ? state?.spellSlots : state?.pactSlots) ?? []).flatMap(
			(count, index) =>
				count > 0 && index + 1 >= (selected?.spellLevel ?? 0)
					? [{ pool, rank: index + 1 }]
					: [],
		),
	);
	const requiresSlot =
		selected?.activity.consumption?.some(({ type }) => type === "spellSlot") ===
		true;
	const targets = manual ?? chosenTokens;
	const needsTarget =
		selected?.activity.type === "save" &&
		selected.activity.target?.type !== "self" &&
		!(map && template);

	function open(choice: dnd5e.ActivityChoice) {
		setManual(undefined);
		setOverrideCosts(false);
		confirmReplacement(false);
		const level = choice.spellLevel ?? 0;
		const available = (["spell", "pact"] as const)
			.map((pool) => ({
				pool,
				rank:
					(
						(pool === "pact" ? state?.pactSlots : state?.spellSlots) ?? []
					).findIndex((count, index) => count > 0 && index + 1 >= level) + 1,
			}))
			.find(({ rank }) => rank > 0);
		setSlot(
			level > 0 &&
				choice.activity.consumption?.some(({ type }) => type === "spellSlot")
				? available?.rank || level
				: undefined,
		);
		setPool(available?.pool ?? "spell");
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
				const anchor =
					template.shape === "circle" && tokens.length
						? map.store.getDoc("tokens", tokens[0]!)
						: undefined;
				const geometry: TemplateGeometry = {
					x: anchor
						? anchor.x + (anchor.width * measure.grid.size) / 2
						: center.x,
					y: anchor
						? anchor.y + (anchor.height * measure.grid.size) / 2
						: center.y,
					shape: template.shape,
					distance: template.distance * factor,
					width:
						(template.width ??
							(template.shape === "rect" ? template.distance : 5)) * factor,
					direction:
						template.direction ?? map.measure.templates.getSnapshot().direction,
					angle: template.angle ?? 90,
				};
				if (
					selected.activity.type === "save" &&
					selected.activity.target?.type !== "self" &&
					!coveredTokens(measure, geometry, map.store.getDocs("tokens")).some(
						({ characterId }) => characterId,
					)
				) {
					toast.error(t("dnd5e.activity.templateNoTargets"));
					return;
				}
				templateId = await placeTemplate(
					{
						engine: map.engine,
						store: map.store,
						onError: map.measure.onError,
					},
					measure,
					geometry,
					{ color: "#ff6b35" },
				);
				if (!templateId) return;
			}
			const sent = sendSessionCommand("rule:action", {
				action: "activity-use",
				characterId: context.target.characterId,
				input: {
					source: {
						packId: selected.row.packId,
						entryId: selected.row.entryId,
					},
					activityId: selected.id,
					targetIds: templateId ? [] : targets,
					slotLevel: slot,
					slotPool: pool === "pact" ? pool : undefined,
					templateId: templateId ?? undefined,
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
			<h3 className="text-label-large">{t("dnd5e.activity.title")}</h3>
			<div className="flex flex-wrap gap-2">
				{choices.map((choice) => (
					<Button
						key={choice.row.packId + "/" + choice.row.entryId + "/" + choice.id}
						type="button"
						size="sm"
						variant="outline"
						onClick={() => open(choice)}
					>
						{choice.row.name} ·{" "}
						{choice.activity.name ??
							t("dnd5e.activity." + choice.activity.type)}
						{activityCost(choice) ? " · " + activityCost(choice) : ""}
					</Button>
				))}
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
							{selected?.activity.name ??
								(selected && t("dnd5e.activity." + selected.activity.type))}
						</SheetDescription>
					</SheetHeader>
					<div className="flex flex-col gap-3">
						{selected?.activity.description && (
							<p>{selected.activity.description}</p>
						)}
						{selected && activityCost(selected, slot) && (
							<p>{activityCost(selected, slot)}</p>
						)}
						{context &&
						requiresSlot &&
						selected?.spellLevel &&
						slots.length > 0 ? (
							<Choice
								label={t("dnd5e.activity.slot")}
								value={pool + ":" + slot}
								options={slots.map(({ pool, rank }) => ({
									value: pool + ":" + rank,
									label:
										rank +
										(pool === "pact"
											? " · " + t("dnd5e.creation.pactSlots")
											: ""),
								}))}
								onChange={(value) => {
									const choice = slots.find(
										({ pool, rank }) => pool + ":" + rank === value,
									);
									if (choice) {
										setSlot(choice.rank);
										setPool(choice.pool);
									}
								}}
							/>
						) : null}
						{context &&
						!(map && template) &&
						selected?.activity.target?.type !== "self" ? (
							<fieldset className="flex flex-col gap-1">
								<legend>{t("dnd5e.activity.targets")}</legend>
								{context.characters.map((character) => (
									<label
										key={character.characterId}
										className="flex min-h-9 items-center gap-2"
									>
										<Checkbox
											aria-label={character.name}
											checked={targets.includes(character.characterId)}
											onCheckedChange={(checked) => {
												const next =
													checked === true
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
						) : null}
						{context && map && template ? (
							<p>{t("dnd5e.activity.templateCenter")}</p>
						) : null}
						{replaces && (
							<label className="flex items-center gap-2">
								<Checkbox
									aria-label={t("dnd5e.concentration.replace", {
										spell: state?.concentration?.name ?? "",
									})}
									checked={replaceConcentration}
									onCheckedChange={(checked) =>
										confirmReplacement(checked === true)
									}
								/>
								{t("dnd5e.concentration.replace", {
									spell: state?.concentration?.name ?? "",
								})}
							</label>
						)}
						{context?.isGm && selected?.activity.consumption?.length ? (
							<label className="flex items-center gap-2">
								<Checkbox
									aria-label={t("dnd5e.activity.overrideCosts")}
									checked={overrideCosts}
									onCheckedChange={(checked) =>
										setOverrideCosts(checked === true)
									}
								/>
								{t("dnd5e.activity.overrideCosts")}
							</label>
						) : null}
						{context?.canPerform ? (
							<Button
								type="button"
								disabled={
									busy ||
									(replaces && !replaceConcentration) ||
									(needsTarget && !targets.length) ||
									(requiresSlot && !slots.length && !overrideCosts)
								}
								onClick={() => void use()}
							>
								{t(
									map && template
										? "dnd5e.activity.placeAndUse"
										: "dnd5e.activity.use",
								)}
							</Button>
						) : null}
					</div>
				</SheetContent>
			</Sheet>
		</section>
	);
}
