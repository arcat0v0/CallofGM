import type { SnapshotCharacter } from "@cogm/shared";
import { dnd5e } from "@cogm/shared";
import { HeartPulse, Moon, Play, SkipForward, Square, Sun } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
	Field,
	FieldDescription,
	FieldGroup,
	FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { t } from "@/i18n";
import { sendSessionCommand } from "@/lib/session-socket";
import { DndChoiceGrid } from "./editor-controls";
import { conditionLabel, damageLabel } from "./labels";

export function sendDndAction(payload: dnd5e.Action): boolean {
	const sent = sendSessionCommand("rule:action", payload);
	if (!sent) {
		toast.error(t("chat.notConnected"));
		return false;
	}
	return true;
}

export function DndStateActions({
	character,
	state,
	gm,
}: {
	character: SnapshotCharacter;
	state: dnd5e.SessionState;
	gm: boolean;
}) {
	const [amount, setAmount] = useState("1");
	const [damageType, setDamageType] = useState<dnd5e.DamageType>("bludgeoning");
	const [hitDice, setHitDice] = useState("1");
	const numericAmount = Number(amount);
	const validAmount =
		Number.isInteger(numericAmount) &&
		numericAmount >= 1 &&
		numericAmount <= 9999;
	const numericHitDice = Number(hitDice);
	const validHitDice =
		Number.isInteger(numericHitDice) &&
		numericHitDice >= 0 &&
		numericHitDice <= 20;
	const conditions = dnd5e.CONDITIONS.filter(
		(condition) => condition !== "exhaustion",
	);

	return (
		<FieldGroup>
			{gm && (
				<div className="flex flex-wrap gap-2">
					<Button
						type="button"
						variant="outline"
						onClick={() =>
							sendDndAction({ action: "party-rest", input: { type: "short" } })
						}
					>
						{t("dnd5e.actions.partyShortRest")}
					</Button>
					<Button
						type="button"
						variant="outline"
						onClick={() =>
							sendDndAction({ action: "party-rest", input: { type: "long" } })
						}
					>
						{t("dnd5e.actions.partyLongRest")}
					</Button>
				</div>
			)}
			{!gm && state.pendingRest === "short" && (
				<Field>
					<FieldLabel htmlFor="dnd5e-rest-dice">
						{t("dnd5e.actions.hitDice")}
					</FieldLabel>
					<Input
						id="dnd5e-rest-dice"
						type="number"
						min={0}
						max={state.hitDice}
						value={hitDice}
						onChange={(event) => setHitDice(event.target.value)}
					/>
					<Button
						type="button"
						disabled={!validHitDice || numericHitDice > state.hitDice}
						onClick={() =>
							sendDndAction({
								action: "rest-confirm",
								characterId: character.characterId,
								input: { hitDice: numericHitDice },
							})
						}
					>
						{t("dnd5e.actions.confirmRest")}
					</Button>
				</Field>
			)}
			{gm ? (
				<>
					<div className="grid gap-3 sm:grid-cols-3">
						<Field data-invalid={!validAmount}>
							<FieldLabel htmlFor={`dnd-amount-${character.characterId}`}>
								{t("dnd5e.actions.amount")}
							</FieldLabel>
							<Input
								id={`dnd-amount-${character.characterId}`}
								type="number"
								min={1}
								max={9999}
								value={amount}
								aria-invalid={!validAmount}
								onChange={(event) => setAmount(event.target.value)}
							/>
						</Field>
						<Field>
							<FieldLabel>{t("dnd5e.actions.damageType")}</FieldLabel>
							<Select
								value={damageType}
								onValueChange={(value) =>
									setDamageType(value as dnd5e.DamageType)
								}
							>
								<SelectTrigger>
									<SelectValue />
								</SelectTrigger>
								<SelectContent position="popper">
									<SelectGroup>
										{dnd5e.DAMAGE_TYPES.map((type) => (
											<SelectItem key={type} value={type}>
												{damageLabel(type)}
											</SelectItem>
										))}
									</SelectGroup>
								</SelectContent>
							</Select>
						</Field>
						<div className="flex flex-wrap items-end gap-2">
							{gm ? (
								<Button
									type="button"
									variant="dangerSoft"
									disabled={!validAmount}
									onClick={() =>
										sendDndAction({
											action: "damage",
											characterId: character.characterId,
											input: { amount: numericAmount, type: damageType },
										})
									}
								>
									{t("dnd5e.actions.damage")}
								</Button>
							) : null}
							{gm ? (
								<Button
									type="button"
									variant="tertiary"
									disabled={!validAmount}
									onClick={() =>
										sendDndAction({
											action: "heal",
											characterId: character.characterId,
											input: { amount: numericAmount },
										})
									}
								>
									<HeartPulse data-icon="inline-start" />
									{t("dnd5e.actions.heal")}
								</Button>
							) : null}
							<Button
								type="button"
								variant="outline"
								disabled={!validAmount}
								onClick={() =>
									sendDndAction({
										action: "temp-hp",
										characterId: character.characterId,
										input: { amount: numericAmount },
									})
								}
							>
								{t("dnd5e.actions.tempHp")}
							</Button>
						</div>
					</div>
					<div className="flex flex-wrap items-end gap-2 rounded-xl bg-md-surface-container p-3">
						<Field className="w-32" data-invalid={!validHitDice}>
							<FieldLabel htmlFor={`dnd-hit-dice-${character.characterId}`}>
								{t("dnd5e.actions.hitDice")}
							</FieldLabel>
							<Input
								id={`dnd-hit-dice-${character.characterId}`}
								type="number"
								min={0}
								max={20}
								value={hitDice}
								onChange={(event) => setHitDice(event.target.value)}
							/>
							<FieldDescription>
								{t("dnd5e.actions.hitDiceRemaining", {
									current: state.hitDice,
									max: state.maxHitDice,
								})}
							</FieldDescription>
						</Field>
						<Button
							type="button"
							variant="tertiary"
							disabled={!validHitDice}
							onClick={() =>
								sendDndAction({
									action: "short-rest",
									characterId: character.characterId,
									input: { hitDice: numericHitDice },
								})
							}
						>
							<Sun data-icon="inline-start" />
							{t("dnd5e.actions.shortRest")}
						</Button>
						<Button
							type="button"
							variant="tertiary"
							onClick={() =>
								sendDndAction({
									action: "long-rest",
									characterId: character.characterId,
								})
							}
						>
							<Moon data-icon="inline-start" />
							{t("dnd5e.actions.longRest")}
						</Button>
						{state.hp === 0 && !state.deathSaves.stable ? (
							<Button
								type="button"
								variant="outline"
								onClick={() =>
									sendDndAction({
										action: "stabilize",
										characterId: character.characterId,
									})
								}
							>
								{t("dnd5e.actions.stabilize")}
							</Button>
						) : null}
					</div>
				</>
			) : null}
			{[
				{
					pact: false,
					current: state.spellSlots,
					maximum: state.maxSpellSlots,
				},
				{ pact: true, current: state.pactSlots, maximum: state.maxPactSlots },
			]
				.filter(({ maximum }) => maximum.length > 0)
				.map(({ pact, current, maximum }) => (
					<Field key={pact ? "pact" : "standard"}>
						<FieldLabel>
							{t(
								pact ? "dnd5e.creation.pactSlots" : "dnd5e.actions.spellSlots",
							)}
						</FieldLabel>
						<div className="flex flex-wrap gap-2">
							{Array.from(maximum.entries()).map(([index, max]) =>
								max > 0 ? (
									<div
										key={index + 1}
										className="flex items-center gap-1 rounded-xl bg-md-surface-container p-2"
									>
										<span className="px-1 text-label-medium">
											{t("dnd5e.spells.level", { level: index + 1 })} ·{" "}
											{current[index] ?? 0}/{max}
										</span>
										<Button
											type="button"
											variant="outline"
											size="sm"
											disabled={(current[index] ?? 0) <= 0}
											onClick={() =>
												sendDndAction({
													action: "spell-slot",
													characterId: character.characterId,
													input: { level: index + 1, pact },
												})
											}
										>
											{t("dnd5e.actions.useSlot")}
										</Button>
										{gm ? (
											<Button
												type="button"
												variant="ghost"
												size="sm"
												disabled={(current[index] ?? 0) >= max}
												onClick={() =>
													sendDndAction({
														action: "spell-slot",
														characterId: character.characterId,
														input: { level: index + 1, restore: true, pact },
													})
												}
											>
												{t("dnd5e.actions.restoreSlot")}
											</Button>
										) : null}
									</div>
								) : null,
							)}
						</div>
					</Field>
				))}
			{Object.keys(state.resources).length > 0 ? (
				<Field>
					<FieldLabel>{t("dnd5e.details.resourcesTitle")}</FieldLabel>
					<div className="grid gap-2 sm:grid-cols-2">
						{Object.entries(state.resources).map(([id, resource]) => (
							<div
								key={id}
								className="flex items-center gap-2 rounded-xl bg-md-surface-container px-3 py-2"
							>
								<span className="min-w-0 flex-1 truncate">{resource.name}</span>
								<span className="text-label-medium tabular-nums">
									{resource.current}/{resource.max}
								</span>
								<Button
									type="button"
									variant="outline"
									size="sm"
									disabled={resource.current <= 0}
									onClick={() =>
										sendDndAction({
											action: "resource",
											characterId: character.characterId,
											input: { id, delta: -1 },
										})
									}
								>
									−1
								</Button>
								{gm ? (
									<Button
										type="button"
										variant="ghost"
										size="sm"
										disabled={resource.current >= resource.max}
										onClick={() =>
											sendDndAction({
												action: "resource",
												characterId: character.characterId,
												input: { id, delta: 1 },
											})
										}
									>
										+1
									</Button>
								) : null}
							</div>
						))}
					</div>
				</Field>
			) : null}
			{gm ? (
				<>
					<DndChoiceGrid
						legend={t("dnd5e.state.conditions")}
						options={conditions.map((condition) => ({
							value: condition,
							label: conditionLabel(condition),
						}))}
						selected={state.conditions}
						onToggle={(condition) =>
							sendDndAction({
								action: "condition",
								characterId: character.characterId,
								input: {
									condition: condition as dnd5e.Condition,
									active: !state.conditions.includes(
										condition as dnd5e.Condition,
									),
								},
							})
						}
					/>
					<Field>
						<FieldLabel>{t("dnd5e.state.exhaustion")}</FieldLabel>
						<Select
							value={String(state.exhaustion)}
							onValueChange={(value) => {
								const level = Number(value);
								sendDndAction({
									action: "condition",
									characterId: character.characterId,
									input: {
										condition: "exhaustion",
										active: level > 0,
										level: Math.max(1, level),
									},
								});
							}}
						>
							<SelectTrigger aria-label={t("dnd5e.state.exhaustion")}>
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectGroup>
									{[0, 1, 2, 3, 4, 5, 6].map((level) => (
										<SelectItem key={level} value={String(level)}>
											{level}
										</SelectItem>
									))}
								</SelectGroup>
							</SelectContent>
						</Select>
					</Field>
				</>
			) : null}
		</FieldGroup>
	);
}
