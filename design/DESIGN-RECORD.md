# Design record: CoGM — GM 人物管理（/gm/characters）

Status: shipped to working tree (uncommitted)
Next step: 用户验收；后续用 spot 模式检查改动
Last updated: 2026-11-21
Reviewers: own subagents (Claude Code Agent tool, general-purpose) · critic opus · brief writer n/a · spot check sonnet · why: opus 是当前可选最强视觉模型；spot check 用便宜档 · changes: none
Screenshots: playwright-core + /usr/bin/chromium（scratchpad 脚本，headless，DPR 1，dark color scheme）

## Brief
Product and audience: CoGM，CoC 7e 网页跑团工具；GM 后台的人物库，GM 备团/开团时管理 PC 与 NPC。
Surfaces: /gm/characters（apps/client/src/routes/gm/characters.tsx）
Emotional target: 专业的指挥台——高效、精确、信息密度高，GM 一眼掌握全部角色状态。
Taste anchors: 用户不满意点：“信息组织不好”“不美观”。未提供参考图。
Risk dial: 3（大胆但有清晰概念；保留全站 token 与组件体系）
Constraints: 必须移植回现有 React 19 + shadcn/ui + Tailwind v4 代码库；颜色等 token 只能来自 apps/client/src/styles/theme.css（MD3 Expressive，暗色，primary 萌黄 #b4d087）；规则相关数据必须经 RuleComponent 抽象获取（summaryMetrics / attributeEntries / skillEntries / sheetOverview）；桌面优先但移动端不能坏。

## Reference brief
Brief: none（用户未提供参考；以现有全站 token 为约束）

## Seed
String: NhG6xfYJQwwGGoExCcXJobsEILqBncV1uN2dTSitl6YAO57vyEWBS4b2B6HxAgDxkjlSe1yEIPfGzKIodqp1G9WGMVBWyyUb
Rolls: mid-century modern · textile and thread · monochrome plus one accent · grotesk · strict modular grid · glitchy and abrupt · collage · sparse · sound has a role
Neighbors: (1) material → stone/concrete; (2) era → speculative future, material → pixels/CRT

## Directions considered
| # | Name | One line | Source | Built? | Median score | Status | Why (the user's words) |
|---|------|----------|--------|--------|--------------|--------|------------------------|
| 1 | 台账即控制台 | 整页一张可排序高密度表 + 检视器 | anchor | merged into A | | shortlisted→merged | 用户勾选 |
| 2 | 乌尔姆仪表面板 | Braun 式刻度尺、半值/五分之一刻痕 | seed | merged into A | | shortlisted→merged | 用户勾选 |
| 3 | 混凝土控制室 | 粗野主义大块与超大数字 | neighbor 1 | no | | parked | 未选 |
| 4 | 磷光终端 | CRT 等宽、键盘优先 | neighbor 2 | no | | parked | 未选 |
| 5 | 主飞行显示器 | 纵向刻度带 | catalog | no | | parked | 未选 |
| 6 | 1969 任务控制中心 | 每个角色一个席位 | catalog | no | | parked | 未选 |
| 7 | 出发翻牌板 | 翻牌式名单 | terrible | no | | parked | 未选 |
| 8 | 卡片目录柜 | 索引卡抽屉 | catalog | no | | parked | 未选 |
| 9 | 打孔卡 | 属性值即孔位 | terrible | no | | parked | 未选 |
| 10 | 总谱 | 每个角色一行五线谱 | terrible | no | | parked | 未选 |
| 11 | 化验单 | 困难/极难列 = 参考区间，↑↓ 标记 | terrible | B | 7 (7-7) | shortlisted | 用户勾选 |
| 12 | 台账 × 仪表面板 | 台账名单 + 刻度面板检视器 | collision | A | 6 (6-6) | shortlisted | 用户勾选（推荐项） |
| 13 | 星图对比 | 雷达/星座图叠全员 | catalog | merged into A | | shortlisted→merged | 用户勾选 |
| 14 | 终端 × 台账 | 纯键盘等宽台账 | collision | no | | parked | 未选 |

User shortlist (2026-11-21): 12, 11, 1, 2, 13. 合并为两个原型：A = 12（吸收 1 的密度、2 的刻度、13 的星图），B = 11 化验单。

## Chosen direction
用户选择（2026-11-21）：“B 化验单 + A 的长处”。

# Direction: 化验单 × 台账
Concept: 每个角色读起来是一张化验报告——结果列旁边的“参考区间”就是困难(½)/极难(⅕)线，↑↓ 旗标标出相对名册的异常；名单是一张等高的样本台账。
Emotional target: 专业的指挥台——临床般精确、可扫读。
Taste anchors honored: 用户勾选 11 化验单，并要 A 的长处（台账密度、大号读数、形近/形远）。 | Avoids: 假条码/印章/医院品牌/纸纹；仪表盘卡片；雷达图（3 位评审点名）。
Risk level: 3–4
Palette: 全站暗色 token；旗标 ↑ #f0c11c（warning）、↓ #56d6f5（secondary），只用于字形与被标记的结果值；唯一强调色 #b4d087 用于选中与主操作。
Type: system sans 标签 + mono 所有数值/代码/样本号，tabular-nums；最小 11px。
Layout logic: 左 = 样本台账（52px 固定两行行），右 = 报告：表头网格 + FIG.1 立绘 + 结论行 + 一、一般项目（大号读数）/ 二、属性检验 / 三、技能检验（统一列轨：项目·代码·结果·旗标·困难·极难·名册差·范围条）+ 注 + 报告完。
Motion: 基本无；选中即翻页。
Signature moves: 1) 困难/极难作为参考区间列；2) 紧贴结果的 ↑↓ 旗标列 + 名单旗标；3) 文件式报告语法（编号分节、注、报告完）。
Never: 雷达图；同一数据画多遍；多个实心主按钮。

Aesthetic statement (given to every critic): "A dark-mode laboratory report system: the roster is a dense specimen ledger, and each character reads as a lab report whose reference-range columns are the Hard (½) and Extreme (⅕) thresholds, with ↑/↓ flags against the roster."

## Baseline
| Surface | Baseline (median) | Rules passed | Brief hash | Critic model | Date | Set by (round) |
|---------|-------------------|--------------|------------|--------------|------|----------------|
| /gm/characters (current) | 3 | n/a | none | opus | 2026-11-21 | r0 |

## Critic rounds
| Round | Date | Screenshots | Median (spread) | Rules passed | Verdict | Top gaps | What changed after |
|-------|------|-------------|-----------------|--------------|---------|----------|--------------------|
| r0 | 2026-11-21 | design/shots/gm-characters/r0-* | 3 (3-4) | n/a | RETHINK: structure ×3 | 名单无信息；详情下半屏空、技能只 8 项、无半值/五分之一；5 个圆角数值卡；副标题显示 coc7e；移动端被裁剪 | 进入方向探索 |
| poc-A | 2026-11-21 | design/shots/gm-characters/poca-* | 6 (6-6) | n/a | POLISH ×3 | 同一数据画三遍（星图+排位表+刻度条，专长重复技能）；雷达图是通用仪表盘套路；台账属性谱无标签不可横读；三段绿色无法区分；移动端看不到详情；无立绘的 × 像坏图 | — |
| poc-B | 2026-11-21 | design/shots/gm-characters/pocb-* | 7 (7-7) | n/a | POLISH ×3 | ↑↓ 标记在报告里太弱（需紧贴结果的旗标列）；范围条三段灰阶难分、均值刻线不可见；名单行 85–105px 不等高不够"一眼"；两个实心主按钮竞争；列网格松散；移动端看不到报告 | — |

## Media
Image backend: codex CLI（用户指定）· why: 用户提供；立绘是产品核心内容 · chosen: 2026-11-21
| File | Kind | Backend | Model | Prompt (verbatim) | Refs | Notes |
|------|------|---------|-------|-------------------|------|-------|
| portrait-{irene,thomas,li,margaret,osborne}.png | 角色立绘 3:4 | codex exec | codex default | 见 scratchpad codex-portraits 命令：1920s CoC painterly bust, cool key light upper-left, flat dark olive-charcoal bg #12140E, no text | none | 仅用于原型/截图演示，非产品资产 |


## Pivot (2026-11-21)
用户原话：“有点太过于coc风格了，这个项目是trpg项目，而不是专注于coc的。这个人物我希望能以模组为单位进行管理……可能整个页面逻辑也要重新优化一下”。追问后定为：
- “算了，改成以规则为单位来管理人物，同时也要考虑到如果有上百个人物时的处理逻辑”
- 列表纯通用（无规则数值）；规则数值只在详情里经规则插槽出现
- 重新探索视觉方向；B（化验单）与 A 作废为 parked（CoC 专属）
- PL 经审核加入模组的 PC：显示、只读、标明归属
技术发现：GET /gm/characters 在内存分页且返回 sheetJson；前端 fetchAllPages 全量拉取 → 上百人需新轻量列表接口（规则/类型/模组/归属/搜索/排序/游标）。GET /gm/modules/:id/characters 未校验模组归属（越权读取），移植时修复。
Round-2 seed: WxQceLUWhQIZaWOZbc0pfGJ3g3PWPpnclXw7qOhEC6Qpqs4GvcKj1dHC3LGSBoqRJ1VUCXx8kOLQ1ovbupuT0jl1vyNUjH21 → mid-century · light/neon · saturated clashing · display extreme · radial · cinematic · collage · airy · one typeface
Round-2 directions: 1 选角目录 · 2 邮件客户端三栏 · 3 档案检索台 · 4 名片架 · 5 片场通告单 · 6 演员表 · 7 霓虹选角夜(seed) · 8 胶片带 · 9 照片墙 · 10 命令面板(terrible) · 11 地铁线路图(terrible) · 12 胶片小样 · 13 三栏×选角目录(collision) · 14 检索台×名片架(collision)
User shortlist: 13, 2, 3 → C = 13+2 (design/briefs/direction-c-casting.md), D = 3 (design/briefs/direction-d-archive-desk.md); shared: design/briefs/build-context-v2.md; fixture: design/briefs/roster-fixture.json (134 人，布局测试数据)
Media: 追加 portrait-dnd-{ranger,cleric,wizard,rogue}.png（codex，同风格 D&D 版）

## Round 2 prototypes
| Round | Date | Screenshots | Median (spread) | Verdict | Top gaps |
|-------|------|-------------|-----------------|---------|----------|
| poc-C 三栏×选角目录 | 2026-11-21 | shots/gm-characters/pocc-* | 6 (6-6) | POLISH ×3 | 立绘墙 95% 是相同灰块；检视器立绘旁放 ID/“立绘已上传”等记账信息；移动详情挤压；列表列宽浪费 |
| poc-D 档案检索台 | 2026-11-21 | shots/gm-characters/pocd-* | 6 (6-6) | POLISH ×3 | “紧凑”不紧凑；默认滚动裁行；排序控件重复；移动端丢规则切换；抽屉泄露 ID |
用户授权由我决定（“直接干直到全部完成为止”）。决定：以 C 的规则/文件夹骨架为主，吸收 D 的表格精度；直接移植到 React，在真实页面上跑评审。
Critic conflict（用户优先）：6/6 位评审都建议在列表加入规则提供的“身份列”（职业/等级），与用户“列表纯通用”冲突，保持用户决定。

## Ported app rounds (real data: 134 人, 8 模组, 7 名玩家; codex 立绘)
| Round | Date | Screenshots | Median (spread) | Verdict | Top gaps | What changed after |
|-------|------|-------------|-----------------|---------|----------|--------------------|
| p-r1 | 2026-11-21 | shots/gm-characters/r3* | 6 (6-7) | POLISH ×3 | 选中行不在可视区；行高 49px 不够密；检视器立绘 470px 把名字/摘要挤出首屏；立绘墙占位不可区分；“我”噪声；移动副行丢类型/归属；数字基线漂移 | 36px 行、列表仅有立绘才显示缩略图；选中自动滚入视野；立绘封顶 320px；立绘墙改为卡内排版（类型标记+名字，PC/NPC 底色区分，有立绘时名字叠在底部）；新增“有立绘优先”排序；归属只显示玩家；移动副行“类型 · 模组/玩家”；计数改 sans tabular 并基线对齐；移动详情操作行不溢出 |

## Lighthouse
| Surface | Date | Perf | A11y | Best practices | SEO | Note |
|---------|------|------|------|----------------|-----|------|
| /gm/characters (vite dev) | 2026-11-21 | 38 | 100 | 96 | 83 | perf 为开发服务器未打包，仅供参考；报告 design/audits/gm-characters/ |
| p-r2 | 2026-11-21 | shots/gm-characters/r4* | 6 (6-6) | POLISH ×3 | 列表空缩略槽像缩进 bug（评审反转：要求恢复单字标识）；立绘墙占位卡不可区分；规则卡与文件夹选中态相同；表情条挤压摘要；移动工具栏过高；D&D 摘要把背景标成种族 | 单字标识恢复；立绘墙卡内排版；规则卡改为填充态；表情缩略图叠在立绘底部；移动端排序/视图移入筛选面板；D&D 种族/背景拆分 |
| p-r3 | 2026-11-21 | shots/gm-characters/r5* | 6 (6-6) | POLISH ×3 | 立绘墙无立绘卡仍占大块；强调色过多；规则卡过高；“默认”浮字；归属列浪费 | 无立绘人物收进“无立绘 · n”紧凑名牌分组；墙选中框只包卡片；去掉浮字；结果数仅在有筛选时显示；规则数字强调色；立绘对焦上移；摘要去掉规则名重复 |

Stopped because: 三轮中位数未涨满 1 分（6/6/6）→ 进入 gate。
Gate 1: 7 (6-7) on 2026-11-21 → 未达 9，按规则应用共识缺口（立绘墙统一网格、副行固定为“类型 · 模组 · 玩家”、称谓前缀降为次要色）后再跑一次。
Gate 2: 7 (7-7) on 2026-11-21 → 报告用户。两位评审 INTENT MATCH 升为 strong。
Critic config note: gate 起在评审说明中注明“导航栏与全局按钮形状来自全站设计系统”（多轮评审反复扣分于全站 pill 按钮，属设计系统层面决定，不在本页范围）。

## Remaining gaps (not fixed, with reason)
- 全站 pill 按钮/分段控件与 8px 输入框的圆角混用 → 属全站 MD3 设计系统（components/ui），需单独决策。
- D&D 职业/种族/背景值为英文（Wizard/Human/Acolyte）→ 来自 dnd5r 规则目录标签，未本地化，属规则数据层。
- 评审多次建议列表加规则“身份列”（职业/等级）→ 与用户“列表纯通用”冲突，保持用户决定。
- 无立绘人物在立绘墙的紧凑名牌在 4 列下模组名会被截断；列表视图是此类人物的主视图。
- 移动端 96px 全局导航栏占 25% 宽度 → 全局 shell（gm-admin.shell 主题插槽）无移动布局，建议单独改。

## States
| State | Screenshot | Notes |
|-------|------------|-------|
| Default (list) | shots/gm-characters/g2a-* | 默认选中首项 |
| Wall (portraits first) | shots/gm-characters/g2b-* | 有立绘 / 无立绘分组 |
| Mobile list / detail | g2d-mobile-top / g2c-mobile-top | |
| No results | shots/gm-characters/state-noresults-* | 清除搜索 / 清除筛选 |
| Loading | (骨架行，未截图) | |
| Error | (EmptyState + 重试，未截图) | |
| Empty rule | (EmptyState + 新建，未截图；当前数据两个规则都有人物) | |

## Handoff
Tokens: 全部来自 apps/client/src/styles/theme.css（md-surface* 分层、md-outline-variant 发丝线、accent 仅用于选中与主操作、md-scrim 仅用于立绘上的文字衬底）；无新增 token。
Signature moves: 1) 规则作为一级切换（library-sidebar.tsx LibraryRuleSwitch）；2) 带分面计数的筛选文件夹（LibraryFolders，计数来自服务端 facets）；3) 立绘主导的检视器（character-inspector.tsx），规则摘要只经 RuleComponent.sheetOverview/summaryMetrics。
Never "clean up": 列表里没有规则数值是产品决定；分面计数“按其余已选条件计算”是刻意的；玩家人物只读；GET /gm/characters/library 不返回 sheetJson 是性能约束。
Port notes: 页面 apps/client/src/routes/gm/characters.tsx；业务组件 apps/client/src/features/gm-characters/；服务端 ListCharacterLibraryUseCase / buildCharacterLibraryPage（use-cases.ts）与 listLibraryScope / gmHasReadAccess（drizzle-characters-repository.ts）。

## 交付后修订

- 2026-11-21 用户反馈“规则切换的逻辑不好，规则多了怎么办”：左栏堆叠的规则块与移动端分段控件均随规则数线性增长。改为 `LibraryRulePicker`——单个触发器（当前规则简称、全名、人数）+ 弹层；弹层按“有人物（按人数降序）/暂无人物（按名称）”分组，规则超过 6 套出现搜索框（匹配简称、全名、id，回车选第一项），方向键在选项间移动；桌面与移动端共用，移动端为单行形态。无 `?rule=` 时恢复上次使用的规则（localStorage `cogm.gmLibraryRule`）。截图：`shots/gm-characters/picker-*`；8 套规则的分组/搜索行为由 `apps/client/tests/library-rule-picker.test.tsx` 覆盖。未重跑评审轮。
- 2026-11-22 圆角与表面色阶调整。人物库和模组库共用二级导航外壳、分组和筛选项。Chromium 实测两页在 1024px 和 1440px 视口下分别为 176px 和 208px。人物台账保持 36px 行高，窄屏从详情顶部展示立绘。
- 独立截图快评（`scout` 默认模型）明确偏好新版。分面目录、台账与检视器更易区分，画廊保留三列。评审建议加深搜索框边界并补列表分隔线，本轮保留低对比表面以减少连续线条。截图见 `shots/gm-characters/spot-expressive-*` 和 `shots/gm-modules/spot-expressive-*`。
- 2026-11-22 人物台账调整为人物、模组、更新时间三列。类型与玩家归属紧贴姓名，表体用细分隔线，选中行用中性表面与短强调线。Chromium 使用两条搜索结果和 64 人名单，验证 390–1920px 布局、36px 桌面行高、键盘切换和滚动表头。截图见 `shots/gm-characters/spot-ledger-*`。
- 截图快评（`scout` 默认模型）略偏好三列版，认为姓名更易扫读。保留中性选中底色与强调线，PC/NPC 标记采用现有容器色。

---

# Design record: CoGM — GM 音乐管理（/gm/music）

Status: 已移植到工作区（未提交）；评审收尾，中位数 6（基线 4）
Next step: 用户验收；后续用 spot 模式检查改动；移动端导航壳另行处理
Last updated: 2026-11-21
Reviewers: critic opus（与 gm-characters 同配置）· spot check sonnet
Screenshots: design/shots/gm-music/（r0 = 现状基线；评审用的中性副本在 .critic/ 下，已 gitignore）

## Brief (gm-music)
Product and audience: CoGM 的 GM 后台音乐库；GM 备团时按模组管理 BGM（循环长曲）与 SE（一次性音效），来源有上传、网易云、QQ 音乐。
Surfaces: /gm/music（apps/client/src/routes/gm/music.tsx）；与之相邻：模组页的上传表单、开团工作台的声音面板（不在本次范围，但添加曲目的组件可复用）。
用户原话：“整个音乐相关的页面我也不满意，包括 UI/UX、布局、操作逻辑等等”。沿用前一轮的常驻指令：不再逐步确认，直接做到全部完成。
Emotional target（按产品与受众推导，未单独访谈）：像剧场调度员的提示单——精确、克制、一眼能找到、点一下就能听。
Risk dial: 3。约束：必须移植回现有 React 19 + shadcn/ui + Tailwind v4；token 只来自 theme.css；通用组件优先。

### 现状（r0）诊断
- 数据：曲目归属模组；API 已支持改类型（bgm/se）、平台来源、艺术家/专辑，页面一个都没用上。
- 逻辑：本页不能添加曲目（只有“去模组上传”跳转）；平台搜索与歌单导入只存在于开团工作台；无搜索/排序/筛选/批量；改名与删除是逐行图标；平台曲目被标成“上传 —”；没有试听进度与当前播放态。
- 布局：模组选择是整行大胶囊（随模组数线性增长，且是页面最重的元素）；BGM/SE 左右两卡，SE 常常只有两行；桌面下半屏空；移动端被全站 96px 导航栏挤压（全站壳层问题，非本页范围）。

## Baseline (gm-music)
| Surface | Baseline (median) | Spread | Critic model | Date | Set by |
|---|---|---|---|---|---|
| /gm/music (current) | 4 | 4-4-4（桌面 5 / 移动 3） | opus | 2026-11-21 | r0 |

三位评审一致的 gaps：①选择器压过内容；②行内无播放态/进度，无搜索排序；③删除/编辑红色图标逐行重复；④桌面空白、SE 卡空；⑤主 CTA 把人送走；⑥副标题解释系统、计数药丸、双色图标、空状态怯懦；⑦移动端被导航栏挤（壳层）。KEEP：克制的暗色鼠尾草绿单一强调色；BGM/SE 的区分概念；导航栏激活态。
截图工具注意：主表面在内部容器里滚动，fullPage 截图不会展开——后续轮次需要展开内部滚动容器再截。

## Seed (gm-music)
Rolls：era 7 speculative future · material 1 metal, machined · color 0 monochrome plus one accent · type 6 blackletter/unusual revival · layout 7 map or spatial canvas · motion 2 organic and slow · imagery 0 photography · density 1 airy editorial · wildcard 2 everything is a list。Neighbors：type→handwritten/stencil；layout→table/ledger/document。
取舍：blackletter 对中文 UI 不成立（CJK 没有对应字形），保留“单色＋一个强调色”“万物皆列表”“机加工的雕刻线”，丢弃“空间画布”“摄影”（管理页的真实内容是曲目，不是图）。

## Directions considered (gm-music)
1 提示单 · 2 调音台 · 3 唱片箱 · 4 馆藏目录 · 5 机架 · 6 波形片段 · 7 目录页 · 8 终端 ls -l · 9 听音室 · 10 磁带书脊 · 11 广播节目单 · 12 文件管理器＋底部播放条（对照组） · 13 星图（听起来行不通） · 14 发车时刻表翻页板（听起来行不通）
PoC：1 与 2。其余原因：3/10 偏拟物，易“戴戏服”；4/7/11 是 1 的变体；5 装饰大于功能；6 的波形需真实解码，只在试听行做；8 键盘优先作为 1 的增强吸收（空格试听、/ 搜索）；9 列表退居次要，与管理页职责冲突；12 作为对照，不单独做；13/14 见下表。

### Rejected prompts (gm-music)
| Idea | Build prompt | Model/date | Result |
|---|---|---|---|
| 星图 | “曲库是一张星图：每个模组是一个星座，曲目是星，亮度=时长，连线=同一模组；正在试听的星脉冲发光；点星试听，框选批量。深蓝黑底，小型大写标签，单一强调色。” | claude-sonnet-5-5 · 2026-11-21 | 未建（上百首曲目时无法按名称扫读，违背管理页职责） |
| 发车时刻表 | “曲库是一块翻页板：每首曲目一行班次，曲名逐字翻动，时长是‘到站时间’，正在试听的行高亮闪动。” | claude-sonnet-5-5 · 2026-11-21 | 未建 |

### 逻辑缺陷（实测，随本次移植一并修）
- 删除曲目无效：`DELETE /gm/modules/tracks/:id` 返回 200 但只写了 `deletedAt`，`listTracksByModuleId`、`findTrackById`、模组列表的 `trackCount`、`drizzle-music-track-access-repository`（流代理）都没有过滤软删除，列表刷新后曲目还在。已用演示库复现：删除前后列表相同。
- 现页把所有曲目标成“上传”（含网易云/QQ），平台曲目显示“上传 —”。

## PoC 评审（gm-music，critic opus ×3 / 方向）
| 方向 | 截图 | 中位数 | 分布 | 结论 | 主要 gaps |
|---|---|---|---|---|---|
| 1 提示单 | shots/gm-music/poc-a-* | 5 | 6/5/5（桌面 6 / 移动 5·4·5） | POLISH | 台账感只在文案与编号；全是胶囊控件像消费类 App；悬浮圆角播放卡与行内读数重复；移动端播放条文字折行、丢掉编号与类型；来源列重复且中间 570px 空白；空状态是通用虚线框；左边缘对不齐 |
| 2 调音台 | shots/gm-music/poc-b-* | 5 | 5/5/5（桌面 6 / 移动 5） | POLISH | 强调色没有只留给“正在发声”（CTA、选中条、计数都是 sage）；通道条是带 8px 间隙的卡片，左 50px、中 350px 死区；静态 LED 条像骨架屏；SE 垫只有两块像存根卡；移动端播放条折行、丢掉 LED |

### 方向取舍（gm-music）
两者中位数打平（5）。选 **提示单** 为底：可撑到上百首（台账行 vs 随数量变散的音效垫），且“点编号即播、行内进度线”是两边评审都点名保留的最好点子。吸收调音台的：分段标尺（`BGM ── 循环 · 一次只放一首` / `SE ── 点一下播一次`），因此逐行类型徽标取消；强调色只留给“正在发声”与唯一主操作，模组选中改中性条。
两边评审一致、必改：①试听条改为贴边通栏（无圆角卡、顶部发丝线），与行内读数不重复（行内只留已播时间+进度线，条里才有 `02:14 / 05:12`）；②取消“来源”列，来源并入副行（`艺术家 · 专辑 · 网易云`；上传只写“上传”，去掉文件大小与时间）；③移动端播放条两行、进度发丝线、保留编号；④所有左边缘对齐同一内容边；⑤空状态画出“空的提示单”（表头 + 虚影行 + 三个添加动作），不用虚线盒；⑥头部去掉“提示单”眉标，统计用等宽数字，空模组不显示 0；⑦桌面静止态就看得出可播（常驻播放键），行菜单常驻低对比而非仅悬停；⑧触控目标 ≥44px。
评审建议“所有控件改 4–6px 小圆角”：属全站设计系统（MD3 胶囊按钮/输入框）的决定，不在本页范围内改；本页的台账行、试听条、徽标按“方角/发丝线”处理。

## Critic rounds (gm-music，原型 music-cuesheet)
| Round | Date | Screenshots | Median (spread) | Verdict | Top gaps | Changes next |
|---|---|---|---|---|---|---|
| r0 | 2026-11-21 | shots/gm-music/r0-* | 4 (4-4-4) | RETHINK: structure ×3 | 选择器压过内容；无播放态/搜索；红色删除逐行；桌面空白 | 进入方向探索 |
| r1 | 2026-11-21 | shots/gm-music/r1-* | 6 (6-6-6；桌面 7/6/7，移动 5/5/6) | POLISH ×3 | 空状态像骨架屏；筛选分段高亮用了 sage；计数重复 4 处；每行 36px 描边圆圈太响；移动端标题被截成 9 字；全部视图的“模组”列重复且远离标题；试听条与台账列不对齐；“上传”副行是噪音；头部在视图间跳动 | 空的提示单（分段标尺+空行）；筛选分段改中性；计数只留分段标尺与侧栏；播放键静止态无描边；移动端时长并入副行；去掉列头行与模组列（模组名并入副行）；试听条对齐台账列、时间去斜杠；上传行不写副行；锁定头部高度 |
| r2 | 2026-11-21 | shots/gm-music/r2-* | 6 (6-6-6；桌面 6/7/6，移动 6/6/6) | POLISH ×3 | 行还是播放列表而非台账：单行也 56px、中间 600–800px 空白、副行“上传”是填充；桌面静止态播放键只有 8px 三角无命中区；空状态仍重复入口（顶栏添加 + 三个胶囊）、说明排在虚影表下面、移动端写“拖到这里”；头部在视图间跳动 7px；全部曲目视图连续编号 01–16 且模组名逐行重复；移动端丢了右对齐时长列；右缘不对齐 | 见下 |

### r2 → 移植时一并落实（不再单做 r3 原型）
- 行：单行 44px；播放键 28px 圆形命中区（静止 40% 描边，悬停全显，发声时实心 sage 同直径）；整行标题区也可点击试听；平台曲目的“艺术家 · 专辑”放在中间列、上传曲目该列留空（不写“上传”）；来源只对平台曲目写；行菜单常驻低对比（悬停/聚焦全显）。
- 全部曲目：每幕内按模组分组，组头为等宽小标尺 `雾港疑案 · 5`，编号按组重置，行内不再写模组名。
- 空状态：幕标尺 + 两行 `--:--` 虚影行（同样的实线、方角），说明与唯一入口文案放在虚影表上方；顶栏的“添加曲目”是唯一入口，不再有三个胶囊；移动端文案不写“拖”。
- 头部高度锁定：全部曲目视图保留“添加曲目”占位；统计行用 tabular-nums 的无衬线（不再整行等宽）；侧栏计数用 tabular-nums；选中项只留一种标记。
- 移动端：时长保持右对齐的等宽列，副行仅在有平台信息时出现，类型分段铺满一行；试听条两行 + 顶部进度发丝线（保留）。
- 试听条：左侧空位写 `BGM 03` 之类的等宽幕号，与台账同列；顶部一条与幕标尺同权重的发丝线。
- 记录：前后两轮评审对“来源列”意见相反（r1 嫌重复、r2 要真正的列）；取舍——来源只在平台曲目上出现，作为中间列内容，不为上传曲目写占位。

## Ported app (gm-music)
- 页面 `apps/client/src/routes/gm/music.tsx`；业务组件 `apps/client/src/features/gm-music/`：`music-library-model.ts`（筛选/排序/分幕/统计/试听地址，纯函数）、`use-audition.ts`（单实例 Howl 试听）、`use-upload-queue.ts`（多文件上传队列）、`module-nav.tsx`（侧栏 + 移动端选择器）、`music-toolbar.tsx`（搜索/类型/排序/批量条）、`track-ledger.tsx` + `track-row.tsx`（提示单）、`audition-bar.tsx`、`add-tracks-dialog.tsx`（上传 + 复用开团工作台的 `MusicSourcePanel` 平台搜索/单曲/歌单）。
- 全站通用件优先：Button、SegmentedControl、Checkbox、Slider、DropdownMenu、Dialog、Tabs、ConfirmDialog、EmptyState、InputGroup、Popover；没有新增 CSS，全部 Tailwind + 语义 token。`uploadMediaAsset` 抽到 `lib/media-upload.ts`，模组页复用。
- 服务端：`GET /api/v1/gm/modules/tracks`（跨模组曲库，`GmTrackLibraryItemDto`）；修复软删除曲目仍出现在列表/计数/流代理里的缺陷（`drizzle-catalog-repository.ts`、`drizzle-music-track-access-repository.ts`）。
- 测试：`apps/client/tests/music-library-model.test.ts`（18）、`music-ledger.test.tsx`（13）、`music-page.test.tsx`（15，覆盖加载/切换/记忆模组/搜索筛选/全部曲目/删除/改名/改类型/批量/试听/平台流/上传队列/拖入）；服务端 `catalog.test.ts` 新增软删除回归与曲库列表。客户端全量 548 通过，服务端全量 465 通过，typecheck、check:boundaries、biome 均通过。
- 实现中发现并修复的缺陷：从行菜单进入“重命名”时，Radix 菜单的焦点管理让输入框立刻失焦并提交，改名模式一闪而过——改为菜单完全关闭后再进入改名（`onCloseAutoFocus`）。

## Lighthouse (gm-music)
- 桌面：Accessibility 100 · Best Practices 96；移动：Accessibility 98（修复前）→ 修复后同桌面。首轮 98 的两处问题已修：标题层级跳级（侧栏小标题与幕标尺改为 h1 → h2 结构）、两个按钮可访问名称与可见文字不一致（排序按钮、模组选择器）。
- Performance 为 dev server（未压缩）结果，桌面 40 / 移动 35，不具参考意义；按规则只报告不设门槛。
- 报告：`design/audits/gm-music/lighthouse-*.report.{json,html}`（已 gitignore）。
| gate (real app) | 2026-11-21 | shots/gm-music/p3-* | 6 (6-6-6；桌面 6/6/7，移动 5/5/6) | POLISH ×3 | 时间码不是等宽（行内时长/总时长/统计/侧栏计数用了比例字体）；数字列前 44px 空槽（给悬停复选框预留）破坏左缘；试听条不在台账列上、进度条只有 120px 且“BGM”出现两次；行内进度条在 0% 附近像渲染故障；移动端标题被截到 5–8 字；sage 外泄（取消链接、勾选框、批量删除实心红圆、分段高亮）；全部曲目分组顺序与侧栏不一致；幕标尺与行分隔线几乎同权重；移动端批量动作只有图标；空状态提示“添加曲目”但移动端按钮只有“+” | 见下 |

### gate 后修复（同一轮内完成，随后再评一次）
时间码与计数全部等宽；数字与复选框同一格互换（左缘成一条脊）；试听条改为 `幕 · 暂停 · 曲名 · 进度(拉满) · 音量 · 停止`；行内进度条画满整行底线（0% 也有轨道）；移动端时长并入副行、播放键去描边；来源用窄标签、艺术家先截断；取消/勾选/批量删除去 sage 与实心红；全部曲目分组按侧栏顺序，组头加发丝线；幕标尺 2px 全强度；移动端批量条带文字标签；“添加曲目”在移动端也显示文字。
说明：评审对“分段控件高亮是 sage”“滑块粗”的意见属全站设计系统，不改。截图脚本在选择态下点击串位（选择态会多渲染一个仅移动端可见的复选框），已修脚本；真实浏览器里桌面选择功能正常（已验证出现“已选 N 首”条并勾选）。

| final (real app, after fixes) | 2026-11-21 | shots/gm-music/p6-* | 6 (6-6-6；桌面 7/7/7，移动 6/6/6) | POLISH ×3 | 无列头行、艺术家列“浮”在行中间；全部曲目的模组分组仍偏弱、编号每组重置；移动端序号+播放键占 ~76px 致标题仍被截；试听条滑块较粗（全站 Slider）；分段控件/对话框页签高亮是 sage（全站）；空状态应让虚影行本身成为投放区；移动端命中区 36px | 停止（见下） |

## Stopping note (gm-music)
r1/r2/gate/final 四轮中位数都是 6（桌面最后一轮升到 7/7/7）。按规则“两轮没有整分提升即停”收尾，没有再开新一轮。基线 4 → 6：桌面 5 → 7，移动 3 → 6。继续提分需要动全站设计系统（分段控件高亮色、Slider 粗细、胶囊控件）或为移动端重做导航壳——超出本页范围。

## Remaining gaps (not fixed, with reason)
- 评审意见互相矛盾：r1 要求取消“来源列”与列头行（嫌重复/双线），r2 之后要求真正的列与列头行。保持“平台曲目才有说明列、无列头行”，避免为上传曲目写占位。
- 分段控件、对话框页签的 sage 高亮，Slider 的粗滑块与高拇指，胶囊按钮与输入框：全站设计系统（MD3 Expressive），不在本页改。
- 移动端 96px 全站导航栏占去四分之一宽度，是标题被截的最大原因；属于壳层，需单独处理（底部标签栏或抽屉）。
- 移动端命中区：播放键与菜单键是 36px（评审建议 44px）；行高已 56px，进一步放大需要牺牲标题宽度，未改。
- 空状态让虚影行本身成为投放区、列头行、每幕运行时：留待后续迭代（整页已是投放区，拖入时有虚线遮罩）。
- Lighthouse Performance 为 dev server 结果，未做生产构建的性能评估。

## States (gm-music)
- 已设计并截图：默认、试听中（行内进度线 + 贴边试听条）、空模组（空白提示单）、全部曲目（按模组分组）、添加对话框（上传 / 音乐平台）、多选（批量条）、模组选择器（移动）、无匹配结果、加载骨架。
- 未单独设计：加载失败（用 toast）、上传队列失败重试的细节视觉、平台歌单导入的进度（复用开团工作台面板）。

## Handoff (gm-music)
- 页面 `apps/client/src/routes/gm/music.tsx`；业务组件 `apps/client/src/features/gm-music/`；服务端 `GET /api/v1/gm/modules/tracks`、软删除修复、媒体 `Range` 支持；文档 `docs/product.md`（音乐库页）、`docs/architecture.md`（曲库列表、Range）。
- 原型与评审素材：`design/explorations/music-cuesheet*`、`music-console`、`_shared`；截图 `design/shots/gm-music/`（r0 基线、poc-a/b、r1、r2、p0–p6 真实页面；评审用副本在 `.critic/`，已忽略）。
- 未提交：工作区改动尚未 commit（用户未要求）。

## 交付后修订（gm-music）
- 2026-11-22 用户反馈“/gm/music 页面风格有些老旧，需要像 /gm/modules 和 /gm/characters 一样，多用 MD3 Expressive”：改为与模组库同源的工作台——`LibraryNavigation` 圆角侧栏（模组项复用文件夹样式，选中 accent-soft）、`bg-md-surface` 画布与 `p-3/4` 内边距、胶囊搜索/排序与 `SegmentedControl`、台账收进 `rounded-xl bg-md-surface-container-low` 面板（BGM/SE 40px 分组条 + 计数药丸，行内选中用表面色阶与强调线）、试听条改为底部圆角浮岛；行内左缘与面板圆角之间留 12px，标题与艺术家/专辑并排，不再悬浮。列结构、拖放、全部曲目分组与键盘快捷键保持不变；移动端工具栏两行换行。
- 2026-11-22 模组工作台音乐页修复：补齐 `gm.music.bgmCount` / `seCount` / `noBgm` / `noSe` 文案键，不再直接显示 key；试听补齐 Howler 格式提示（Howler 对无扩展名的媒体/流地址会直接判定无可用编码），网易云用 mp3、QQ 用 m4a，并在 `music-page.test.tsx` 断言平台流的 `format`。Chromium 实测 1440×900 与 390×844（模组视图、全部曲目、试听中），以及模组工作台音乐页平台曲目实际播放（206 + audio/mpeg）。截图待补。

## 舞台无立绘展示（2026-11-25）

状态为设计原型，供用户对照。演示使用项目自带的雨夜船屋场景。初始评审为三位 GPT-6.2 Astra，参考提炼为 GPT-6.2 Astra，原型对照为 GPT-6.2 Sol。截图使用 Orca Chromium。

用户提供的导演工作台截图作为现状基线，三位评审均为 6/10。共同发现为立绘尺寸的深色人形遮挡了场景主体，同时用单字代替全名。原型在同一场景里展示现有占位、常驻姓名牌和随发言显示。对照评审认为随发言显示清晰保留了场景的视觉重心，并能通过对话框识别由美。

用户随后指定参考 GalGame。推荐随发言显示作为默认。角色未发言时，场景通过现有立绘和背景呈现。角色台词被放行后，播放器在现有对话框里显示公开姓名与台词。GM 可在舞台编排的人物列表查看素材状态和机位；会话中的角色身份与素材独立。

公开参考使用游戏官方发行截图。《命运石之门》街景画面把伦太郎姓名与台词绑定。《CLANNAD》的课堂截图为插话使用 Student 名签，空房间的叙述保留正文区。《Kanon》的对话截图把姓名签放在底部阅读区的左上方。
- [《命运石之门》发行商截图](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/412830/ss_18e33276a72437c7728c969fe079e7bda6b7fb08.1920x1080.jpg?t=1715703398)
- [《CLANNAD》发行商图库](https://store.steampowered.com/app/324160/CLANNAD)
- [《Kanon》官方图库](https://store.steampowered.com/app/2850310/Kanon)

随机启发记录如下。
- `e7u00UIGhx6I24IqFtR7li9e4rc8SY0qfXtws0NC2UIlDCOMHltcbXjLzc46UFE1T5RohmIH6g7x8V4uIH1jIL8WhpB6MO1A`。连续的零启发静场仅保留场景。
- `YqSbYO950Ybas2j8IZ0EwRT9PQbOzCQTEUMJOPNJXKripe474btxbGOPjlE8EZ9dk4QI8dMdLiyHJ1Rmk1PwlaXO0SgIc0BH`。中间重复的大写字形启发将姓名排在同一基线。
- `QYMlipNDWWOu30ZxhbZBUE6Q0ejavSK9l3csoVL1rJiL6HFIwbFYd90CojGDTutIxhlSJTQXS9iUYPI45MTcYLLicZVjHaGo`。两组重复字符之间的间隔启发固定的姓名与台词阅读位置。

原型见 `design/explorations/stage-without-portraits/index.html`。桌面 1440 × 900 与移动 390 × 844 的截图位于 `design/shots/stage-without-portraits/`。原型 Lighthouse Accessibility 100。真实界面与权限边界待实现后验证。

### 真实页面接入

玩家舞台和 GM 控制台接入共用立绘层。没有立绘的机位仅在编辑画布显示紧凑姓名牌，编排名单附「无立绘」。纯净预览使用与玩家一致的渲染条件。舞台对话和发言聚焦共用最近一次已呈现发言，送审和拒绝状态在聊天中呈现。

用独立的 CoGM 测试团在正式页面路由走过场景切换、发言送审、GM 放行和混合编排放映。素材为自带的「雨夜船屋」。桌面 1440 × 900 和竖屏 390 × 844 的实拍见 `design/shots/stage-without-portraits/live-*`。玩家路由 Lighthouse Accessibility 100。对照评审认为新版的开放舞台更清晰保留了场景纵深，两张评审截图使用不同背景。

---

# Design record: CoGM — 导演工作台自由浮动窗口（/gm/session/$sessionId）

Status: shipped
Next step: 后续微调可走 spot 模式快检
Last updated: 2026-11-28
Reviewers: own subagents (define_subagent / invoke_subagent) · critic Gemini 4 Neon XHigh (inherit) · brief writer Gemini 4 Neon XHigh (inherit) · spot check flash · why: 当前可用最强视觉模型用于打分评审与参考简报，flash 用于低成本双图快检 · changes: none
Screenshots: /usr/bin/chromium (Chromium 158, headless CDP via Bun, DPR 1, dark color scheme)
Media: image-generator subagent available（本任务以既有舞台与 HUD 浮窗为主，按需使用）

## Brief
Product and audience: CoGM（主持人的呼唤）网页跑团工具；导演工作台 `/gm/session/$sessionId` 桌面端全部浮动窗口（团内阶段、待呈现、角色状态、BGM 迷你条、桌边对话，以及工具面板）支持随意拖动、收起成小圆按钮、一键恢复默认。
Surfaces: `/gm/session/$sessionId`（`apps/client/src/themes/default/slots/gm-console-layout.tsx`、`apps/client/src/features/gm-console/*`）；移动端（`< lg`）保持原有响应式分栏不破坏。
Emotional target: 克制精密的片场导播台——画面绝对主角，浮窗与圆钮安静退居边缘、像专业仪器。
Taste anchors: 保留现有 CoGM 暗色 MD3 Expressive 气韵并升级质感（深炭玻璃 + 精致圆钮 + 修复裁切）。
Risk dial: 3（稳健大胆 · 完整流程：先出方向与交互原型评审，再移植进代码库）
Constraints: 必须移植回现有 React 19 + TanStack Router + Tailwind v4 + shadcn/ui 代码库；颜色/圆角/动效 token 仅来自 `apps/client/src/styles/theme.css`（MD3 Expressive 深色方案）；文案全量走 `apps/client/src/i18n/messages/zh-CN.ts`；遵守 `packages/theme-sdk` 插槽契约（不破坏主题覆盖边界）与服务端权威原则。

## Reference brief
Inspiration set: `design/references/gm-console-current.png`（现状导演工作台实拍，用于保留 CoGM 暗色 MD3 剧场身份而非复制其裁切与拥挤缺陷）
Brief: `design/briefs/gm-floating-windows.md`
Source: current page · palette: code (`apps/client/src/styles/theme.css`) · model: Gemini 4 Neon XHigh (inherit) · date: 2026-11-26 · hash: `e22f735275f1`
Kept elements (confirmed by the owner):
- 全屏 16:9 插画舞台 + 底部居中视觉小说对话框作为视觉主角
- CoGM 暗色橄榄炭墨 MD3 Expressive 色板与圆角/胶囊语言（`#12140e`/`#1a1c16`/`#b4d087`）
- 顶部居中 6 项精简工具坞（场景 / 人物 / 情报 / 鉴定 / 声音 / 语音）
- 左上角返回键、团名/模组名、「导演工作台」副题与低调版本入口
- 桌面端全部浮窗（阶段、待呈现、角色状态、BGM、桌边对话、工具面板）均支持自由拖动、收成小圆钮与一键恢复默认

## Seeds
| Random string (recorded here only) | Direction | Observed clue and the design decision it inspired |
|-----------------------------------|-----------|--------------------------------------------------|
| `hqRAFe7Q7cj4bKHKzDIlmABwoDEyTp6WVizYoCFRA3jMA1BizBV4PnBuPetQGtQyidk7ziTBcEdUuFOhG47mqGqrMFln9lRz` | 1. 游标卡尺与轨道珠 | 镜像字符对包裹单枚圆形字母（`7Q7`、`QGtQ`、`mqGqr`）→ 左右隐形卡尺停靠轨道 + 带微量外环刻度的 44px 圆形游标珠，拖离成自由窗、靠边回吸附 |
| `gxRyG8ijhg8Fv9FXBQUmPGibG2mTLEeM7h2dhYJZkJtUzpZFsbRdqiDdB1Cw6wUkUTsVSrCCZA3ux0KogWRkooYUUkRQioU0` | 2. 镜头光圈与折叠环 | 密实前半段骤然收束为尾部成串空心圆环字形（`oo`、`UU`、`io`、`U0`）→ 摄影监视器微压顶带原地收缩为双层细环圆形光圈钮，状态直接映射到外环弧/脉冲点 |
| `OX8owdNfP7TkiELbVNbnwQZ3ZbFrGyQXQnUhix5217No8bJ73h0nBlxtT3Gg5SoBFENelFEXTBcgfsczCRXcNj6Qh1MK292t` | 3. 准星磁吸与图钉簇 | 开篇 `OX8`（圆-叉-双环）+ 倒计数字 `5217`/`3h0` + 块状大写 `FENelFEXTB` → 拖拽亮起取景十字准星，收起为可自由拖拽并可相互吸附成簇的圆形磁性图钉 |

## Directions considered
| # | Name | One line | Source | Built? | Median score | Status | Why (the user's words) |
|---|------|----------|--------|--------|--------------|--------|------------------------|
| 1 | 游标卡尺与轨道珠（Detent Rail & Orbital Beads） | 隐形左右卡尺轨道、拖离自由悬浮、靠边轻吸附，收起为带外环状态刻度的 44px 圆形游标珠 | seed 1 | no | | exploring | |
| 2 | 镜头光圈与折叠环（Aperture Rings） | 电影监视器极简顶带原地折叠为双层细环圆形光圈钮，阶段/队列/BGM/危急状态嵌于外环 | seed 2 | no | | exploring | |
| 3 | 准星磁吸与图钉簇（Reticle Pins & Cluster） | 拖动浮现取景准星，收起为可随处钉住、彼此靠近可吸附成串的圆形磁性图钉 | seed 3 | no | | exploring | |
| 4 | 片场监看仪（Broadcast Monitor Pods） | 统一 36px 精简仪表头 + 1px 雾面炭玻边框，收起为原地 44px 深炭圆钮（圆钮也可拖），顶栏低调复位键 | anchor | merged into PoC A | 6 (桌面 7) | shortlisted | 用户勾选 |
| 5 | 隐形幕边泊位（Stage-Edge Dock Orbs） | 展开窗全屏自由拖拽置顶，点收起即以弹簧收拢到最近左/右幕边排成一列圆钮，舞台绝不残留杂物 | anchor | merged into PoC B | 6 (桌面 7) | shortlisted | 作为 PoC B 泊位机制 |
| 6 | 焦距景深浮岛（Focal Depth Layers） | 当前操作窗提亮置顶、收起圆钮静默降透明度退入幕边（悬停回满），兼顾纯净看台与随时唤醒 | anchor | no | | parked | 未选 |
| 7 | 表盘式可缩放浮窗（Precision Instrument Tiles） | 在自由拖拽、原地圆钮与一键复位之上增加底角轻拽调高/调宽并持久化，高信息窗按需拉伸 | anchor | merged into PoC A | 6 (桌面 7) | shortlisted | 融入 PoC A 底角缩放 |
| 8 | 导演场记板胶囊（Director's Slate & Orbs） | 统一等宽状态灯与无衬线场记窗头，圆钮带呼吸状态点（待审琥珀/危急绯红/BGM 微波），顶栏一键复位 | anchor | no | | parked | 未选 |
| 9 | 全员默认皆圆钮（All-Orbs Zero-Chrome Stage） | 进场默认纯 16:9 剧场与五枚边缘圆钮，按需点开拖放，一键复位直回极简纯净看台 | terrible | PoC B | 6 (5-6-6, 桌面 6/7/7) | shortlisted | 用户勾选 |
| 10 | 重力磁铁台桌（Magnetic Orbital Halo） | 收起圆钮沿舞台四角弧轨分布、拖入中央画框会被柔和排斥回安全带，绝对守护 16:9 舞台 | terrible | no | | parked | 未选 |
| 11 | 可折叠抽屉条（Accordion Origami Strip） | 左侧四窗压进单根可拖动垂直脊柱，一键像折扇般整根收成单枚总控圆钮 | terrible | no | | parked | 未选 |
| 12 | 幕边光圈仪（Aperture Pods × Stage-Edge Orbs） | 展开是精密深炭 MD3 浮窗（36px 顶带、1px 细边、柔渐变内滚、靠边磁吸），收起为带实时状态环的 44px 圆形光圈钮（原地或随手拖泊边缘），顶栏一键复位/全收 | collision | PoC A | 6 (6-6-6, 桌面 7/7/7) | shortlisted | 用户勾选 |
| 13 | 游标浮窗台（Detent Rail × Precision Instrument Tiles） | 默认严丝合缝双侧卡尺列阵（零裁切、五窗齐入镜），随时拖离自由摆台、底角调高、收起为带刻度环游标圆钮，拖回屏边自动归轨、一键归零 | collision | merged into PoC A | 6 (6-6-6, 桌面 7/7/7) | shortlisted | 用户勾选 |
| 14 | 导演场记簇（Reticle Pins × Director's Slate） | 拖动现极淡取景对齐线，收起为可拖动的圆形场记图钉且多钮靠近自动并排成微停靠条，悬停即显实时摘要，顶栏一键复原 | collision | no | | parked | 未选 |

User shortlist (2026-11-26): `#12`, `#13`, `#4`, `#9` → 拆为两套对比交互原型：**PoC A（游标光圈监看台，`#12+#13+#4+#7`）** 与 **PoC B（极简圆钮剧场台，`#9+#5+#12`）**。
User choice (2026-11-26，本地交互体验后拍板): **选 B（极简圆钮剧场台）**，且单个窗口收起采用 **A2：原地收成可自由拖动的圆钮（一键「全收 / 恢复默认」时自动整齐排回左右边缘）**。PoC A 记为 `parked`（桌面 7/7/7，其无外侧双轨、不挤占中央舞台与底角缩放机制被吸收进定案版 B）。

## Chosen direction

# Direction: 极简圆钮剧场台（Stage-First Aperture Orbs）
Concept: 进场默认 100% 剧场主义——全屏 16:9 插画舞台与底部居中视觉小说对话框占据绝对视觉中心，五个常驻导播仪（团内阶段、待呈现、角色状态、背景音乐、桌边对话）化作左右边缘的 44px 深炭磨砂圆形光圈钮静候；点击任意圆钮即贴着外缘（不留外侧冗余双轨）顺滑展开为可自由拖动、可底角缩放、点击置顶的 MD3 Expressive 雾面炭玻浮窗，单窗点收起即在原位折回可自由拖动的圆钮，工具坞打开的 6 类工具窗同样可拖可收，顶栏一键「全展/全收」与「恢复默认」随时切换或归零。
Emotional target: 克制精密的片场导播台——画面绝对主角，浮窗与圆钮安静退居边缘、像专业仪器。
Taste anchors honored: 保留 CoGM 暗色橄榄炭墨 MD3 Expressive 气韵、深炭磨砂玻璃、极简默认纯舞台（用户选 B）、原地收成可自由拖动圆钮（用户选 A2） | Avoids: 常驻外侧双轨把窗口往中间挤、展开大面积空白的黑柱、高亮度米色检定卡、亮青色偏色进度条、与`进行中`抢绿的复位键、未完工移动端。
Risk level: 3–4

Palette: 全站 `apps/client/src/styles/theme.css` 权威暗色 token：`#0d0f09` 幕边暗角、`#12140e` 画布、`#1a1c16` 74% alpha + 24px blur 磨砂炭玻浮窗、`#1e2019`/`#292b23`/`#33362e` 色调层级、`#45483d` 1px 细边、`#e2e3d8`/`#c5c8b9` 文字、`#b4d087` + `#374d13`（≤5%，仅用于进行中、激活工具、焦点、主说话人与 BGM 细弧）、`#8ed88b` 实时点、`#f0c11c` 待审警告、`#ffb4a6`/`#900d00` 危急/死亡态、暖赭石 `#c9ad6a` 用于 SAN 细条。
Type: 系统 sans 工具标题与列表 + 系统 serif 仅用于舞台对话框说话人名牌 + 系统 mono `tabular-nums` 用于 HP/SAN/时间戳/版本号；顶栏团名 20px、舞台对白 17px、浮窗顶带 12px 精简克制。
Layout logic: 顶栏单行三区（左上返回+团名/导演工作台/低调等宽版本号；中 6 项工具坞；右 进行中 + 舞台 + 在线 + 全展/恢复默认 + 更多）；默认态左右 20px 外缘静置 4+1 枚 44px 独立圆形光圈钮（无冗余单钮外框）；窗口展开时直接占据外缘 20px 坐标（绝不与空轨并排挤占舞台），对话窗高度收敛在底部对话框安全带之上使中央舞台宽始终 ≥54% 且对话框宽度纹丝不动。
Motion motif: MD3 standard spatial spring 用于窗口展开/归位与边沿吸附（`cubic-bezier(0.27,1.06,0.18,1)`, 350–420ms），expressive fast spatial 用于圆钮按压与形态呼应；完整遵循 `prefers-reduced-motion`。
Imagery and texture: 真实 CoGM 场景插画（`scene-library-night.jpg` 等）与微弱顶部 1px 内高光毛玻璃，零发光 blob 或廉价渐变。
Sound: none（BGM 迷你条与圆钮旋转细弧可视化现有 Howler 音频状态）。
Signature moves (visible in the first screenshot):
1. 纯舞台默认构图：全屏 16:9 剧场与底部视觉小说对话框作为绝对主角，左右 20px 边沿仅悬停 4+1 枚带双层细环与微遥测（BGM 旋转细弧、角色危急角标、实时绿点）的 44px 深炭圆形光圈钮。
2. 零浪费外缘展开与原地可拖圆钮：点击圆钮即在外缘 20px 展开真正半透磨砂浮窗（36px 拖拽顶带 + 匹配图标 + 缩放底角），可全屏自由拖拽置顶、原地收回可拖圆钮，绝不留冗余空轨挤占舞台。
3. 顶栏克制脏态复位：实心萌黄绿只留给`进行中`与激活工具，`恢复默认`在默认态静默降权、布局变动后以描边与微点亮起提示一键归零。
Never: 1) 常驻外侧双轨在展开时把舞台挤窄于 50%；2) 高亮度米色/白色卡片或偏色亮青条破坏暗橄榄色系；3) 移动端删掉返回键/6 工具/对话流留下大片黑洞。

Aesthetic statement (given to every critic): "A restrained, precision dark-obsidian theatrical director's console in Material Design 3 Expressive: the full-bleed 16:9 illustrated stage is the sacred hero, surrounded by 44px telemetry circular orbs by default that expand cleanly at the outer perimeter into freely draggable, individually collapsible smoked-glass instrument windows with one-click layout reset."

## PoC 对比评审（critic Gemini 4 Neon XHigh ×3 / 方案，参考简报 hash `e22f735275f1`）
| 方案 | 原型路径 | 中位数（分布） | 规则通过 | 意图吻合 | 结论 | 核心发现 |
|---|---|---|---|---|---|---|
| PoC A 游标光圈监看台 | `design/explorations/gm-floating-a-caliper-pods/index.html` | **6 (6-6-6)** · 桌面 **7/7/7** · 移动 4/5/5 | 4/5, 4/5, 3/5 | strong ×3 | POLISH ×3 | 桌面全展开保留 ~57% 中央舞台、收起原地变 44px 圆形光圈钮（且圆钮可自由拖）、全收模式被三位一致盛赞；待修：移动端简化过头、`角色状态`底部露第 7 行半影、SAN 蓝青色偏离色板、顶栏`恢复默认`绿底与`进行中`抢色、`←`与左首圆钮间距偏近、次级小字对比度偏低 |
| PoC B 极简圆钮剧场台 | `design/explorations/gm-floating-b-stage-orbs/index.html` | **6 (5-6-6)** · 桌面 **6/7/7** · 移动 4/5/5 | 4/5, 3/5, 2/5 | partial ×2, strong ×1 | RETHINK: structure / POLISH ×2 | 纯舞台默认态（~90% 画面）惊艳，但常驻外侧圆钮轨在窗口展开时双向各吃 80px、把中央舞台挤到 48.5%，右单钮套双圆冗余，展开后的对话窗上部大片留空 |

## Baseline
| Surface | Baseline (median) | Spread | Rules passed | Brief hash | Critic model | Date | Set by (round) |
|---------|-------------------|--------|--------------|------------|--------------|------|----------------|
| /gm/session/$sessionId (pre-redesign) | 5 | 5-5-5 | n/a | none (pre-brief) | Gemini 4 Neon XHigh (inherit) | 2026-11-26 | r0 |
| /gm/session/$sessionId (shipped live app) | **7** | **7-7-7** (desktop 7/7/7, mobile 6/6/6) | 3/5, 4/5, 3/5 (Rule 1–3 100%) | `e22f735275f1` | Gemini 4 Neon XHigh (inherit) | 2026-11-27 | live-gate-2 |

## Critic rounds
| Round | Date | Screenshots | Median (spread) | Rules passed | Verdict | Top gaps | What changed after |
|-------|------|-------------|-----------------|--------------|---------|----------|--------------------|
| r0 | 2026-11-26 | design/shots/floating-windows/r0-desktop-top.png | 5 (5-5) | n/a | RETHINK: structure / POLISH / POLISH | 1) 左右侧栏裁切严重（`角色状态`底部腰斩`御剑镜`且 BGM 卡被挤出视口，`桌边对话`硬切米色检定卡）；2) 左侧`团内阶段`与空`待呈现`占大块死空间且挡住左立绘；3) 透底偏泥泞暗褐、缺少 1px 清晰边缘与层级区分；4) 底部对话框偏左且多枚药丸+笑脸配恐惧违和；5) `桌边对话`系统记录压过角色对话；6) 角色列表同质化、已死亡角色用心跳图标 | 完成 Step 1 访谈与参考简报（hash `e22f735275f1`），进入方向初筛 |
| r1 | 2026-11-26 | design/shots/floating-windows/r1-* | **7 (6-7)** · 桌面 7/7/7 | 4/5, 3/5, 4/5 | POLISH ×3 | 1) `背景音乐`因未设 z-index 被底角暗角压黑；2) `桌边对话`顶部露半截裁切消息；3) `角色状态` HP/SAN 与双条未按双列对齐、底部`滚轮查看全部`撞右下缩放角；4) 左列全展在 BGM 上方留 58px 断档、左圆钮展开前后垂直跳变；5) 右顶栏 5 颗药丸偏挤、2×2 场景窗遮中上舞台；6) 移动端底部安全区偏紧且用户明确反馈「更喜欢 PoC B 的 5 枚独立双环圆钮」 | **用户审美冲突裁决**：恢复并锁定 PoC B 独立 44px 双环圆形光圈钮 + 旋转 BGM 细弧；修 z-index 压暗、`桌边对话` 32px 柔渐隐无裁切、`角色状态`真双列对齐去提示字、左列严格 12px 等距、顶栏合胶囊、左圆钮固定锚点 `y=96`、场景窗改单行 4 联胶片条、移动端完善安全区与 5 圆钮真切换 |
| r2 | 2026-11-26 | design/shots/floating-windows/r2-* | **7 (7-7)** · 桌面 7/7/7 | 3/5, 4/5, 3/5 | POLISH ×3 | 1) `角色状态`底部第 6 行在 `open`/`expanded` 被腰斩、`1 危急`撞右下缩放角；2) 场景胶片条底部留白失衡；3) 右顶栏脏态圆点略拥挤；4) `桌边对话`顶部消息微裁、下拉箭头与 `实时` 标签冗余；5) 移动端 5 枚无文字圆钮辨识成本偏高、顶部暗角偏重 | `角色状态`改 62px 精确整行高计算（零腰斩）、`1 危急`移入顶带；场景窗改自适应对称 12px 内距与右上`放映中`；合并右顶栏为 3 组干净控件；`桌边对话`底部锚定零裁切、统一线框箭头；移动端保留 5 枚独立双环圆钮并补 10.5px 精简标签与完整底圆角 |
| r3 | 2026-11-26 | design/shots/floating-windows/r3-* | **7 (7-7)** · 桌面 8/7/7 | **5/5, 5/5, 4/5** | POLISH ×3 | 1) `角色状态`声明 8 人但隐式截断无滚边提示；2) `desktop-open` 中 BGM 圆钮上移打破固定槽位；3) `恢复默认`在未改动默认态应降权置灰；4) `由美`危急卡 `HP/SAN` 微字对比度偏低、`4 在线`在深绿底偏暗、顶栏高度略有差、左列全展窗间距约 10px 偏紧；5) `桌边对话`单行状态记录贴近时间戳、叙述/骰点共竖线；6) 移动端底栏安全区偏紧（注：工具窗保留`−`收成圆钮属用户明确需求，优先于评审建议） | 按停止规则（连续两轮中位数无整分跃升，规则通过率已达 5/5·5/5·4/5）结束原型迭代，进入 Deliver 阶段统一做减法去 AI 味、补齐滚动渐隐/固定圆钮槽位/对比度/安全区、补齐空/加载/错误/结团应用态并执行 Lighthouse 审计与原型终检 |
| gate (prototype) | 2026-11-26 | design/shots/floating-windows/gate-* + state-* | **7 (7-7)** · 桌面 **8/7/8** · 移动 7/8/7 | **5/5, 5/5, 5/5** | POLISH ×3 | 1) 移植进真实代码时不加“滚轮查看”教学文案、用自然滚动+柔和底部渐隐；2) 默认态置灰的`恢复默认`保持可读对比度（≥0.62 不透明度）；3) `团内阶段`去内部套框、空`待呈现`更紧凑、`桌边对话`默认更高；4) 移动端保持清晰 16:9 舞台留白（工具窗保留`−`收起成圆钮按用户硬性需求执行） | 原型终检 15/15 规则全过、桌面中位 8/10、Lighthouse Accessibility **100/100**（Best Practices 96，见 `design/audits/gm-floating-windows/lighthouse.report.html`），吸收全部终检微调后正式移植进 CoGM React 代码库 |
| gate-1 (live app) | 2026-11-26 | design/shots/floating-windows/live-* | 5 (5-6-5) · 桌面 6/6/6 · 移动 5/5/5 | 0/5, 2/5, 1/5 | POLISH ×2 / RETHINK ×1 | 1) `角色状态`次条错取 `MP` 导致 `SAN 50/99` 显示满格；2) 空`背景音乐`卡仍渲染 ~160px 空进度条与冗余副题；3) `场景`工具窗 `584px` 居中遮挡油灯主角、选中项满底实心绿且第 4 项硬切；4) 桌面舞台外边距过大导致顶栏下方 65px 黑空带、左列窗距略不均；5) 移动端聊天首条消息被顶栏硬切；6) 现有共享组件（米色羊皮纸 `PaperSheet` 检定卡与 `CanonicalStageFrame` 16:9 盒式画布）属全站既有设计 | 按真实页面首轮终检集中修复 1–5 项：按摘要规则无关匹配 HP/SAN 双微条、补齐列表底部渐隐、空 BGM 改单行紧凑「未选择曲目 + 选曲」、场景工具改暗卡描边 + 底部渐隐 + 避让缩放角、收紧桌面舞台外边距至 `32px/24px`、加深聊天顶部 `32px` 渐隐遮罩、去掉`恢复默认`嵌套内胶囊、对话框 `NPC` 标签改中性灰 |
| gate-2 (live app) | 2026-11-27 | design/shots/floating-windows/live-* | **7 (7-7-7)** · 桌面 **7/7/7** · 移动 6/6/6 | 3/5, 4/5, 3/5（Rule 1–3 全过，**INTENT MATCH: strong ×3**） | POLISH ×3 | 1) `desktop-tool.png` 中 `场景` 工具窗固定 `x=80` 遮挡已展开的 `角色状态` 且底部留白偏多；2) `桌边对话` 默认底边略低于 16:9 舞台底线；3) 移动端共享 `PaperSheet` 检定卡与全站顶栏胶囊密度属既有框架约束 | **交付前最后一轮精准收口**：紧凑工具窗改为碰撞感知定位（有左翼展开窗时自动 `x = leftMaxRight + 12px`、缩宽至 `352×424px` 贴紧内容，零重叠且不挡中央油灯主角），`桌边对话`底边对齐 `y=840` 舞台底线；实机复拍零控制台错误，同步补齐单测断言 |
| spot (before vs after) | 2026-11-27 | `r0-desktop-top.png` vs `live-desktop-{top,expanded}.png` | **B 强优（strong）** | — | — | `flash` 盲评确认新版在舞台视野、深炭玻璃层级、危急与 HP/SAN 双条信息密度及零腰斩纵向预算上全面胜出 | 封版交付 |

## Lighthouse Audits
| Surface | Date | Performance | Accessibility | Best Practices | Report |
|---------|------|-------------|---------------|----------------|--------|
| Prototype (`gm-floating-winner/?state=open`) | 2026-11-26 | 75 | **100** | 96 | `design/audits/gm-floating-windows/lighthouse.report.html` |

## Remaining gaps (not fixed, with reason)
- 聊天流内的米色羊皮纸检定卡（`apps/client/src/features/chat/paper-sheet.tsx`）与 16:9 盒式等比舞台（`CanonicalStageFrame`）为 CoGM 玩家端与导演台共用的既有设计，保持不动以避免破坏玩家视角与既有单测契约。
- 顶栏右侧「舞台」「在线人数」等既有控件与移动端三页签/底部 6 图标工具坞为原有架构，本轮聚焦桌面自由浮窗与圆钮体验，未变更其产品结构。

## Handoff
- **Tokens & Styles**:
  - `apps/client/src/styles/theme.css`：在 `@theme` 新增 GM 自由浮窗与双环圆钮语义 token（`--color-gm-glass` 72%、`--color-gm-glass-active` 82%、`--color-gm-glass-border`、`--color-gm-orb-bg`、`--color-gm-orb-border`、`--color-gm-bar-secondary`、`--shadow-gm-window*`、`--shadow-gm-orb*`、`--duration-gm-orb-spin`）。
  - `apps/client/src/styles/expressive.css`：新增 `[data-slot="gm-floating-window"]`、`[data-slot="gm-floating-orb"]`（含 `::before` 3px 双层内环、hover 放大与柔光边）、`[data-slot="gm-orb-spin-arc"]`、`[data-slot="gm-orb-dot"]`、`[data-slot="gm-snap-guide"]`、`[data-slot="gm-chat-scroll-mask"]`、`[data-slot="gm-scroll-fade-bottom"]` 及 `prefers-reduced-motion` 适配。
  - `apps/client/src/i18n/messages/zh-CN.ts`：新增浮窗、圆钮、一键全展/全收/恢复默认及紧凑 BGM 选曲文案键。
- **Core Implementation**:
  - `apps/client/src/features/gm-console/gm-floating-layout.tsx`（新增）：Scheme B 几何与状态引擎（默认 4+1 外缘圆钮、碰撞感知工具窗定位、18px 边缘卡尺磁吸、左列无重叠重排、`localStorage` `cogm:gm-floating-layout:v1` 持久化、`z-[25] isolate` 独立门户层）。
  - `apps/client/src/features/gm-console/gm-floating-window.tsx`（新增）：`<GmFloatingWindow>`（拖拽顶带、底角缩放、原地收成可拖圆钮、键盘回车/空格展开、悬停摘要、非桌面自动内联回退）、`<GmFloatingSnapGuides>`、`<GmLayoutControls>`、`GmFloatingToolSlotProvider`。
  - `apps/client/src/features/gm-console/{gm-console-view,gm-top-bar,gm-online-popover,gm-session-status-control,stage-studio,gm-panel,gm-panel-stage,gm-state,gm-chat-panel,gm-tool-dock,gm-panel-fields,gm-state-editor,scene-panel}.tsx`、`apps/client/src/features/session-stage/dialogue-box.tsx`、`apps/client/src/themes/default/slots/gm-console-layout.tsx`：全量接入 5 常驻浮窗 + 6 类工具浮窗，保留 `@cogm/theme-sdk` 插槽契约、规则系统抽象与移动端响应布局。
- **Verification**:
  - `apps/client/tests/gm-floating-windows.test.tsx`（新增）：几何计算、边缘磁吸、碰撞避让、`localStorage` 跨视口持久化、桌面拖拽/原地圆钮/圆钮拖动/工具圆钮/一键全展与恢复默认、移动端内联回退全覆盖。
  - 全仓校验：`bun run typecheck`（5 包全过）、`bun run check:boundaries`（Server + Client 全过）、`bun run test`（1,267 项全过，0 失败）、`bun run build:client` 通过。
  - 真实运行页面实拍：`design/shots/floating-windows/live-{desktop-top,desktop-open,desktop-tool,desktop-expanded,mobile-top}.png`（控制台 0 报错）；交互定案原型留存于 `design/explorations/gm-floating-winner/index.html`；规范同步至 `docs/DESIGN.md`。

## 导演工作台舞台合并提案（2026-11-28）

本提案覆盖 `/gm/session/$sessionId` 的中央舞台、立绘编排和玩家视角入口。

现状梳理参考了 `design/shots/floating-windows/live-desktop-top.png`、`design/shots/floating-windows/live-mobile-top.png`、`design/shots/stage-without-portraits/live-studio-editor-desktop.png`，以及 `GmConsoleView` 和 `StageStudio` 的当前实现。独立交互评审发现，工作室弹窗覆盖了主持界面，快速摆位也要切换上下文。

**建议采用一块可直接编排的舞台。** 工作台进场展示线上舞台。拖动即选中并移动，轻点则显示选框与缩放手柄。翻转、层级、表情和精调按选中对象出现。无选中项时由舞台边缘的「在台角色」打开名单及排版与机位，空台可从同一处安排角色上台。已有浮窗承载这些工具，打开工具时保持当前舞台构图。

| 当前画面 | 触发条件和反馈 |
| --- | --- |
| 线上 | 默认进入。选择角色只显示选框。实际改变站位、上下台或编排表情时才产生草稿。 |
| 草稿 | 实际编辑后在原画布显示结果。画框边缘标记「草稿 · 仅主持人可见」，提供「看线上」和「同步放映」。切走或取消选中仍保留草稿。 |
| 线上监看 | 草稿存在时，点「看线上」显示权威画面并暂停舞台编辑。点「继续编排」回到原草稿。 |
| 玩家视角 | 现有顶栏「舞台」入口改为「玩家视角」，在原位置切换「玩家桌面 / 手机竖屏」。根据进入时的来源显示「线上」或「草稿」，隐藏选框与编辑操作。返回后恢复原来的工作台视图。 |
| 同步放映 | 点击后等待 `stage:layout-changed` 确认再显示「已同步」。失败或掉线保留草稿。已有线上变更沿用冲突提示。 |

- 玩家视角沿用模组主题与公开角色状态。借景、模拟对白、HUD 和名牌开关归入预览选项。借景时明确标记「仅试景」，回到当前场景后再同步放映。
- 实时同步留在编排菜单并默认关闭。已有草稿时，启用实时同步需明确告知本次是否一并放映草稿。选中、拖动、缩放和快捷键的作用域限于舞台，避免干扰聊天输入与浮窗操作。
- 移动端沿用「控场 / 对话 / 舞台」分栏，直接在「舞台」页签编辑。先点选再拖动，精调从底部展开。已结团保留只读预览。
- 实现沿用 `CanonicalStageFrame`、`PortraitLayer` 和现有草稿状态，从 `StageStudio` 提取交互与放映逻辑交给工作台舞台。玩家视角仍走对应主题插槽，放映复用服务端权威的 `stage:layout` 命令。


---

# Design record: CoGM — 导演工作台 × 舞台直操合并（/gm/session/$sessionId）

Status: 原型构建中（单页交互 HTML + 1 轮 3 评审，验收后移植 React）
Next step: 生成角色立绘素材 → 派遣 Codex 构建 `design/explorations/gm-stage-merged/index.html` → 实拍多态截图 → 3 位评审独立打分
Last updated: 2026-11-28
Reviewers: own subagents (`research` role with `design-critic` prompt, fresh isolated context) · critic `inherit` (Gemini 4 Neon XHigh, strongest vision model) · brief writer n/a（沿用 `design/briefs/gm-floating-windows.md` 视觉规范） · spot check `flash` · why: 与上轮导演工作台评审保持同一最强视觉模型以保证口径一致 · changes: none
Screenshots: `/usr/bin/chromium` headless + CDP 脚本（DPR 1，dark color scheme，1440×900 桌面多态 + 390×844 移动端）

## Locked Interaction Decisions（用户 2026-11-28 确认）
1. **生效机制**：默认**草稿态 + 16:9 画框顶边轻放映条**（`草稿 · 仅主持人可见` / `看线上` / `还原` / `同步放映`），支持在舞台编排浮窗内手动开启「实时同步」（若已有草稿则先确认）。
2. **舞台编排面板承载**：**独立自由浮窗，加入左侧圆钮轨**（可与场景/人物/对话同时打开，原地收成 44px 圆钮），覆盖上下台名单、搜索、快捷排版、聚焦发言人开关、机位快照与实时同步；高频微调则由**选中立绘旁上下文胶囊条**（表情/翻转/层级/精调弹层/复位/下台）直接承接。
3. **导演视图与玩家视角**：默认保持**清爽导演视图**；顶栏原「舞台」按钮演变为原地切换的**「玩家视角」**（支持 `玩家桌面` / `手机竖屏`、模组主题隔离、HUD / 名牌 / 模拟对话 / 借景试看选项，以及导演视图下可选叠加名牌/HUD 参考）。
4. **推进方式**：先做单页交互 HTML 原型（`design/explorations/gm-stage-merged/index.html`）并跑 1 轮 3 评审，经用户确认手感后再移植到 React 代码库。

## Seeds (raw strings from seed.mjs)
- `NV23WL6vqyGPXAGujsH3oPYOQziUATthcMhlGlvHVbv3t7X0Ge3Auz9GNEKpYW5ImBJmrPKiu4vdEpyl3D6mFfWhY4at45rh`
- `z5oTlhhqYuHEId7mQmMwUJ1xlOaM6R9u5z2gHvEZDGoABrufARg8SGksuuQhmpbF4gXzd8MxDH2nFW1yMJuaY02OEFIvOPyA`
- `cuPXcpyIb3ls7sOXaVg0JI9JZxZH9mMQ1TQCPjJCauxNfmGlo5dwegqQExQ4KG0EYVifRlWUsZuCBpLlGCZPXH3ygZQqanLo`
Clue synthesis within CoGM MD3 Expressive constraints: 取景器卡尺与摄影棚暗房监视器语法——平时退隐为零干扰 16:9 银幕，触碰立绘即浮出精密上下文卡尺，草稿态用克制琥珀检视边与顶边放映条标记“未上屏”。

## Media
Image backend: `image-generator` 内置子代理 · why: 已有授权、零额外配置，能生成风格一致的 1920s TRPG 半身立绘（供原型舞台演示，用纯色底抠图避免矩形贴图感） · chosen: 2026-11-28 · video: skipped（无需视频素材）
| File | Kind | Backend | Model | Prompt (verbatim) | Refs | Notes |
|---|---|---|---|---|---|---|
| `sprite-mitsurugi.png` | TRPG 站立立绘（默认） | image-generator | default | 1920s detective investigator standing portrait (waist-up), calm observant expression, dark charcoal-olive trench coat & vest, painterly visual-novel anime-realistic illustration matching moody lamplit CoC mystery, full shoulders & arms cleanly inside frame, isolated on flat uniform #FF00FF magenta background, zero magenta spill on subject, crisp edges, no text, no border | none | 抠图去底供原型舞台使用 |
| `sprite-kiri.png` | TRPG 站立立绘（NPC） | image-generator | default | 1920s mysterious female library archivist standing portrait (waist-up), subtle enigmatic smile, dark Victorian pleated blouse & knitted dark shawl holding a small antique brass key near chest, painterly visual-novel anime-realistic illustration matching moody lamplit CoC mystery, full shoulders & arms cleanly inside frame, isolated on flat uniform #FF00FF magenta background, zero magenta spill on subject, crisp edges, no text, no border | none | 抠图去底供原型舞台使用 |
| `sprite-mitsurugi-alert.png` | TRPG 站立立绘（警觉表情） | image-generator | default | Same character, outfit, lighting, and waist-up framing as reference, now with tense alert narrowed-eyes expression looking sharply to the right, hand raised slightly near coat lapel, isolated on flat uniform #FF00FF magenta background, crisp edges, no text | `sprite-mitsurugi-raw.png` | 表情切换演示 |
| `sprite-sawaha.png` | TRPG 站立立绘（PC 记者） | image-generator | default | Same painterly visual-novel illustration style and lighting as reference; young 1920s female journalist standing portrait (waist-up), earnest curious expression, warm brown tweed jacket, dark beret/cloche hat, holding pocket notebook and fountain pen, full shoulders & arms cleanly inside frame, isolated on flat uniform #FF00FF magenta background, crisp edges, no text | `sprite-mitsurugi-raw.png` | 候场上台演示 |

## Aesthetic Statement（本轮 3 评审统一口径）
"A restrained, precision dark-obsidian theatrical director's console in Material Design 3 Expressive: a full-bleed canonical 16:9 illustrated stage with directly manipulable TRPG character portraits serves as the sacred visual hero, quiet at rest with 44px perimeter circular telemetry orbs and revealing contextual micro-controls, non-blocking smoked-glass stage/chat windows, a subtle amber draft broadcast bar, and an in-place player perspective preview only when invoked."

## Critic Rounds（gm-stage-merged 原型，参考简报 `gm-floating-windows.md` hash `e22f735275f1`）
| Round | Date | Screenshots | Median (spread) | Rules passed | Verdict | Top gaps（三评委共识） | What changed after |
|---|---|---|---|---|---|---|---|
| r0 (proto-1) | 2026-11-28 | `design/shots/gm-stage-merged/r0-*` (neutral `.critic/2514b1`) | **6 (6-6-6)** · desktop **7/7/7**, mobile **6/6/6** | 4/5, 4/5, 4/5 (Rule 2–5 100%, Rule 1 指出桌面 16:9 舞台外圈暗边偏宽) | POLISH ×3 | 1) 桌面 16:9 舞台外边距偏大（左右 ~76px、顶 ~115px），导致 `舞台编排` 与 `桌边对话` 横跨舞台细框、略遮人物肩袖；2) 玩家视角预览条 6 枚着色胶囊过于拥挤，且 `预览草稿` 与 `当前线上(午夜书房)` 文案自相矛盾，顶栏 `全收/恢复默认` 未在预览态淡出；3) 手机竖屏预览名牌偏大遮挡半身，下方 `玩家聊天与操作区` 大片空白；4) 移动端 `舞台` 页签出现双重 `同步放映`/`还原` 按钮、两级相同胶囊页签竞争、`· 108%` 孤立圆点、`Y 0%` 双向滑块左起填色及 `层级 ↓ ↑` 触控区偏小；5) `桌边对话` 作曲器 `主持人` 胶囊右侧空留无下拉箭头、选中角柄与 `下台` 分隔可更精致 | 全量精修生成 `r1`（全幅舞台、268px 对齐双翼、3 单元预览条、9:16 单行名牌与真实聊天流、移动单草稿条+下划线二级页签+中点双极 Y 滑块） |
| r1 (proto-2) | 2026-11-28 | `design/shots/gm-stage-merged/r1-*` (neutral `.critic/9467da`) | **7 (7-7-7)** · desktop **7/7/7**, mobile **8/8/7** | **5/5, 5/5, 5/5** (全员 100% 规则通过；INTENT MATCH: strong ×3) | POLISH ×3 | 1) 玩家视角预览时，顶栏中央 6 项 GM 工具坞与预览条上下双排堆叠且 `玩家视角` 按钮缺少高亮激活态，桌面端右侧 `玩家聊天区` 仍为虚线线框且距顶栏偏紧；2) `同步放映` 在桌面（亮萌黄实底）与移动（暗琥珀）间语义配色不统一，移动端 `看线上`/`还原` 触控热区偏窄；3) 选中立绘上下文条内两个层级图标被小方框包裹、与其余无边框按钮视觉不齐；4) 桌面顶栏右侧 4 项略挤、部分弱化小字对比度与移动 `Y` 滑块轨道厚度可再统一 | 携以上 4 项修正直接移植入现网 React 代码库（删除独立 `StageStudio*` 模态框，新增 `gm-stage-*` / `gm-workbench-stage.tsx` 6 文件并联动 23 个现网文件），随后修复 3 项首截现网初检缺陷（非发言人透明重影、M3 圆角刻度校准、新上台角色落入中央可见空位） |
| live-r0 (React 现网首审) | 2026-11-28 | `design/shots/gm-stage-merged/live-*` (neutral `.critic/c63d5a`) | **6 (6-6-6)** · desktop **7/7/6**, mobile **6/6/7** | 1/5, 1/5, 2/5 (INTENT MATCH: strong ×3) | POLISH ×3 | 1) 桌面舞台处于顶栏下方 96px 实底后的带框盒子内，顶角 44px 圆钮压框；2) 选中上下文胶囊条在左侧浮窗打开时横向跳压 `镰仓佐羽` 头部；3) 玩家预览中 `玩家聊天区` 向下穿过对话框且 `进行中` 误用亮翡翠绿、非发言人滤镜连带压暗 PC 名牌；4) `桌边对话` 内 `阶段 · 记录 / PHASE RECORD` 五芒星卡过大；5) 草稿条 `看线上`/`还原` 缺少按钮边界、移动 `Y` 滑块重复显示 `0%` 且副标题截断「第一夜 · 导...」 | 单轮集中精修全部 6 项共识（真全幅无框桌面舞台、上下文条中心走廊锚定、`玩家聊天区` 安全底距+底栏+萌黄状态+滤镜仅作用于 `<img>`、紧凑 52px `阶段 · 记录`、草稿条幽灵胶囊+去重 `0%`+移动端短副标题+顶栏精简） |
| live-r1 (React 现网终审) | 2026-11-28 | `design/shots/gm-stage-merged/live-*` (neutral `.critic/ff5471`) | **7 (7-7-7)** · desktop **7/7/7**, mobile **6/6/6** | **4/5, 4/5, 5/5** (Rule 2/4/5 全员 100% 通过；INTENT MATCH: strong ×3；Critic #3 `GENERATED-LOOKING PATTERNS: none`) | POLISH ×3（终审收官，无阻断项） | 非阻断微调留待后续按需迭代：1440×900 下的 16:9 规范安全区上下 ~45px 边缘羽化与草稿外框四角标线取舍、移动端 `舞台` 页签底部 6 项工具坞进一步加宽、以及桌面稀疏消息时的聊天窗高度上限 | 保持 16:9 玩家同源比例不裁切与全量 1,287 项测试通过，记录交接文档与守恒约束 |

### Accessibility & Runtime Verification（2026-11-28 现网实机）
- **Lighthouse**：本机环境未安装 `lighthouse` CLI，已跳过 Lighthouse 跑分并记录。
- **CDP 实机核验**（独立临时服务端 `127.0.0.1:15932` + 真实生产构建 `apps/client/dist` + 6 组桌面/移动态）：
  - `CONSOLE_ERRORS=[]`，`FAILED_ASSETS=[]`
  - DOM 可访问性核验：全 6 态 **0 未标注按钮**、**0 缺 `alt` 图片**、**0 水平溢出**。
- **Bun 全量验证**（Codex 最终提交后全部退出码 0）：
  - `bun run typecheck`：0 诊断（5 个 workspace 包）
  - `bun run check:boundaries`：Server + Client 架构边界通过
  - `bun run test`：**1,287 passed, 0 failed**
  - `bun run build:client`：生产前端构建成功

### Protected KEEP items（三评委一致肯定，移植/精修严禁丢失）
1. 静场默认构图与暗橄榄炭玻 M3 Expressive 材质：44px 外缘圆形光圈钮 + 透明立绘自然底部渐隐融入场景。
2. 画布直接点选立绘 + 萌黄选框 + 悬浮上下文微操胶囊条（严守打开浮窗间的中心走廊，不跨压相邻人物脸部）+ 顶边琥珀色「草稿 · 仅主持人可见 | 看线上 | 还原 | 同步放映 ⌘↵」放映条。
3. 顶栏中央原地变形的「玩家视角」预览控制器（`草稿|线上` + `桌面|竖屏` + 借景试看 + 显示项 + `← 返回导演台 Esc`），以及桌面/9:16 手机竖屏隔离主题预览。

### Handoff Notes（后续维护与迭代约束）
- **核心文件地图**：
  - 状态与编排：`apps/client/src/features/gm-console/gm-stage-context.tsx`、`gm-workbench-stage.tsx`、`gm-stage-context-pill.tsx`、`gm-stage-window.tsx`、`gm-stage-mobile-sheet.tsx`、`gm-stage-preview-bar.tsx`
  - 舞台渲染与定位：`apps/client/src/features/session-stage/portrait-layer.tsx`、`portrait-layout.ts`、`canonical-stage.tsx`、`scene-info.tsx`、`scene-audio-control.tsx`
  - 主题插槽与聊天：`apps/client/src/themes/default/slots/play-stage.tsx`、`gm-console-stage.tsx`、`gm-console-layout.tsx`、`apps/client/src/features/chat/system-message-card.tsx`
  - 已清理旧模态框：`stage-studio.tsx`、`stage-studio-canvas.tsx`、`stage-studio-sidebar.tsx`
- **关键 Token 与圆角刻度（严禁混淆 Tailwind 默认值）**：
  - 颜色与材质一律引用 `apps/client/src/styles/theme.css`（`md-surface-container-lowest` `#0d0f09`、`stage-glass`、萌黄 `md-primary` `#b4d087` / `md-primary-container` `#374d13`、琥珀 `md-warning`、`--color-gm-stage-viewfinder`）。
  - CoGM 圆角：`rounded-sm` = `8px`、`rounded-md` = `12px`、`rounded-lg` = `16px`、`rounded-lg-inc` = `20px`、`rounded-xl` = `28px`、`rounded-2xl` = `48px`；浮窗与移动面板使用 `rounded-lg-inc`（20px），立绘选框使用 `rounded-sm`/`rounded-md`。
- **动效纪律**：
  - 导演画布移动/缩放使用 `standard-default-spatial`，拖拽进行中立即关闭过渡（`disableTransitions`）确保跟手零延迟；玩家端保持 `expressive-default-spatial`。
- **不可破坏的不变量（Never clean up）**：
  - 非发言人压暗滤镜（`brightness-70` / `brightness-55` + `saturate-75`）**必须只作用于立绘 `<img>`**，严禁加在父容器上压暗名牌，严禁回退为 `opacity` 导致背景透穿人物。
  - 桌面导演台必须保持无外框全幅进入顶栏暗幕、`CanonicalStageFrame` 16:9 虚拟坐标系与玩家端严格一致；草稿模式默认不自动向玩家广播，仅点击「同步放映」（`⌘↵` / `Ctrl+Enter`）或手动确认开启「实时同步」后发包。

## 2026-12-16 · 统一登录页 12「夜灯探头」

[选稿、实施与验收记录](DESIGN-RECORD-login.md) · [页面规范](../docs/DESIGN.md)

| 轮次 | 日期 | 使用场景 | 页面截图 | 探测错误 | 评分 | 排名 | 结论 | 主要反馈 | 处理 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 初评 | 2026-12-16 | 账号登录 | [首轮](shots/login/r0/) | 0 | 8/10 | 无 | 待打磨 | 输入框与面板接近，版本入口难辨，注册路径需说明 | 加强输入框边界、增加版本号下划线、说明注册链接来源，并按定稿复核放大遮罩圆点 |
| 复评 | 2026-12-16 | 账号登录 | [交付](shots/login/final/) | 0 | 8/10 | 无 | 保留定稿层次 | 建议将注册方式前置、进一步加深边缘、放大版本入口 | 保留统一登录的说明顺序与 14px 版本字号，核对 72 × 44px 版本入口。手机操作复测后扩大版本弹窗关闭按钮 |

## 2026-12-16 · GM 后台设计探索

[参考简报](briefs/gm-admin.md) · `7c03ffe5f423` · [页面与任务](DESIGN-RECORD-gm-admin.md)

用户委托选稿，首轮完成 [A、B、C 三个方向，合计 13 张原图](targets/CoGM-GM.pdf)。[图稿、提示词和核对记录](DESIGN-RECORD-gm-admin.md)已归档。

第二轮原样保留 C，新增围桌席位、分栏看板和夜灯档案夹，见 [C、D、E、F 四版对照](targets/CoGM-GM-R2.pdf)。

用户选定 C「几何拼合」。[实施记录与验收](DESIGN-RECORD-gm-admin.md#2026-12-16--c几何拼合实施)覆盖后台导航、团管理、模组库和人物管理。保留原稿的异形计数与手机导入顺序，采用产品字号和实际权限。

| 轮次 | 日期 | 模式 | 本地实拍目录 | 页面检查错误 | 独立视觉评审 | 排名 | 结论 | 主要问题 | 调整 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 2026-12-16 | Operate | `gm-admin/live/final` | 0 | 7/10 | 无 | 细化 | 邀请与手机人物详情入口不明显 | 添加邀请文字、详情箭头，统一排序和筛选控件 |
| 2 | 2026-12-16 | Operate | `gm-admin/live/polish` | 0 | 7/10 | 无 | 细化 | 人物概览与摘要重复，手机模组筛选紧贴封面 | 去重并压低桌面立绘高度，增加画廊上间距，在 `gm-admin/live/verified` 复验 |
