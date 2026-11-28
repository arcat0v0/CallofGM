import { daggerheart as dh } from "@cogm/shared";

const PACK = "daggerheart-srd";
type EntryType = keyof typeof dh.contentEntrySchemas;
type Data = Record<string, unknown>;
interface Heading {
	title: string;
	level: number;
	start: number;
	end: number;
}
interface Bilingual {
	chinese: string;
	english: string;
}
interface Entry {
	id: string;
	type: EntryType;
	name: string;
	nameAlt: string;
	data: unknown;
}
interface Failure {
	type: EntryType;
	name: string;
	reason: string;
}

function clean(value: string) {
	return value
		.replace(/\(\(\+[^)]*\)\)/g, "")
		.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
		.replace(/\*+/g, "")
		.trim();
}

function bilingual(raw: string): Bilingual | null {
	const text = clean(raw);
	const match =
		/^(.*[\p{Script=Han}][^A-Za-z]*)\s+([A-Za-z][^\p{Script=Han}]*)$/u.exec(
			text,
		);
	if (!match) return null;
	return {
		chinese: match[1]!.replace(/\s*[(（]$/, "").trim(),
		english: match[2]!.replace(/[)）]$/, "").trim(),
	};
}

function idFor(raw: string) {
	return raw
		.normalize("NFKD")
		.replace(/\p{Mark}/gu, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "");
}

function ref(type: EntryType, english: string) {
	return { packId: PACK, entryId: `${type}-${idFor(english)}` };
}

function headings(text: string): Heading[] {
	return [...text.matchAll(/^(#{1,6})\s+(.+)$/gm)].map((match) => ({
		level: match[1]!.length,
		title: clean(match[2]!),
		start: match.index!,
		end: match.index! + match[0].length,
	}));
}

function sections(text: string, list: Heading[], start: RegExp, end: RegExp) {
	const first = list.find((item) => start.test(item.title));
	const last =
		first &&
		list.find((item) => item.start > first.start && end.test(item.title));
	return first ? text.slice(first.end, last?.start) : "";
}

function body(text: string, list: Heading[], index: number, boundary?: number) {
	const head = list[index]!;
	const after = list
		.slice(index + 1)
		.find((item) => item.level <= (boundary ?? head.level));
	return text.slice(head.end, after?.start).trim();
}

const traits = new Map<string, dh.Trait>([
	["敏捷", "agility"],
	["力量", "strength"],
	["灵巧", "finesse"],
	["本能", "instinct"],
	["风度", "presence"],
	["知识", "knowledge"],
]);
const ranges = new Map([
	["近战", "melee"],
	["邻近", "veryClose"],
	["近距离", "close"],
	["远距离", "far"],
	["极远距离", "veryFar"],
	["超远距离", "veryFar"],
	["很远", "veryFar"],
	["极远", "veryFar"],
]);
const roles = new Map([
	["斗士", "bruiser"],
	["重击手", "bruiser"],
	["群体", "horde"],
	["群兽", "horde"],
	["首领", "leader"],
	["仆从", "minion"],
	["杂兵", "minion"],
	["远程", "ranged"],
	["潜伏者", "skulk"],
	["潜伏", "skulk"],
	["社交", "social"],
	["独狼", "solo"],
	["标准", "standard"],
	["支援", "support"],
	["辅助", "support"],
	["头目", "leader"],
	["集群", "horde"],
]);
const environments = new Map([
	["探索", "exploration"],
	["社交", "social"],
	["穿越", "traversal"],
	["险境", "traversal"],
	["事件", "event"],
]);

function armorModifiers(text: string) {
	const modifiers: Partial<Record<dh.Trait | "evasion", number>> = {};
	const effect = text.split(/[:：]/, 2)[1] ?? "";
	for (const clause of effect.split(/[;；。]/)) {
		const match = /^([^\s]+)\s+([+−-]\d+)$/.exec(clause.trim());
		if (!match) continue;
		const [, name, raw] = match;
		const key = name === "闪避值" || name === "闪避" ? "evasion" : traits.get(name!);
		if (key) modifiers[key] = Number(raw!.replace("−", "-"));
	}
	return modifiers;
}

function damage(text: string) {
	const dice = /\b\d*d\d+(?:\s*[+\-−–]\s*\d+)?/i
		.exec(text)?.[0]
		?.replace(/\s/g, "")
		.replace(/[−–]/g, "-");
	return {
		damageDice: dice,
		damageType: /魔法|\bmag\b/i.test(text) ? "magic" : "physical",
	};
}

function parts(text: string) {
	return text.split(/\s*\|\s*/);
}
function val(text: string, label: string) {
	return new RegExp(
		`(?:^|\\|)\\s*\\*\\*(?:${label})[：:]?\\*\\*[：:]?\\s*([^|\\n]*)`,
		"m",
	)
		.exec(text)?.[1]
		?.trim();
}
function num(text?: string) {
	const match = /^(?:\+)?(\d+)$/.exec(text?.trim() ?? "");
	return match ? Number(match[1]) : undefined;
}
function keys(text: string) {
	return text
		.split("\n")
		.flatMap((line) =>
			/^\s*[-*]\s+(.+)$/.test(line)
				? [line.trim().replace(/^[-*]\s+/, "")]
				: [],
		);
}

// Recognize only a self-contained instruction. Conditional, multi-step, and dice-dependent prose stays in description.
function automation(description: string) {
	const match =
		/^(?:花费\s*(\d+)\s*(希望|恐惧)点?\s*(?:以|来|，)\s*)?(清除|标记|获得)\s*(\d+)\s*(压力|希望|恐惧|生命)(?:点|值)?[。.!！]?$/u.exec(
			description.trim(),
		);
	if (!match) return {};
	const [, cost, currency, verb, amount, resource] = match;
	const resourceKey = (
		{ 压力: "stress", 希望: "hope", 恐惧: "fear", 生命: "hp" } as Record<
			string,
			string
		>
	)[resource!];
	const effects = [
		{
			type: "resource",
			resource: resourceKey,
			delta: Number(amount) * (verb === "清除" ? -1 : 1),
		},
	];
	if (!cost) return { effects };
	return {
		activities: [
			{
				id: "use",
				name: "使用",
				type: "action",
				cost: { [currency === "恐惧" ? "fear" : "hope"]: Number(cost) },
				effects,
			},
		],
	};
}

function feature(name: string, description: string) {
	const split = bilingual(name);
	return {
		id:
			idFor(split?.english ?? name) || `feature-${Bun.hash(name).toString(36)}`,
		name: split?.chinese ?? clean(name),
		description,
		...automation(description),
	};
}

function features(text: string) {
	const matches = [...text.matchAll(/^\s*\*\*([^*\n]+?)[：:]\*\*\s*(.*)$/gm)];
	return matches.flatMap((match, index) => {
		const title = match[1]!;
		if (
			/^(?:领域|等级|初始|难度|阈值|生命点|压力点|攻击|趋向|动机|潜在|施法|职业物品|回想)/.test(
				title,
			)
		)
			return [];
		const description = (
			match[2]! +
			"\n" +
			text.slice(match.index! + match[0].length, matches[index + 1]?.index)
		)
			.split(/^#{1,6}\s/m)[0]!
			.trim();
		return description ? [feature(title, description)] : [];
	});
}

export function convertMarkdown(chinese: string) {
	const entries: Entry[] = [];
	const failures: Failure[] = [];
	const seen = new Set<string>();
	function add(type: EntryType, raw: string, data: () => Data) {
		const title = bilingual(raw);
		if (!title) {
			failures.push({
				type,
				name: clean(raw),
				reason: "缺少可识别的中英文名称",
			});
			return;
		}
		try {
			const result = dh.contentEntrySchemas[type].safeParse(data());
			if (!result.success) {
				failures.push({
					type,
					name: title.english,
					reason: result.error.issues
						.map((issue) => `${issue.path.join(".")}: ${issue.message}`)
						.join("; "),
				});
				return;
			}
			const id = ref(type, title.english).entryId;
			if (seen.has(id)) return; // the source repeats a few stat blocks and reference tables
			seen.add(id);
			entries.push({
				id,
				type,
				name: title.chinese,
				nameAlt: title.english,
				data: result.data,
			});
		} catch (error) {
			failures.push({
				type,
				name: title.english,
				reason: error instanceof Error ? error.message : String(error),
			});
		}
	}
	const heads = headings(chinese);
	const domainNames = new Map<string, string>();
	const domainText = sections(chinese, heads, /^领域$/, /^职业领域$/);
	const domainHeads = headings(domainText);
	domainHeads.forEach((head, i) => {
		const name = bilingual(head.title);
		if (!name) return;
		domainNames.set(name.chinese, name.english);
		add("domain", head.title, () => ({
			description: body(domainText, domainHeads, i, 3),
		}));
	});

	const classes = sections(chinese, heads, /^子职业$/, /^种族\s+ANCESTRIES$/i);
	const classHeads = headings(classes);
	let className = "";
	function child(text: string, pattern: RegExp) {
		const all = headings(text);
		const i = all.findIndex((head) => pattern.test(head.title));
		return i < 0 ? "" : body(text, all, i);
	}
	classHeads.forEach((head, i) => {
		const name = bilingual(head.title);
		if (!name || head.level !== 3) return;
		const text = body(classes, classHeads, i);
		const evasion = val(text, "初始闪避值?");
		if (evasion !== undefined) {
			className = name.english;
			const nextClass = classHeads.find(
				(candidate, index) =>
					index > i &&
					candidate.level === 3 &&
					bilingual(candidate.title) &&
					val(body(classes, classHeads, index), "初始闪避值?") !== undefined,
			);
			const classSection = classes.slice(head.end, nextClass?.start);
			add("class", head.title, () => ({
				description: text.split(/\n#{1,6}\s/)[0]?.trim(),
				startingEvasion: num(evasion),
				startingHp: num(val(text, "初始生命(?:点|值)(?:（HP）)?")),
				domains: [...domainNames]
					.filter(([cn]) => val(text, "领域")?.includes(cn))
					.map(([, en]) => ref("domain", en)),
				hopeFeature: features(child(text, /希望特性/))[0],
				features: features(child(text, /职业特性/)),
				backgroundQuestions: keys(child(classSection, /背景问题/)),
				connectionQuestions: keys(child(classSection, /^关系/)),
			}));
		} else if (className && /基础特性/.test(text)) {
			const parent = className;
			add("subclass", head.title, () => ({
				class: ref("class", parent),
				description: text.split(/\n#{1,6}\s/)[0]?.trim(),
				spellcastTrait: [...traits].find(
					([cn]) =>
						val(text, "施法属性")?.includes(cn) ||
						child(text, /施法属性/).includes(cn),
				)?.[1],
				foundation: features(child(text, /基础特性/)),
				specialization: features(child(text, /进阶特性/)),
				mastery: features(child(text, /精通特性/)),
			}));
		}
	});

	for (const [type, start, end] of [
		["ancestry", /^种族\s+ANCESTRIES$/i, /^社群\s+COMMUNITIES$/i],
		["community", /^社群\s+COMMUNITIES$/i, /转变|核心机制/],
	] as const) {
		const text = sections(chinese, heads, start, end);
		const list = headings(text);
		list.forEach((head, i) => {
			if (head.level !== 3 || !bilingual(head.title)) return;
			const description = body(text, list, i);
			const parsed = features(description);
			if (parsed.length)
				add(type, head.title, () => ({ description, features: parsed }));
		});
	}

	const gear = sections(chinese, heads, /^装备$/, /^分发金币/);
	for (const line of gear.split("\n")) {
		if (!line.startsWith("|") || !line.endsWith("|")) continue;
		const cells = parts(line.slice(1, -1).trim());
		if (
			/^(主武器|副武器)$/.test(cells[1] ?? "") &&
			/^\d$/.test(cells[2] ?? "")
		) {
			add("weapon", cells[0]!, () => {
				const [name, slot, tier, trait, range, dice, burden, ability] = cells;
				return {
					...damage(dice ?? ""),
					tier: num(tier),
					trait: trait === "施法属性" ? "spellcast" : traits.get(trait ?? ""),
					range: ranges.get(range ?? ""),
					burden: burden?.includes("双")
						? "two-handed"
						: burden?.includes("单")
							? "one-handed"
							: undefined,
					slot: slot === "主武器" ? "primary" : "secondary",
					description: ability ?? "",
				};
			});
		} else if (
			cells.length === 6 &&
			/^\d$/.test(cells[1] ?? "") &&
			bilingual(cells[0]!)
		) {
			add("armor", cells[0]!, () => ({
				tier: num(cells[1]),
				baseThresholds: { major: num(cells[2]), severe: num(cells[3]) },
				equippedModifiers: armorModifiers(cells[5] ?? ""),
				baseScore: num(cells[4]),
				description: cells[5] ?? "",
			}));
		} else if (
			cells.length >= 4 &&
			/^\d+$/.test(cells[0] ?? "") &&
			/^(?:物品|消耗品)$/.test(cells[2] ?? "")
		) {
			add(cells[2] === "物品" ? "item" : "consumable", cells[1]!, () => ({
				description: cells[3] ?? "",
				...automation(cells[3] ?? ""),
			}));
		}
	}

	const creatures = sections(chinese, heads, /^位阶\s*1\s*敌人/, /^使用环境$/);
	const terrain = sections(
		chinese,
		heads,
		/^位阶\s*1\s*环境/,
		/^运行|^战役|^战役框架/,
	);
	for (const [type, source] of [
		["adversary", creatures],
		["environment", terrain],
	] as const) {
		const list = headings(source);
		list.forEach((head, i) => {
			if (head.level !== 4 || !bilingual(head.title)) return;
			const text = body(source, list, i);
			const tierLine = /^#####\s+.*?位阶\s*\**(\d)\**\s*([^*\n]+)/m.exec(text);
			if (!tierLine) return;
			add(type, head.title, () => {
				const tier = num(tierLine[1]);
				const role = clean(tierLine[2]!);
				const difficulty = num(val(text, "难度"));
				const description = text
					.slice(tierLine.index + tierLine[0].length)
					.trim();
				const parsed = features(text);
				if (type === "environment")
					return {
						tier,
						environmentType: environments.get(role),
						difficulty: difficulty ?? null,
						description,
						impulses: val(text, "趋向|冲动") ?? "",
						features: parsed,
						potentialAdversaries: entries
							.filter(
								(entry) =>
									entry.type === "adversary" &&
									(val(text, "潜在敌人") ?? "").includes(entry.name),
							)
							.map((entry) => ({ packId: PACK, entryId: entry.id })),
					};
				const rawThreshold = val(text, "阈值") ?? "";
				const [major, severe] = rawThreshold
					.split("/")
					.map((value) => num(value));
				const header =
					text.split("\n").find((line) => /\*\*攻击[：:]/.test(line)) ?? "";
				const [bonus, attack, dice] = parts(header);
				const attackRange = /[：:]\**\s*([^*\n]+)/
					.exec(attack ?? "")?.[1]
					?.trim();
				const attackName = clean((attack ?? "").split(/[：:]/)[0] ?? "");
				const die = damage(dice ?? "");
				return {
					tier,
					role: roles.get(role.replace(/[（(].*$/, "")),
					difficulty,
					thresholds:
						major === undefined ? null : { major, severe: severe ?? null },
					hp: num(val(text, "生命点|生命值")),
					stress: num(val(text, "压力点|压力值")) ?? 0,
					attackModifier:
						Number(
							clean(bonus ?? "")
								.replace(/^攻击[：:]\s*/, "")
								.replace(/[−–]/g, "-"),
						) || 0,
					attack:
						die.damageDice && attackName && ranges.has(attackRange ?? "")
							? {
									...die,
									name: attackName,
									range: ranges.get(attackRange ?? ""),
								}
							: undefined,
					description,
					motivesAndTactics: val(text, "动机与战术") ?? "",
					features: parsed,
				};
			});
		});
	}

	const appendix = sections(chinese, heads, /^领域卡查阅$/, /^参考资料|^致谢/);
	const cardHeads = headings(appendix);
	let domain = "";
	cardHeads.forEach((head, i) => {
		const name = bilingual(head.title);
		if (!name) return;
		if (head.level === 3 && name.english.endsWith(" DOMAIN")) {
			domain = name.english.replace(/ DOMAIN$/, "");
			return;
		}
		if (head.level !== 4 || !domain) return;
		const text = body(appendix, cardHeads, i);
		const line = clean(text.split("\n")[0] ?? "");
		add("domainCard", head.title, () => {
			const description = text.split("\n").slice(1).join("\n").trim();
			return {
				domain: ref("domain", domain),
				level: num(/^(\d+)\s*级/.exec(line)?.[1]),
				cardType: /法术/.test(line)
					? "spell"
					: /魔典|法典|秘典|法术书/.test(line)
						? "grimoire"
						: "ability",
				recallCost: num(
					/(?:回想|召回)(?:费用|消耗)?\s*[：:]\s*(\d+)/.exec(line)?.[1],
				),
				description,
				...automation(description),
			};
		});
	});

	return { entries, failures };
}
