# FVTT 14 输入模型、快捷键与编辑手势对照

本文保留首轮只读调研结果。更新见[第二轮接入与验收](integration.md)和[第三轮三端实战与复原](live-playtest.md)。

2026-12-17，参照 Foundry VTT 14 Build 371（CoC7 世界）只读核查结果与 Foundry 官网文档，深入对照 CoGM 战斗地图的鼠标键盘交互、焦点与冲突边界、工具提示、触屏可迁移性及 GM 编辑工具（墙体、光照、环境音、绘图）手势细节。

## 1. 证据口径与来源索引

本文严格区分五类信息，避免把未执行的点击或旧版文档误作 V14 实测：

- **实例实测**：在隔离 Chromium 会话（GM 1600×940、PL 1440×900）下对 FVTT 14 Build 371 的实际操作与界面状态核对，记录于 [实例实录](README.md) 及工具清单快照（GM/玩家各层工具名、标签、`pressed`、`toggle`）。未写入或改动远端世界，且三张场景均无棋子，因此未实测棋子拖动或战斗结算。
- **实例提示**：从上述 Build 371 实例读取的各工具悬停提示与键位说明（`{mod}` 在 Windows/Linux 为 Ctrl、macOS 为 Cmd）。提示能证明入口设计与作者意图，不能替代真实拖动验证。
- **官方资料**：Foundry VTT 官网文档，以下均经 2026-12-17 核实 HTTP 200 可达并记录页面标明版本。
- **推断**：基于浏览器规范、PixiJS/DOM 事件机制或两套工具对比得出的工程推论。
- **项目差异**：与 CoGM 当前代码（`apps/client/src/features/map/` 与 `apps/client/src/features/voice/`）及本次实现的逐项对照。

| 官网主题 | 可核实 URL | 页面标明版本 / 核实说明 | 与 Build 371 实例的已知版本差 |
| --- | --- | --- | --- |
| 游戏操控与默认键位 | https://foundryvtt.com/article/controls/ | Updated October 20, 2025（Version 13.350） | 仍把 `R` 兼列为“放置标尺路点”。Build 371 实例与 `measurement/` 均已改为 `F` 放路点 |
| 键位配置说明 | https://foundryvtt.com/article/keybinds/ | 页面未标注具体版本号 | 说明按 All / Core Keybindings / Core Mouse Controls 分类自定义。官网同时注明鼠标基础手势不可自定义 |
| 测量与模板 | https://foundryvtt.com/article/measurement/ | 正文含 V12→V13 迁移注记，未标 V14 修订号 | 标明 `R` 切标尺、`F` 加路点、`Alt+F` 撤点、右键撤点/取消。V14 已将模板并入区域层 |
| 墙体 | https://foundryvtt.com/article/walls/ | Updated October 24, 2026（Version 14.369） | 与 Build 371 墙体预设（实墙、地形墙、隐形墙、幽灵墙、门、密门、窗）一致 |
| 场景区域 | https://foundryvtt.com/article/scene-regions/ | Updated October 18, 2026（Version 14.369） | V14 模板模式并入区域。CoGM 刻意保持模板与区域分离（权限、历史与结算模型不同） |
| 光照 | https://foundryvtt.com/article/lighting/ | 正文提及 Version 9/V12/V13，未标 V14 修订号 | 实例新增与 `togglePalette` 并列的调色板开关，基础绘制/双击编辑手势一致 |
| 环境音 | https://foundryvtt.com/article/ambient-sound/ | 页面未标注具体版本号 | 与实例 `sounds` 工具组（选择、画声源、试听开关、清空）一致，实例另含调色板开关 |
| 绘图工具 | https://foundryvtt.com/article/drawings/ | 页面未标注具体版本号 | 实例含 `rect`/`ellipse`/`polygon`/`freehand`/`text`/`select`/`togglePalette`/`clear` |
| 最低配置要求 | https://foundryvtt.com/article/requirements/ | 正文提及 V12/V13/V14 | 明确要求桌面现代浏览器与不小于 1366×768 视口，不原生支持移动端触屏 |
| V14 周期概览 | https://foundryvtt.com/article/year-in-review-2026/ | 正文提及 Version 14.359 / 14.362 | 概述 V14 多楼层与区域融合方向 |

---

## 2. 鼠标、键盘与修饰键总表对照

| 交互意图 | FVTT 证据（区分来源） | CoGM 现状 / 本次落地 | 差异说明与取舍 |
| --- | --- | --- | --- |
| 选择与框选 | **实例提示**：左键点选/框选，`Shift+左键` 增减。**官方**（13.350）同 | 选择模式下左键点选、空地左拖框选，`Shift` 点选/框选追加 | 一致。CoGM 额外保留触屏“框选开关” |
| 画布平移 | **官方**（13.350）：右键拖动、`Ctrl+方向键`。**实例提示**无中键说明 | 右键拖动、中键拖动、`Space+左拖`（选择模式且语音未占用）、触屏单指拖空地 | CoGM 更贴合国内桌面与触控习惯，保留三种桌面平移入口 |
| 画布缩放 | **官方**（13.350）：滚轮、`PageUp`/`PageDown`、`Ctrl+小键盘 +/-` | 滚轮、触控板捏合、双指捏合。**本次新增**画布焦点下无修饰 `PageUp`/`PageDown` 按 1.25× 缩放并夹取到 `[zoomLimits.min, MAX_VIEW_SCALE]` | 不拦截 `Ctrl+PageUp/Down`（浏览器切标签页）与表单滚动 |
| 切换标尺 | **实例实测**：`R` 在棋子选择与标尺间往返切换。**官方**（`measurement/`）默认 `R` | **本次新增**：仅画布焦点、无修饰、非输入法、非长按重复、非拖动/临时工具期间，`R` 在 `select` 与 `ruler` 间切换 | 其他模式（绘图、墙体等）或未注册标尺时不误切。**保留**选择模式下 `Ctrl/Cmd+左拖` 临时标尺 |
| 标尺加路点 | **实例提示**：`{mod}+Click`。**官方**（`measurement/`）：拖动中 `F` 或 `Ctrl+Click`（旧 `controls/` 13.350 写 `R`） | 标尺放下后点按加点。**本次新增**活动测量中按 `F` 加路点（含 `Ctrl` 临时测距中按 `F`），并保留 `Enter` 与让位于语音的 `Space` | 同时支持点击、键盘 `F`、`Enter`、非语音态 `Space` 与触屏面板按钮 |
| 标尺逐点撤销 | **实例提示**：`Right-Click` 移除路点。**官方**（`measurement/`）：右键或 `Alt+F` 撤上一点 | **本次改动**：右键点按逐点撤销最后一个中途点，仅剩起点时清除整条标尺。`Backspace`/`Delete` 同语义。右键平移经 `drag-start` 取消 `press` 绝不误撤 | 修复旧实现“右键点按直接清空整条”以及“短距离右键平移（5–8px）在标尺模式误触 `onTap`”两处隐患 |
| 取消与退回选择 | **官方**（13.350）：`Esc` 取消当前操作/关闭窗口/开主菜单 | **本次完善**：活动标尺下第一次 `Esc` 仅清除测量并留在标尺模式（拒绝长按 `repeat` 穿透）。标尺空闲时再按 `Esc` 退回 `select` | 匹配“先清除草稿/测量，再退回选择”的两段式心智。工具栏浮层打开时仍先由面板捕获 `Esc` |
| 棋子移动与微调 | **官方**（13.350）：左拖移动、`Shift` 取消吸附、`WASD`/方向键移动 | 左拖移动（`Shift` 取消吸附）、方向键单格微移 | **项目差异**：CoGM 保留方向键微移，不引入 `WASD` 全局接管，避免与聊天输入或后续快捷操作冲突 |
| 目标与人物卡 | **实例提示**：`T` 目标、双击开人物卡、右键 HUD、双右键编辑 | `T` / `Shift+T` 切换目标、右键点棋子开属性面板、双击开有权查看的人物卡 | **项目差异**：不引入双右键（与浏览器手势/右键平移易混淆），属性与人物卡严格受服务端可见性约束 |
| 空格键 | **官方**（13.350）：全局暂停游戏。V12 标尺下曾用于沿路径移动棋子 | 语音按键说话（PTT）最高优先。未被语音消费时：活动标尺下加路点，选择模式下按住空格+左拖平移 | **项目差异**：CoGM 以语音/团阶段为核心，不复用空格作暂停或代步 |
| 棋子旋转 | **实例提示**：`Shift+滚轮` 或 `{mod}+滚轮` | HUD 快捷旋转按钮与角度输入（未绑定滚轮旋转） | **推断**：`Ctrl+滚轮` 在浏览器中默认触发页面缩放，未阻止前极易误缩放整页，若未来引入需严格限定画布焦点与选中态 |

---

## 3. 焦点边界、输入法与事件传播机制

### 3.1 焦点与表单隔离

- **官方与实例现象（推断 + 官方 `keybinds/`）**：FVTT 通过集中式 `KeyboardManager` 检查当前活动输入元素（`INPUT`/`TEXTAREA`/`SELECT`/可编辑区）与弹窗焦点栈，防止快捷键打断聊天或表单录入。
- **CoGM 架构选择（项目差异 + 本次实现）**：
  - 地图 `<canvas>` 设置 `tabIndex = 0`（`map-engine.ts`），指针按下画布时调用 `canvas.focus({ preventScroll: true })`（`map-engine.ts`）。
  - 所有画布工具键与引擎快捷键（`R`、`Esc`、`PageUp`/`PageDown`、`F`、`Backspace` 等）**只挂载在 `canvas` 自身的 `keydown` 上**，绝不挂到 `document`/`window` 抢键。同时在 `keyboard.ts` 校验 `event.target === canvas` 且 `document.activeElement` 不在 `input, textarea, select, [contenteditable], [role="textbox"], [role="combobox"]` 内。
  - **收益**：用户聚焦于聊天输入框、工具选项面板、人物卡弹窗、骰点栏或 `document.body` 时，按 `R`、`F`、`PageUp`、`PageDown`、`Esc` 均不会触发画布动作，也不破坏表单滚动与面板内 `Esc` 关闭（`map-toolbar.tsx`）。

### 3.2 输入法（IME）、长按重复与拖动期锁定

- **中文输入法防护（推断 + 本次实现）**：中文跑团中玩家频繁在中英文输入法间切换。浏览器在组合输入期间会触发 `event.isComposing === true`、`event.keyCode === 229` 或 `event.key === "Process"`。若只匹配 `event.code === "KeyR"` 而忽略 `Process`/组合态，敲拼音字母 `r`/`f` 会误切标尺或加路点。本次在 `keyboard.ts`（`isComposingKey`）、`map-engine.ts` 和 `ruler-tool.ts` 三处统一拦截组合态。
- **长按重复（`event.repeat`）**：
  - `R` 与 `Esc`（退出模式）以及 `F`/`Space`/`Enter`（加路点）均拒绝 `event.repeat`：按住 `R` 不会在选/尺间闪烁，按住 `Esc` 不会在清除测量后瞬间穿透退回选择，按住 `Space` 说话不会借 `repeat` 偷偷给标尺加路点。
  - `PageUp`/`PageDown` 允许 `event.repeat` 连续缩放，并由 `clampView` 在上限 `MAX_VIEW_SCALE`（4×）与下限 `fitScale` 处平稳止步。
- **拖动期与临时工具保护**：`map-engine.ts` 新增 `isPointerBusy()`，任一条件成立（工具已捕获指针 `capturedPointer !== null`、存在临时修饰键手势 `gestureTool !== null`、未结算按压 `press.pointerId !== null`、或 `viewport.input.count() > 0`）时，引擎拒绝 `R` 切换，杜绝拖棋子、框选、右键平移或 `Ctrl` 临时测距中途误切工具导致手势中断。

### 3.3 `Space` 语音优先的事件时序

- **冲突根因（代码实证）**：`VoiceController` 在 `window` 冒泡阶段监听 `keydown`（`voice-controller.ts`），且在 `event.defaultPrevented` 为真时直接放弃（`voice-controller.ts`），对 `event.repeat` 也不调用 `preventDefault`（`voice-controller.ts`）。旧版 `map-engine.ts` 仅对选择模式的空格平移做了 `document`→`window { once: true }` 延迟队列，但 `canvas` 目标阶段的 `onKeyDown` 会直接把 `Space` 交给 `RulerTool` 并调用 `event.preventDefault()`，导致**测量中按空格说话会被标尺截胡**。
- **本次修复**：`canvas` 的 `onKeyDown` 遇到冒泡且在文档树内的 `Space` 时直接放行，交由 `document` 登记的 `window` 一次性监听器 `onSpaceDown` 在 `VoiceController` 之后执行。若语音已消费（`defaultPrevented === true`）或为长按 `repeat`，标尺与平移均不触发。仅当语音未消费且 `!event.repeat` 时，再按“当前活动工具（含 `Ctrl` 临时标尺）→ 选择模式空格平移”的顺序处理。无论地图与语音模块谁先初始化，语音始终优先。

### 3.4 `Esc` 分层消费链

1. 最上层浮层/菜单（如 `TokenHud`、`TokenRingMenu`、工具栏 `openPanel` 的 `fieldset`）先捕获 `Esc` 并关闭自身。
2. 画布有焦点时，`activeTool()?.onKeyDown(Esc)` 先处理：
   - 标尺活动中（`dragging` 或 `placed`）：清除当前测量并停留在标尺模式，返回 `true`。
   - 选择工具：先中止拖动/框选，否则清空棋子选择，返回 `true`。
   - 模板工具：依次取消拖动 → 取消待放预览 → 取消选中模板，全部为空后返回 `false`。
3. 仅当活动工具返回 `false`（无可清除内容）、非 `repeat`、无修饰、无临时手势且当前不是 `select`/额外模式（如 `align`）时，`MapEngine` 执行 `setToolMode("select")` 退回选择模式。

---

## 4. 工具提示（Tooltip）与状态反馈对照

- **FVTT 实例实测 + 实例提示**：
  - 左侧工具栏分为两列（对象类型列 + 当前类型操作列），按钮 32×32、间距 8px，通过 `aria-pressed` 明确暴露按下状态，并把操作分为三类：**互斥手势**（如选择/标尺/画墙）、**可叠加开关**（如无约束移动、显示笔记、试听声源、模板模式、调色板）和**一次性动作**（清空、关闭全部门、重置探索）。
  - 悬停提示结构化列出动作、鼠标手势与修饰键（如标尺提示写出 `{mod}+Click` 加路点与 `Right-Click` 移路点。墙体提示区分各类墙体的阻挡维度）。
- **CoGM 现状与本次同步（项目差异）**：
  - CoGM 桌面竖栏与窄屏抽屉共享同一套权限裁剪后的工具栏，按钮保持至少 44×44 触控区（遵循 `docs/DESIGN.md`）。
  - 工具提示集中在 `apps/client/src/i18n/messages/zh-CN.ts`（支持主题覆盖）：选择按钮的 `title` 与“更多”面板底部提示读取 `map.controls.desktopHint`（桌面）或 `map.controls.touchHint` / `map.controls.boxSelectHint`（触屏）。标尺按钮读取 `map.measure.rulerHint`。标尺面板在非紧凑画布下展示 `map.ruler.hintIdle` / `map.ruler.hintPlaced` 与 `map.ruler.shortcuts`。
  - **本次同步**：更新 `map.controls.desktopHint`、`map.measure.rulerHint`、`map.ruler.hintPlaced`、`map.ruler.shortcuts`，将 `R` 切换、`F` 加路点、右键逐点撤销、`Esc` 两段退出与 `PageUp`/`PageDown` 缩放如实反映给用户，避免“界面提示写右键清除、实际逐点撤销”的文档漂移。

---

## 5. 快捷键冲突矩阵与处置策略

| 按键 / 组合 | 潜在冲突方 | 冲突风险 | CoGM 当前 / 推荐处置 |
| --- | --- | --- | --- |
| `Space` | 语音按键说话 vs 标尺加路点 vs 选择模式左拖平移 vs 页面滚动 | 高：截胡语音或触发页面滚屏 | **已解决**：语音 `window` 监听最先运行。标尺与平移均延后至 `window` 且拒绝 `repeat`。非画布焦点一律放行 |
| `R` | 浏览器刷新（`Ctrl+R`/`Cmd+R`）、聊天输入、长按重复、拖动中误触 | 高：带修饰会撞刷新，拖动中会中断移动 | **已解决**：严格要求画布焦点 + 无修饰 + 非 IME + `!repeat` + `!isPointerBusy()`，仅在 `select`↔`ruler` 间切换 |
| `F` | 浏览器查找（`Ctrl+F`/`Cmd+F`）、FVTT `Alt+F` 撤点、聊天输入 | 中：带 `Ctrl/Cmd` 会抢浏览器查找 | **已解决**：非临时模式下拒绝 `Ctrl`/`Meta`/`Alt` 与 `repeat`。仅在 `Ctrl+拖动` 临时标尺按住期间允许 `Ctrl+F` 加点。保留 `Shift` 以便无吸附加点 |
| `Right-Click` | 右键平移视口 vs 标尺逐点撤销 vs 棋子属性面板 vs 浏览器菜单 | 高：短距离平移（5–8px）易被 `PressGesture` 误判为点按 | **已解决**：`pixi-viewport` 已禁用画布右键菜单。本次将 `viewport.on("drag-start")` 的 `press.cancel()` 从仅 `select` 扩展到全部模式，5px 以上平移绝不触发 `onTap`。右键/中键拖动时标尺端点不抖动 |
| `Esc` | 浮层/弹窗关闭 vs 标尺清除 vs 退回选择 vs 历史覆盖层 | 中：一次按压可能穿透多层 | **已解决**：浮层先行消费。画布上标尺先清测量返回 `true`，空闲后再按（拒绝 `repeat`）退回 `select` |
| `PageUp`/`PageDown` | 浏览器切标签（`Ctrl+PageUp/Down`）、聊天/侧栏滚动 | 中：抢占外层表单或聊天滚屏 | **已解决**：仅画布焦点 + 无修饰 + 非 IME 触发缩放并 `preventDefault`，聚焦表单/聊天/body 时完全放行 |
| `Alt+左键` | CoGM 地图 Ping（`Shift` 强调/拉视角）vs FVTT `Alt` 高亮/等比绘制 | 中：与 FVTT 选链墙/等比画图修饰键重叠 | CoGM 仅在 `select` 等常规画布点击时把 `Alt+左键` 交给 Ping。绘图工具在拖动中 `Alt` 表示以中心绘制（与 `onDown` 顺序需注意，见第 7 节） |
| `Delete`/`Backspace` | 删除选中棋子/对象 vs 标尺撤点 vs 输入框删字 | 中：误删棋子或打断表单 | 限定画布焦点。标尺活动中由 `RulerTool` 消费作撤点。选择模式下发射 `delete-request` 交 React 二次确认 |
| `WASD` / 方向键 | FVTT `WASD` 移棋子 vs CoGM 方向键微移 vs 未来单键工具 | 低–中 | 保留方向键微移，不强行占用 `WASD`，避免与中文桌面用户习惯或单键快捷键体系叠加复杂性 |

---

## 6. 触屏与窄屏可迁移性分析

**官方基线**：FVTT [Minimum Requirements](https://foundryvtt.com/article/requirements/) 与 Build 371 入团实测（800×600 即提示建议至少 1366×768）表明其核心面向桌面键鼠，移动端/触屏依赖社区模组。CoGM 在产品定义阶段即把手机竖屏/横屏与平板作为一等交互面（`docs/product.md`、`docs/DESIGN.md`），因此不能照搬依赖悬停、右键或修饰键的桌面手势。

| FVTT 桌面手势 | 触屏不可直接照搬的原因 | CoGM 现有触屏路径与迁移结论 |
| --- | --- | --- |
| 左拖框选 vs 右拖平移 | 触屏无左右键区分，单指拖动只有一个主通道 | **已适配**：默认单指拖空地平移、双指捏合缩放。工具栏提供「框选」开关（`SelectToolSettings.boxMode`）切换单指框选 |
| `Shift+左键` 多选 / 取消吸附 | 触屏无常驻修饰键 | **已适配**：多选用框选开关。标尺吸附用面板内的「吸附网格」开关按钮（`RulerPanel`） |
| 右键点棋子开 HUD / 双击开卡 | 触屏无右键，且单指双击易与缩放误触 | **已适配**：长按棋子（450ms）弹出环形菜单（`token-menu`），集中提供目标、状态、血量、旋转、删除与人物卡入口。长按空地触发 `long-press`（ping） |
| `R` 切标尺、`F` 加路点、右键撤点、`Esc` 退出 | 触屏无物理键盘与悬停预览 | **已适配且保持兼容**：标尺工具栏按钮一键进出。无悬停时支持单指点按逐点加路点、单指拖动拉终点。`RulerPanel` 提供「加路点 / 撤销 / 清除 / 吸附 / 仅 GM / 退出」实体按钮（窄屏自动折叠为紧凑两行） |
| `Ctrl+滚轮` / `Shift+滚轮` 旋转 | 无滚轮与修饰键 | **保持项目方案**：环形菜单 45° 旋转与属性面板角度输入，不强依赖滚轮 |
| 双指打断单指拖动 | 触屏拖动棋子/标尺中途放下第二指需自然过渡到缩放 | **已验证保留**：`map-engine.ts` 的 `otherPointer` 分支取消当前捕获并交回 `pixi-viewport` 的 `pinch`，且 `RulerTool.onPointerCancel` 对已拖出的标尺保留 `placed` 状态 |

**可迁移结论**：键盘快捷键（`R`/`F`/`Esc`/`PageUp`/`PageDown`）属于**桌面渐进增强**，不取代任何触屏按钮与手势。外接蓝牙键盘的平板用户在画布聚焦时可自然获益，纯触屏用户路径零回归。

---

## 7. GM 编辑工具手势深挖对照（墙体、光照、环境音、绘图）

结合 Build 371 工具清单（GM 专属层）、实例提示、Foundry 官方文档以及 CoGM 源码（`apps/client/src/features/map/edit/edit-tool.ts`、`apps/client/src/features/map/drawings/drawing-tool.ts`、`apps/client/src/features/map/regions/region-tool.ts`），逐层对照如下：

### 7.1 墙体（Walls）

- **FVTT（官方 14.369 + 实例工具/提示）**：
  - 工具栏将「选择墙」与「画墙」及 7 种墙体预设（实墙、地形墙、隐形墙、幽灵墙、门、密门、窗）并列，另配调色板、一键关全部门、清空全部墙。
  - **绘制与链式**：左键拖动创建单段墙。**按住 `{mod}`（Ctrl/Cmd）连续点击可链式画墙**（自动复用上一段终点）。
  - **选择与编辑**：左键点击/框选，**`Shift+左键` 多选**，**`Alt+左键` 选中整条相连墙链**。拖动墙体端点移动节点（**`Shift+拖动` 临时关闭网格/顶点吸附**）。双击打开墙体配置。`Delete` 删除。
- **CoGM 现状（`edit-tool.ts`，含本次右键手势统一）**：
  - GM 专属。数字键 `1`–`N` 切换墙体预设（`wallPresetKeys`），在面板切换 `draw` / `select` / `split`（拆分墙体，CoGM 独有便捷功能）。
  - 绘制采用**逐次左键点按连续成链**（首次定起点，后续每次左键点按创建一段并续接起点），无需按住 Ctrl。`Ctrl/Cmd` 按住时用于**临时关闭端点/网格吸附**（`snapWallPoint`，与 FVTT 用 `Shift` 取消吸附相反）。
  - 选中模式下：支持点击选中（`Shift` 或触屏追加多选）、拖动已选墙端点、`Delete`/`Backspace` 删选中墙。尚无框选多墙、无 `Alt+点选` 整链选择、无双击弹窗编辑。
  - **已统一右键手势**：原 `edit-tool.ts` 在 `onPointerDown(button === 2)` 吞掉右键并绑定 `contextmenu` 触发 `end()`，导致无法右键平移且在 Linux/macOS（`contextmenu` 于 `mousedown` 触发）与 Windows（`contextmenu` 于 `mouseup` 触发，即使刚做完右键平移）都会破坏草稿。现已改为放行 `button === 2` 交由视口平移、移除工具级 `contextmenu` 副作用（由 `MapEngine` 的 `pixi-viewport` `disableOnContextMenu: true` 统一抑制浏览器菜单），仅在无平移的右键点按 `onTap(button === 2)` 时结束墙链。同时鼠标长按不触发 `onLongPress`，触屏长按结束墙链与 `Esc`/数字键/`Delete` 保持不变。
- **后续评估建议**：
  1. 评估统一“取消吸附”修饰键（棋子/标尺/放置均用 `Shift`，墙体/区域目前用 `Ctrl/Cmd`）。
  2. 评估为墙体选择补齐框选与连段选择（`Alt+点选` 需避开引擎级 `Alt+左键` Ping，或由工具优先消费）。

### 7.2 光照（Lighting）

- **FVTT（官方 `lighting/` + 实例工具/提示）**：
  - 工具组含选择光源、画光源、平滑转白天、平滑转黑夜、重置探索迷雾、调色板、清空光源。
  - **绘制**：画光源模式下**左键按住并拖出半径**一次创建光源。
  - **选择与操控**：点击/框选、`Shift+点` 多选、拖动移动中心、双击图标打开配置、**`Shift`/`{mod}` + 滚轮旋转定向光**、`Delete` 删除。在画光源工具下**右键点光源可直接切换开关（Toggle On/Off）**。
- **CoGM 现状（`edit-tool.ts`）**：
  - 单一 `light` 模式兼顾点选与创建：点中已有光源图标即选中并显示控制柄（`center` 中心、`bright` 亮光半径、`dim` 昏暗半径、`rotation` 方向柄），拖动柄松手提交更新。点空白处直接以默认 1 格亮光 / 2 格昏暗光创建光源。
  - **显著差异**：
    - 优点：四个可视控制柄（含独立亮/暗半径与朝向柄）对触屏和单手鼠标非常直观，且不需要记忆滚轮修饰键。
    - 本次已统一：放行 `button === 2`，光源模式下右键拖动可平滑平移且不新建、不取消选中。右键点按不影响已有光源或选中态，浏览器菜单仍由画布抑制。
    - 残余差异：点空白即创建光源在误触时容易多放灯。无多选光源、无键盘 `Delete` 删除（`edit-tool.ts` 仅 `wall` 处理 `Delete`）、无右键快速开关灯。
- **后续评估建议**：为选中光源补充 `Delete`/`Backspace` 删除快捷键（交确认或直接删除，与面板一致）。评估区分“选择/移动”与“放置光源”避免误点空白新建。

### 7.3 环境音（Ambient Sounds）

- **FVTT（官方 `ambient-sound/` + 实例工具/提示）**：
  - 工具组含选择声源、画声源、**试听开关（Preview Ambient Sounds，独立 `toggle: true`，用光标模拟听者位置实时试听混音）**、调色板、清空声源。
  - 手势与光照高度对称：左拖画半径创建、左键选/多选、拖动移位、双击编辑、右键快速静音/开关、`Delete` 删除。
- **CoGM 现状（`edit-tool.ts`）**：
  - 与光照共用 `EditTool`：需先在面板选定音频素材 `soundAssetId`，点空白处创建固定半径（`grid.distance * 2`）声源，选中后拖动 `center` 或 `radius` 控制柄调整位置与半径。
  - **显著差异**：本次已放行右键拖动平移（不新建声源、不清除选中态）。暂未支持 `Delete` 删选中声源。CoGM 听者在 GM 侧默认随视口计算（`docs/architecture.md`），尚未提供 FVTT 式独立“光标试听开关”。
- **后续评估建议**：补齐 `Delete` 删除。若未来增强音频布置体验，可评估独立的“光标试听”开关态（与手势互斥模式解耦）。

### 7.4 绘图（Drawings）

- **FVTT（官方 `drawings/` + 实例工具/提示）**：
  - 工具组含选择、矩形、椭圆、多边形、自由线、文字、调色板、清空。
  - **矩形 / 椭圆 / 文字**：`Click + Drag` 绘制，**`Alt + Click + Drag` 等比绘制**（正方形/正圆）。
  - **自由线**：`Click + Drag` 连续采样。
  - **多边形**：`Click + Drag` 起笔后每次 `Click` 加点，**`Right-Click` 撤销上一点**，`Double Click` 闭合完成。
  - **选择**：点击/框选、`Shift+Click` 多选、拖动移动、右键 HUD、双击编辑、`Shift`/`{mod}` + 滚轮旋转、`Delete` 删除。
- **CoGM 现状（`drawing-tool.ts`）**：
  - 支持自由线、矩形、椭圆、多边形、文字与选取。权限遵循 `allowPlayerDrawings`（玩家仅能删自己的绘图，GM 全部）。
  - **矩形 / 椭圆**：左拖绘制，`Shift` 约束为正方形/正圆（通用设计软件习惯），`Alt` 以起点为中心绘制。**注意引擎交互冲突**：`map-engine.ts` 在调用工具前把鼠标 `Alt+左键` 截获为 `alt-click`（Ping），因此在绘图模式下**起笔时先按住 `Alt` 会触发 Ping 而无法开始以中心绘制**，必须在按下左键开始拖动后再按住 `Alt` 才能生效！
  - **多边形（含本次右键统一）**：点按加顶点（拖动空地仍可平移，触屏友好），点回首点 / 双击 / `Enter` / 面板「完成」闭合。**右键点按与 `Backspace`/`Delete` 均逐点撤销上一个顶点**（右键拖动平滑平移不撤点、不提交，且右键/中键移动不抖动橡皮筋预览）。`Esc` 取消草稿。同时补齐 `onTap` 按键判定，右键与中键点按不再在文字/选取模式下误放文字或误选。
  - **文字**：先在面板填好文字再点按地图放置（避免点击画布后弹大表单，兼顾手机输入）。
  - **选取**：仅支持单选删除，不支持移动、缩放或旋转已绘图形。
- **后续评估建议**：
  1. 若需支持“按下即 `Alt` 中心绘制”，可评估在 `drawing` 模式下仅由 `select` 或非绘制态消费 `Alt+左键` Ping（需谨慎评估产品文档“Alt+点击空地 ping”的全局预期）。

### 7.5 区域（Regions）与 `contextmenu` 跨平台时序

- **原问题**：`region-tool.ts` 原先在 `onPointerDown(button === 2)` 吞掉右键并绑定 `contextmenu` 立即调用 `finish()`，导致右键拖动不仅无法平移，还会在 Linux/macOS（`contextmenu` 在 `mousedown` 触发）或 Windows（`contextmenu` 在 `mouseup` 触发，即使刚做完右键平移）意外**提交未完成的多边形区域**。同时未限制 `onLongPress` 的指针类型，鼠标长按右键超过 450ms 也会误提交。
- **本次统一**：移除 `region-tool.ts` 的 `contextmenu` 副作用与 `button === 2` 捕获。右键拖动平移视口且不清除草稿、不提交。仅在无平移的右键点按 `onTap(button === 2)` 且处于 `draw` + `polygon` 模式时撤销上一个顶点。`rect`/`ellipse`/`select` 模式右键点按无副作用。触屏长按闭合、`Enter` 闭合、`Esc` 清空草稿保持不变。浏览器右键菜单仍由 `MapEngine` 的 `pixi-viewport`（`disableOnContextMenu: true`）在 `canvas` 上统一抑制。

### 7.6 跨工具一致性小结

| 维度 | 棋子选择 | 标尺 | 绘图 | 墙体 / 光照 / 声源 | 区域 |
| --- | --- | --- | --- | --- | --- |
| 右键拖动平移 | 可用 | 可用（短拖不撤点） | 可用（不撤点/不提交） | **可用**（不结束墙链/不新建） | **可用**（不撤点/不提交） |
| 右键点按 | 棋子开属性 | 逐点撤路点 / 清空 | 多边形撤上一顶点（其余无副作用） | 墙体结束墙链（其余无副作用） | 多边形撤上一顶点（其余无副作用） |
| 取消吸附修饰键 | `Shift` | `Shift` | `Shift` 等比、`Alt` 中心 | `Ctrl`/`Cmd` | `Ctrl`/`Cmd` |
| `Esc` 消费 | 中止拖动 / 清选择 | 先清测量，再退 `select` | 清草稿 / 清选择 | 清当前绘制态 | 清多边形点 |
| `Delete`/`Backspace` | 请求删选中棋子 | 逐点撤路点 / 清空 | 多边形撤点 / 删选中图 | 仅墙体支持删除 | 未绑定 |

---

## 8. 本次实现对照与未覆盖风险

### 已落地项
- `apps/client/src/features/map/engine/keyboard.ts`：独立的画布快捷键与输入法/焦点/修饰键纯逻辑模块。
- `apps/client/src/features/map/engine/map-engine.ts`：
  - 画布焦点、无修饰、非输入法、非重复、非拖动/临时工具时 `R` 切换 `select` ↔ `ruler`。
  - `Esc` 在当前工具无内容可清（返回 `false`）后退回 `select`（拒绝 `repeat` 穿透）。
  - 画布焦点无修饰 `PageUp`/`PageDown` 缩放并经 `setView`→`clampView` 夹取，不抢表单键盘。
  - `viewport.on("drag-start")` 统一取消 `press`，防止标尺模式短距离右键平移误触撤点。
  - 冒泡 `Space` 统一延迟至 `window` 阶段，确保 `VoiceController` 按键说话在标尺活动期同样优先于标尺加路点。
- `apps/client/src/features/map/measure/ruler-tool.ts`：
  - 活动测量支持 `F` 加路点（非临时模式拒绝 `Ctrl/Meta/Alt/repeat/IME`，临时 `Ctrl+拖动` 中允许带 `Ctrl` 按 `F`，保留 `Shift` 取消吸附同时加点）。
  - 右键点按改为逐点撤销（与 `Backspace`/`Delete` 共享 `undoOrClear`），仅剩起点时清除并广播空路径。右键/中键按住移动时不抖动已放置标尺的终点。
- `apps/client/src/features/map/edit/edit-tool.ts`、`apps/client/src/features/map/regions/region-tool.ts`、`apps/client/src/features/map/drawings/drawing-tool.ts`：
  - 统一右键拖动平移（含 5px 短距平移与跨 OS `contextmenu` 在 `pointerdown` 或 `pointerup` 触发场景）不清除草稿、不提交，浏览器菜单由 `MapEngine` 视口 `disableOnContextMenu: true` 持续抑制。
  - 统一右键点按语义：墙体绘制结束墙链，区域/绘图多边形撤销上一个顶点。非多边形操作、光源/声源、触屏长按/点按、`Esc`/`Enter`/`Backspace`/`Delete` 与数字预设键保持不变。
- `apps/client/src/i18n/messages/zh-CN.ts`：更新 `map.controls.desktopHint`、`map.measure.rulerHint`、`map.ruler.hintPlaced`、`map.ruler.shortcuts`、`map.drawing.hint.polygon`。

### 未覆盖风险与边界说明
1. **浏览器覆盖范围**　Chromium WebGL 中已复测标尺、墙链和缩放。单测使用真实 `MapEngine` 输入绑定、`pixi-viewport` 与 `VoiceController`，但绕过 WebGL 初始化（Happy DOM 环境），未覆盖真实浏览器中文 IME 候选窗在不同操作系统（macOS Safari / Linux fcitx5 / Windows 微软拼音）下的 `compositionend` 边界时序，以及实机触控板双指右键触发的 `contextmenu` 细节。
2. **自定义键位与系统级快捷键**：目前未提供 FVTT 式键位重映射界面。`Alt+F` 未做撤点（避免与浏览器/桌面菜单冲突，撤点统一走右键点按与 `Backspace`/`Delete`）。
3. **非本项范围的编辑差异**：墙体/区域取消吸附用 `Ctrl`/`Cmd` 而棋子/标尺用 `Shift`、光源/声源无 `Delete` 快捷键、绘图矩形/椭圆起笔前按住 `Alt` 与引擎 Ping 冲突，均记录于第 7 节供后续统一排期。
4. **模式切换**　目标模式下 R 不抢占当前工具。Esc 先取消拖框，再清空已有目标，最后回到选择。
