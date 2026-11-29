import { expect, test } from "bun:test";
import { zipSync } from "fflate";
import { DaggerheartSrdImporter } from "@/rules/daggerheart/importers";
import { convertMarkdown } from "@/rules/daggerheart/importers/markdown";

const fixture = `
## 领域
### 灯域 LAMP
见证火光。
## 职业领域
## 子职业
### 巡夜人 NIGHT SCOUT
**领域：** 灯域
**初始闪避值：** 11
**初始生命点：** 5
#### 希望特性
**燃芯 Kindle：** 花费 2 希望点以清除 1 压力点。
### 巡灯 LAMP WALKER
#### 基础特性
**静立 Stand：** 获得 1 希望点。
## 种族 ANCESTRIES
### 雨裔 RAIN KIN
**护伞 Shelter：** 可以躲雨。
### 社群 COMMUNITIES
### 信使之民 COURIER FOLK
**快脚 Walk：** 不常停留。
### 核心机制
## 装备
| 标尺杖 Measuring Rod | 主武器 | 1 | 敏捷 | 近战 | d6+1 物理 | 单手 | — |
| 帘甲 Curtain Armor | 1 | 2 | 4 | 2 | — |
| 1 | 灯架 Lamp Stand | 物品 | 木制灯架。 |
| 1 | 灯油 Lamp Oil | 消耗品 | 燃烧一小时。 |
## 分发金币
## 位阶 1 敌人
#### 守钟人 BELL KEEPER
##### *位阶 **1** 头目*
*驻守在灯下。*
**难度：** 11 | **阈值：** 3 / 5 | **生命点：** 4 | **压力点：** 2
**攻击：** +2 | **敲钟：** 邻近 | 1d6 物理
### 使用环境
## 位阶 1 环境
#### 灯台 LAMPLIGHT
##### *位阶 **1** 探索*
*一盏灯。*
**难度：** 10
**潜在敌人：** 守钟人
## 领域卡查阅
### 灯域领域 LAMP DOMAIN
#### 灯焰 LAMP FLAME
**1 级 灯域 法术 回想费用：1**
清除 1 压力点。
`;

test("converts bilingual headings, stat fields, tables and exact self-contained effects", () => {
	const result = convertMarkdown(fixture);
	expect(result.failures).toEqual([]);
	expect(result.entries.map((entry) => entry.type)).toEqual([
		"domain",
		"class",
		"subclass",
		"ancestry",
		"community",
		"weapon",
		"armor",
		"item",
		"consumable",
		"adversary",
		"environment",
		"domainCard",
	]);
	expect(result.entries.find((entry) => entry.type === "weapon")).toMatchObject(
		{
			name: "标尺杖",
			nameAlt: "Measuring Rod",
			data: { trait: "agility", damageDice: "d6+1" },
		},
	);
	expect(result.entries.find((entry) => entry.type === "class")).toMatchObject({
		data: {
			startingHp: 5,
			hopeFeature: { activities: [{ cost: { hope: 2 } }] },
		},
	});
	expect(
		result.entries.find((entry) => entry.type === "adversary"),
	).toMatchObject({
		data: {
			attackModifier: 2,
			attack: { damageDice: "1d6" },
			thresholds: { major: 3, severe: 5 },
		},
	});
	expect(
		result.entries.find((entry) => entry.type === "domainCard"),
	).toMatchObject({
		data: {
			recallCost: 1,
			effects: [{ type: "resource", resource: "stress", delta: -1 }],
		},
	});
});

test("rejects an unrelated zip and verifies pinned Markdown contents on offline uploads", async () => {
	const importer = new DaggerheartSrdImporter();
	const unrelated = [
		{
			name: "source.zip",
			data: zipSync({ "manifest.json": new Uint8Array([1]) }),
		},
	];
	expect(importer.accepts(unrelated)).toBe(false);
	const fake = [
		{
			name: "source.zip",
			data: zipSync({
				"src/DH-SRD-CN.md": new TextEncoder().encode(fixture),
				"src/DH-SRD-EN.md": new TextEncoder().encode("Self-written"),
			}),
		},
	];
	expect(importer.accepts(fake)).toBe(true);
	await expect(importer.convert(fake)).rejects.toThrow("pinned");
});
