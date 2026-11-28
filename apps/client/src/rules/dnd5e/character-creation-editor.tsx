import { dnd5e } from "@cogm/shared";
import { useEffect, useId, useState } from "react";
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
import { useCreationOptions } from "./creation-source";
import { DndLevelUp } from "./level-up";
import { ABILITIES, abilityLabel, SKILLS, skillLabel } from "./labels";

export function DndCharacterCreationEditor({
	sheet: raw,
	creation,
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

	// Keep invalid drafts editable while displaying schema errors.
	const sheet =
		raw && typeof raw === "object"
			? ({ ...dnd5e.createBlankSheet(), ...raw } as dnd5e.CharacterSheet)
			: dnd5e.createBlankSheet();
	const source = useCreationOptions();
	const raceFamily = Object.entries(dnd5e.RACE_FAMILIES).find(([, members]) =>
		members.includes(sheet.raceId),
	)?.[0];
	const familyOptions = Object.keys(dnd5e.RACE_FAMILIES).map((value) => ({
		value,
		label: t(`dnd5e.creation.race.${value}`),
	}));
	const raceOptions = [
		...familyOptions,
		...source
			.options("race")
			.filter(
				({ value }) =>
					!Object.values(dnd5e.RACE_FAMILIES).some((members) =>
						members.includes(value),
					),
			),
	];
	const [method, setMethod] = useState("manual");
	const creationMode = dnd5e.CreationOptions.safeParse(creation?.options)
		.success
		? "rolled"
		: method;
	const roll = dnd5e.CreationRoll.safeParse(creation?.roll?.result);
	const [rollPending, setRollPending] = useState(false);
	const cost = dnd5e.pointBuyCost(sheet.abilities);
	const validScores =
		creationMode === "manual" ||
		(creationMode === "standard" && dnd5e.isStandardArray(sheet.abilities)) ||
		(creationMode === "point-buy" && cost <= dnd5e.POINT_BUY_BUDGET) ||
		(creationMode === "rolled" &&
			roll.success &&
			dnd5e.matchesRolledAbilities(sheet.abilities, roll.data.scores));
	useEffect(
		() => onValidityChange(parsed.success && validScores),
		[onValidityChange, parsed.success, validScores],
	);
	const update = (patch: Partial<dnd5e.CharacterSheet>) =>
		onChange({ ...sheet, ...patch });
	const levels = dnd5e
		.abilityImprovementLevels(sheet.classId)
		.filter((level) => level <= sheet.level - sheet.levelHistory.length);
	const setChoice = (level: number, choice?: dnd5e.AdvancementChoice) => {
		const advancement = sheet.advancement.filter(
			(item) => item.level !== level,
		);
		update({ advancement: choice ? [...advancement, choice] : advancement });
	};
	const scores = dnd5e.applyAbilityIncreases(sheet);
	const baseLevel = sheet.level - sheet.levelHistory.length;
	const spellAbility = dnd5e.CLASSES[sheet.classId]?.spellcastingAbility;
	const spellOptions = source
		.options("spell")
		.filter(({ value }) =>
			dnd5e.canLearnSpell(sheet.classId, baseLevel, value),
		);
	const spellLimit = spellAbility
		? dnd5e.spellChoiceLimit(
				sheet.classId,
				baseLevel,
				dnd5e.abilityModifier(scores[spellAbility]),
			)
		: 0;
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
			{source.fallback && (
				<FieldDescription>{t("dnd5e.creation.emptySource")}</FieldDescription>
			)}
			<nav
				className="flex flex-wrap gap-2"
				aria-label={t("dnd5e.creation.guide")}
			>
				{["identity", "abilities", "training", "levelUp"].map((id) => (
					<Button key={id} type="button" asChild variant="ghost" size="sm">
						<a href={`#${prefix}-${id}`}>{t(`dnd5e.creation.${id}`)}</a>
					</Button>
				))}
			</nav>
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
			<div id={prefix + "-identity"} className="grid gap-4 sm:grid-cols-2">
				{(
					[
						["classId", "className", "class"],
						["raceId", "raceName", "race"],
						["backgroundId", "backgroundName", "background"],
					] as const
				).map(([key, custom, label]) => (
					<div className="flex flex-col gap-2" key={key}>
						<DndSelectField
							label={t(`dnd5e.concept.${label}`)}
							value={
								key === "raceId" ? (raceFamily ?? sheet.raceId) : sheet[key]
							}
							disabled={key === "classId" && sheet.levelHistory.length > 0}
							options={[
								...(key === "raceId" ? raceOptions : source.options(label)),
								{ value: "custom", label: t(`dnd5e.custom.${label}`) },
							]}
							onChange={(value) => {
								if (key === "classId") {
									const permitted = dnd5e.abilityImprovementLevels(value);
									update({
										classId: value,
										subclass: "",
										spellIds: [],
										advancement: sheet.advancement.filter(({ level }) =>
											permitted.includes(level),
										),
									});
								} else if (key === "raceId") {
									update({ raceId: dnd5e.RACE_FAMILIES[value]?.[0] ?? value });
								} else update({ [key]: value });
							}}
						/>
						{key === "raceId" && raceFamily && (
							<DndSelectField
								label={t("dnd5e.creation.subrace")}
								value={sheet.raceId}
								options={source
									.options("race")
									.filter(({ value }) =>
										dnd5e.RACE_FAMILIES[raceFamily]?.includes(value),
									)}
								onChange={(raceId) => update({ raceId })}
							/>
						)}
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
						disabled={sheet.levelHistory.length > 0}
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
				{sheet.level - sheet.levelHistory.length >=
					(dnd5e.SUBCLASS_LEVELS[sheet.classId] ?? Infinity) &&
					dnd5e.CLASSES[sheet.classId] && (
						<DndSelectField
							label={t("dnd5e.creation.initialSubclass")}
							value={sheet.subclass || "none"}
							options={[
								{ value: "none", label: t("dnd5e.advancement.none") },
								{
									value: dnd5e.CLASSES[sheet.classId]!.subclass,
									label: dnd5e.CLASSES[sheet.classId]!.subclass,
								},
							]}
							onChange={(value) =>
								update({ subclass: value === "none" ? "" : value })
							}
						/>
					)}
			</div>
			<FieldSet id={prefix + "-abilities"}>
				<FieldLegend>{t("dnd5e.abilities.base")}</FieldLegend>
				<DndSelectField
					label={t("dnd5e.creation.abilityMethod")}
					value={creationMode}
					disabled={creationMode === "rolled"}
					options={(creationMode === "rolled"
						? ["rolled"]
						: ["manual", "standard", "point-buy"]
					).map((value) => ({ value, label: t(`dnd5e.creation.${value}`) }))}
					onChange={(value) => {
						setMethod(value);
						if (value === "standard") {
							const abilities = Object.fromEntries(
								ABILITIES.map((ability, index) => [
									ability,
									dnd5e.STANDARD_ARRAY[index],
								]),
							);
							update({ abilities: dnd5e.AbilityScores.parse(abilities) });
						}
						if (value === "point-buy")
							update({
								abilities: { str: 8, dex: 8, con: 8, int: 8, wis: 8, cha: 8 },
							});
					}}
				/>
				{creationMode === "rolled" &&
					creation &&
					(roll.success ? (
						<FieldDescription>
							{t("dnd5e.creation.rollResult", {
								scores: roll.data.scores.join(" / "),
							})}
						</FieldDescription>
					) : (
						<Button
							type="button"
							disabled={rollPending || creation.pending}
							onClick={async () => {
								setRollPending(true);
								try {
									const result = dnd5e.CreationRoll.safeParse(
										(await creation.onRoll())?.result,
									);
									if (result.success)
										update({
											abilities: dnd5e.AbilityScores.parse(
												Object.fromEntries(
													ABILITIES.map((ability, index) => [
														ability,
														result.data.scores[index],
													]),
												),
											),
										});
								} finally {
									setRollPending(false);
								}
							}}
						>
							{t("dnd5e.creation.roll")}
						</Button>
					))}
				{creationMode === "point-buy" && (
					<FieldDescription>
						{t("dnd5e.creation.budget", {
							cost: Number.isFinite(cost) ? cost : "—",
							max: dnd5e.POINT_BUY_BUDGET,
						})}
					</FieldDescription>
				)}
				{!validScores && (
					<FieldError>{t("dnd5e.creation.invalidScores")}</FieldError>
				)}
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
			<div id={prefix + "-training"} className="flex flex-col gap-5">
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
					options={source.options("weapon")}
					selected={sheet.weaponIds}
					onToggle={(weapon) =>
						update({
							weaponIds: sheet.weaponIds.includes(weapon)
								? sheet.weaponIds.filter((item) => item !== weapon)
								: [...sheet.weaponIds, weapon],
						})
					}
				/>
				{sheet.backgroundId === "acolyte" && (
					<div className="flex flex-wrap items-center gap-2">
						<FieldDescription>
							{t("dnd5e.creation.acolyteKit")}
						</FieldDescription>
						<Button
							type="button"
							variant="outline"
							onClick={() => {
								const kit = [
									{ name: t("dnd5e.creation.kitSymbol"), quantity: 1 },
									{ name: t("dnd5e.creation.kitPrayer"), quantity: 1 },
									{ name: t("dnd5e.creation.kitIncense"), quantity: 5 },
									{ name: t("dnd5e.creation.kitVestments"), quantity: 1 },
									{ name: t("dnd5e.creation.kitClothes"), quantity: 1 },
									{ name: t("dnd5e.creation.kitGold"), quantity: 15 },
								];
								update({
									inventory: [
										...sheet.inventory,
										...kit.filter(
											({ name }) =>
												!sheet.inventory.some((item) => item.name === name),
										),
									],
								});
							}}
						>
							{t("dnd5e.creation.addKit")}
						</Button>
					</div>
				)}
				{spellOptions.length > 0 && (
					<DndChoiceGrid
						legend={t("dnd5e.spells.title")}
						description={t(
							["cleric", "druid", "wizard", "paladin"].includes(sheet.classId)
								? "dnd5e.creation.prepared"
								: "dnd5e.creation.known",
							{ max: spellLimit },
						)}
						options={spellOptions}
						selected={sheet.spellIds}
						disabled={(id) =>
							!sheet.spellIds.includes(id) &&
							sheet.spellIds.length >= spellLimit
						}
						onToggle={(id) =>
							update({
								spellIds: sheet.spellIds.includes(id)
									? sheet.spellIds.filter((item) => item !== id)
									: [...sheet.spellIds, id],
							})
						}
					/>
				)}
			</div>
			<div id={prefix + "-levelUp"}>
				{parsed.success && (
					<DndLevelUp
						sheet={parsed.data}
						classOptions={source.options("class")}
						spellOptions={source.options("spell")}
						onChange={onChange}
					/>
				)}
			</div>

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
