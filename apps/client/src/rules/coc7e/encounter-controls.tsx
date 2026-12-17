import { coc7e } from "@cogm/shared";
import { Crosshair, EyeOff, Play, Plus, SkipForward, UserMinus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
	Field,
	FieldDescription,
	FieldLabel,
	FieldLegend,
	FieldSet,
} from "@/components/ui/field";
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { EndEncounterButton } from "@/features/turn-tracker/end-encounter-button";
import { t } from "@/i18n";
import { sendSessionCommand } from "@/lib/session-socket";
import type { RuleTurnTrackerControlsProps } from "../types";
import { Coc7eChasePanel } from "./chase-panel";

function sendAction(payload: Record<string, unknown>) {
	if (!sendSessionCommand("rule:action", payload)) {
		toast.error(t("chat.notConnected"));
	}
}

function CharacterSelect({
	label,
	value,
	options,
	onChange,
}: {
	label: string;
	value: string;
	options: Array<{ value: string; label: string }>;
	onChange: (value: string) => void;
}) {
	return (
		<Field>
			<FieldLabel>{label}</FieldLabel>
			<Select value={value} onValueChange={onChange}>
				<SelectTrigger aria-label={label}>
					<SelectValue />
				</SelectTrigger>
				<SelectContent position="popper">
					<SelectGroup>
						{options.map((option) => (
							<SelectItem key={option.value} value={option.value}>
								{option.label}
							</SelectItem>
						))}
					</SelectGroup>
				</SelectContent>
			</Select>
		</Field>
	);
}

/** 开始前：勾选参战者，并可标记持枪就绪（行动顺序按 DEX + 50 计） */
function StartEncounter({
	characters,
}: Pick<RuleTurnTrackerControlsProps, "characters">) {
	const [picked, setPicked] = useState<string[] | null>(null);
	const [armed, setArmed] = useState<string[]>([]);
	const selected = (
		picked ??
		characters
			.filter((character) => character.kind === "pc")
			.map((character) => character.characterId)
	).filter((id) => characters.some((character) => character.characterId === id));
	const toggle = (list: string[], id: string) =>
		list.includes(id) ? list.filter((item) => item !== id) : [...list, id];
	return (
		<div className="flex flex-col gap-3">
			<FieldSet>
				<FieldLegend>{t("coc7e.encounter.participants")}</FieldLegend>
				<FieldDescription>
					{t("coc7e.encounter.participantsDescription")}
				</FieldDescription>
				<div className="flex flex-col gap-1.5">
					{characters.map((character) => {
						const checked = selected.includes(character.characterId);
						return (
							<div
								key={character.characterId}
								className="flex min-h-11 items-center gap-3 rounded-xl bg-md-surface-container px-3 py-2"
							>
								<Checkbox
									id={`coc-enc-${character.characterId}`}
									checked={checked}
									onCheckedChange={() =>
										setPicked(toggle(selected, character.characterId))
									}
								/>
								<FieldLabel
									htmlFor={`coc-enc-${character.characterId}`}
									className="min-w-0 flex-1 cursor-pointer truncate"
								>
									{character.name}
								</FieldLabel>
								<FieldLabel className="flex shrink-0 cursor-pointer items-center gap-1.5 text-label-medium text-md-on-surface-variant">
									<Checkbox
										aria-label={t("coc7e.encounter.firearmReadyFor", {
											name: character.name,
										})}
										checked={armed.includes(character.characterId)}
										disabled={!checked}
										onCheckedChange={() =>
											setArmed(toggle(armed, character.characterId))
										}
									/>
									{t("coc7e.encounter.firearmReady")}
								</FieldLabel>
							</div>
						);
					})}
				</div>
			</FieldSet>
			<div>
				<Button
					type="button"
					variant="primary"
					size="sm"
					disabled={selected.length === 0}
					onClick={() =>
						sendAction({
							action: "encounter-start",
							input: {
								characterIds: selected,
								...(armed.some((id) => selected.includes(id))
									? { readiedFirearmIds: armed.filter((id) => selected.includes(id)) }
									: {}),
							},
						})
					}
				>
					<Play data-icon="inline-start" />
					{t("coc7e.encounter.start")}
				</Button>
			</div>
		</div>
	);
}

function ManageEncounter({
	state,
	characters,
	canEnd,
}: Pick<RuleTurnTrackerControlsProps, "characters"> & {
	state: coc7e.Coc7eEncounterState;
	canEnd: boolean;
}) {
	const [selectedId, setSelectedId] = useState("");
	const [joinId, setJoinId] = useState("");
	const selected =
		state.combatants.find((item) => item.characterId === selectedId) ??
		state.combatants[0];
	const outside = characters.filter(
		(character) =>
			!state.combatants.some((item) => item.characterId === character.characterId),
	);
	const join = outside.find((item) => item.characterId === joinId) ?? outside[0];
	return (
		<div className="flex flex-col gap-3">
			<div className="flex flex-wrap gap-2">
				<Button
					type="button"
					variant="tertiary"
					size="sm"
					onClick={() => sendAction({ action: "encounter-next" })}
				>
					<SkipForward data-icon="inline-start" />
					{t("coc7e.encounter.next")}
				</Button>
				<EndEncounterButton
					label={t("coc7e.encounter.end")}
					canEnd={canEnd}
					onConfirm={() => sendAction({ action: "encounter-end" })}
				/>
			</div>
			{selected ? (
				<div className="flex flex-col gap-3 rounded-xl bg-md-surface-container p-3">
					<CharacterSelect
						label={t("coc7e.encounter.combatant")}
						value={selected.characterId}
						options={state.combatants.map((item) => ({
							value: item.characterId,
							label: item.name,
						}))}
						onChange={setSelectedId}
					/>
					<div className="flex flex-wrap gap-2">
						<Button
							type="button"
							variant="outline"
							size="sm"
							onClick={() =>
								sendAction({
									action: "encounter-set-firearm",
									characterId: selected.characterId,
									input: { ready: !selected.firearmReady },
								})
							}
						>
							<Crosshair data-icon="inline-start" />
							{selected.firearmReady
								? t("coc7e.encounter.lowerFirearm")
								: t("coc7e.encounter.readyFirearm")}
						</Button>
						<Button
							type="button"
							variant="outline"
							size="sm"
							onClick={() =>
								sendAction({
									action: "encounter-hide",
									characterId: selected.characterId,
									input: { hidden: !selected.hidden },
								})
							}
						>
							<EyeOff data-icon="inline-start" />
							{selected.hidden
								? t("coc7e.encounter.show")
								: t("coc7e.encounter.hide")}
						</Button>
						<Button
							type="button"
							variant="dangerSoft"
							size="sm"
							onClick={() =>
								sendAction({
									action: "encounter-remove",
									characterId: selected.characterId,
								})
							}
						>
							<UserMinus data-icon="inline-start" />
							{t("coc7e.encounter.remove")}
						</Button>
					</div>
				</div>
			) : null}
			{join ? (
				<div className="flex flex-col gap-3 rounded-xl bg-md-surface-container p-3">
					<CharacterSelect
						label={t("coc7e.encounter.joinTitle")}
						value={join.characterId}
						options={outside.map((item) => ({
							value: item.characterId,
							label: item.name,
						}))}
						onChange={setJoinId}
					/>
					<div>
						<Button
							type="button"
							variant="outline"
							size="sm"
							onClick={() =>
								sendAction({
									action: "encounter-add",
									characterId: join.characterId,
								})
							}
						>
							<Plus data-icon="inline-start" />
							{t("coc7e.encounter.join")}
						</Button>
					</div>
				</div>
			) : null}
		</div>
	);
}

/** CoC 的回合追踪操作区：仅 GM 可操作，玩家只看通用面板里的 DEX 顺序 */
function Coc7eTurnTrackerControls({
	view,
	isGm,
	characters,
	ownCharacterIds,
	ruleState,
}: RuleTurnTrackerControlsProps) {
	const { encounter, chase } = coc7e.readCoc7eRuleState(ruleState);
	if (!isGm) {
		return chase ? (
			<Coc7eChasePanel
				isGm={false}
				characters={characters}
				ownCharacterIds={ownCharacterIds}
				ruleState={ruleState}
			/>
		) : null;
	}
	return (
		<div className="flex flex-col gap-3">
			{view?.active && encounter ? (
				<ManageEncounter
					state={encounter}
					characters={characters}
					canEnd={Boolean(isGm && view?.active)}
				/>
			) : (
				<StartEncounter characters={characters} />
			)}
			<Coc7eChasePanel
				isGm
				characters={characters}
				ownCharacterIds={ownCharacterIds}
				ruleState={ruleState}
			/>
		</div>
	);
}

export { Coc7eTurnTrackerControls };
