import { daggerheart as dh } from "@cogm/shared";
import { useState } from "react";
import {
	Accordion,
	AccordionContent,
	AccordionItem,
	AccordionTrigger,
} from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
	FieldGroup,
	FieldLabel,
	FieldLegend,
	FieldSet,
} from "@/components/ui/field";
import { NumberStepper } from "@/components/ui/number-stepper";
import { t, useI18nVersion } from "@/i18n";
import type { RuleTurnTrackerControlsProps } from "../types";
import { DaggerheartGmTools, playerTrackerLabel } from "./gm-tools";
import { SelectField, sendTool } from "./gm-ui";

const label = (key: string) => t(`daggerheart.tracker.${key}`);
type EditorProps = Pick<RuleTurnTrackerControlsProps, "characters"> & {
	state: dh.RuleState;
};

function Editor({ characters, state }: EditorProps) {
	const [side, setSide] = useState<string>(state.spotlight?.side ?? "pcs");
	const [holders, setHolders] = useState<Record<string, boolean>>(
		Object.fromEntries(
			state.spotlight?.combatants
				.filter(
					(entry) =>
						state.spotlight?.actingIds.includes(entry.id) &&
						entry.characterId !== null,
				)
				.map((entry) => [entry.characterId, entry.hidden]) ?? [],
		),
	);
	const [count, setCount] = useState(String(state.actionTokens.perRound));
	const candidates = characters.filter((character) => {
		if ((side === "pcs") !== (character.kind === "pc")) return false;
		const parsed = dh.PublicSessionState.safeParse(
			character.state ?? character.publicState,
		);
		return (
			!parsed.success ||
			!parsed.data.deathStatus ||
			parsed.data.deathStatus === "active"
		);
	});
	const activeHolders = candidates.flatMap((character) =>
		Object.hasOwn(holders, character.characterId)
			? [
					{
						characterId: character.characterId,
						hidden: holders[character.characterId],
					},
				]
			: [],
	);
	const validCount =
		/^\d+$/.test(count) && Number(count) >= 1 && Number(count) <= 20;
	const gmSide = state.spotlight?.side === "gm";
	return (
		<FieldGroup className="gap-3">
			<FieldSet className="gap-2">
				<FieldLegend>{label("handoff")}</FieldLegend>
				<SelectField
					name={label("holders")}
					value={side}
					change={(value) => {
						setSide(value);
						setHolders({});
					}}
					options={[
						{ id: "pcs", title: label("pcs") },
						{ id: "gm", title: label("gm") },
					]}
				/>
				{candidates.map(({ characterId, name, kind }) => {
					const selected = Object.hasOwn(holders, characterId);
					return (
						<div key={characterId} className="flex flex-wrap gap-2">
							<FieldLabel>
								<Checkbox
									checked={selected}
									onCheckedChange={(checked) =>
										setHolders((previous) => {
											const next = { ...previous };
											if (checked === true) next[characterId] = kind === "npc";
											else delete next[characterId];
											return next;
										})
									}
								/>
								{name}
							</FieldLabel>
							{selected && kind === "npc" && (
								<FieldLabel>
									<Checkbox
										checked={holders[characterId]}
										onCheckedChange={(checked) =>
											setHolders((previous) => ({
												...previous,
												[characterId]: checked === true,
											}))
										}
									/>
									{label("hidden")}
								</FieldLabel>
							)}
						</div>
					);
				})}
				<div className="flex flex-wrap gap-2">
					<Button
						type="button"
						disabled={side === "pcs" && activeHolders.length === 0}
						onClick={() =>
							sendTool("spotlight-set", { side, holders: activeHolders })
						}
					>
						{label("handoff")}
					</Button>
					{state.spotlight && (
						<Button
							type="button"
							variant="outline"
							onClick={() => sendTool("spotlight-end", {})}
						>
							{label("end")}
						</Button>
					)}
				</div>
			</FieldSet>
			<FieldSet className="gap-2">
				<FieldLegend>{label("variant")}</FieldLegend>
				<FieldLabel>
					<Checkbox
						checked={state.actionTokens.enabled}
						disabled={!validCount}
						onCheckedChange={(checked) =>
							sendTool("spotlight-configure", {
								enabled: checked === true,
								perRound: Number(count),
							})
						}
					/>
					{label("enabled")}
				</FieldLabel>
				<div className="grid grid-cols-2 gap-2">
					<NumberStepper
						min={1}
						max={20}
						value={count}
						onValueChange={setCount}
						label={label("perRound")}
					/>
					<Button
						type="button"
						variant="outline"
						disabled={!validCount}
						onClick={() =>
							sendTool("spotlight-configure", {
								enabled: state.actionTokens.enabled,
								perRound: Number(count),
							})
						}
					>
						{t("common.save")}
					</Button>
				</div>
				{state.actionTokens.enabled && (
					<>
						<Button
							type="button"
							variant="outline"
							onClick={() => sendTool("spotlight-next-round", {})}
						>
							{label("nextRound")}
						</Button>
						<p>
							{t("daggerheart.tracker.gmActions", {
								count: state.actionTokens.gmActions,
							})}
						</p>
						<div className="flex flex-wrap gap-2">
							<Button
								type="button"
								variant="outline"
								disabled={!gmSide || state.fear.current < 1}
								onClick={() => sendTool("spotlight-buy-adversary-action", {})}
							>
								{label("buy")}
							</Button>
							<Button
								type="button"
								variant="outline"
								disabled={!gmSide || state.actionTokens.gmActions < 1}
								onClick={() => sendTool("spotlight-spend-adversary-action", {})}
							>
								{label("spendGm")}
							</Button>
						</div>
					</>
				)}
			</FieldSet>
		</FieldGroup>
	);
}

export function spotlightPlayerLabel(value: unknown) {
	const publicLabel = playerTrackerLabel(value);
	if (publicLabel) return publicLabel;
	const state = dh.RuleState.safeParse(value);
	return state.success && state.data.actionTokens.enabled
		? t("daggerheart.spotlight")
		: null;
}

export function DaggerheartSpotlightControls(
	props: RuleTurnTrackerControlsProps,
) {
	useI18nVersion();
	const parsed = dh.RuleState.safeParse(props.ruleState ?? {});
	const state = parsed.success ? parsed.data : null;
	const pcs = props.characters.filter(
		(character) =>
			character.kind === "pc" &&
			(props.isGm || props.ownCharacterIds.includes(character.characterId)),
	);
	return (
		<div className="flex flex-col gap-3">
			{state?.spotlight?.side === "gm" && (
				<p role="status" className="text-body-medium">
					{label(
						state.spotlight.cause === "fear" ? "fearHandoff" : "gmHandoff",
					)}
				</p>
			)}
			{state?.actionTokens.enabled && pcs.length > 0 && (
				<ul aria-label={label("variant")} className="flex flex-col gap-2">
					{pcs.map(({ characterId, name }) => {
						const { remaining, perRound } = state.actionTokens;
						const available =
							(Object.hasOwn(remaining, characterId)
								? remaining[characterId]
								: undefined) ?? perRound;
						return (
							<li
								key={characterId}
								className="flex flex-wrap items-center gap-2"
							>
								<span>
									{name} ·{" "}
									{t("daggerheart.tracker.pcActions", {
										available,
										max: perRound,
									})}
								</span>
								<Button
									type="button"
									variant="outline"
									size="sm"
									disabled={available < 1}
									onClick={() =>
										sendTool("spotlight-spend-token", {}, characterId)
									}
								>
									{label("spendPc")}
								</Button>
							</li>
						);
					})}
				</ul>
			)}
			{props.isGm && state && (
				<Accordion type="single" collapsible>
					<AccordionItem value="spotlight">
						<AccordionTrigger>{t("daggerheart.spotlight")}</AccordionTrigger>
						<AccordionContent>
							<Editor characters={props.characters} state={state} />
						</AccordionContent>
					</AccordionItem>
				</Accordion>
			)}
			<DaggerheartGmTools {...props} />
		</div>
	);
}
