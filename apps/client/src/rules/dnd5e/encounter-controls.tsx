import { dnd5e } from "@cogm/shared";
import {
	EyeOff,
	Hourglass,
	Play,
	Plus,
	SkipForward,
	UserMinus,
} from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { EndEncounterButton } from "@/features/turn-tracker/end-encounter-button";
import { t } from "@/i18n";
import type { RuleTurnTrackerControlsProps } from "../types";
import { DndChoiceGrid, DndSelectField } from "./editor-controls";
import { sendDndAction } from "./runtime-actions";

function parseInitiative(value: string): number | undefined {
	if (value.trim() === "") return undefined;
	const number = Number(value);
	return Number.isInteger(number) && number >= -30 && number <= 100
		? number
		: undefined;
}

/** GM 的遭遇管理：开始、推进、结束，以及对单个参战者的重排、隐藏、延迟、移出与中途加入 */
function DndEncounterManager({
	state,
	characters,
	canEnd,
}: Pick<RuleTurnTrackerControlsProps, "characters"> & {
	state: dnd5e.EncounterState;
	canEnd: boolean;
}) {
	const [selectedId, setSelectedId] = useState("");
	const [initiative, setInitiative] = useState("");
	const [joinId, setJoinId] = useState("");
	const [joinInitiative, setJoinInitiative] = useState("");
	const combatants = state.combatants;
	const selected =
		combatants.find((item) => item.characterId === selectedId) ?? combatants[0];
	const active = combatants[state.turnIndex];
	const outside = characters.filter(
		(character) =>
			!combatants.some((item) => item.characterId === character.characterId),
	);
	const join =
		outside.find((item) => item.characterId === joinId) ?? outside[0];
	const initiativeValue = parseInitiative(initiative);
	const joinInitiativeValue = parseInitiative(joinInitiative);
	const initiativeInvalid =
		initiative.trim() !== "" && initiativeValue === undefined;
	const joinInitiativeInvalid =
		joinInitiative.trim() !== "" && joinInitiativeValue === undefined;

	return (
		<div className="flex flex-col gap-3">
			<div className="flex flex-wrap gap-2">
				<Button
					type="button"
					variant="tertiary"
					size="sm"
					onClick={() => sendDndAction({ action: "encounter-next" })}
				>
					<SkipForward data-icon="inline-start" />
					{t("dnd5e.encounter.next")}
				</Button>
				<EndEncounterButton
					label={t("dnd5e.encounter.end")}
					canEnd={canEnd}
					onConfirm={() => sendDndAction({ action: "encounter-end" })}
				/>
			</div>

			{selected ? (
				<div className="flex flex-col gap-3 rounded-xl bg-md-surface-container p-3">
					<DndSelectField
						label={t("dnd5e.encounter.combatant")}
						value={selected.characterId}
						options={combatants.map((item) => ({
							value: item.characterId,
							label: item.name,
						}))}
						onChange={setSelectedId}
					/>
					<div className="flex flex-wrap items-end gap-2">
						<Field className="w-28" data-invalid={initiativeInvalid}>
							<FieldLabel htmlFor="dnd-encounter-initiative">
								{t("dnd5e.encounter.initiative")}
							</FieldLabel>
							<Input
								id="dnd-encounter-initiative"
								type="number"
								min={-30}
								max={100}
								value={initiative}
								placeholder={String(selected.initiative)}
								aria-invalid={initiativeInvalid}
								onChange={(event) => setInitiative(event.target.value)}
							/>
						</Field>
						<Button
							type="button"
							variant="outline"
							size="sm"
							disabled={initiativeValue === undefined}
							onClick={() => {
								if (initiativeValue === undefined) return;
								sendDndAction({
									action: "encounter-set-order",
									characterId: selected.characterId,
									input: { initiative: initiativeValue },
								});
								setInitiative("");
							}}
						>
							{t("dnd5e.encounter.setInitiative")}
						</Button>
					</div>
					<div className="flex flex-wrap gap-2">
						<Button
							type="button"
							variant="outline"
							size="sm"
							onClick={() =>
								sendDndAction({
									action: "encounter-hide",
									characterId: selected.characterId,
									input: { hidden: !selected.hidden },
								})
							}
						>
							<EyeOff data-icon="inline-start" />
							{selected.hidden
								? t("dnd5e.encounter.show")
								: t("dnd5e.encounter.hide")}
						</Button>
						{selected.delayed ? (
							<Button
								type="button"
								variant="outline"
								size="sm"
								onClick={() =>
									sendDndAction({
										action: "encounter-resume",
										characterId: selected.characterId,
									})
								}
							>
								<Hourglass data-icon="inline-start" />
								{t("dnd5e.encounter.resume")}
							</Button>
						) : (
							<Button
								type="button"
								variant="outline"
								size="sm"
								disabled={active?.characterId !== selected.characterId}
								onClick={() =>
									sendDndAction({
										action: "encounter-delay",
										characterId: selected.characterId,
									})
								}
							>
								<Hourglass data-icon="inline-start" />
								{t("dnd5e.encounter.delay")}
							</Button>
						)}
						<Button
							type="button"
							variant="dangerSoft"
							size="sm"
							onClick={() =>
								sendDndAction({
									action: "encounter-remove",
									characterId: selected.characterId,
								})
							}
						>
							<UserMinus data-icon="inline-start" />
							{t("dnd5e.encounter.remove")}
						</Button>
					</div>
				</div>
			) : null}

			{join ? (
				<div className="flex flex-col gap-3 rounded-xl bg-md-surface-container p-3">
					<DndSelectField
						label={t("dnd5e.encounter.joinTitle")}
						value={join.characterId}
						options={outside.map((item) => ({
							value: item.characterId,
							label: item.name,
						}))}
						onChange={setJoinId}
					/>
					<div className="flex flex-wrap items-end gap-2">
						<Field className="w-28" data-invalid={joinInitiativeInvalid}>
							<FieldLabel htmlFor="dnd-encounter-join-initiative">
								{t("dnd5e.encounter.initiative")}
							</FieldLabel>
							<Input
								id="dnd-encounter-join-initiative"
								type="number"
								min={-30}
								max={100}
								value={joinInitiative}
								placeholder={t("dnd5e.encounter.rollForMe")}
								aria-invalid={joinInitiativeInvalid}
								onChange={(event) => setJoinInitiative(event.target.value)}
							/>
						</Field>
						<Button
							type="button"
							variant="outline"
							size="sm"
							disabled={joinInitiativeInvalid}
							onClick={() => {
								sendDndAction({
									action: "encounter-add",
									characterId: join.characterId,
									...(joinInitiativeValue === undefined
										? {}
										: { input: { initiative: joinInitiativeValue } }),
								});
								setJoinInitiative("");
							}}
						>
							<Plus data-icon="inline-start" />
							{t("dnd5e.encounter.join")}
						</Button>
					</div>
				</div>
			) : null}
		</div>
	);
}

/** D&D 的回合追踪操作区：只有 GM 可操作，玩家只看通用面板里的顺序 */
function DndTurnTrackerControls({
	view,
	isGm,
	characters,
	ruleState,
}: RuleTurnTrackerControlsProps) {
	const [participantIds, setParticipantIds] = useState<string[] | null>(null);
	if (!isGm) return null;
	const parsed = dnd5e.EncounterState.safeParse(ruleState);
	if (view?.active && parsed.success) {
		return (
			<DndEncounterManager
				state={parsed.data}
				characters={characters}
				canEnd={Boolean(isGm && view?.active)}
			/>
		);
	}
	const selected = (
		participantIds ??
		characters
			.filter((character) => character.kind === "pc")
			.map((character) => character.characterId)
	).filter((id) =>
		characters.some((character) => character.characterId === id),
	);
	return (
		<div className="flex flex-col gap-3">
			<DndChoiceGrid
				legend={t("dnd5e.encounter.participants")}
				description={t("dnd5e.encounter.participantsDescription")}
				options={characters.map((character) => ({
					value: character.characterId,
					label: character.name,
					detail: character.kind === "pc" ? t("common.pc") : t("common.npc"),
				}))}
				selected={selected}
				onToggle={(id) =>
					setParticipantIds(
						selected.includes(id)
							? selected.filter((item) => item !== id)
							: [...selected, id],
					)
				}
			/>
			<div>
				<Button
					type="button"
					variant="primary"
					size="sm"
					disabled={selected.length === 0}
					onClick={() =>
						sendDndAction({
							action: "encounter-start",
							input: { characterIds: selected },
						})
					}
				>
					<Play data-icon="inline-start" />
					{t("dnd5e.encounter.start")}
				</Button>
			</div>
		</div>
	);
}

export { DndTurnTrackerControls };
