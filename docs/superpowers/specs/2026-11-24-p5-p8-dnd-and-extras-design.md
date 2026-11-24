# P5–P8 设计：D&D 补全、D&D 2014、扩展功能与中文化（2026-11-24）

上位约束：`2026-11-24-vtt-rules-roadmap-design.md`（Q1、Q17、Q19、Q30/Q37、Q33）。各期动工前在本文件基础上补充实施计划。

## P5 `dnd5r`（D&D 5e 2024）补全到 FVTT 系统档

### 内容包迁移

- 现有编译期常量（`catalog.ts`、`spell-data.ts`、`creature-data.ts`、`reference-data.ts`）迁为仓库内的 `dnd5r-srd` 内容包（SRD 5.2.1，CC-BY-4.0，含署名）。生成方式：5e-bits `src/2024` 数据 + FVTT dnd5e 系统 SRD compendium（同为 CC-BY 的 SRD 部分）经导入器转换，补全法术正文、全部 SRD 怪物数据卡、职业/子职特性、专长、物品。
- 现有人物卡里的 catalog id 通过迁移映射到 `packId/entryId`，旧卡不丢数据。
- 导入器：FVTT dnd5e compendium JSON（v4 activities/effects 模型）、5e-bits JSON。

### 数据模型（参照 FVTT dnd5e v4）

- 条目：`class`（等级表、特性按等级、施法进度、豁免与熟练）、`subclass`、`species`、`background`、`feat`、`spell`、`weapon`、`equipment`、`consumable`、`tool`、`loot`、`container`、`monster`（完整数据卡：动作、附赠动作、反应、传奇动作、巢穴动作、多重攻击结构化）。
- **activities**：attack、damage、heal、save、check、utility、summon（可选）、enchant（不做）；每个 activity 有消耗（动作类型、资源/法术位/弹药/次数）、目标（模板形状与尺寸、目标数）、范围、持续。
- **effects**（Active Effects）：`changes: [{ key, mode: add|multiply|override|upgrade|downgrade|custom, value }]`、duration（回合/轮/秒/特殊到期）、来源、专注关联、状态图标；在派生计算时按顺序应用。

### 自动化（系统档，Q17 (a)）

- 卡片按钮：攻击（对选中目标，显示命中与否供裁定）、伤害（按类型）、豁免（为每个目标生成豁免请求，目标自掷或 GM 代掷）、检定。
- 「应用伤害」：按目标抗性/免疫/易伤/临时 HP 结算，支持一半、加倍、治疗。
- 资源自动扣除：法术位（升环选择）、职业资源、弹药、物品次数；短休/长休自动回复。
- 专注：施放专注法术建立专注效果；受伤时自动提示专注检定（DC = max(10, 伤害/2)，上限 30）；失败移除关联效果。
- 状态：15 种 SRD 状态 + 力竭，对应 effects 与图标。
- 模板放置 → 选中目标 → 豁免/伤害一条流程。
- 兼职：多职业等级、施法者等级合并法术位表、兼职先决条件；HP 骰按职业。
- 引导式建卡与升级（每级职业特性、子职选择、属性提升/专长、新法术与准备法术）。

## P6 `dnd5e`（D&D 5e 2014，SRD 5.1）

- 独立 `RuleSystem` 实现（允许与 dnd5r 重复代码），机制差异：种族属性加值、背景无属性、专长为可选替代属性提升、武器无精通、力竭为 6 级累积表、对角线可选 DMG 5/10/5、法术与怪物按 SRD 5.1。
- `dnd5e-srd` 内容包：5e-bits `src/2014` + FVTT dnd5e 2014 SRD compendium，CC-BY 署名。
- 复用 P5 的 activities/effects/自动化框架思路，代码各自维护。

## P7 天气、多楼层、全自动开关

- **天气粒子**：雨、雪、雾、落叶、萤火、灰烬 6 种（PixiJS 粒子容器），场景级配置强度与风向；区域 `suppressWeather`；移动端低画质自动降级。
- **多楼层**（参照 FVTT v14 Scene Levels）：场景内多层（各自底图、墙、光、贴图）；token 所在层决定视野与碰撞；楼梯/传送区域跨层；GM 层切换器。
- **全自动开关**（midi-qol 档，团级）：攻击自动比对 AC 判命中、自动掷伤害并应用、目标自动掷豁免、触发反应提示（如护盾术）；关闭时回到系统档。只对 dnd5r/dnd5e 生效；匕首之心视情况提供「自动应用伤害」子开关。

## P8 D&D 内容中文化

- 语言覆盖包（`kind = language-overlay`），覆盖 `dnd5r-srd` 与 `dnd5e-srd` 的条目名称与可译字段。
- 来源优先级：社区翻译（5e 不全书、DND5e 中文 wiki 等，以拉取 + 转换器方式安装，仓库不提交译文，因授权不是 CC-BY）→ 社区缺失条目再用 LLM 补译（LLM 译文作为 SRD 的 CC-BY 衍生作品可入仓库，术语对齐社区译名表）。
- 界面可切换显示英文原文；搜索同时匹配中英名。
- 实施前调研各社区来源的可获取性与授权，记录在本文件的实施记录中。
