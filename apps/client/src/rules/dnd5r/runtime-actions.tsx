import { Checkbox } from "@/components/ui/checkbox";
import type { SnapshotCharacter } from "@cogm/shared";
import { dnd5r } from "@cogm/shared";
import { Moon, Play, SkipForward, Square, Sun } from "lucide-react";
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

export function sendDndAction(payload: dnd5r.Action): boolean {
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
	state: dnd5r.SessionState;
	gm: boolean;
}) {
	const [amount, setAmount] = useState("1");
	const [damageType, setDamageType] = useState<dnd5r.DamageType>("bludgeoning");
	const [recoverHalfHitDice, setRecoverHalfHitDice] = useState(false);
	const [hitDice, setHitDice] = useState("1");
	const numericAmount = Number(amount);
	const validAmount =
		Number.isInteger(numericAmount) &&
		numericAmount >= 1 &&
		numericAmount <= 9999;
	const [diceByFace, setDiceByFace] = useState<Partial<Record<6 | 8 | 10 | 12, number>>>({});
	const selectedDice = ([6, 8, 10, 12] as const).flatMap((face) =>
		Array.from({ length: Math.min(diceByFace[face] ?? 0, state.hitDicePools?.[face] ?? 0) }, () => face));
	const numericHitDice = state.hitDicePools ? selectedDice.length : Number(hitDice);
	const restDice = { hitDice: numericHitDice, ...(state.hitDicePools ? { dice: selectedDice } : {}) };
	const validHitDice =
		Number.isInteger(numericHitDice) &&
		numericHitDice >= 0 &&
		numericHitDice <= 20;
	const conditions = dnd5r.CONDITIONS.filter(
		(condition) => condition !== "exhaustion",
	);

	return (
		<FieldGroup>
			{gm ? (
				<>
					<div className="grid gap-3 sm:grid-cols-3">
						<Field data-invalid={!validAmount}>
							<FieldLabel htmlFor={`dnd-amount-${character.characterId}`}>
								{t("dnd5r.actions.amount")}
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
							<FieldLabel>{t("dnd5r.actions.damageType")}</FieldLabel>
							<Select
								value={damageType}
								onValueChange={(value) =>
									setDamageType(value as dnd5r.DamageType)
								}
							>
								<SelectTrigger>
									<SelectValue />
								</SelectTrigger>
								<SelectContent position="popper">
									<SelectGroup>
										{dnd5r.DAMAGE_TYPES.map((type) => (
											<SelectItem key={type} value={type}>
												{damageLabel(type)}
											</SelectItem>
										))}
									</SelectGroup>
								</SelectContent>
							</Select>
						</Field>
						<div className="flex flex-wrap items-end gap-2">
							{dnd5r.DamageApplication.options.map((mode) => (
								<Button key={mode} type="button" variant={mode === "full" ? "dangerSoft" : "outline"}
									disabled={!validAmount}
									onClick={() => sendDndAction({
										action: "apply-damage", characterId: character.characterId,
										input: { mode, parts: [{ amount: numericAmount, type: damageType }] },
									})}>
									{t("dnd5r.applyDamage." + mode)}
								</Button>
							))}
						</div>
					</div>
					<div className="flex flex-wrap items-end gap-2 rounded-xl bg-md-surface-container p-3">
						<Field className="w-32" data-invalid={!validHitDice}>
							<FieldLabel htmlFor={`dnd-hit-dice-${character.characterId}`}>
								{t("dnd5r.actions.hitDice")}
							</FieldLabel>
							<Input
								id={`dnd-hit-dice-${character.characterId}`}
								type="number"
								min={0}
								max={20}
								disabled={!!state.hitDicePools}
								value={state.hitDicePools ? numericHitDice : hitDice}
								onChange={(event) => setHitDice(event.target.value)}
							/>
							<FieldDescription>
								{t("dnd5r.actions.hitDiceRemaining", {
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
									input: restDice,
								})
							}
						>
							<Sun data-icon="inline-start" />
							{t("dnd5r.actions.shortRest")}
						</Button>
						<Button
							type="button"
							variant="tertiary"
							onClick={() =>
								sendDndAction({
									action: "long-rest",
									characterId: character.characterId,
									input: { recoverHalfHitDice },
								})
							}
						>
							<Moon data-icon="inline-start" />
							{t("dnd5r.actions.longRest")}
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
								{t("dnd5r.actions.stabilize")}
							</Button>
						) : null}
					</div>
				</>
			) : null}
			{gm && <label className="flex gap-2">
				<Checkbox aria-label={t("dnd5r.partyRest.halfHouseRule")} checked={recoverHalfHitDice} onCheckedChange={(checked) => setRecoverHalfHitDice(checked === true)} />
				{t("dnd5r.partyRest.halfHouseRule")}
			</label>}
			{gm && <div className="flex flex-wrap gap-2">
				{(["short", "long"] as const).map((type) => (
					<Button key={type} type="button" variant="outline"
						onClick={() => sendDndAction({ action: "party-rest", input: { type, recoverHalfHitDice } })}>
						{t("dnd5r.partyRest." + type)}
					</Button>
				))}
			</div>}
			{gm && state.itemUses && <Field>
				<FieldLabel>{t("dnd5r.itemRecharge.title")}</FieldLabel>
				<div className="flex flex-wrap gap-2">
					{dnd5r.ItemRechargePeriod.options.map((period) => (
						<Button key={period} type="button" variant="outline"
							onClick={() => sendDndAction({
								action: "item-recharge", characterId: character.characterId, input: { period },
							})}>
							{t("dnd5r.itemRecharge." + period)}
						</Button>
					))}
				</div>
			</Field>}
			{state.hitDicePools && (gm || state.pendingRest) && <Field>
				<FieldLabel>{t("dnd5r.actions.hitDice")}</FieldLabel>
				<div className="grid grid-cols-2 gap-2">
					{([6, 8, 10, 12] as const).filter((face) => state.maxHitDicePools?.[face]).map((face) => (
						<label key={face}>
							d{face} · {state.hitDicePools?.[face] ?? 0}/{state.maxHitDicePools?.[face]}
							<Input type="number" min={0} max={state.hitDicePools?.[face] ?? 0}
								value={diceByFace[face] ?? 0}
								onChange={(event) => setDiceByFace({ ...diceByFace, [face]: Math.max(0, Math.min(20, Number.parseInt(event.target.value, 10) || 0)) })} />
						</label>
					))}
				</div>
			</Field>}
			{state.pendingRest && <Field>
				<FieldLabel htmlFor="pending-rest-dice">{t("dnd5r.actions.hitDice")}</FieldLabel>
				{!state.hitDicePools && <Input id="pending-rest-dice" type="number" min={0} max={state.hitDice}
					value={hitDice} onChange={(event) => setHitDice(event.target.value)} />}
				<Button type="button" disabled={!validHitDice || numericHitDice > state.hitDice}
					onClick={() => sendDndAction({
						action: "rest-confirm", characterId: character.characterId, input: restDice,
					})}>
					{t("dnd5r.partyRest.confirm")}
				</Button>
			</Field>}
			{state.maxSpellSlots.length > 0 ? (
				<Field>
					<FieldLabel>{t("dnd5r.actions.spellSlots")}</FieldLabel>
					<div className="flex flex-wrap gap-2">
						{Array.from(state.maxSpellSlots.entries()).map(([index, max]) =>
							max > 0 ? (
								<div
									key={index + 1}
									className="flex items-center gap-1 rounded-xl bg-md-surface-container p-2"
								>
									<span className="px-1 text-label-medium">
										{t("dnd5r.spells.level", { level: index + 1 })} ·{" "}
										{state.spellSlots[index] ?? 0}/{max}
									</span>
									<Button
										type="button"
										variant="outline"
										size="sm"
										disabled={(state.spellSlots[index] ?? 0) <= 0}
										onClick={() =>
											sendDndAction({
												action: "spell-slot",
												characterId: character.characterId,
												input: { level: index + 1 },
											})
										}
									>
										{t("dnd5r.actions.useSlot")}
									</Button>
									{gm ? (
										<Button
											type="button"
											variant="ghost"
											size="sm"
											disabled={(state.spellSlots[index] ?? 0) >= max}
											onClick={() =>
												sendDndAction({
													action: "spell-slot",
													characterId: character.characterId,
													input: { level: index + 1, restore: true },
												})
											}
										>
											{t("dnd5r.actions.restoreSlot")}
										</Button>
									) : null}
								</div>
							) : null,
						)}
					</div>
				</Field>
			) : null}
			{Object.keys(state.resources).length > 0 ? (
				<Field>
					<FieldLabel>{t("dnd5r.details.resourcesTitle")}</FieldLabel>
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
						legend={t("dnd5r.state.conditions")}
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
									condition: condition as dnd5r.Condition,
									active: !state.conditions.includes(
										condition as dnd5r.Condition,
									),
								},
							})
						}
					/>
					<Field>
						<FieldLabel>{t("dnd5r.state.exhaustion")}</FieldLabel>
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
							<SelectTrigger aria-label={t("dnd5r.state.exhaustion")}>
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
