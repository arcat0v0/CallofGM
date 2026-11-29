import { dnd5r } from "@cogm/shared";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { unavailableEntry, abilityLabel, skillLabel } from "./labels";
import { Choice, Choices, ClassSelections, guideText, IncreaseInputs, refsFor, rowRef } from "./guided-creation";

type Action = typeof dnd5r.AdvancementAction._output;

export function DndGuidedLevel({ sheet, catalog, onAction }: {
	sheet: dnd5r.CharacterSheet;
	catalog: dnd5r.DndCatalog;
	onAction: (action: Action) => Promise<void>;
}) {
	const [draft, setDraft] = useState<dnd5r.LevelChoice>();
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);
	const [undo, setUndo] = useState(false);
	const primary = sheet.catalogRefs.classId;
	if (!("packId" in primary) || !catalog.entries.has(dnd5r.entryKey(primary))) return null;
	const choices = [...catalog.entries.values()].filter((row) => row.type === "class");
	const patch = (value: Partial<dnd5r.LevelChoice>) => setDraft((current) => current && ({ ...current, ...value }));
	const selectClass = (value: string) => {
		const row = catalog.entries.get(value);
		if (!row) return;
		const info = dnd5r.levelOptions(sheet, rowRef(row), catalog);
		setDraft({ action: "level-up", class: rowRef(row), hp: "average", newClassSkills: [],
			spells: info.existing?.spells,
			spellbook: info.existing?.spellbook,
			masteries: info.existing?.masteries,
		});
		setUndo(false);
		setError("");
	};
	const info = draft && dnd5r.levelOptions(sheet, draft.class, catalog);
	const selectedFeat = draft?.advancement?.type === "feat" ? dnd5r.catalogRow(catalog, draft.advancement.feat) : undefined;
	const featAbilities = dnd5r.featAbilityIncreases(dnd5r.FeatEntryData.safeParse(selectedFeat?.originalData ?? selectedFeat?.data).data?.body);
	const gain = info?.data?.levels.find(({ level }) => level === info.level)?.features ?? [];
	const subclassRef = draft?.subclass ?? info?.existing?.subclass;
	const subclass = dnd5r.SubclassEntryData.safeParse(dnd5r.catalogRow(catalog, subclassRef)?.data).data;
	const subGain = subclass?.levels.find(({ level }) => level === info?.level)?.features ?? [];
	const skillOptions = !info?.existing ? info?.data?.multiclass?.proficiencies?.skillChoices : undefined;
	const toolOptions = !info?.existing ? info?.data?.multiclass?.proficiencies?.toolChoices : undefined;
	const currentSkills = dnd5r.deriveCharacter(sheet, catalog).skillProficiencies;
	const feats = info && [...catalog.entries.values()].filter((row) =>
		dnd5r.eligibleFeat(row, sheet.level + 1, sheet, info.epic))
		.map((row) => ({ value: dnd5r.entryKey(row), label: row.name }));
	let previewError = "";
	if (draft) {
		try { dnd5r.advanceLevel(sheet, draft, catalog, () => 1); }
		catch (failure) { previewError = failure instanceof Error ? failure.message : guideText("incomplete"); }
	}
	async function submit(action: Action) {
		setBusy(true);
		setError("");
		try {
			await onAction(action);
			setDraft(undefined);
			setUndo(false);
		} catch (failure) {
			setError(failure instanceof Error ? failure.message : guideText("incomplete"));
		} finally { setBusy(false); }
	}
	return <section className="my-4 flex flex-col gap-3 rounded-xl bg-md-surface-container p-4">
		<h3 className="text-title-medium-emph">{guideText("advancement")}</h3>
		<p className="text-body-small">{sheet.classLevels?.map(({ class: ref, level }) =>
			(dnd5r.catalogRow(catalog, ref)?.name ?? unavailableEntry()) + " " + level).join(" / ")}</p>
		{sheet.levelHistory?.length ? <ol className="text-body-small">
			{sheet.levelHistory.map(({ level, choice, hpDie }) =>
				<li key={level}>{level} · {dnd5r.catalogRow(catalog, choice.class)?.name ?? unavailableEntry()} · HP +{hpDie} ({
					choice.hp === "roll" ? guideText("roll") : guideText("fixed")})</li>)}
		</ol> : null}
		{!draft && !undo && <div className="flex flex-wrap gap-2">
			<Button type="button" disabled={sheet.level >= 20} onClick={() => selectClass(dnd5r.entryKey(primary))}>{guideText("levelUp")}</Button>
			{sheet.levelHistory?.length ? <Button type="button" variant="outline" onClick={() => setUndo(true)}>{guideText("undo")}</Button> : null}
		</div>}
		{undo && <div className="flex flex-wrap gap-2">
			<Button type="button" variant="dangerSoft" disabled={busy} onClick={() => void submit({ action: "undo-level" })}>{guideText("confirmUndo")}</Button>
			<Button type="button" variant="outline" onClick={() => setUndo(false)}>{guideText("cancel")}</Button>
		</div>}
		{draft && info && <>
			<Choice label={guideText("class")} value={dnd5r.entryKey(draft.class)}
				options={choices.map((row) => ({ value: dnd5r.entryKey(row), label: row.name }))}
				onChange={selectClass} />
			<Choice label={guideText("hp")} value={draft.hp} options={[
				{ value: "average", label: guideText("fixed") }, { value: "roll", label: guideText("roll") },
			]} onChange={(hp) => { if (hp === "average" || hp === "roll") patch({ hp }); }} />
			{info.subclasses.length > 0 && info.level >= 3 && !info.existing?.subclass && <Choice
				label={guideText("subclass")} value={draft.subclass ? dnd5r.entryKey(draft.subclass) : ""}
				options={info.subclasses.map((row) => ({ value: dnd5r.entryKey(row), label: row.name }))}
				onChange={(key) => { const row = catalog.entries.get(key); patch({ subclass: row && rowRef(row) }); }} />}
			{[...gain, ...subGain].length > 0 && <p>{guideText("traits")} · {[...gain, ...subGain].flatMap((ref) =>
				catalog.entries.get((ref.packId ?? draft.class.packId) + "/" + ref.entryId)?.name ?? []).join(" · ")}</p>}
			{skillOptions && <Choices label={guideText("skills") + " · " + skillOptions.count}
				options={skillOptions.from.filter((skill) => !currentSkills.includes(skill)).map((value) => ({ value, label: skillLabel(value) }))}
				selected={draft.newClassSkills} onChange={(newClassSkills) => patch({ newClassSkills })} />}
			{toolOptions && <Choices label={guideText("tools") + " · " + toolOptions.count}
				options={dnd5r.toolChoices(catalog, toolOptions).map((row) => ({ value: dnd5r.entryKey(row), label: row.name }))}
				selected={(draft.newClassTools ?? []).map(dnd5r.entryKey)}
				onChange={(keys) => patch({ newClassTools: refsFor(keys, catalog) })} />}
			{(info.asi || info.epic) && <>
				{info.asi && <Choice label={guideText("advancement")} value={draft.advancement?.type ?? ""}
					options={[{ value: "asi", label: guideText("asi") }, { value: "feat", label: guideText("feat") }]}
					onChange={(type) => patch({ advancement: type === "asi" ? { type, increases: {} } : undefined })} />}
				{draft.advancement?.type !== "asi" && <Choice label={guideText(info.epic ? "epic" : "feat")}
					value={draft.advancement?.type === "feat" ? dnd5r.entryKey(draft.advancement.feat) : ""}
					options={feats ?? []} onChange={(key) => {
						const row = catalog.entries.get(key);
						patch({ advancement: row ? { type: "feat", feat: rowRef(row) } : undefined });
					}} />}
				{draft.advancement?.type === "asi" && <IncreaseInputs allowed={dnd5r.ABILITIES}
					value={draft.advancement.increases} onChange={(increases) => patch({ advancement: { type: "asi", increases } })} />}
				{draft.advancement?.type === "feat" && featAbilities.length > 0 && <Choice label={guideText("asi")}
					value={Object.keys(draft.advancement.increases ?? {})[0] ?? ""}
					options={featAbilities.map((value) => ({ value, label: abilityLabel(value) }))}
					onChange={(ability) => {
						if (draft.advancement?.type === "feat") patch({ advancement: { ...draft.advancement, increases: ability ? { [ability]: 1 } : {} } });
					}} />}
			</>}
			<ClassSelections catalog={catalog} selectedClass={draft.class} level={info.level} subclass={subclassRef}
				spells={draft.spells ?? []} spellbook={draft.spellbook} priorSpellbook={info.existing?.spellbook} masteries={draft.masteries ?? []} onChange={patch} />
			{previewError && <p role="status" className="text-body-small">{previewError}</p>}
			<div className="flex flex-wrap gap-2">
				<Button type="button" disabled={busy || !!previewError} onClick={() => void submit(draft)}>{guideText("commit")}</Button>
				<Button type="button" variant="outline" disabled={busy} onClick={() => setDraft(undefined)}>{guideText("cancel")}</Button>
			</div>
		</>}
		{error && <p role="alert" className="text-danger">{error}</p>}
	</section>;
}
