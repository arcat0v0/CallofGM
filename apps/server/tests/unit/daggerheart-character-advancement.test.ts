import { describe, expect, test } from "bun:test";
import { daggerheart as dh } from "@cogm/shared";
import { validateCharacterAdvancement } from "../../src/rules/daggerheart/character-advancement";

const ref = (entryId: string) => ({ packId: "fixture", entryId });
const catalog = new Map<string, { type: string; data: unknown }>();
const add = (id: string, type: string, data: unknown = {}) =>
	catalog.set(dh.creationKey(ref(id)), { type, data });
const feature = (id: string) => ({ id, name: id });
add("wave", "domain");
add("fog", "domain");
add("raft", "class", {
	startingEvasion: 10,
	startingHp: 6,
	domains: [ref("wave"), ref("fog")],
});
add("gust", "class", {
	startingEvasion: 10,
	startingHp: 6,
	domains: [ref("air"), ref("fog")],
	features: [feature("sail")],
});
add("air", "domain");
add("pilot", "subclass", {
	class: ref("raft"),
	foundation: [feature("chart")],
	specialization: [feature("bow")],
	mastery: [feature("keel")],
});
add("sailor", "subclass", {
	class: ref("gust"),
	foundation: [feature("rig")],
	spellcastTrait: "finesse",
});
const card = (id: string, domain: string, level: number) =>
	add(id, "domainCard", {
		domain: ref(domain),
		level,
		recallCost: 1,
		cardType: "ability",
	});
for (let level = 1; level <= 10; level++) {
	card(`main-${level}`, "wave", level);
	card(`extra-${level}`, "fog", level);
	card(`second-${level}`, "air", level);
}
const base = dh.CharacterSheet.parse({
	class: ref("raft"),
	subclass: ref("pilot"),
	hpSlots: 6,
	evasion: 10,
	traits: { agility: 2, strength: 1 },
	damageThresholds: { major: 5, severe: 9 },
	experiences: [
		{ id: "river", name: "河道", modifier: 2 },
		{ id: "boat", name: "舟工", modifier: 2 },
	],
	domainCards: { loadout: [ref("main-1"), ref("extra-1")] },
});

const go = (
	sheet: dh.CharacterSheet,
	choices: dh.Advancement[],
	id = `main-${sheet.level + 1}`,
	rest: Partial<Extract<dh.AdvancementRequest, { action: "advance" }>> = {},
) =>
	dh.applyAdvancement(
		sheet,
		{
			action: "advance",
			fromLevel: sheet.level,
			choices,
			card: ref(id),
			...(dh.isTierAchievement(sheet.level + 1)
				? { experience: `经历 ${sheet.level + 1}` }
				: {}),
			...rest,
		},
		catalog,
	);
const simple = (
	kind: "hp" | "stress" | "evasion" | "proficiency",
	tier: dh.AdvancementTier = 2,
) => ({ kind, tier });
const traits = (tier: dh.AdvancementTier = 2) =>
	({
		kind: "traits",
		tier,
		traits: ["agility", "strength"],
	}) as dh.Advancement;
const multiclass = (tier: dh.AdvancementTier = 3) =>
	({
		kind: "multiclass",
		tier,
		class: ref("gust"),
		subclass: ref("sailor"),
		domain: ref("air"),
	}) as const;

describe("匕首之心进阶", () => {
	test("阶段成就、特质标记、阈值与领域卡在同次升级生效", () => {
		const next = go(base, [traits(), simple("hp")]);
		expect(next).toMatchObject({
			level: 2,
			proficiency: 2,
			hpSlots: 7,
			traits: { agility: 3, strength: 2 },
			markedTraits: ["agility", "strength"],
			damageThresholds: { major: 6, severe: 10 },
		});
		expect(next.experiences.at(-1)).toEqual({
			id: "tier-experience-2",
			name: "经历 2",
			modifier: 2,
		});
		expect(next.domainCards.loadout).toContainEqual(ref("main-2"));
		expect(() => go(next, [traits(), simple("stress")])).toThrow();
		for (const level of [5, 8]) {
			const previous = { ...next, level: level - 1 };
			const advanced = go(previous, [
				traits(level === 5 ? 3 : 4),
				simple("stress", 3),
			]);
			expect(advanced.markedTraits).toEqual(["agility", "strength"]);
			expect(advanced.traits.agility).toBe(4);
			expect(advanced.stressSlots).toBe(7);
			expect(advanced.proficiency).toBe(3);
		}
	});
	test("经历、闪避、压力和生命各按槽位限额推进", () => {
		const prior = go(base, [simple("hp"), simple("hp")]);
		expect(prior.hpSlots).toBe(8);
		expect(() => go(prior, [simple("hp"), simple("stress")])).toThrow();
		const next = go(prior, [
			simple("evasion"),
			{
				kind: "experiences",
				tier: 2,
				experienceIds: ["river", "tier-experience-2"],
			},
		]);
		expect(next.evasion).toBe(11);
		expect(next.experiences.map((exp) => exp.modifier)).toEqual([3, 2, 3]);
		expect(() => go(next, [simple("evasion"), simple("stress")])).toThrow();
		expect(() =>
			go(next, [
				{ kind: "experiences", tier: 2, experienceIds: ["river", "boat"] },
				simple("stress"),
			]),
		).toThrow();
		expect(go(next, [simple("stress"), simple("stress")]).stressSlots).toBe(
			8,
		);
		expect(() =>
			go(base, [
				{ kind: "experiences", tier: 2, experienceIds: ["river", "river"] },
				simple("hp"),
			]),
		).toThrow();
	});
	test("可任选本级领域卡去向，可置换且额外的低阶段卡仍受其等级上限约束", () => {
		const next = go(
			base,
			[{ kind: "domainCard", tier: 2, card: ref("extra-2") }, simple("hp")],
			"main-2",
			{ destination: "vault" },
		);
		expect(next.domainCards.vault).toEqual([ref("main-2")]);
		expect(next.domainCards.loadout).toContainEqual(ref("extra-2"));
		expect(() =>
			go(base, [
				{ kind: "domainCard", tier: 2, card: ref("main-2") },
				simple("hp"),
			]),
		).toThrow();
		expect(() =>
			go({ ...base, level: 4 }, [
				{ kind: "domainCard", tier: 2, card: ref("extra-5") },
				simple("hp"),
			]),
		).toThrow();
		expect(() =>
			go(base, [simple("hp"), simple("stress")], "main-3"),
		).toThrow();
		expect(() =>
			go(base, [simple("hp"), simple("stress")], "second-2"),
		).toThrow();
		const traded = {
			...next,
			domainCards: {
				...next.domainCards,
				loadout: next.domainCards.loadout.filter(
					(item) => !dh.sameReference(item, ref("extra-1")),
				),
			},
		};
		const exchanged = go(
			traded,
			[simple("stress"), simple("evasion")],
			"main-3",
			{ exchange: { remove: "fixture/extra-2", card: ref("extra-1") } },
		);
		expect(exchanged.domainCards.loadout).toContainEqual(ref("extra-1"));
		expect(exchanged.domainCards.loadout).not.toContainEqual(ref("extra-2"));
	});
	test("熟练占两次额度，子职按顺序取得且不能与同槽兼职共存", () => {
		const level4 = { ...base, level: 4 };
		expect(() => go(level4, [simple("proficiency", 2)])).toThrow();
		expect(() =>
			go(level4, [simple("proficiency", 3), simple("hp")]),
		).toThrow();
		expect(go(level4, [simple("proficiency", 3)]).proficiency).toBe(3);
		const specialization = go(level4, [
			{ kind: "subclass", tier: 3 },
			simple("hp"),
		]);
		expect(specialization.subclassRank).toBe("specialization");
		expect(() => go(specialization, [multiclass()])).toThrow();
		expect(() =>
			go(specialization, [{ kind: "subclass", tier: 3 }, simple("hp")]),
		).toThrow();
		const mastery = go({ ...specialization, level: 7 }, [
			{ kind: "subclass", tier: 4 },
			simple("hp"),
		]);
		expect(mastery.subclassRank).toBe("mastery");
	});
	test("兼职验证职业、基础子职和领域，跨职业领域卡按升级后等级的一半向上取整", () => {
		const level4 = { ...base, level: 4 };
		expect(() => go(base, [multiclass()])).toThrow();
		expect(() =>
			go(level4, [{ ...multiclass(), class: ref("raft") }]),
		).toThrow();
		expect(() =>
			go(level4, [{ ...multiclass(), subclass: ref("pilot") }]),
		).toThrow();
		expect(() =>
			go(level4, [{ ...multiclass(), domain: ref("wave") }]),
		).toThrow();
		expect(() => go(level4, [multiclass()], "second-4")).toThrow();
		const next = go(level4, [multiclass()], "second-3");
		expect(next.multiclass).toEqual({
			class: ref("gust"),
			subclass: ref("sailor"),
			domain: ref("air"),
		});
		expect(() =>
			go(next, [{ kind: "subclass", tier: 3 }, simple("hp")]),
		).toThrow();
		expect(() => go({ ...next, level: 7 }, [multiclass(4)])).toThrow();
	});
	test("服务器从已存人物应用选项，拒绝伪造历史，逐次回退并保留独立特质调整", async () => {
		const find = async (ref: dh.EntryReference) =>
			catalog.get(dh.creationKey(ref)) ?? null;
		const submitted = {
			...base,
			level: 10,
			hpSlots: 99,
			advancementRequest: {
				action: "advance",
				fromLevel: 1,
				choices: [traits(), simple("hp")],
				card: ref("main-2"),
				experience: "试航",
			} as const,
		};
		const advanced = await validateCharacterAdvancement(
			base,
			dh.CharacterSheet.parse(submitted),
			find,
		);
		expect(advanced.hpSlots).toBe(7);
		expect(advanced.advancementHistory).toHaveLength(1);
		expect(advanced.advancementRequest).toBeUndefined();
		const next = go(advanced, [simple("stress"), simple("evasion")]);
		expect(() =>
			dh.applyAdvancement(next, { action: "undo", fromLevel: 2 }, catalog),
		).toThrow();
		const edited = {
			...next,
			traits: { ...next.traits, agility: 5 },
			background: "已经完成试航",
		};
		const first = dh.applyAdvancement(
			edited,
			{ action: "undo", fromLevel: 3 },
			catalog,
		);
		const second = dh.applyAdvancement(
			first,
			{ action: "undo", fromLevel: 2 },
			catalog,
		);
		expect(first).toMatchObject({ level: 2, stressSlots: 6, evasion: 10 });
		expect(second).toMatchObject({
			level: 1,
			advancementHistory: [],
			traits: { agility: 4 },
			background: "已经完成试航",
		});
		expect(second.domainCards).toEqual(base.domainCards);
		expect(() =>
			dh.applyAdvancement(second, { action: "undo", fromLevel: 1 }, catalog),
		).toThrow();
	});
});
