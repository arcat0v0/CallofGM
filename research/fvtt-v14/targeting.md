# FVTT 14 选择与目标模式调研及 CoGM 取舍分析

本文保留首轮只读调研结果。更新见[第二轮接入与验收](integration.md)和[第三轮三端实战与复原](live-playtest.md)。

2026-12-17，围绕 Foundry VTT 14 Build 371（CoC7 世界）的棋子选择、目标指定、Token HUD、人物卡、权限与战斗关系进行对照分析，并说明 CoGM 落地独立目标模式（`target`）时的设计取舍。

## 证据分级与资料来源

本文严格区分五类结论，不把未执行的操作表述为实测，不收录远端实例地址、账号、剧本、截图或素材：

- **实例实测**：在 FVTT 14 Build 371（GM 视口 1600 × 940、玩家视口 1440 × 900）分别以 GM 与玩家身份采集的只读工具状态（GM 与玩家工具清单，记录各工具组的工具名、标签、`aria-pressed` 与是否为独立开关）。实例中的三张场景均无棋子，**未在实例上实走棋子、打开 Token HUD 或跑完一次战斗结算**。
- **实例提示**：同实例导出的工具悬停手势说明，反映该版本的交互设计意图与提示结构，不代替实际棋子运行验证。
- **官方资料**：核对 Foundry VTT 官网文档：
  - [Tokens](https://foundryvtt.com/article/tokens/)（棋子控制、选择与目标工具说明）
  - [Game Controls](https://foundryvtt.com/article/controls/)（文档标注版本 13.350，记录默认键位与鼠标手势。与 V14 实例有出入处单列说明）
  - [Combat Encounters](https://foundryvtt.com/article/combat/)（战斗追踪器、参战者与回合流转）
  - [Users and Permissions](https://foundryvtt.com/article/users/)（用户角色、文档四档所有权与棋子控制边界）
  - [Glossary](https://foundryvtt.com/article/glossary/) 与 [Year in Review 2026 / V14 概览](https://foundryvtt.com/article/year-in-review-2026/)
  - [Foundry V14 API 参考](https://foundryvtt.com/api/v14/)（`TokenHUD`、`targetToken` 钩子等接口约定）
- **推断**：基于实测入口、提示文本与官方机制推演出的交互动机与边缘行为。
- **项目差异**：与 CoGM 现有架构（`docs/product.md`、`docs/architecture.md`、`docs/DESIGN.md` 及客户端地图源码）的对照与取舍。

---

## 一、选择（Select）与目标（Target）的职责分离

### 1. 工具结构与互斥状态

- **实例实测**：在 `tokens` 工具组下，GM 看到四项工具，玩家看到前三项，且 `select`、`target`、`ruler` 均为互斥画布模式（`toggle=false`），默认激活 `select`（`aria-pressed="true"`）：

| 工具键 | 实例标签 | GM 可见 | 玩家可见 | 性质（实测） |
| --- | --- | --- | --- | --- |
| `select` | `Select Tokens` | 是（默认按下） | 是（默认按下） | 互斥模式 |
| `target` | `Select Targets` | 是 | 是 | 互斥模式 |
| `ruler` | `Measure Distance` | 是 | 是 | 互斥模式 |
| `unconstrainedMovement` | `Unconstrained Movement` | 是 | 否 | 独立开关（`toggle=true`） |

- **实例提示**：对比 实例悬停提示 中 `tokens.select` 与 `tokens.target` 的提示项，职责边界非常清晰：
  - `tokens.select` 承担全部「操纵与编辑」手势：单击/拖框选择、`SHIFT + Click` 多选、拖动移动、`SHIFT/mod + Scroll` 旋转、右键开关 HUD、双击开人物卡、双右键编辑、`DELETE` 删除、以及标尺路点。
  - `tokens.target` 仅声明两类手势：`Click` / `Click + Drag`（单选或框选目标）与 `SHIFT + Click`（多目标切换），**不承载移动、旋转、HUD、人物卡或删除**。
- **官方资料**：[Tokens](https://foundryvtt.com/article/tokens/) 与 [Game Controls](https://foundryvtt.com/article/controls/) 将「控制/选中棋子」与「指定目标」明确拆分为两种独立状态：
  - 选中（Control/Select）表示当前受控的操作主体（决定移动、视野视角、按键操作的对象），要求用户对该 Actor 拥有控制权。
  - 目标（Target）表示行动、攻击或法术的作用对象，不要求拥有该棋子，并在棋子上叠加瞄准标线（crosshairs/reticle）。
  - 快捷键上，[Game Controls](https://foundryvtt.com/article/controls/)（13.350）列出 `T` 切换悬停棋子目标，另列有双右键（Double Right-Click）等快捷路径。而本 V14 实例的 `tokens.select` 提示把双右键指向「Edit」（配置编辑），可见跨大版本键位与次级手势会演进，不应假设所有版本完全一致。
- **推断**：即使桌面端已经具备 `T` 快捷键，FVTT 仍把 `Select Targets` 做成独立工具模式，核心原因有三点：
  1. **保护控场状态与本机视野**：玩家在战斗中选中自己的棋子观察动态视野时，需要连续圈选或切换多个敌方目标。若在选人模式下点击敌方棋子，极易打断当前选中集合或误切换视野视角。
  2. **无键盘与触屏可达性**：平板/手机或单手鼠标场景难以依赖悬停 + `T` 键，独立目标模式提供显式的点选与框选入口。
  3. **降低高密度棋子场景的误触**：棋子重叠或紧邻时，独立目标模式禁用拖动与属性/人物卡弹窗，保证每次点击和拖拽都只表达瞄准意图。
- **项目差异**：CoGM 此前仅支持选择模式下按 `T`/`Shift+T` 或在 Token HUD / 触屏环形菜单里点击「设为目标」，缺少与选择彻底解耦的独立 `target` 工具。本次新增 `TargetTool` 后，CoGM 同时具备独立目标模式与原有 `T` 快捷键，且目标模式只接触 `engine.getTargets/setTargets/toggleTarget/getHover/setHover`，在类型与运行时层面完全隔离 `selection`、`visionPerspective` 与文档写入。

---

## 二、Token HUD 与快捷操作条

- **官方资料**：[Tokens](https://foundryvtt.com/article/tokens/) 与 V14 `TokenHUD` API 说明，在画布上右键单击棋子可开关环绕棋子的 Token HUD，集中提供高度（Elevation）、资源条快捷增减、隐藏（Visibility）、状态效果（Status Effects）、入战（Combat）与配置齿轮等操作。具体游戏系统（如 dnd5e / CoC7）或社区模块（如 Token Action HUD）会在其外围补充系统专属动作。
- **实例提示**：实例悬停提示 中 `tokens.select` 显示 `Toggle HUD=Right-Click`、`Edit=Double Right-Click`，而 `tokens.target` 不含任何 HUD 或编辑提示。
- **项目差异**：
  - CoGM 在**选择模式**下采用两级渐进展开（详见 `docs/DESIGN.md` 与 `apps/client/src/features/map/hud/token-hud-host.tsx`）：桌面端单击棋子先在附近展示轻量快捷操作条（目标、人物卡、GM 血量状态、旋转 45°、展开「属性」），右键单击或点击「属性」再展开完整属性面板。触屏则用长按弹出环形菜单（`TokenRingMenu`），避免占据小屏视野。
  - 在**目标模式**下，`TokenHudHost` 严格判断 `useToolMode(session) === "select"`，切入 `target` 时自动关闭已有 HUD/属性/环形菜单，且 `TargetTool` 对右键、双击、长按均不触发 `token-open` 或 `token-menu`，彻底杜绝瞄准时误弹属性卡或环形菜单。

---

## 三、人物卡（Actor Sheet）与打开权限

- **官方资料**：[Users and Permissions](https://foundryvtt.com/article/users/) 与 [Tokens](https://foundryvtt.com/article/tokens/) 将 Actor 权限分为四档：
  - `None (0)`：不可见。
  - `Limited (1)`：目录可见名称/简介，不可打开完整人物卡。
  - `Observer (2)`：可只读查看人物卡，不可编辑或操控棋子。
  - `Owner (3)`：可编辑人物卡、掷骰并控制对应棋子。
  - 同时区分 **Linked Token**（关联主 Actor，改血即改主卡）与 **Unlinked Token**（独立合成副本，常用于杂兵/怪物）。
- **实例提示**：`tokens.select` 给出 `Open Sheet=Double Click`，`README.md` 实例键位亦记录 `C` 打开人物卡。`tokens.target` 不提供开卡入口。
- **项目差异**：
  - CoGM 同样区分关联 PC token（`linked: true`）与独立 NPC/怪物实例（`linked: false`，放置时生成独立 `session_characters` 实例），但权限模型不采用四档文档 ACL，而是由服务端按「GM / PC / OB 席位 + 团级开关（公开队友人物卡 / OB 可见 PC 数值）」在快照与事件中直接裁剪 `character.sheet` 与 `character.state`（NPC 人物卡永远不下发给非 GM）。
  - 客户端 `canOpenSheet(character, isGm)` 只消费服务端已授权的数据，仅在选择模式下双击或经 HUD/环形菜单触发。目标模式下连续点击同一棋子语义为「指定 → 取消」，不会因快速双击误开人物卡。

---

## 四、权限矩阵与可见性边界对比

| 维度 | FVTT 14（实例实测 + 官方资料） | CoGM 当前设计与目标模式落点（项目差异） |
| --- | --- | --- |
| 角色分级 | GM / Assistant / Trusted Player / Player（配角色权限 + 四档文档所有权） | GM / PC 席位 / OB（匿名或登录观战），服务端权威裁剪（`packages/shared/src/map/permissions.ts`） |
| 谁能进入目标模式 | 实测 GM 与玩家在 `tokens` 组均有 `Select Targets` | 仅 **GM 与团内 PC 席位**（复用 `isGm \|\| canCreate("templates")`），团内 OB 无专用入口，工具运行时也会检查席位。模组编辑器和向导预览不注册此工具。原有快捷键与 HUD 的本地标记仍为独立入口 |
| 目标是否要求棋子所有权 | 否，任意画布可见棋子均可作为目标（官方资料） | 否，PC 可指定敌方、友方、锁定棋子或己方棋子为目标 |
| 隐藏棋子 / 隐藏图层 | GM 可见隐藏棋子，玩家看不到隐藏棋子 | 非 GM 过滤 `token.hidden`。所有人均受隐藏 `tokens` 图层过滤 |
| 多楼层与视野 / 隐身 / 迷雾 | 仅针对当前可见棋子（官方与 V14 楼层机制） | 严格限定**当前楼层**（`levelOfDoc`），并同步过滤视野外（`canSeeWorld`）、隐身未探测（`isTokenConcealed`）与非 GM 手动迷雾（`isRevealed`）。按下到松手间若可见性变化，松手复核后不提交 |
| 目标状态同步范围 | 官方 V14 经 `targetToken` 钩子按用户记录目标，画布可展示各玩家目标标记 | 复用 CoGM 现有**本机目标状态**（`engine.getTargets()`，四角 `--color-map-target` 括号），不改动 WS 协议与数据库 |

---

## 五、目标与战斗、测量模板及规则结算的关系

- **官方资料**：[Combat Encounters](https://foundryvtt.com/article/combat/) 中，Combat Tracker 维护与场景棋子绑定的参战者列表与回合顺序，高亮当前行动者。核心平台提供通用的用户目标集合与 `targetToken` 钩子，具体的命中判定、豁免、抗性与伤害应用由各游戏系统（System）或自动化模块自行消费目标集合完成。
- **项目差异（CoGM 现有架构衔接）**：
  - CoGM 坚持**规则系统抽象**（`AGENTS.md` / `docs/architecture.md`）：通用地图引擎与 `TargetTool` 不感知任何具体规则，只维护统一的 `targetIds` 状态与 `targets` 事件。
  - **规则消费方无需改动即自动受益**：
    - `dnd5r` / `dnd5e` 活动面板（`DndActivityPanel`）通过 `useEngineTargets` 读取当前目标棋子并映射为待选目标角色。
    - `daggerheart` 攻击与活动面板（`useMapAttackTarget` / `AttackRangeHint` / `mapTargets`）读取 `engine.getTargets()` 预选攻击对象并计算距离档位。
    - 测量模板（`template-actions.ts`）放下后同样调用 `engine.setTargets(...)` 把覆盖到的棋子设为目标。
    - 最终命中、豁免、隐藏参战者可见性仍全部由服务端在提交 `rule:action` / `check:perform` 时权威复核。
  - **视觉区分**：回合追踪当前行动者使用 `--color-map-active-turn` 光环与头顶三角。移动选择使用 `--color-map-selection` 选框。目标使用 `--color-map-target` 四角向内括号，框选复用 `PixiBoxOverlay(engine, "target")` 传入目标语义色，三套视觉语义互不混淆。

---

## 六、CoGM 落地取舍总结

### 1. 借鉴并落地的部分

1. **独立 `target` 工具模式**：加入 `MAP_TOOL_MODES` 与 `TOOLBAR_MODE_ORDER`（紧邻 `select` 与 `ruler`），GM/PC 在团内主工具栏直接一键切换，不再藏于二级菜单。
2. **完整的桌面交互语义**：左键点击替换、再次点击唯一目标取消、`Shift+点击` 增减切换、点空白清空（`Shift+点空白` 保留）、拖动（含从棋子起拖）绘制目标框并支持 `Shift+拖框` 追加、按 `Esc` 优先取消进行中框选再清空目标。保留选择模式与目标模式下的 `T` / `Shift+T` 快捷切换。
3. **取消不提交 & 严格隔离**：按下时不提前改写目标集合，仅在有效松手后复核可见性并提交。取消、双指中断、`Esc`、失焦或切换工具均不提交。鼠标/触控笔静按超过长按阈值（450ms）后再慢拖框不会被 `onLongPress` 误中止。不改动 `selection`、`visionPerspective` 与任何文档。

### 2. 结合 CoGM 场景的主动改造

1. **触屏单指 / 双指与无键盘多目标**：FVTT 在 800 × 600 即提示最低 1366 × 768，偏重桌面鼠键。CoGM 需完整支撑手机竖屏与平板。目标模式在触屏默认状态下让单指拖动继续交给视口平移、单指轻点切换/清空目标、双指始终缩放平移。目标面板内提供紧凑有选中态的「多选追加」开关（复用 `SelectToolSettings` 的 `targetAdditive` 可订阅状态，无需键盘 Shift 即可逐枚增减不相邻目标或配合框选追加，退出目标模式自动重置为关闭）。原有工具栏「框选」开关继续保留，开启后停留在目标模式并转为单指拖框，双指落下立刻取消框选且不提交。
2. **窄屏与无障碍（旁白）体验**：主工具栏按钮采用短标题「目标」（满足 44px 触控区与窄抽屉排布不裁切）配完整 `aria-label="指定目标"`、`aria-pressed` 与随输入方式切换的 `aria-description`。激活目标模式时复用可折叠的 `PanelShell` 在标题行集成 `aria-live="polite"` 目标计数，并在窄屏/矮画布（`isCompactCanvas`）收束为两行紧凑条（省略长段说明文本，仅留计数、多选追加与清空目标），避免遮挡地图且仍可折叠为单行。
3. **宿主与权限边界收敛**：通过 `ToolbarEnvironment.supportsTargets`（`session.host.kind === "session"`）与 `canUseTargetTool` 权限门控，确保观战者（OB）、模组地图编辑器与向导预览均不展示目标模式，模组/预览画布亦不注册 `targetTool`。

### 3. 本期刻意不做的事项

- **不广播目标到其他客户端**：沿用现有本机 `engine.getTargets()`，避免改动 WS 协议、数据库或增加额外状态同步复杂度。如后续产品需要展示「队友当前瞄准了谁」，建议评估复用临时通道（`DirectControlMessage`）并按服务端可见性过滤。
- **不在目标模式内叠加编辑/开卡能力**：保持「选择管操控与检视、目标只管瞄准」的单职责边界，降低学习与误触成本。
- **不将模板并入区域模型**：尽管 FVTT 14 已在界面层将模板纳入区域工具组，CoGM 中玩家测量模板与 GM 区域在权限、历史回溯与规则结算上路径不同，继续保持各自数据模型与工具边界。
