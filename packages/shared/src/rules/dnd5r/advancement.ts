import { ABILITIES, type Skill } from "./gameplay";
import { CharacterSheet, type AbilityScores } from "./sheet";
import { ClassEntryData, BackgroundEntryData, SpeciesEntryData, SpellEntryData, FeatEntryData, SubclassEntryData } from "./content/entries";
import { classProfiles, entryKey, meetsClassPrerequisites, type ClassLevel } from "./multiclass";
import { STANDARD_ARRAY, STANDARD_LANGUAGES, type CreationPlan, type LevelChoice } from "./creation-data";
import { spellSlotsForLevel, deriveCharacter, abilityModifier } from "./derive";
import { selectionId } from "./catalog-refs";
import type { DndCatalog } from "./content-catalog";

type Ref = CreationPlan["class"];
export function catalogRow(catalog: DndCatalog, ref?: Ref) {
	return ref ? catalog.entries.get(entryKey(ref)) : undefined;
}

function lookup(catalog: DndCatalog, ref: Ref, type: string) {
	const row = catalogRow(catalog, ref);
	return row?.type === type ? row : undefined;
}

export function backgroundIncreases(allowed: readonly string[], increases: CreationPlan["increases"]) {
	const entries = Object.entries(increases);
	const values = entries.map(([, n]) => n).sort().join(",");
	return entries.every(([ability]) => allowed.includes(ability)) && (values === "1,2" || values === "1,1,1");
}

const pointCosts = [0, 1, 2, 3, 4, 5, 7, 9];
export function pointBuyCost(scores: AbilityScores) {
	return ABILITIES.reduce((sum, ability) => sum + (pointCosts[scores[ability] - 8] ?? Infinity), 0);
}

export function spellChoices(
	catalog: DndCatalog, cls: Ref, level: number, subclass?: Ref,
) {
	const row = lookup(catalog, cls, "class");
	const data = ClassEntryData.safeParse(row?.data).data;
	const sub = subclass && SubclassEntryData.safeParse(lookup(catalog, subclass, "subclass")?.data).data;
	const progression = data?.spellcasting?.progression ?? sub?.spellcasting?.progression;
	const options = data?.levels.find((row) => row.level === level);
	const subOptions = sub?.levels.find((row) => row.level === level);
	const slots = spellSlotsForLevel(progression, level);
	const rank = slots.reduce((highest, count, i) => count > 0 ? i + 1 : highest, 0);
	const cantrips = options?.cantripsKnown ?? subOptions?.cantripsKnown ?? 0;
	const prepared = options?.spellsPrepared ?? options?.spellsKnown ?? subOptions?.spellsPrepared ?? subOptions?.spellsKnown ?? 0;
	const spells = progression ? [...catalog.entries.values()].flatMap((row) => {
		if (row.type !== "spell") return [];
		const spell = SpellEntryData.safeParse(row.data).data;
		const available = spell?.classes?.some((ref) => (ref.packId ?? row.packId) === cls.packId && ref.entryId === cls.entryId);
		return spell && available && spell.level <= rank ? [{ row, rank: spell.level }] : [];
	}) : [];
	return { cantrips, prepared, spells, masteries: options?.weaponMasteries ?? 0,
		spellbook: (row?.originalName ?? row?.name) === "Wizard" ? 6 + (level - 1) * 2 : 0,
	};
}

function checkSpells(refs: Ref[], options: ReturnType<typeof spellChoices>) {
	const unique = new Set(refs.map(entryKey));
	const ranks = [...unique].map((key) =>
		options.spells.find(({ row }) => entryKey(row) === key)?.rank);
	return refs.length === unique.size && ranks.every((rank) => rank !== undefined)
		&& ranks.filter((rank) => rank === 0).length === options.cantrips
		&& ranks.filter((rank) => rank && rank > 0).length === options.prepared;
}

function validateSpellbook(book: Ref[], prepared: Ref[], options: ReturnType<typeof spellChoices>, prior?: Ref[]) {
	const ids = new Set(book.map(entryKey));
	const levels = new Map(options.spells.map(({ row, rank }) => [entryKey(row), rank]));
	if (!options.spellbook) return !ids.size;
	return ids.size === options.spellbook && ids.size === book.length
		&& [...ids].every((id) => (levels.get(id) ?? 0) > 0)
		&& prepared.every((spell) => levels.get(entryKey(spell)) === 0 || ids.has(entryKey(spell)))
		&& (prior ?? []).every((spell) => ids.has(entryKey(spell)));
}

export function masteryChoices(catalog: DndCatalog, cls: Ref) {
	const data = ClassEntryData.safeParse(lookup(catalog, cls, "class")?.data).data;
	const training = data?.proficiencies.weapons ?? [];
	return [...catalog.entries.values()].filter((row) => {
		if (row.type !== "weapon") return false;
		const weapon = row.data as { category?: string; mastery?: string; rarity?: string };
		if (weapon.rarity) return false;
		return weapon.mastery && training.some((group) => group === weapon.category
			|| group === (weapon.category === "simple" ? "sim" : "mar") || group.endsWith(":" + (row.originalName ?? row.name).toLowerCase().replace(/[^a-z]/g, "")));
	});
}

function validateMasteries(refs: Ref[], count: number, choices: ReturnType<typeof masteryChoices>) {
	return refs.length === count && new Set(refs.map(entryKey)).size === refs.length
		&& refs.every((ref) => choices.some((row) => entryKey(row) === entryKey(ref)));
}

type ToolChoice = NonNullable<ClassEntryData["proficiencies"]["toolChoices"]>;

export function toolChoices(catalog: DndCatalog, choice?: ToolChoice) {
	return choice ? [...catalog.entries.values()].filter((row) => row.type === "tool"
		&& choice.categories.includes((row.data as { category: string }).category)) : [];
}

export function toolChoicesValid(refs: Ref[], options: ReturnType<typeof toolChoices>, count: number) {
	const ids = refs.map(entryKey);
	return ids.length === count && new Set(ids).size === ids.length
		&& ids.every((id) => options.some((row) => entryKey(row) === id));
}

export function buildGuidedSheet(plan: CreationPlan, catalog: DndCatalog): CharacterSheet {
	const cls = ClassEntryData.safeParse(lookup(catalog, plan.class, "class")?.data).data;
	const bg = BackgroundEntryData.safeParse(lookup(catalog, plan.background, "background")?.data).data;
	const speciesRow = lookup(catalog, plan.species, "species");
	const species = SpeciesEntryData.safeParse(speciesRow?.originalData ?? speciesRow?.data).data;
	if (!cls || !bg || !species) throw new Error("Class, background or species unavailable");
	if (!species.sizes.includes(plan.size)) throw new Error("Invalid species size");
	const lineage = species.lineages?.find(({ name }) => name === plan.lineage);
	if (!!species.lineages?.length !== Boolean(lineage) || (plan.lineage && !lineage)) throw new Error("Choose a valid lineage");
	if (!!species.bonusSkill !== Boolean(plan.bonusSkill) || (plan.bonusSkill &&
		(bg.proficiencies.skills?.includes(plan.bonusSkill) || plan.skills.includes(plan.bonusSkill))))
		throw new Error("Choose a separate species skill");
	const speciesFeat = catalogRow(catalog, plan.bonusOriginFeat);
	if (!!species.bonusOriginFeat !== Boolean(plan.bonusOriginFeat)
		|| (plan.bonusOriginFeat && (speciesFeat?.type !== "feat"
			|| FeatEntryData.safeParse(speciesFeat.data).data?.category !== "origin")))
		throw new Error("Choose an origin feat");
	if (!backgroundIncreases(bg.abilities, plan.increases)) throw new Error("Invalid background ability increases");
	if (plan.method === "standard" && Object.values(plan.scores).sort((a, b) => b - a).join(",") !== STANDARD_ARRAY.join(","))
		throw new Error("Assign every standard array value once");
	if (plan.method === "point-buy" && pointBuyCost(plan.scores) > 27) throw new Error("Point buy allows a total of 27 points");
	const abilities = Object.fromEntries(ABILITIES.map((key) => [key, plan.scores[key] + (plan.increases[key] ?? 0)]));
	const legal = cls.proficiencies.skillChoices;
	if (plan.skills.length !== (legal?.count ?? 0) || new Set(plan.skills).size !== plan.skills.length
		|| plan.skills.some((skill) => !legal?.from.includes(skill) || bg.proficiencies.skills?.includes(skill)))
		throw new Error("Invalid class skill choices");
	if (new Set(plan.languages).size !== 2 || plan.languages.some((lang) => !STANDARD_LANGUAGES.slice(1).some((value) => value === lang)))
		throw new Error("Choose two distinct standard languages");
	const classTools = plan.classTools ?? [];
	const backgroundTools = plan.backgroundTools ?? [];
	if (!toolChoicesValid(classTools, toolChoices(catalog, cls.proficiencies.toolChoices), cls.proficiencies.toolChoices?.count ?? 0)
		|| !toolChoicesValid(backgroundTools, toolChoices(catalog, bg.proficiencies.toolChoices), bg.proficiencies.toolChoices?.count ?? 0)
		|| classTools.some((tool) => backgroundTools.some((other) => entryKey(other) === entryKey(tool)))) throw new Error("Choose the required tool proficiencies");
	const spellOptions = spellChoices(catalog, plan.class, 1);
	if (!validateSpellbook(plan.spellbook ?? [], plan.spells, spellOptions))
		throw new Error("Choose the spellbook before preparing its spells");
	if (!checkSpells(plan.spells, spellOptions)) throw new Error("Choose the class's required cantrips and prepared spells");
	if (!validateMasteries(plan.masteries, spellOptions.masteries, masteryChoices(catalog, plan.class))) throw new Error("Invalid mastery selections");
	const equipment = [
		{ options: cls.startingOptions, value: plan.classEquipment, packId: plan.class.packId, selection: classTools },
		{ options: bg.startingOptions, value: plan.backgroundEquipment, packId: plan.background.packId, selection: backgroundTools },
	].flatMap(({ options, value, packId, selection }) => {
		if (!options?.length) return [];
		const selected = options.find(({ label }) => label === value);
		if (!selected) throw new Error("Choose a starting equipment option");
		return [{ ...selected, packId, selection }];
	});
	const inventory = new Map<string, number>();
	const weaponIds = new Set<string>();
	let armorId: string | null = null;
	let shield = false;
	for (const { items, packId, tools, selection } of equipment) {
		const allItems = [...items, ...(tools ?? []).flatMap((category) => {
			const matched = selection.find((ref) => (catalogRow(catalog, ref)?.data as { category?: string })?.category === category);
			return matched ? [{ item: matched, quantity: 1 }] : [];
		})];
		for (const { item, quantity } of allItems) {
			const row = catalogRow(catalog, { ...item, packId: item.packId ?? packId });
			if (!row) throw new Error("Starting equipment is unavailable");
			const itemName = row.originalName ?? row.name;
			inventory.set(itemName, (inventory.get(itemName) ?? 0) + quantity);
			if (row.type === "weapon") weaponIds.add(entryKey(row));
			if (row.type === "equipment") {
				const category = (row.data as { category?: string }).category;
				if (category === "shield") shield = true;
				if (category && ["light", "medium", "heavy"].includes(category)) armorId ??= entryKey(row);
			}
		}
	}
	const feat = bg.feat && catalogRow(catalog, { packId: bg.feat.packId ?? plan.background.packId, entryId: bg.feat.entryId });
	if (bg.feat && feat?.type !== "feat") throw new Error("The background feat is unavailable");
	if (speciesFeat && feat?.name === speciesFeat.name && !FeatEntryData.safeParse(feat.data).data?.repeatable)
		throw new Error("Choose a different origin feat");
	return CharacterSheet.parse({
		level: 1, abilities, classLevels: [{ class: plan.class, level: 1, spells: plan.spells, spellbook: plan.spellbook, tools: classTools, masteries: plan.masteries }],
		speciesId: entryKey(plan.species), backgroundId: entryKey(plan.background),
		armorId, shield, weaponIds: [...weaponIds], spellIds: plan.spells.map(entryKey),
		skills: [...plan.skills, ...(plan.bonusSkill ? [plan.bonusSkill] : [])], languages: ["Common", ...plan.languages],
		feats: [...new Set([feat?.originalName ?? feat?.name, speciesFeat?.originalName ?? speciesFeat?.name].filter(Boolean))],
		resistances: lineage?.resistance ? [lineage.resistance] : [], inventory: [...inventory].map(([name, quantity]) => ({ name, quantity })),
		gold: equipment.reduce((sum, { gold }) => sum + gold, 0),
		creationPlan: plan,
	});
}

export function levelOptions(sheet: CharacterSheet, choice: Ref, catalog: DndCatalog) {
	const current = sheet.classLevels ?? ("packId" in sheet.catalogRefs.classId
		? [{ class: sheet.catalogRefs.classId, level: sheet.level }] : []);
	const existing = current.find(({ class: ref }) => entryKey(ref) === entryKey(choice));
	const data = ClassEntryData.safeParse(lookup(catalog, choice, "class")?.data).data;
	const level = (existing?.level ?? 0) + 1;
	const subclasses = [...catalog.entries.values()].filter((row) => {
		if (row.type !== "subclass") return false;
		const sub = SubclassEntryData.safeParse(row.data).data;
		return sub && sub.class.entryId === choice.entryId && (sub.class.packId ?? row.packId) === choice.packId;
	});
	const epic = level === 19;
	const asi = [4, 8, 12, 16].includes(level)
		|| ((lookup(catalog, choice, "class")?.originalName ?? lookup(catalog, choice, "class")?.name) === "Fighter" && [6, 14].includes(level))
		|| ((lookup(catalog, choice, "class")?.originalName ?? lookup(catalog, choice, "class")?.name) === "Rogue" && level === 10);
	return { current, existing, data, level, subclasses, epic, asi };
}

export function featAbilityIncreases(body?: string) {
	const clause = /Ability Score Increase[.:]\s*Increase your ([^.]+?) score(?:s)? by 1/i.exec(body ?? "")?.[1];
	if (!clause) return /Ability Score Increase[.:]\s*Increase one ability score/i.test(body ?? "") ? [...ABILITIES] : [];
	const names = ["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"];
	return ABILITIES.filter((_, index) => clause.toLowerCase().includes(names[index]!));
}

export function eligibleFeat(row: ReturnType<typeof catalogRow> extends infer R ? NonNullable<R> : never, level: number, sheet: CharacterSheet, epic: boolean) {
	const feat = row.type === "feat" && FeatEntryData.safeParse(row.originalData ?? row.data).data;
	if (!feat || (feat.minLevel ?? 1) > level || (feat.category !== "general" && !(epic && feat.category === "epicBoon"))) return false;
	if (!feat.repeatable && sheet.feats.includes(row.originalName ?? row.name)) return false;
	const clauses = feat.prerequisite?.split(/[,;]/) ?? [];
	for (const part of clauses) {
		const threshold = /\b(\d+)\+/.exec(part);
		if (threshold) {
			const abilityNames = ["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"];
			const keys = ABILITIES.filter((_, index) => part.toLowerCase().includes(abilityNames[index]!));
			if (keys.length && !keys.some((key) => sheet.abilities[key] >= Number(threshold[1]))) return false;
		}
		if (/spellcasting or pact magic/i.test(part) && !sheet.spellcastingAbility && !sheet.spellIds.length) return false;
	}
	return true;
}

export function advanceLevel(sheet: CharacterSheet, choice: LevelChoice, catalog: DndCatalog, roll: (faces: number) => number) {
	const options = levelOptions(sheet, choice.class, catalog);
	const { current, existing, data, level, epic, asi } = options;
	if (!data || !current.length || sheet.level >= 20) throw new Error("Cannot add this class level");
	const base = CharacterSheet.parse({ ...sheet, classLevels: current });
	if (!existing && (!meetsClassPrerequisites(sheet.abilities, data)
		|| classProfiles(base, catalog).some(({ data }) => !meetsClassPrerequisites(sheet.abilities, data))))
		throw new Error("Multiclass ability scores do not meet prerequisites");
	const subclass = choice.subclass ?? existing?.subclass;
	if ((choice.subclass && (existing?.subclass || (level !== 3 && (existing?.level ?? 0) < 3)
		|| !options.subclasses.some((row) => entryKey(row) === entryKey(choice.subclass!))))
		|| (level === 3 && options.subclasses.length && !subclass)) throw new Error("Choose an eligible subclass");
	const allowed = data.multiclass?.proficiencies?.skillChoices;
	const newSkills = choice.newClassSkills;
	if (existing ? newSkills.length : newSkills.length !== (allowed?.count ?? 0)
		|| new Set(newSkills).size !== newSkills.length || newSkills.some((skill: Skill) =>
			!allowed?.from.includes(skill) || deriveCharacter(sheet, catalog).skillProficiencies.includes(skill)))
		throw new Error("Invalid multiclass skills");
	const neededTools = existing ? undefined : data.multiclass?.proficiencies?.toolChoices;
	const newTools = choice.newClassTools ?? [];
	if (!toolChoicesValid(newTools, toolChoices(catalog, neededTools), neededTools?.count ?? 0))
		throw new Error("Invalid multiclass tools");
	const abilities = { ...sheet.abilities };
	const feats = [...sheet.feats];
	if (asi || epic) {
		const selection = choice.advancement;
		if (!selection || (epic && selection.type !== "feat")) throw new Error("Choose an ability increase or eligible feat");
		const increases = selection.increases ?? {};
		if (selection.type === "asi" && Object.values(increases).reduce((sum, n) => sum + n, 0) !== 2) throw new Error("ASI grants exactly two points");
		if (selection.type === "feat") {
			const row = catalogRow(catalog, selection.feat);
			if (!row || !eligibleFeat(row, sheet.level + 1, sheet, epic)) throw new Error("Feat prerequisites are not met");
			const feat = FeatEntryData.parse(row.originalData ?? row.data);
			const keys = featAbilityIncreases(feat.body);
			const selected = Object.entries(increases);
			if (selected.length !== Number(keys.length > 0) || selected.some(([key, value]) => !keys.includes(key as keyof AbilityScores) || value !== 1))
				throw new Error("Choose the feat's ability increase");
			feats.push(row.originalName ?? row.name);
		}
		for (const key of ABILITIES) if (increases[key]) {
			if (abilities[key] + increases[key] > (epic ? 30 : 20)) throw new Error("Ability score increase exceeds its cap");
			abilities[key] += increases[key];
		}
	} else if (choice.advancement) throw new Error("No feat or ability increase at this level");
	const spells = choice.spells ?? existing?.spells ?? [];
	const spellOptions = spellChoices(catalog, choice.class, level, subclass);
	const spellbook = choice.spellbook ?? existing?.spellbook;
	if (!validateSpellbook(spellbook ?? [], spells, spellOptions, existing?.spellbook)) throw new Error("Invalid Wizard spellbook choices");
	if (!checkSpells(spells, spellOptions)) throw new Error("Invalid class spell counts or spell level");
	const masteries = choice.masteries ?? existing?.masteries ?? [];
	if (!validateMasteries(masteries, spellOptions.masteries, masteryChoices(catalog, choice.class))) throw new Error("Invalid mastery selections");
	const selection: ClassLevel = { class: choice.class, level, subclass, skills: existing?.skills ?? newSkills, tools: existing?.tools ?? newTools, spells, spellbook, masteries };
	const classLevels = existing ? current.map((entry) => entry === existing ? selection : entry) : [...current, selection];
	const spellSelectionId = (ref: Ref) => selectionId("spellIds", ref);
	const previousClassSpells = new Set(current.flatMap(({ spells }) => spells?.map(spellSelectionId) ?? []));
	const nextSpells = [...new Set([
		...sheet.spellIds.filter((id) => !previousClassSpells.has(id)),
		...classLevels.flatMap(({ spells }) => spells?.map(spellSelectionId) ?? []),
	])];
	const hpDie = choice.hp === "roll" ? roll(data.hitDie) : data.hitDie / 2 + 1;
	const previousCon = abilityModifier(sheet.abilities.con);
	const con = abilityModifier(abilities.con);
	const hp = deriveCharacter(sheet, catalog).maxHp + Math.max(1, hpDie + con)
		+ sheet.level * (con - previousCon) + (catalog.species[sheet.speciesId]?.hpPerLevel ?? 0);
	const nextLevel = sheet.level + 1;
	return CharacterSheet.parse({
		...sheet, level: nextLevel, classLevels, abilities, feats, spellIds: nextSpells,
		maxHpOverride: hp,
		levelHistory: [...sheet.levelHistory ?? [], {
			level: nextLevel, choice, hpDie,
			before: { classLevels: sheet.classLevels, abilities: sheet.abilities, spellIds: sheet.spellIds, feats: sheet.feats, subclass: sheet.subclass, maxHpOverride: sheet.maxHpOverride },
		}],
	});
}

export function undoLevel(sheet: CharacterSheet) {
	const latest = sheet.levelHistory?.at(-1);
	if (!latest || latest.level !== sheet.level) throw new Error("No recorded level to undo");
	return CharacterSheet.parse({ ...sheet, ...latest.before, level: sheet.level - 1, levelHistory: sheet.levelHistory?.slice(0, -1) });
}
