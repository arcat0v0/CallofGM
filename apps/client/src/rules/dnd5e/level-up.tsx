import { dnd5e } from "@cogm/shared";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
	Field,
	FieldDescription,
	FieldError,
	FieldLabel,
	FieldLegend,
	FieldSet,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { t } from "@/i18n";
import { DndChoiceGrid, DndSelectField } from "./editor-controls";
import { abilityLabel } from "./labels";

type Option = { value: string; label: string };
export function DndLevelUp({
	sheet,
	classOptions,
	spellOptions,
	onChange,
}: {
	sheet: dnd5e.CharacterSheet;
	classOptions: Option[];
	spellOptions: Option[];
	onChange: (sheet: dnd5e.CharacterSheet) => void;
}) {
	const prefix = useId();
	const [open, setOpen] = useState(false);
	const [selected, setSelected] = useState(sheet.classId);
	const [hpMethod, setHpMethod] = useState<"average" | "rolled">("average");
	const [rolledHp, setRolledHp] = useState(1);
	const [subclass, setSubclass] = useState("");
	const [tool, setTool] = useState("");
	const [skill, setSkill] = useState<dnd5e.Skill | null>(null);
	const [spellIds, setSpells] = useState<string[]>([]);
	const [allowFeats, setAllowFeats] = useState(false);
	const [feat, setFeat] = useState("");
	const [mode, setMode] = useState("ability");
	const [first, setFirst] = useState<dnd5e.Ability>("str");
	const [second, setSecond] = useState<dnd5e.Ability>("str");
	const [message, setMessage] = useState("");
	const career = dnd5e.classProgress(sheet);
	const scores = dnd5e.applyAbilityIncreases(sheet);
	const classLevel =
		(career.find((entry) => entry.classId === selected)?.level ?? 0) + 1;
	const entry = dnd5e.CLASSES[selected];
	const choosesSubclass = dnd5e.SUBCLASS_LEVELS[selected] === classLevel;
	const choosesAsi = dnd5e
		.abilityImprovementLevels(selected)
		.includes(classLevel);
	const options = classOptions.filter(
		({ value }) =>
			value === sheet.classId ||
			(dnd5e.meetsMulticlassPrerequisite(sheet.classId, scores) &&
				dnd5e.meetsMulticlassPrerequisite(value, scores)),
	);
	const abilities = dnd5e.ABILITIES.map((value) => ({
		value,
		label: abilityLabel(value),
	}));
	const alreadyKnown = new Set([
		...(selected === sheet.classId ? sheet.spellIds : []),
		...sheet.levelHistory
			.filter(({ classId }) => classId === selected)
			.flatMap((choice) => choice.spellIds),
	]);
	const ability = entry?.spellcastingAbility;
	const newSpellLimit = ability
		? Math.max(
				0,
				dnd5e.spellChoiceLimit(
					selected,
					classLevel,
					dnd5e.abilityModifier(scores[ability]),
				) - alreadyKnown.size,
			)
		: 0;
	const availableSpells = spellOptions.filter(
		({ value }) =>
			!alreadyKnown.has(value) &&
			dnd5e.canLearnSpell(selected, classLevel, value),
	);
	const instrumentChoice =
		classLevel === 1 && selected === "bard" && sheet.classId !== selected;
	const skillChoice =
		classLevel === 1 &&
		selected !== sheet.classId &&
		!!dnd5e.MULTICLASS_SKILL_COUNT[selected];
	const features = dnd5e.classFeatures(selected, classLevel);
	const preview = entry
		? dnd5e.deriveCharacter({
				...sheet,
				level: sheet.level + 1,
				levelHistory: [
					...sheet.levelHistory,
					{
						classId: selected,
						hp: entry.hitDie / 2 + 1,
						hpMethod: "average",
						spellIds: [],
						skills: [],
					},
				],
			})
		: null;
	const slotSummary = preview?.spellSlots
		.map((count, index) => (count ? `${index + 1}: ${count}` : ""))
		.filter(Boolean)
		.join(" · ");

	const reset = () => {
		setOpen(false);
		setSpells([]);
		setSkill(null);
		setTool("");
		setSubclass("");
		setMessage("");
		setFeat("");
		setSelected(sheet.classId);
		setHpMethod("average");
		setMode("ability");
		setRolledHp(1);
	};
	const apply = () => {
		if (!entry) return;
		const level = sheet.level + 1;
		const choice: dnd5e.LevelChoice = {
			classId: selected,
			hpMethod,
			hp: hpMethod === "average" ? entry.hitDie / 2 + 1 : rolledHp,
			...(choosesSubclass ? { subclass: subclass || entry.subclass } : {}),
			spellIds,
			skills: skillChoice && skill ? [skill] : [],
			...(instrumentChoice && tool.trim() ? { tool } : {}),
		};
		try {
			const next = dnd5e.advanceCharacter(
				sheet,
				choice,
				choosesAsi
					? mode === "feat" && allowFeats
						? { kind: "feat", level, name: feat }
						: { kind: "ability", level, abilities: [first, second] }
					: undefined,
			);
			onChange(next);
			reset();
		} catch {
			setMessage(t("dnd5e.creation.invalidLevel"));
		}
	};
	return (
		<FieldSet>
			<FieldLegend>{t("dnd5e.creation.levelUp")}</FieldLegend>
			<div className="flex flex-wrap gap-2">
				{career.map(({ classId, level }) => (
					<span key={classId}>
						{dnd5e.CLASSES[classId]?.name ?? classId} · {level}
					</span>
				))}
			</div>
			<div className="flex flex-wrap gap-2">
				<Button
					type="button"
					variant="outline"
					disabled={sheet.level >= 20 || !!sheet.creatureId || !options.length}
					onClick={() => (open ? reset() : setOpen(true))}
				>
					{t(open ? "common.cancel" : "dnd5e.creation.levelUp")}
				</Button>
				{!open && sheet.levelHistory.length > 0 && (
					<Button
						type="button"
						variant="ghost"
						onClick={() => onChange(dnd5e.undoLevel(sheet))}
					>
						{t("dnd5e.creation.undoLevel")}
					</Button>
				)}
			</div>
			{open && entry && (
				<>
					<DndSelectField
						label={t("dnd5e.concept.class")}
						value={selected}
						options={options}
						onChange={(value) => {
							setSelected(value);
							setSpells([]);
							setSkill(null);
							setTool("");
							setSubclass("");
							setMessage("");
						}}
					/>
					<FieldDescription>
						{t("dnd5e.creation.nextClassLevel", {
							level: classLevel,
							die: entry.hitDie,
						})}
					</FieldDescription>
					{features.length > 0 && (
						<ul className="list-disc ps-5">
							{features.map((key) => (
								<li key={key}>{t(`dnd5e.feature.${key}`)}</li>
							))}
						</ul>
					)}
					<DndSelectField
						label={t("dnd5e.creation.hp")}
						value={hpMethod}
						options={[
							{
								value: "average",
								label: t("dnd5e.creation.average", {
									hp: entry.hitDie / 2 + 1,
								}),
							},
							{ value: "rolled", label: t("dnd5e.creation.hpRoll") },
						]}
						onChange={(value) =>
							setHpMethod(value === "rolled" ? "rolled" : "average")
						}
					/>
					{hpMethod === "rolled" && (
						<Input
							aria-label={t("dnd5e.creation.hpRoll")}
							type="number"
							min={1}
							max={entry.hitDie}
							value={rolledHp}
							onChange={(event) => setRolledHp(Number(event.target.value))}
						/>
					)}
					{hpMethod === "rolled" && (
						<Button
							type="button"
							variant="outline"
							onClick={() =>
								setRolledHp(Math.floor(Math.random() * entry.hitDie) + 1)
							}
						>
							{t("dnd5e.creation.rollHp")}
						</Button>
					)}
					{slotSummary && (
						<FieldDescription>
							{t("dnd5e.creation.spellPreview", { slots: slotSummary })}
						</FieldDescription>
					)}

					{choosesSubclass && (
						<DndSelectField
							label={t("dnd5e.view.subclass")}
							value={subclass || entry.subclass}
							options={[{ value: entry.subclass, label: entry.subclass }]}
							onChange={setSubclass}
						/>
					)}
					{choosesAsi && (
						<>
							<Field orientation="horizontal">
								<Checkbox
									id={prefix + "-feats"}
									checked={allowFeats}
									onCheckedChange={(checked) => {
										setAllowFeats(checked === true);
										setMode("ability");
									}}
								/>
								<FieldLabel htmlFor={prefix + "-feats"}>
									{t("dnd5e.creation.allowFeats")}
								</FieldLabel>
							</Field>
							{allowFeats && (
								<DndSelectField
									label={t("dnd5e.advancement.level", {
										level: sheet.level + 1,
									})}
									value={mode}
									options={["ability", "feat"].map((value) => ({
										value,
										label: t(`dnd5e.advancement.${value}`),
									}))}
									onChange={setMode}
								/>
							)}
							{allowFeats && mode === "feat" ? (
								<Input
									aria-label={t("dnd5e.advancement.feat")}
									value={feat}
									onChange={(event) => setFeat(event.target.value)}
								/>
							) : (
								<>
									<DndSelectField
										label={t("dnd5e.advancement.point", { number: 1 })}
										value={first}
										options={abilities}
										onChange={(value) => setFirst(dnd5e.Ability.parse(value))}
									/>
									<DndSelectField
										label={t("dnd5e.advancement.point", { number: 2 })}
										value={second}
										options={abilities}
										onChange={(value) => setSecond(dnd5e.Ability.parse(value))}
									/>
								</>
							)}
						</>
					)}
					{skillChoice && (
						<DndSelectField
							label={t("dnd5e.proficiencies.skills")}
							value={skill ?? "none"}
							options={[
								{ value: "none", label: t("dnd5e.advancement.none") },
								...dnd5e.Skill.options
									.filter(
										(value) =>
											!dnd5e
												.deriveCharacter(sheet)
												.skillProficiencies.includes(value) &&
											(selected !== "ranger" ||
												dnd5e.RANGER_SKILLS.includes(value)),
									)
									.map((value) => ({
										value,
										label: t(`dnd5e.skill.${value}`),
									})),
							]}
							onChange={(value) =>
								setSkill(value === "none" ? null : dnd5e.Skill.parse(value))
							}
						/>
					)}
					{instrumentChoice && (
						<Input
							aria-label={t("dnd5e.creation.instrument")}
							placeholder={t("dnd5e.creation.instrument")}
							value={tool}
							onChange={(event) => setTool(event.target.value)}
						/>
					)}
					{availableSpells.length > 0 && (
						<DndChoiceGrid
							legend={t("dnd5e.spells.title")}
							options={availableSpells}
							disabled={(id) =>
								!spellIds.includes(id) && spellIds.length >= newSpellLimit
							}
							selected={spellIds}
							onToggle={(id) =>
								setSpells(
									spellIds.includes(id)
										? spellIds.filter((spell) => spell !== id)
										: [...spellIds, id],
								)
							}
						/>
					)}
					{message && <FieldError>{message}</FieldError>}
					<Button type="button" variant="primary" onClick={apply}>
						{t("dnd5e.creation.applyLevel")}
					</Button>
				</>
			)}
		</FieldSet>
	);
}
