import { dnd5e } from "@cogm/shared";
import { useEffect, useId } from "react";
import {
	Field,
	FieldDescription,
	FieldError,
	FieldLabel,
	FieldLegend,
	FieldSet,
} from "@/components/ui/field";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { t } from "@/i18n";
import type { RuleCreationEditorProps } from "../types";
import { DndChoiceGrid, DndSelectField } from "./editor-controls";
import { ABILITIES, abilityLabel, SKILLS, skillLabel } from "./labels";

export function DndCharacterCreationEditor({
	sheet: raw,
	onChange,
	onValidityChange,
	showValidation,
	characterName,
	onCharacterNameChange,
	background,
	onBackgroundChange,
	backgroundRequired,
	portraitPreviewUrl,
	portraitPending,
	onPickPortraitFile,
	onClearPendingPortrait,
	onManageExpressions,
	onSubmitAction,
	submitLabel,
	submitPending,
	identityHeaderSlot,
	children,
}: RuleCreationEditorProps) {
	const prefix = useId();
	const abilityOptions = ABILITIES.map((value) => ({
		value,
		label: abilityLabel(value),
	}));
	const parsed = dnd5e.CharacterSheet.safeParse(raw);
	useEffect(
		() => onValidityChange(parsed.success),
		[onValidityChange, parsed.success],
	);
	// Keep invalid drafts editable while displaying schema errors.
	const sheet =
		raw && typeof raw === "object"
			? ({ ...dnd5e.createBlankSheet(), ...raw } as dnd5e.CharacterSheet)
			: dnd5e.createBlankSheet();
	const update = (patch: Partial<dnd5e.CharacterSheet>) =>
		onChange({ ...sheet, ...patch });
	const levels = dnd5e
		.abilityImprovementLevels(sheet.classId)
		.filter((level) => level <= sheet.level);
	const setChoice = (level: number, choice?: dnd5e.AdvancementChoice) => {
		const advancement = sheet.advancement.filter(
			(item) => item.level !== level,
		);
		update({ advancement: choice ? [...advancement, choice] : advancement });
	};
	const scores = dnd5e.applyAbilityIncreases(sheet);
	return (
		<div className="flex flex-col gap-5">
			{onCharacterNameChange && (
				<Field>
					<FieldLabel htmlFor={prefix + "-name"}>
						{t("characterCreation.name")}
					</FieldLabel>
					<Input
						id={prefix + "-name"}
						required
						maxLength={100}
						value={characterName ?? ""}
						onChange={(event) => onCharacterNameChange(event.target.value)}
					/>
				</Field>
			)}
			{identityHeaderSlot}
			{onPickPortraitFile && (
				<Field>
					{portraitPreviewUrl && (
						<img
							src={portraitPreviewUrl}
							alt={t("characterCreation.portrait")}
							className="size-24 rounded-lg object-cover"
						/>
					)}
					<FieldLabel htmlFor={prefix + "-portrait"}>
						{t("characterCreation.portraitUpload")}
					</FieldLabel>
					<Input
						id={prefix + "-portrait"}
						type="file"
						accept="image/png,image/jpeg,image/webp"
						onChange={(event) => {
							const file = event.currentTarget.files?.[0];
							event.currentTarget.value = "";
							if (file) onPickPortraitFile(file);
						}}
					/>
					<div className="flex flex-wrap gap-2">
						{portraitPending && onClearPendingPortrait && (
							<Button
								type="button"
								variant="ghost"
								onClick={onClearPendingPortrait}
							>
								{t("characterCreation.portraitRemove")}
							</Button>
						)}
						{onManageExpressions && (
							<Button
								type="button"
								variant="ghost"
								onClick={onManageExpressions}
							>
								{t("characterCreation.portraitManageExpressions")}
							</Button>
						)}
					</div>
				</Field>
			)}
			{onBackgroundChange && (
				<Field>
					<FieldLabel htmlFor={prefix + "-background"}>
						{t("characterProfile.detailedBackground")}
					</FieldLabel>
					<Textarea
						id={prefix + "-background"}
						required={backgroundRequired}
						maxLength={4000}
						value={background ?? ""}
						onChange={(event) => onBackgroundChange(event.target.value)}
					/>
				</Field>
			)}
			{children}
			<div className="grid gap-4 sm:grid-cols-2">
				{(
					[
						["classId", "className", "class", dnd5e.CLASSES],
						["raceId", "raceName", "race", dnd5e.RACES],
						["backgroundId", "backgroundName", "background", dnd5e.BACKGROUNDS],
					] as const
				).map(([key, custom, label, entries]) => (
					<div className="flex flex-col gap-2" key={key}>
						<DndSelectField
							label={t(`dnd5e.concept.${label}`)}
							value={sheet[key]}
							options={[
								...Object.entries(entries).map(([value, entry]) => ({
									value,
									label: entry.name,
								})),
								{ value: "custom", label: t(`dnd5e.custom.${label}`) },
							]}
							onChange={(value) => {
								if (key === "classId") {
									const permitted = dnd5e.abilityImprovementLevels(value);
									update({
										classId: value,
										advancement: sheet.advancement.filter(({ level }) =>
											permitted.includes(level),
										),
									});
								} else update({ [key]: value });
							}}
						/>
						{sheet[key] === "custom" && (
							<Input
								aria-label={t(`dnd5e.custom.${label}`)}
								value={sheet[custom] ?? ""}
								onChange={(event) =>
									update({ [custom]: event.target.value || undefined })
								}
							/>
						)}
					</div>
				))}
				<Field>
					<FieldLabel htmlFor={prefix + "-level"}>
						{t("dnd5e.concept.level")}
					</FieldLabel>
					<Input
						id={prefix + "-level"}
						type="number"
						min={1}
						max={20}
						value={sheet.level}
						onChange={(event) => {
							const level = Number(event.target.value);
							update({
								level,
								advancement: sheet.advancement.filter(
									(choice) => choice.level <= level,
								),
							});
						}}
					/>
				</Field>
			</div>
			<FieldSet>
				<FieldLegend>{t("dnd5e.abilities.base")}</FieldLegend>
				<div className="grid gap-3 sm:grid-cols-3">
					{ABILITIES.map((ability) => (
						<Field key={ability}>
							<FieldLabel htmlFor={`${prefix}-${ability}`}>
								{abilityLabel(ability)}
							</FieldLabel>
							<Input
								id={`${prefix}-${ability}`}
								type="number"
								min={1}
								max={30}
								value={sheet.abilities[ability]}
								onChange={(event) =>
									update({
										abilities: {
											...sheet.abilities,
											[ability]: Number(event.target.value),
										},
									})
								}
							/>
							<FieldDescription>
								{t("dnd5e.abilities.total", { score: scores[ability] })}
							</FieldDescription>
						</Field>
					))}
				</div>
			</FieldSet>
			{levels.map((level) => {
				const choice = sheet.advancement.find((item) => item.level === level);
				return (
					<FieldSet key={level}>
						<DndSelectField
							label={t("dnd5e.advancement.level", { level })}
							value={choice?.kind ?? "none"}
							options={["none", "ability", "feat"].map((value) => ({
								value,
								label: t(`dnd5e.advancement.${value}`),
							}))}
							onChange={(value) =>
								setChoice(
									level,
									value === "ability"
										? { level, kind: "ability", abilities: ["str", "str"] }
										: value === "feat"
											? { level, kind: "feat", name: "" }
											: undefined,
								)
							}
						/>
						{choice?.kind === "ability" &&
							([0, 1] as const).map((index) => (
								<DndSelectField
									key={index}
									label={t("dnd5e.advancement.point", { number: index + 1 })}
									value={choice.abilities[index]}
									options={abilityOptions}
									onChange={(value) => {
										const abilities: [dnd5e.Ability, dnd5e.Ability] = [
											...choice.abilities,
										];
										abilities[index] = dnd5e.Ability.parse(value);
										setChoice(level, { ...choice, abilities });
									}}
								/>
							))}
						{choice?.kind === "feat" && (
							<Input
								aria-label={t("dnd5e.advancement.feat")}
								value={choice.name}
								onChange={(event) =>
									setChoice(level, { ...choice, name: event.target.value })
								}
							/>
						)}
					</FieldSet>
				);
			})}
			<DndChoiceGrid
				legend={t("dnd5e.proficiencies.skills")}
				options={SKILLS.map((value) => ({ value, label: skillLabel(value) }))}
				selected={sheet.skills}
				onToggle={(value) => {
					const skill = dnd5e.Skill.parse(value);
					update({
						skills: sheet.skills.includes(skill)
							? sheet.skills.filter((item) => item !== skill)
							: [...sheet.skills, skill],
					});
				}}
			/>
			<DndSelectField
				label={t("dnd5e.equipment.armor")}
				value={sheet.armorId ?? "none"}
				options={[
					{ value: "none", label: t("dnd5e.equipment.noArmor") },
					...Object.entries(dnd5e.ARMORS).map(([value, entry]) => ({
						value,
						label: entry.name,
					})),
				]}
				onChange={(value) =>
					update({ armorId: value === "none" ? null : value })
				}
			/>
			<Field orientation="horizontal">
				<Checkbox
					id={prefix + "-shield"}
					checked={sheet.shield}
					onCheckedChange={(value) => update({ shield: value === true })}
				/>
				<FieldLabel htmlFor={prefix + "-shield"}>
					{t("dnd5e.equipment.shield")}
				</FieldLabel>
			</Field>
			<DndChoiceGrid
				legend={t("dnd5e.equipment.weaponsTitle")}
				options={Object.entries(dnd5e.WEAPONS).map(([value, entry]) => ({
					value,
					label: entry.name,
				}))}
				selected={sheet.weaponIds}
				onToggle={(weapon) =>
					update({
						weaponIds: sheet.weaponIds.includes(weapon)
							? sheet.weaponIds.filter((item) => item !== weapon)
							: [...sheet.weaponIds, weapon],
					})
				}
			/>
			{showValidation && !parsed.success && (
				<FieldError>
					{t("dnd5e.validation.sheet", {
						issue: parsed.error.issues[0]?.path.join(".") ?? "",
					})}
				</FieldError>
			)}
			{onSubmitAction && (
				<Button
					type="button"
					variant="primary"
					className="self-end"
					disabled={submitPending}
					onClick={onSubmitAction}
				>
					{submitLabel ?? t("common.save")}
				</Button>
			)}
		</div>
	);
}
