import {
	type Advancement,
	type AdvancementRequest,
	type AdvancementTier,
	type CardDestination,
	advancementCost,
} from "./advancement-options";
import {
	catalogEntry,
	sameReference,
	type CreationCatalog,
} from "./creation";
import { type EntryReference, tierForLevel } from "./definitions";
import {
	AdvancementSnapshot,
	domainCardKey,
	type CharacterSheet,
} from "./sheet";

type Advance = Extract<AdvancementRequest, { action: "advance" }>;

export const advancementTiers = [2, 3, 4] as const;
const limits = {
	traits: 3,
	hp: 2,
	stress: 2,
	experiences: 1,
	domainCard: 1,
	evasion: 1,
	subclass: 1,
	proficiency: 1,
	multiclass: 1,
} satisfies Record<Advancement["kind"], number>;

export function availableAdvancement(
	sheet: CharacterSheet,
	tier: AdvancementTier,
	kind: Advancement["kind"],
	choices: Advancement[] = [],
) {
	if (tier > tierForLevel(Math.min(10, sheet.level + 1))) return false;
	if (
		tier === 2 &&
		(kind === "subclass" || kind === "proficiency" || kind === "multiclass")
	)
		return false;
	const used = [
		...sheet.advancementHistory.flatMap((record) => record.choices),
		...choices,
	];
	if (
		used.filter((choice) => choice.tier === tier && choice.kind === kind)
			.length >= limits[kind]
	)
		return false;
	if (kind === "multiclass") {
		return (
			!sheet.multiclass &&
			!used.some(
				(choice) =>
					choice.kind === "multiclass" ||
					(choice.tier === tier && choice.kind === "subclass"),
			)
		);
	}
	if (kind === "subclass")
		return !used.some(
			(choice) => choice.tier === tier && choice.kind === "multiclass",
		);
	return true;
}

export const isTierAchievement = (level: number) =>
	level === 2 || level === 5 || level === 8;
export const markedTraitsForLevel = (sheet: CharacterSheet) =>
	sheet.level + 1 === 5 || sheet.level + 1 === 8 ? [] : sheet.markedTraits;

export function legalAdvancementCard(
	catalog: CreationCatalog,
	sheet: CharacterSheet,
	reference: EntryReference,
	level: number,
) {
	const card = catalogEntry(catalog, "domainCard", reference);
	const profession = catalogEntry(catalog, "class", sheet.class);
	return Boolean(
		card &&
		((card.level <= level &&
			profession?.domains.some((domain) =>
				sameReference(domain, card.domain),
			)) ||
			(sheet.multiclass &&
				sameReference(sheet.multiclass.domain, card.domain) &&
				card.level <= Math.ceil(level / 2))),
	);
}

function advancementError(message: string): never {
	throw new Error(message);
}

function applyChoice(
	sheet: CharacterSheet,
	option: Advancement,
	level: number,
	catalog: CreationCatalog,
): void {
	switch (option.kind) {
		case "traits": {
			const [first, second] = option.traits;
			if (
				first === second ||
				sheet.markedTraits.includes(first) ||
				sheet.markedTraits.includes(second)
			)
				advancementError("请选择两项不同且未标记的特质。");
			sheet.traits = {
				...sheet.traits,
				[first]: sheet.traits[first] + 1,
				[second]: sheet.traits[second] + 1,
			};
			sheet.markedTraits = [...sheet.markedTraits, first, second];
			break;
		}
		case "hp":
			sheet.hpSlots++;
			break;
		case "stress":
			sheet.stressSlots++;
			break;
		case "evasion":
			sheet.evasion++;
			break;
		case "proficiency":
			sheet.proficiency++;
			break;
		case "experiences": {
			const [first, second] = option.experienceIds;
			if (
				first === second ||
				!option.experienceIds.every((id) =>
					sheet.experiences.some((exp) => exp.id === id),
				)
			)
				advancementError("请选择两项不同且已获得的经历。");
			sheet.experiences = sheet.experiences.map((exp) =>
				option.experienceIds.includes(exp.id)
					? { ...exp, modifier: exp.modifier + 1 }
					: exp,
			);
			break;
		}
		case "subclass": {
			const subclass = catalogEntry(catalog, "subclass", sheet.subclass);
			const rank =
				sheet.subclassRank === "foundation" ? "specialization" : "mastery";
			if (sheet.subclassRank === "mastery" || !subclass?.[rank].length)
				advancementError("当前子职没有可取得的下一张进阶卡。");
			sheet.subclassRank = rank;
			break;
		}
		case "domainCard": {
			const ceiling = option.tier === 2 ? 4 : option.tier === 3 ? 7 : 10;
			addCard(
				sheet,
				option.card,
				level,
				catalog,
				ceiling,
				option.destination,
			);
			break;
		}
		case "multiclass": {
			const profession = catalogEntry(catalog, "class", option.class);
			const subclass = catalogEntry(catalog, "subclass", option.subclass);
			const eligible = profession?.domains.some((domain) =>
				sameReference(domain, option.domain),
			);
			if (
				sameReference(sheet.class, option.class) ||
				!eligible ||
				!catalogEntry(catalog, "domain", option.domain) ||
				!subclass?.foundation.length ||
				!sameReference(subclass.class, option.class)
			)
				advancementError(
					"兼职必须选择另一职业、该职业的领域和其子职基础卡。",
				);
			sheet.multiclass = {
				class: option.class,
				subclass: option.subclass,
				domain: option.domain,
			};
			break;
		}
	}
}

function addCard(
	sheet: CharacterSheet,
	reference: EntryReference,
	level: number,
	catalog: CreationCatalog,
	ceiling = level,
	destination?: CardDestination,
) {
	const card = catalogEntry(catalog, "domainCard", reference);
	if (
		!card ||
		card.level > ceiling ||
		!legalAdvancementCard(catalog, sheet, reference, level)
	)
		advancementError("领域卡等级或所属领域不符合要求。");
	if (
		[...sheet.domainCards.loadout, ...sheet.domainCards.vault].some((owned) =>
			sameReference(owned, reference),
		)
	)
		advancementError("已拥有这张领域卡。");
	const location =
		destination ??
		(sheet.domainCards.loadout.length < 5 ? "loadout" : "vault");
	if (location === "loadout" && sheet.domainCards.loadout.length >= 5)
		advancementError("装备栏已满，请放入牌库。");
	sheet.domainCards = {
		...sheet.domainCards,
		[location]: [...sheet.domainCards[location], reference],
	};
}

export function advancementExperienceId(level: number) {
	return `tier-experience-${level}`;
}

function applyAdvance(
	sheet: CharacterSheet,
	request: Advance,
	catalog: CreationCatalog,
): CharacterSheet {
	const level = sheet.level + 1;
	if (
		level > 10 ||
		!catalogEntry(catalog, "class", sheet.class) ||
		!catalogEntry(catalog, "subclass", sheet.subclass)
	)
		advancementError("当前人物卡无法升级。");
	if (
		request.choices.reduce(
			(sum, option) => sum + advancementCost(option.kind),
			0,
		) !== 2
	)
		advancementError("每级须用完两次进阶额度。");
	if (Boolean(request.experience) !== isTierAchievement(level))
		advancementError("仅在 2、5、8 级时添加一条阶段经历。");
	const next = { ...sheet, level, markedTraits: markedTraitsForLevel(sheet) };
	if (request.experience) {
		const id = advancementExperienceId(level);
		if (sheet.experiences.some((exp) => exp.id === id))
			advancementError("阶段经历已存在。");
		next.experiences = [
			...sheet.experiences,
			{ id, name: request.experience, modifier: 2 },
		];
		next.proficiency++;
	}
	const used: Advancement[] = [];
	for (const option of request.choices) {
		if (!availableAdvancement(sheet, option.tier, option.kind, used))
			advancementError("此进阶槽已用完，或与其他进阶互斥。");
		applyChoice(next, option, level, catalog);
		used.push(option);
	}
	const { major, severe } = sheet.damageThresholds;
	next.damageThresholds = { major: major + 1, severe: severe + 1 };
	addCard(next, request.card, level, catalog, level, request.destination);
	if (request.exchange) {
		const { remove, card } = request.exchange;
		const previous = [
			...sheet.domainCards.loadout,
			...sheet.domainCards.vault,
		].find((choice) => domainCardKey(choice) === remove);
		const previousEntry = catalogEntry(catalog, "domainCard", previous);
		const replacement = catalogEntry(catalog, "domainCard", card);
		if (
			!previousEntry ||
			!replacement ||
			replacement.level > previousEntry.level ||
			sameReference(previous, card) ||
			!legalAdvancementCard(catalog, next, card, level) ||
			[...next.domainCards.loadout, ...next.domainCards.vault].some(
				(choice) => sameReference(choice, card),
			)
		)
			advancementError("置换须用一张合法且未拥有的同级或更低级领域卡。");
		next.domainCards = {
			loadout: next.domainCards.loadout.map((choice) =>
				domainCardKey(choice) === remove ? card : choice,
			),
			vault: next.domainCards.vault.map((choice) =>
				domainCardKey(choice) === remove ? card : choice,
			),
		};
	}
	const { action: _action, fromLevel: _fromLevel, ...record } = request;
	return {
		...next,
		advancementHistory: [
			...sheet.advancementHistory,
			{ ...record, level, before: AdvancementSnapshot.parse(sheet) },
		],
	};
}

export function applyAdvancement(
	sheet: CharacterSheet,
	request: AdvancementRequest,
	catalog: CreationCatalog,
): CharacterSheet {
	if (request.fromLevel !== sheet.level)
		advancementError("人物等级已变更，请重新载入。");
	if (request.action === "advance")
		return applyAdvance(sheet, request, catalog);
	const previous = sheet.advancementHistory.at(-1);
	if (!previous || previous.level !== sheet.level)
		advancementError("没有可撤销的最近升级。");
	const traits = { ...sheet.traits };
	for (const choice of previous.choices) {
		if (choice.kind === "traits") {
			for (const trait of choice.traits)
				traits[trait] = Math.max(-99, traits[trait] - 1);
		}
	}
	return {
		...sheet,
		...previous.before,
		traits,
		advancementHistory: sheet.advancementHistory.slice(0, -1),
	};
}
