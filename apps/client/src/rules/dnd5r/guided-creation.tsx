import { dnd5r } from "@cogm/shared";
import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { t } from "@/i18n";
import type { RuleCreationEditorProps, RuleCreationOptionsEditorProps, RuleCreationReviewProps } from "../types";
import { abilityLabel, skillLabel, toolProficiencyLabel } from "./labels";

type Ref = dnd5r.CreationPlan["class"];
const steps = ["class", "background", "species", "languages", "scores", "choices", "details"] as const;
export const guideText = (key: string) => t("dnd5r.guide." + key);
export const rowRef = ({ packId, entryId }: Ref): Ref => ({ packId, entryId });

export function Choice({
	label, value, options, onChange,
}: {
	label: string;
	value: string;
	options: readonly { value: string; label: string }[];
	onChange: (value: string) => void;
}) {
	const id = useId();
	return <div className="flex min-w-0 flex-col gap-2 text-label-large">
		<label htmlFor={id}>{label}</label>
		<Select value={value} onValueChange={onChange}>
			<SelectTrigger className="min-h-11 w-full" id={id}><SelectValue placeholder={guideText("select")} /></SelectTrigger>
			<SelectContent position="popper">
				{options.map((row) => <SelectItem key={row.value} value={row.value}>{row.label}</SelectItem>)}
			</SelectContent>
		</Select>
	</div>;
}

export function Choices<T extends string>({
	label, options, selected, onChange,
}: {
	label: string;
	options: readonly { value: T; label: string; alias?: string | null }[];
	selected: readonly T[];
	onChange: (value: T[]) => void;
}) {
	const [query, setQuery] = useState("");
	const search = query.trim().toLocaleLowerCase();
	const visible = options.filter(({ label, alias }) => (label + " " + (alias ?? "")).toLocaleLowerCase().includes(search));
	return <fieldset className="min-w-0">
		<legend className="mb-2 text-label-large">{label}</legend>
		{options.length > 8 && <Input type="search" className="mb-2" aria-label={guideText("searchChoices") + " " + label}
			placeholder={guideText("searchChoices")} value={query} onInput={(event) => setQuery(event.currentTarget.value)} />}
		<div className="grid max-h-56 grid-cols-1 overflow-auto rounded-xl border border-separator-secondary p-2 sm:grid-cols-2">
			{visible.map(({ value, label }) => <label className="flex min-h-10 items-center gap-2 px-2 text-body-medium" key={value}>
				<Checkbox aria-label={label} checked={selected.includes(value)}
					onCheckedChange={(checked) => onChange(checked === true ? [...selected, value] : selected.filter((id) => id !== value))} />
				{label}
			</label>)}
			{!visible.length && <p className="p-2 text-body-small" role="status">{guideText("noChoices")}</p>}
		</div>
	</fieldset>;
}

const optionsFor = (rows: readonly dnd5r.CatalogRow[]) => rows.map((row) => ({ value: dnd5r.entryKey(row), label: row.name, alias: row.nameAlt }));
export const refsFor = (ids: string[], catalog: dnd5r.DndCatalog) =>
	ids.flatMap((id) => {
		const row = catalog.entries.get(id);
		return row ? [rowRef(row)] : [];
	});

export function ClassSelections({
	catalog, selectedClass, level, subclass, spells, spellbook = [], priorSpellbook = [], masteries, onChange,
}: {
	catalog: dnd5r.DndCatalog;
	selectedClass: Ref;
	level: number;
	subclass?: Ref;
	spells: Ref[];
	spellbook?: Ref[];
	priorSpellbook?: Ref[];
	masteries: Ref[];
	onChange: (patch: { spells?: Ref[]; spellbook?: Ref[]; masteries?: Ref[] }) => void;
}) {
	const options = dnd5r.spellChoices(catalog, selectedClass, level, subclass);
	const spellIds = spells.map(dnd5r.entryKey);
	const masteryIds = masteries.map(dnd5r.entryKey);
	const bookIds = spellbook.map(dnd5r.entryKey);
	const priorIds = priorSpellbook.map(dnd5r.entryKey);
	return <>
		{options.spellbook > 0 && <Choices label={guideText("spellbook") + " · " + options.spellbook}
			options={optionsFor(options.spells.filter(({ row, rank }) => rank && !priorIds.includes(dnd5r.entryKey(row))).map(({ row }) => row))}
			selected={bookIds.filter((id) => !priorIds.includes(id))} onChange={(ids) =>
				onChange({
					spellbook: refsFor([...priorIds, ...ids], catalog),
					spells: spells.filter((ref) => options.spells.some(({ row, rank }) => dnd5r.entryKey(row) === dnd5r.entryKey(ref)
						&& (!rank || [...priorIds, ...ids].includes(dnd5r.entryKey(ref))))),
				})} />}
		{options.cantrips > 0 && <Choices label={guideText("cantrips") + " · " + options.cantrips}
			options={optionsFor(options.spells.filter(({ rank }) => !rank).map(({ row }) => row))}
			selected={spellIds} onChange={(ids) => onChange({ spells: refsFor(ids, catalog) })} />}
		{options.prepared > 0 && <Choices label={guideText("spells") + " · " + options.prepared}
			options={optionsFor(options.spells.filter(({ rank, row }) => rank > 0 && (!options.spellbook || bookIds.includes(dnd5r.entryKey(row)))).map(({ row }) => row))}
			selected={spellIds} onChange={(ids) => onChange({ spells: refsFor(ids, catalog) })} />}
		{options.masteries > 0 && <Choices label={guideText("masteries") + " · " + options.masteries}
			options={optionsFor(dnd5r.masteryChoices(catalog, selectedClass))}
			selected={masteryIds} onChange={(ids) => onChange({ masteries: refsFor(ids, catalog) })} />}
	</>;
}

export function IncreaseInputs({ allowed, value, background = false, onChange }: {
	allowed: readonly dnd5r.Ability[];
	value: dnd5r.CreationPlan["increases"];
	background?: boolean;
	onChange: (value: dnd5r.CreationPlan["increases"]) => void;
}) {
	const [mode, setMode] = useState(Object.values(value).some((count) => count === 2) ? "focused" :
		Object.keys(value).length ? "spread" : "focused");
	const major = allowed.find((ability) => value[ability] === 2) ?? "";
	const minor = allowed.filter((ability) => value[ability] === 1);
	function chooseMode(next: string) {
		if (!next || next === mode) return;
		setMode(next);
		onChange({});
	}
	return <div className="flex flex-col gap-3">
		<ToggleGroup type="single" value={mode} onValueChange={chooseMode} aria-label={guideText("increaseMode")}>
			<ToggleGroupItem value="focused">{background ? "+2 / +1" : "+2"}</ToggleGroupItem>
			<ToggleGroupItem value="spread">{background ? "+1 / +1 / +1" : "+1 / +1"}</ToggleGroupItem>
		</ToggleGroup>
		{mode === "focused" && <ToggleGroup type="single" className="flex-wrap" aria-label="+2" value={major}
			onValueChange={(next) => onChange(Object.fromEntries([
				...minor.filter((ability) => ability !== next).map((ability) => [ability, 1]),
				...(next ? [[next, 2]] : []),
			]))}>
			{allowed.map((ability) => <ToggleGroupItem key={ability} value={ability}>{abilityLabel(ability)}</ToggleGroupItem>)}
		</ToggleGroup>}
		{mode === "focused" && background && <ToggleGroup type="single" className="flex-wrap" aria-label="+1"
			value={minor[0] ?? ""} onValueChange={(next) => onChange(Object.fromEntries([
				...(major ? [[major, 2]] : []), ...(next ? [[next, 1]] : []),
			]))}>
			{allowed.map((ability) => <ToggleGroupItem key={ability} value={ability} disabled={ability === major}>{abilityLabel(ability)}</ToggleGroupItem>)}
		</ToggleGroup>}
		{mode === "spread" && <ToggleGroup type="multiple" className="flex-wrap" aria-label="+1"
			value={minor} onValueChange={(next) => {
				if (next.length <= (background ? 3 : 2)) onChange(Object.fromEntries(next.map((ability) => [ability, 1])));
			}}>
			{allowed.map((ability) => <ToggleGroupItem key={ability} value={ability}>{abilityLabel(ability)}</ToggleGroupItem>)}
		</ToggleGroup>}
	</div>;
}

export function DndGuidedCreation({
	sheet, catalog, onChange, onValidityChange, creation, identityHeaderSlot, characterName,
	onCharacterNameChange, background, onBackgroundChange, onPickPortraitFile, portraitPreviewUrl, showValidation, onDraftInteraction,
}: Omit<RuleCreationEditorProps, "sheet"> & { sheet: dnd5r.CharacterSheet; catalog: dnd5r.DndCatalog }) {
	const [step, setStep] = useState(0);
	const [visited, setVisited] = useState(sheet.creationPlan ? steps.length - 1 : 0);
	const [plan, setPlan] = useState<Partial<dnd5r.CreationPlan>>(() => sheet.creationPlan ?? {
		method: dnd5r.CreationRollOptions.safeParse(creation?.options).success ? "rolled" : "standard",
		increases: {}, skills: [], languages: ["", ""], spells: [], masteries: [],
		scores: Object.fromEntries(dnd5r.ABILITIES.map((key, i) => [key, dnd5r.STANDARD_ARRAY[i]])) as dnd5r.AbilityScores,
	});
	const [attempted, setAttempted] = useState(false);
	const patch = (value: Partial<dnd5r.CreationPlan>) => setPlan((current) => ({ ...current, ...value }));
	const rows = (type: string) => {
		const entries = [...catalog.entries.values()].filter((row) => row.type === type);
		return type === "species" ? entries.filter((row) => !entries.some((variant) =>
			variant.packId === row.packId && variant.name.startsWith(row.name + ", "))) : entries;
	};
	const cls = dnd5r.ClassEntryData.safeParse(dnd5r.catalogRow(catalog, plan.class)?.data).data;
	const bg = dnd5r.BackgroundEntryData.safeParse(dnd5r.catalogRow(catalog, plan.background)?.data).data;
	const speciesRow = dnd5r.catalogRow(catalog, plan.species);
	const species = dnd5r.SpeciesEntryData.safeParse(speciesRow?.data).data;
	const originalLineages = dnd5r.SpeciesEntryData.safeParse(speciesRow?.originalData).data?.lineages;
	const result = useMemo(() => {
		const parsed = dnd5r.CreationPlan.safeParse(plan);
		if (!parsed.success) return { error: guideText("incomplete") };
		try { return { value: dnd5r.buildGuidedSheet(parsed.data, catalog) }; }
		catch (error) { return { error: error instanceof Error ? error.message : guideText("incomplete") }; }
	}, [plan, catalog]);
	const roll = dnd5r.CreationRollResult.safeParse(creation?.roll?.result).data;
	const rolledValid = plan.method !== "rolled" || Boolean(roll && creation?.roll?.chosenIndex === 0
		&& [...roll.scores].sort().join() === Object.values(plan.scores ?? {}).sort().join());
	useEffect(() => {
		onValidityChange(Boolean(result.value && rolledValid && step === steps.length - 1));
		if (result.value && rolledValid && JSON.stringify(result.value.creationPlan) !== JSON.stringify(sheet.creationPlan)) {
			onChange(result.value);
		}
	}, [result, rolledValid, step, sheet.creationPlan, onChange, onValidityChange]);
	const active = steps[step];
	const equipment = (
		label: string, options: dnd5r.ClassEntryData["startingOptions"], value: string | undefined,
		field: "classEquipment" | "backgroundEquipment", packId: string | undefined,
	) => options?.length ? <Choice label={label} value={value ?? ""} options={options.map((option) => ({
		value: option.label, label: [option.label === "gold" ? guideText("gold") : option.label, ...option.items.flatMap(({ item, quantity }) => {
			const row = catalog.entries.get((item.packId ?? packId) + "/" + item.entryId);
			return row ? [row.name + (quantity > 1 ? " × " + quantity : "")] : [];
		}), option.gold ? t("dnd5r.guide.goldAmount", { amount: option.gold }) : ""].filter(Boolean).join(" · "),
	}))} onChange={(key) => patch({ [field]: key })} /> : null;
	const refChoice = (label: string, type: string, value: Ref | undefined, change: (row: dnd5r.CatalogRow) => void) =>
		<Choice label={label} value={value ? dnd5r.entryKey(value) : ""} options={optionsFor(rows(type))}
			onChange={(key) => { const row = catalog.entries.get(key); if (row) change(row); }} />;
	const canContinue = [!!cls, !!(bg && dnd5r.backgroundIncreases(bg.abilities, plan.increases ?? {})
		&& dnd5r.toolChoicesValid(plan.backgroundTools ?? [], dnd5r.toolChoices(catalog, bg.proficiencies.toolChoices), bg.proficiencies.toolChoices?.count ?? 0)),
		!!plan.size && (!species?.lineages?.length || !!plan.lineage)
		&& (!species?.bonusSkill || !!plan.bonusSkill) && (!species?.bonusOriginFeat || !!plan.bonusOriginFeat), (plan.languages ?? []).every(Boolean) && new Set(plan.languages).size === 2,
		!!plan.scores && rolledValid && (plan.method === "point-buy" ? dnd5r.pointBuyCost(plan.scores) <= 27
			: plan.method !== "standard" || Object.values(plan.scores).sort((a, b) => b - a).join() === dnd5r.STANDARD_ARRAY.join()),
		!!result.value && rolledValid, true][step];
	return <section onClickCapture={onDraftInteraction} onInputCapture={onDraftInteraction} className="flex flex-col gap-5 rounded-2xl bg-md-surface-container-low p-4 sm:p-6">
		{identityHeaderSlot}
		<nav aria-label={guideText("title")} className="flex flex-wrap gap-2">
			{steps.map((key, index) => <Button key={key} type="button" size="sm" variant={index === step ? "primary" : "outline"}
				aria-current={index === step ? "step" : undefined} disabled={index > visited}
				onClick={() => { setStep(index); setAttempted(false); }}>{guideText(key)}</Button>)}
		</nav>
		<h2 className="text-title-large-emph">{guideText(active!)}</h2>
		{active === "class" && refChoice(guideText("class"), "class", plan.class, (row) => {
			const data = dnd5r.ClassEntryData.parse(row.data);
			patch({ class: rowRef(row), skills: [], classTools: [], spells: [], spellbook: undefined, masteries: [], classEquipment: data.startingOptions?.[0]?.label ?? "" });
		})}
		{active === "class" && cls && <p>{guideText("hitDie")} d{cls.hitDie} · {cls.saves.map(abilityLabel).join(" / ")}</p>}
		{active === "background" && <>
			{refChoice(guideText("background"), "background", plan.background, (row) => {
				const data = dnd5r.BackgroundEntryData.parse(row.data);
				patch({ background: rowRef(row), increases: {}, skills: [], backgroundTools: [], backgroundEquipment: data.startingOptions?.[0]?.label ?? "" });
			})}
			{bg && <>
				<p>{guideText("backgroundAsi")}</p>
				<IncreaseInputs key={plan.background?.entryId} allowed={bg.abilities} value={plan.increases ?? {}} background onChange={(increases) => patch({ increases })} />
				<p>{bg.proficiencies.skills?.map(skillLabel).join(" · ")} {bg.proficiencies.tools?.map((id) => toolProficiencyLabel(id, catalog, plan.background?.packId)).join(" · ")}
					{bg.feat && " · " + (catalog.entries.get((bg.feat.packId ?? plan.background?.packId) + "/" + bg.feat.entryId)?.name ?? "")}</p>
				{bg.proficiencies.toolChoices && <Choices
					label={guideText("tools") + " · " + bg.proficiencies.toolChoices.count}
					options={optionsFor(dnd5r.toolChoices(catalog, bg.proficiencies.toolChoices))}
					selected={(plan.backgroundTools ?? []).map(dnd5r.entryKey)}
					onChange={(keys) => patch({ backgroundTools: refsFor(keys, catalog) })} />}
				{equipment(guideText("equipment"), bg.startingOptions, plan.backgroundEquipment, "backgroundEquipment", plan.background?.packId)}
			</>}
		</>}
		{active === "species" && <>
			{refChoice(guideText("species"), "species", plan.species, (row) => {
				const data = dnd5r.SpeciesEntryData.parse(row.data);
				patch({ species: rowRef(row), size: data.sizes.length === 1 ? data.sizes[0] : undefined,
					lineage: undefined, bonusSkill: undefined, bonusOriginFeat: undefined });
			})}
			{species && <>
				<p>{guideText("speed")} {species.movement.walk ?? 30} ft</p>
				<Choice label={guideText("size")} value={plan.size ?? ""} options={species.sizes.map((size) => ({
					value: size, label: guideText(size),
				}))} onChange={(size) => { const value = species.sizes.find((item) => item === size); patch({ size: value }); }} />
				{species.lineages?.length ? <Choice label={guideText("lineage")} value={plan.lineage ?? ""}
					options={species.lineages.map(({ name, resistance }, index) => ({ value: originalLineages?.[index]?.name ?? name, label: name + (resistance ? " · " + t("dnd5r.damage." + resistance) : "") }))}
					onChange={(lineage) => patch({ lineage: lineage || undefined })} /> : null}
				{species.bonusSkill && <Choice label={guideText("skills")} value={plan.bonusSkill ?? ""}
					options={Object.keys(dnd5r.SKILLS).filter((skill) => !bg?.proficiencies.skills?.includes(skill as dnd5r.Skill))
						.map((skill) => ({ value: skill, label: skillLabel(skill as dnd5r.Skill) }))}
					onChange={(skill) => patch({ bonusSkill: dnd5r.Skill.safeParse(skill).data })} />}
				{species.bonusOriginFeat && <Choice label={guideText("feat")}
					value={plan.bonusOriginFeat ? dnd5r.entryKey(plan.bonusOriginFeat) : ""}
					options={optionsFor(rows("feat").filter((row) =>
						dnd5r.FeatEntryData.safeParse(row.data).data?.category === "origin" && row.entryId !== bg?.feat?.entryId))}
					onChange={(key) => patch({ bonusOriginFeat: refsFor([key], catalog)[0] })} />}
				{species.features?.length ? <details><summary>{guideText("traits")}</summary><ul>
					{species.features.map((ref) => catalog.entries.get((ref.packId ?? plan.species?.packId) + "/" + ref.entryId))
						.filter((row) => row !== undefined).map((row) => <li key={dnd5r.entryKey(row)}>{row.name}</li>)}
				</ul></details> : null}
			</>}
		</>}
		{active === "languages" && <><p>Common</p>{[0, 1].map((index) =>
			<Choice key={index} label={guideText("languages") + " " + (index + 1)}
				value={plan.languages?.[index] ?? ""} options={dnd5r.STANDARD_LANGUAGES.slice(1)
					.filter((value) => value !== plan.languages?.[1 - index]).map((value) => ({ value, label: value }))}
				onChange={(value) => patch({ languages: [index === 0 ? value : plan.languages?.[0] ?? "",
					index === 1 ? value : plan.languages?.[1] ?? ""] })} />)}</>}
		{active === "scores" && <>
			<Choice label={guideText("scores")} value={plan.method ?? ""} options={[
				{ value: "standard", label: guideText("standard") }, { value: "point-buy", label: guideText("pointBuy") },
				...(creation ? [{ value: "rolled", label: guideText("rolled") }] : []),
			]} onChange={(method) => {
				if (method !== "standard" && method !== "point-buy" && method !== "rolled") return;
				patch({ method, scores: Object.fromEntries(dnd5r.ABILITIES.map((key, i) =>
					[key, method === "point-buy" ? 8 : roll?.scores[i] && method === "rolled" ? roll.scores[i] : dnd5r.STANDARD_ARRAY[i]])) as dnd5r.AbilityScores });
			}} />
			{plan.method === "rolled" && creation && !roll && <Button type="button" disabled={creation.pending} onClick={() => void creation.onRoll().then(async (response) => {
				const result = dnd5r.CreationRollResult.safeParse(response?.result).data;
				if (!result) return;
				patch({ scores: Object.fromEntries(dnd5r.ABILITIES.map((key, i) => [key, result.scores[i]])) as dnd5r.AbilityScores });
				await creation.onChoose(0);
			})}>{guideText("roll")}</Button>}
			{plan.method === "rolled" && roll && <p>{roll.scores.join(" · ")}</p>}
			{plan.method === "rolled" && roll && creation?.roll?.chosenIndex !== 0 && <Button type="button" onClick={() => void creation?.onChoose(0)}>{guideText("confirmRoll")}</Button>}
			{plan.method === "point-buy" && <p>{dnd5r.pointBuyCost(plan.scores!)}/27</p>}
			<div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{dnd5r.ABILITIES.map((ability) => {
				const values = plan.method === "point-buy" ? [8, 9, 10, 11, 12, 13, 14, 15] : plan.method === "rolled" ? [...new Set(roll?.scores ?? [])] : dnd5r.STANDARD_ARRAY;
				return <Choice key={ability} label={abilityLabel(ability)} value={String(plan.scores?.[ability] ?? "")}
					options={values.map((score) => ({ value: String(score), label: String(score) }))}
					onChange={(score) => { if (score && plan.scores) patch({ scores: { ...plan.scores, [ability]: Number(score) } }); }} />;
			})}</div>
		</>}
		{active === "choices" && plan.class && <>
			{cls?.proficiencies.skillChoices && <Choices label={guideText("skills") + " · " + cls.proficiencies.skillChoices.count}
				options={cls.proficiencies.skillChoices.from.filter((skill) => !bg?.proficiencies.skills?.includes(skill) && skill !== plan.bonusSkill)
					.map((value) => ({ value, label: skillLabel(value) }))}
				selected={plan.skills ?? []} onChange={(skills) => patch({ skills })} />}
			{cls?.proficiencies.toolChoices && <Choices
				label={guideText("tools") + " · " + cls.proficiencies.toolChoices.count}
				options={optionsFor(dnd5r.toolChoices(catalog, cls.proficiencies.toolChoices).filter((row) =>
					!plan.backgroundTools?.some((tool) => dnd5r.entryKey(tool) === dnd5r.entryKey(row))))}
				selected={(plan.classTools ?? []).map(dnd5r.entryKey)}
				onChange={(keys) => patch({ classTools: refsFor(keys, catalog) })} />}
			{equipment(guideText("equipment"), cls?.startingOptions, plan.classEquipment, "classEquipment", plan.class.packId)}
			<ClassSelections catalog={catalog} selectedClass={plan.class} level={1} spells={plan.spells ?? []} spellbook={plan.spellbook}
				masteries={plan.masteries ?? []} onChange={patch} />
		</>}
		{active === "details" && <>
			<label className="flex flex-col gap-2">{t("characterCreation.name")}<Input value={characterName ?? ""} maxLength={100}
				onInput={(event) => onCharacterNameChange?.(event.currentTarget.value)} /></label>
			<label className="flex flex-col gap-2">{t("characterProfile.detailedBackground")}<Textarea value={background ?? ""}
				maxLength={4000} required aria-invalid={showValidation && !background?.trim()}
				onInput={(event) => onBackgroundChange?.(event.currentTarget.value)} /></label>
			{showValidation && !background?.trim() && <p role="alert" className="text-danger">{t("characterProfile.detailedBackgroundRequired")}</p>}
			{portraitPreviewUrl && <img src={portraitPreviewUrl} alt="" className="size-20 rounded-xl object-cover" />}
			{onPickPortraitFile && <label className="flex flex-col gap-2">{guideText("portrait")}<Input type="file" accept="image/*"
				onChange={(event) => { const file = event.target.files?.[0]; if (file) onPickPortraitFile(file); }} /></label>}
		</>}
		{attempted && !canContinue && <p role="alert" className="text-danger">{active === "choices" ? result.error : guideText(active!) + " · " + guideText("incomplete")}</p>}
		<footer className="flex flex-wrap justify-between gap-2">
			<Button type="button" variant="outline" disabled={step === 0} onClick={() => { setStep(step - 1); setAttempted(false); }}>{guideText("back")}</Button>
			{step < steps.length - 1 && <Button type="button" onClick={() => {
				setAttempted(!canContinue);
				if (canContinue) { setStep(step + 1); setVisited(Math.max(visited, step + 1)); }
			}}>{guideText("next")}</Button>}
		</footer>
	</section>;
}

export function DndCreationRollEditor({ value, onChange, disabled }: RuleCreationOptionsEditorProps) {
	return <label className="flex items-center gap-2">
		<Checkbox aria-label={guideText("rolled")} disabled={disabled} checked={dnd5r.CreationRollOptions.safeParse(value).success}
			onCheckedChange={(checked) => onChange(checked === true ? { mode: "rolled" } : null)} />
		{guideText("rolled")}
	</label>;
}

export function DndCreationRollReview({ roll }: RuleCreationReviewProps): ReactNode {
	const result = dnd5r.CreationRollResult.safeParse(roll.result).data;
	return result ? <p>{guideText("rolled")} · {result.scores.join(" / ")}</p> : null;
}
