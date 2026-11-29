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

### P8 实施记录

#### 中文来源与授权（2026-11-28 核验）

| 来源 | 覆盖、获取方式与更新状态 | 授权与部署者拉取结论 |
| --- | --- | --- |
| [塞壬舵 5.2](https://github.com/DND5eChm/SRD5.2Chm) | 2024 规则，按玩家手册、城主指南、怪物图鉴组织，含职业等建卡规则、法术、装备、魔法物品、怪物与 GM 规则；GBK/GB2312 HTML，可按 Git commit 下载源码归档，无独立 Release。GitHub 最后推送于 2025-04-24，随附英文 PDF 为 5.2.0。 | [前言](https://github.com/DND5eChm/SRD5.2Chm/blob/main/写在前面.html)明确将中文译本以 [CC BY 4.0](https://github.com/DND5eChm/SRD5.2Chm/blob/main/LICENSE) 发布，并注明译文来源。优先用于部署者拉取；固定 revision，核对每个可导入字段与 5.2.1 原文一致，版本差异留空，保留 WotC 与译者署名、许可链接和变更标注。 |
| [5e 不全书](https://github.com/DND5eChm/DND5e_chm) / [5echm 网页版](https://5echm.kagangtuya.top) / [2014 归档入口](https://github.com/DND5eChm/dnd2014-legacy) | 涵盖 2014 与 2024 的整书、法术、怪物、物品、角色选项及扩展；新站优先 2024，旧版部分归档。Git 源码为 GBK/GB2312 HTML 与 CHM 工程，另有静态 HTML 和 [CHM 发布件](https://github.com/DND5eChm/DND5e_chm/releases)；最新正式发布 v2026.09.13，主仓仍更新。 | 主仓标 GPL-3.0，2014 归档入口标 MIT。整合了多方译文与超出 SRD 的出版物，仓库许可证不足以证明所有文本可再分发。完整仓与整书页面不作为安装源，仅采用已单独明示授权且核对过范围的材料，例如塞壬舵。 |
| [DND 中文共库](https://dnd.huijiwiki.com/wiki/DND_中文共库) / [5etools 中文站](https://5e.kiwee.top/) / [tjliqy/5etools-cn](https://github.com/tjliqy/5etools-cn) | 两版职业、种族/物种、背景、专长、法术、物品、怪物以及扩展书和冒险；有 5etools 结构化 JSON，可钉住 Git commit，从 `data/` 按来源保留条目，法术索引实测区分 `PHB` 与 `XPHB`。GitHub 最后推送于 2026-11-20。中文站混合校对与机翻。 | [仓库许可](https://github.com/tjliqy/5etools-cn/blob/main/LICENSE.md)明确中文 JSON 为 [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)，可非商业拉取、修改、按同许可再分发，需标译者、来源、授权和变更。可供非商业部署者选择，仅提取与相应 SRD 英文一致且译文权利可追溯的字段；不能把仓库所称 MIT 英文数据许可延伸到商业出版物，也不能把中文补丁改标 CC BY。 |
| [龙与地下城 TRPG 灰机 Wiki](https://dnd.huijiwiki.com/wiki/首页) | 同时覆盖 2014/2024，核心书、角色选项、法术、装备、怪物与扩展。[目录](https://dnd.huijiwiki.com/wiki/目录列表)列出 PHB/XPHB 等 JSON 数据页，另有 HTML 词条；站点仍在与共库更新。直接访问 MediaWiki API 和共库说明页时遇到 403，搜索索引能读到页面说明，API 批量可用性未确认。 | [页面页脚](https://dnd.huijiwiki.com/wiki/玩家手册2024/第一章：进行游戏)区分不全书 GPL-3、果园及用户译文和站点其余内容默认 BY-NC-SA。页面来源混合，授权需逐项核对；部署者使用共库明确授权的 Git JSON，暂不做 Wiki 通用抓取。 |
| [SagiriWWW/DND.SRD.zh-CN](https://github.com/SagiriWWW/DND.SRD.zh-CN) | 2014 SRD 5.1，职业、装备、玩法、法术、怪物、宝藏等，Markdown 可按 Git revision 或 GitHub Pages 读取，另有 `TERMS.md`；最后推送于 2026-04-07。主要为机翻和术语统一，未完整人工校对。 | [NOTICE](https://github.com/SagiriWWW/DND.SRD.zh-CN/blob/main/docs/NOTICE.md) 与 [Legal](https://github.com/SagiriWWW/DND.SRD.zh-CN/blob/main/docs/Legal.md)注明英文原作 CC BY 4.0，但没有明确对中文译文和术语表授予再利用许可。可作人工对照，确认中文许可前不作为内置拉取源。 |
| [fvtt-cn/5e_chn](https://github.com/fvtt-cn/5e_chn) | Foundry 系统界面 `cn.json`，并含 PHB24、DMG24、MM25 等 2024/2025 商业模组本地化目录。可从 Git 或 [Release ZIP](https://github.com/fvtt-cn/5e_chn/releases)下载；核验时最新稳定版 6.0.6，发布于 2026-11-09。 | 仓库未见明确许可，Foundry 模组发布与其使用范围无法证明第三方 VTT 可复用。暂不作条目或术语表的自动输入。 |
| [Wizards 官方 SRD](https://www.dndbeyond.com/srd) / [WPN 简中产品页](https://wpn.wizards.com/zh-Hans/products/2024-players-handbook) | 官方有英文 5.1/5.2.1 PDF 和德、西、法、意文 SRD PDF，无中文 SRD。WPN 有 2024 PHB 简中介绍页，[官方语言公告](https://www.dndbeyond.com/posts/1669-change-to-supported-languages-in-d-d-product)未列中文；未找到 Wizards 或发行商确认 2014 或 2024 正式中文 PHB 的可核实公告。 | SRD 5.1 可选 CC BY 4.0 或 OGL，SRD 5.2.1 是 CC BY 4.0；遵循各版 PDF 的署名要求并标译制变更。官方 SRD 英文本可用于独立翻译，商业 PHB 整书、扫描件或未获授权的民间整书不进入安装流程。 |

术语可从授权明确的 SRD 子集提取：按版本与英文 SRD 条目 ID 对齐塞壬舵 HTML 标题，或对照共库的中英文 JSON 名称与术语标记。共库产生的词表沿用其 BY-NC-SA 条件；需要随 CC BY 覆盖包入库的词表，独立整理或只使用授权明确兼容的材料，保留来源与变更说明。本阶段仓库仅保存调研和转换逻辑，不保存社区译文。整书来源里同名条目也要核对规则版本、英文正文与 SRD 范围，缺失部分可依据官方 SRD 独立补译。

#### 塞壬舵转换实跑

锁定 [SRD5.2Chm 提交](https://github.com/DND5eChm/SRD5.2Chm/tree/dec9e054585905b40ab66a12cb12ab13416e822d) 的 [codeload 源码 ZIP](https://codeload.github.com/DND5eChm/SRD5.2Chm/zip/dec9e054585905b40ab66a12cb12ab13416e822d)，SHA-256 为 `be712ca2e9db949f5e2cefa21e3175308d32170d3a49ac713931d63888f8778d`。离线上传使用同一归档。覆盖包依赖 `dnd5r-srd@1.7.0`，优先级默认 10，记录原作者、翻译来源、许可和 CoGM 整理说明。

通过已知目录将候选限定在对应的条目类型，再对 GB18030 解码后的双语标题与底包英文名做完整匹配。重复标题仅在译名一致时接受。英文名称须出现在两个锁定的 SRD PDF 中，法术正文还要求底包英文正文出现在两版对应法术章节。准确字符匹配只忽略空白与排版引号差异，未能证实一致的正文保留底包原文。其他文本暂缺可验证的标题与段落对应关系。2014 目录接入时应重新生成独立的英文核对证据及目录映射。

| 底包类型 | 译名匹配 | 未匹配 | 版本未通过正文复核 | 正文匹配 |
| --- | ---: | ---: | ---: | ---: |
| background | 4 | 0 | 0 | 0 |
| class | 12 | 0 | 0 | 0 |
| consumable | 0 | 129 | 0 | 0 |
| container | 0 | 33 | 0 | 0 |
| equipment | 0 | 258 | 0 | 0 |
| feat | 0 | 299 | 0 | 0 |
| loot | 0 | 35 | 0 | 0 |
| monster | 324 | 29 | 0 | 0 |
| species | 9 | 8 | 0 | 0 |
| spell | 322 | 17 | 296 | 26 |
| subclass | 11 | 1 | 0 | 0 |
| tool | 0 | 36 | 0 | 0 |
| weapon | 0 | 87 | 0 | 0 |
| 合计 | 682 | 932 | 296 | 26 |

术语表独立整理，仅含常用短术语。补译脚本按字段跳过社区覆盖包已有译文，从 CC BY 英文底包读取缺失字段，按术语表分批请求 Claude Opus 5.5，缓存按模型、提示词及批次内容计算。运行 `bun apps/server/scripts/translate-dnd5r-srd.ts /path/to/pinned-source.zip` 生成可通过管理员安装的 `dnd5r-srd-zh-llm` 内容包目录。当前环境无 `ANTHROPIC_API_KEY`，已用模拟客户端验证，实际译包待带密钥运行。5etools-cn 是另一个可选的非商业来源，本次只实现塞壬舵导入。
