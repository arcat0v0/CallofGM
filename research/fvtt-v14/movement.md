# FVTT V14 拖动测距、区域、模板与墙体关系调研

本文保留首轮只读调研结果。更新见[第二轮接入与验收](integration.md)和[第三轮三端实战与复原](live-playtest.md)。

2026-12-17。对照对象：自建服务器上的 FVTT 14 Build 371、CoC7 世界，以及 Foundry 官网当前可访问页面。CoGM 侧对应当前工作区代码。

## 证据范围与标记

- **实例实测**　沿用 [实例实录](README.md) 已完成的 GM / 玩家隔离会话实测，不重新登录、不写远端世界。该世界三张场景都没有棋子，**没有在实例里实走棋子拖动、区域触发、门或墙碰撞**。
- **界面提示**　隔离实例采集的 GM 与玩家工具清单（各工具组的工具名、标签、`aria-pressed` 与独立 toggle）和工具提示文本。只证明入口和文案，不证明一次完整移动结算。
- **官方资料**　2026-12-17 访问的 Foundry 官网页面与发布说明。版本以页面自身标注为准。页面没有版本标注或早于 V14 时单独注明。
- **项目代码**　当前仓库文件与行号。拖动测距实现与测试为当前代码中的新增部分。
- **推断**　标为“推断”的内容没有在实例或端到端链路中直接观察。

## 1. FVTT 14 的三种测量方式

官方 [Measurement and Templates](https://foundryvtt.com/article/measurement/) 把测量分为三类：Distance Measurement Ruler、Token Drag Measurement、Measured Templates。该页没有“Updated … (Version …)”页眉。正文明确写到 V13 引入拖动自动测量、V12 旧版用 CTRL 测距且空格让棋子沿路线移动，因此按 V13 之后的说明理解。

| 方式 | 官方描述的输入与结果 | 说明 |
| --- | --- | --- |
| Distance Measurement Ruler | 在地图任意点点按起测，拖动或加中途点。结果按网格配置与距离规则折算 | [V13 Prototype 1 说明](https://foundryvtt.com/releases/13.332) 明确说它**不关心困难地形等移动消耗修正**，并支持更细的网格吸附 |
| Token Drag Measurement | 拖动棋子时自动沿路线计算。也可加中途点、调高度 | 官方 [测量页](https://foundryvtt.com/article/measurement/) 说普通尺给距离、拖动尺给**移动消耗**。穿过困难地形区域时两者可不同 |
| Measured Templates | 形状覆盖范围，用于区域效果 | V14 已把 Measured Templates 并入 Scene Regions |

V13 [Prototype 1](https://foundryvtt.com/releases/13.332) 还说明 Token Ruler 会遍历经过的格、标出会打断移动的已知墙体，并提供寻路 API。[Prototype 2](https://foundryvtt.com/releases/13.333) 增加墙体阻挡时的虚线表示、逐段速度与区域交互。[V13 Stable](https://foundryvtt.com/releases/13.341) 加入 **Modify Movement Cost** 区域行为，可按移动类型乘算移动成本。该页也列出拖动中可按 TAB 切换移动类型、GM 按住 ALT 隐藏移动尺。

### 键位与提示的版本差异

- 实例的工具提示显示，棋子选择提示包含 `Move=Drag`、`Select Multiple=SHIFT + Click`、`Place Ruler Waypoint={mod} + Click`、`Remove Ruler Waypoint=Right-Click`。标尺工具的提示只有这两条路径操作。GM 侧 `tokens` 组还有无提示的 `unconstrainedMovement` toggle，玩家侧没有。
- `README.md` 记录的实例实测是：选择状态按 R 切到标尺，再按 R 回选择。路点提示绑定 F。
- 官方 [Measurement](https://foundryvtt.com/article/measurement/) 写默认 R 切换标尺、F 放路点、ALT+F 删路点，并支持 SHIFT 禁吸附、CTRL+滚轮改高度、右键撤路点。[Controls](https://foundryvtt.com/article/controls/) 页眉标 **Updated October 20, 2025 (Version 13.350)**，比实例旧，且把 R 同时列入拖动路点说明，不能当作 V14.371 的完整键位表。
- 官方 [Tokens](https://foundryvtt.com/article/tokens/) 没有版本页眉，正文仍写“control + click 连续测量、空格让选中棋子走到尺端”，与 V13 后的测量页和 V14 实例冲突，按过期说明处理。
- 实例的区域工具清单显示：GM 有 rectangle/circle/ellipse/cone/ring/line/emanation/polygon/hole/palette/clear，`templateMode` 为 `pressed=false`。玩家保留 rectangle/circle/cone/ring/line/emanation/clear，`templateMode` 为 `pressed=true`，双方都是独立 toggle。V14 开启模板模式时才隐藏部分绘制按钮：实例玩家开启后缺少椭圆、多边形、挖洞和调色板，GM 未开启所以保留全部。双方都有清空入口，但未验证玩家清空的删除范围。拖动/测量未在实例实操。

## 2. V14 的区域与模板关系

- [Year in Review 2026](https://foundryvtt.com/article/year-in-review-2026/) 与 [14.359 发布说明](https://foundryvtt.com/releases/14.359) 都说明 V14 取消了 Measured Templates 文档类型，把模板能力并入 Scene Regions。
- [Scene Regions](https://foundryvtt.com/article/scene-regions/) 页眉为 **Updated October 18, 2026 (Version 14.369)**：一个 Region 由若干 Shape 组成，可挖 Hole。自身只定义范围，由 Behaviors 生效。模板模式默认把新 Region 设为按移动阻挡墙贴合形状、显示覆盖、显示测量、玩家默认开启等。模板模式开启时会隐藏 ellipse / hole / polygon 与 Palette 绘制入口，正好对应实例玩家开启后的工具集。
- 区域行为中 **Modify Movement Cost** 通过倍率调整某类移动的格成本，可按移动模式区分。其他行为包括进出触发、传送、切换楼层、暂停、天气抑制和显示/隐藏等。区域有楼层与高度范围，形状侧壁严格竖直（圆是圆柱不是球），可绑定棋子随其移动。Token Enters / Exits 等事件在有触发条件时执行。
- 对 CoGM 的结论：FVTT 把“模板”和“区域”合成一套 Region 是 V14 的 UI/数据模型选择。CoGM 的玩家模板与 GM 区域在权限、文档集合、历史回滚（模板随溯洄恢复，区域配置不回滚）和触发路径上都不同。界面可以相邻，但不应为了照搬 FVTT 合并数据模型。

## 3. CoGM 拖动测距实现与本次修改

### 3.1 拖动流程与误拖修复

现有拖动几何在 `apps/client/src/features/map/tokens/token-drag.ts`：

- `computeDragPositions` 先把整组位移夹到所有棋子都留在画布内的范围，再按主棋子左上角吸附。吸附造成的位移施加给所有棋子，最后逐个夹取（`token-drag.ts`）。
- `snapTokenTopLeft` 负责方格奇数格对格心/偶数格对格线、六角格心或顶点、无网格不吸附。Shift 临时关闭吸附（`select-tool.ts`）。
- 松手后只把与文档不同的 `x/y` 打成补丁经 `store.update` 提交，服务端仍按权限、边界和玩家中心路径墙体碰撞裁决（`apps/server/src/modules/maps/application/scene-doc-service.ts`）。

排查结论：**原有实现确实存在误拖，且有客户端错误**。

- 原始依据：`SelectTool.onPointerDown` 在命中棋子 `hitId` 后，从当前选择收集 `movableOrigins(outcome.selection)`（修复前 `select-tool.ts`），并没有保证命中的棋子本身可移。`moveToken` 原来只检查 `gesture.origins.length === 0` 就进入拖动（修复前 `select-tool.ts`）。`computeDragPositions` 在主棋子不在 origins 中时退回 `origins[0]`（`token-drag.ts`）。
- 复现步骤：玩家控制棋子 A（比如自己的角色），地图上还有不属于其控制的棋子 B。同时选中 A 和 B，按住 B 拖动超过 4px。代码里 `origins=[A]`、`hitId=B`，`origins` 非空所以进入拖动，`computeDragPositions` 按 A 计算位置，交互层和随后 `store.update` 提交的都是 A 的新位置——从不可移棋子起拖会移动自己的棋子，且被命中的主棋子缺位。锁定棋子与 GM 组成混合选择时同理。
- 修复：进入拖动前要求 `gesture.origins` 含 `gesture.hitId`（`select-tool.ts`）。修复后从不可移棋子起拖不进入拖动、不更新任何位置、不发拖动通知、不显示移动尺并保留原选择。从可移棋子起拖仍只移动选择中的可移棋子。对应回归测试在 `apps/client/tests/map-select-tool.test.ts` 的 drag measurement 与 permission gating 两组。

### 3.2 本机移动尺状态、渲染与生命周期

- 新增 `apps/client/src/features/map/measure/drag-ruler.ts`：按 engine 实例用 `WeakMap` 保存本机拖动路径（`[原始中心, 最终中心]`）和主棋子的场景像素尺寸。路径或尺寸不变不通知，起止点重合归一为 `null`。它不经过 `SceneTempChannel`、不写 `temp.rulers`、不调用 `sendRuler`。只服务本机渲染，因而不产生新的广播路径。
- `SelectTool` 在拖动时用命中的主棋子的原始左上角加半宽高得到原始中心，用 `positions.get(hitId)` 加半宽高得到吸附/夹取后的中心，发布两点的本地尺与 `origin.size`（`select-tool.ts`）。群拖只有主棋子一条。零距离由 helper 归一为 `null`。松手、取消、Escape、切工具（`deactivate`）与销毁（`destroy`）都清空（`select-tool.ts`），窗口失焦沿用引擎 `resetInput → cancelCapture → tool.onPointerCancel → abort` 路径清空。
- `RulerRenderer` 仍在现有 `controls` 图层绘制：`mount` 订阅本地拖动尺状态，`collectDrawRulers` 把本机拖动尺作为 `key="token-drag"`、`kind="drag"`、`owner=null` 的项加入绘制列表（`ruler-renderer.ts`），复用原有线条、圆点、路径经过格高亮和 `LabelPool` 标签。拖动尺不来自远程临时状态，也不把隐藏棋子对象写入网络数据。玩家侧隐藏棋子在 `SelectTool.tokens()` 已不可见、不可拖，GM 本地拖隐藏棋子在当前客户端显示且不广播。
- 总距离标签优先放在被拖棋子正上方：先按 `LabelPool` 实测标签宽高，再由纯函数 `placeTokenLabel` 计算标签中心，使标签底边距棋子上沿留出屏幕 8px 间隙，棋子占用高度用实际 `tokenSize.height / 2 * viewScale`，缩放时保持同一视觉间隙。若上方放不下则改到下方。若靠近可见区域左/右/上/下边缘或棋子巨大，则把标签中心夹在可见区域 8px 边距以内，避免顶部裁切和被巨大棋子推到屏幕外。`onViewChanged` 保存可见场景矩形，拖尺存在时平移也会重算位置。布局不依赖额外绘图对象。
- 拖动画出来的只是直线两点，未启用多路点、折线寻路、高度或墙阻挡预览。提交路径与服务器判定没有改动。可移性守卫只是避免错误地拿另一枚棋子去提交。

### 3.3 几何距离、移动消耗、档位与地形

官方测量页和 V13 说明把普通尺（距离）与拖动尺（移动成本）分开，因此 `rulerLabels` 增加 `mode: "distance" | "movement"`（默认 `distance`，`ruler-labels.ts`）：

- `distance`：只用网格 `measurePath` 与规则的 `MeasurementPolicy` / 场景对角线规则，返回几何距离。
- `movement`：有区域且有 `policy.movementCost` 时，用共享 `regionMovementCost` 对每段按困难地形倍率折算移动成本。没有区域或规则不提供 `movementCost`（如 CoC 7e）时与几何距离相同。
- 档位始终按 `measured.total`（几何实际距离）交给 `policy.rangeBand`，不因困难地形把相邻目标算成更远档（`ruler-labels.ts`）。总距离文本使用折算后的 `result.total`。拖动尺只有一段，所以不重复画分段标签。
- 区域里的困难地形倍率取覆盖该采样点的区域最大值，多个地形区域不叠乘。地形区域数据来自当前本机场景 `store.getDocs("regions")`，与现有普通标尺共用 `createMeasureContext`。若玩家客户端拿不到隐藏区域，显示成本只作本机提示，服务端移动与区域触发仍按真实文档裁决。
- 服务端目前只在提交后按中心直线段处理区域 `enter/exit` 和规则动作，不按 `movementCost` 拒绝或扣减移动。因此拖动尺的成本展示不改变服务器判定。

### 3.4 验证

- 新增/更新的测试覆盖：方格吸附、Shift 取消吸附、六角邻格中心、无网格精确坐标、群拖只显示主棋子、零距离隐藏、松手/取消/Escape/切工具/销毁清除、玩家混合选择从不可移棋子起拖不误拖、观察者与隐藏棋子不产生尺、规则几何距离与困难地形移动成本对比、区域档位仍按实际几何距离、渲染器绘制列表只在本地加入拖动尺且不改远程临时尺。标签纯计算覆盖正常缩放/放大、顶部翻到下方、底部留上方、巨大棋子和左右边界夹取。
-- 实际运行：`cd apps/client && bun test --preload ./tests/setup.ts --isolate tests/map-select-tool.test.ts tests/map-measure-ruler.test.ts` 通过 108 个测试、353 次 expect。`bun run typecheck` 通过。
- 浏览器复查时，1080 × 720 的方格地图上拖动主棋子两格对角线，标签为 2.8 m，位于头像上方，名牌仍在下方。多人临时通道及隐藏区域的成本差异未进行端到端验证。没有在远端世界实走棋子。当前未接入墙碰撞预览、高度或多路点。

## 4. 与墙体、阻挡和视野的关系

### 4.1 官方模型

- [Walls](https://foundryvtt.com/article/walls/) 页眉 **Updated October 24, 2026 (Version 14.369)**：墙可分别限制移动、光照、声音、感官/视野。移动是二元阻挡，其余限制有 none/normal/limited/proximity/reverse-proximity 等级。Terrain Wall 不挡近处视线、挡第二道之后的视线并挡移动。Invisible 只挡移动。Ethereal 允许移动但挡视野和声音。门打开时所有限制临时为 none。窗按距离削弱视野声音。Proximity 可按距离衰减。
- [Scene Regions](https://foundryvtt.com/article/scene-regions/)（Version 14.369）说明模板模式的 Region 默认会贴合阻挡移动的墙形状，但区域边界本身与墙是两套数据：墙负责阻挡，区域负责范围与行为。
- V13 [Prototype 1](https://foundryvtt.com/releases/13.332) 说 Token Ruler 会显示已知会打断移动的墙并支持寻路 API。[Prototype 2](https://foundryvtt.com/releases/13.333) 说被墙阻挡的路线以虚线表示。这里只证明设计意图和入口，未在 V14 实例验证具体绘制。

### 4.2 CoGM 对应路径与差异

- CoGM 的墙数据同时驱动移动碰撞与视野/光照：共享几何 `testMovement` 检查从起点中心到终点中心的线段、跳过 `move="none"` 和打开的门、按单向墙方向判定（`packages/shared/src/map/geometry/movement.ts`）。视野 `clipEdge` 用同一墙数据按 `sight/light/sound` 限制裁剪（`visibility.ts`）。服务端只对非 GM 的棋子位置更新执行墙碰撞检查（`scene-doc-service.ts`），GM 不受该服务端检查阻止。打开的门不参与碰撞。
- 区域触发在棋子提交移动后，用前后中心与所在楼层区域做直线段进出判定，再按顺序执行规则动作或楼层/传送行为（`scene-doc-handlers.ts`、`region-triggers.ts`）。这与 FVTT 的多路点计划移动不同：CoGM 客户端拖动尺也只按最终中心直线显示，不验证路径是否被墙挡住。
- CoGM 的玩家模板仍是独立 `templates` 文档集合，权限由 `template-permissions.ts` 与共享权限矩阵控制（玩家可建、改删自己的模板），覆盖判定委托给规则 `MeasurementPolicy.templateCoverage`。区域是 GM 配置的 `regions`，有 `difficultTerrain` 等行为。二者不合并。
- 视野与隐藏：玩家收不到隐藏棋子/隐藏区域的远端投影路径，`SelectTool.tokens()` 对非 GM 过滤 `hidden`、concealed、视野外棋子。当前拖动尺只在本机内存和 `controls` 图层显示，不发临时消息，避免把隐藏对象路径带给其他人。墙阻挡视野不等于阻挡拖动尺绘制本身。拖动尺是操作反馈，不代表服务端一定接受落点。

## 5. 差异与后续可评估项

| 主题 | FVTT V14 官方/实例 | CoGM 当前 |
| --- | --- | --- |
| 普通尺 vs 拖动尺 | 普通尺量距离，拖动尺量移动成本。困难地形可产生不同结果 | 当前实现区分 `distance` 与 `movement`。普通尺不再套地形成本，拖动尺套用区域 `movementCost` |
| 地形来源 | Region 的 Modify Movement Cost 行为，可按移动类型 | Region 的 `difficultTerrain` 倍率 + 规则 `movementCost`，取覆盖区域最大倍率，仅本机展示 |
| 模板 | V14 并入 Region，模板模式默认贴合阻挡墙 | 独立 `templates` 文档，玩家权限与溯洄恢复独立 |
| 路线与墙 | 多路点、高度、墙阻挡虚线、寻路 API | 只显示原中心到落点中心直线。不预览墙、不处理高度、不启用折线 |
| 广播 | 13.333 起拖动测量会广播给其他用户，ALT 可隐藏 | 当前不广播拖动尺。仅本地 `controls` 层，原有标尺广播不变 |
| 吸附/网格 | 支持方格/六角/无网格与 SHIFT 禁吸附 | 复用 `snapTokenTopLeft` / `grid.snap` / `measurePath`，测试覆盖四种网格类型 |
| 权限与隐藏 | 只能操作有控制权的 token | 选择/拖动仍受同源权限矩阵客户端门控 + 服务端裁决。混合选择从不可移棋子起拖已修复 |

后续若要接近 FVTT 的路线能力，必须先明确服务端路径校验、多段移动提交、区域沿途触发和墙阻挡提示的协议与权限边界，不能只在前端加折线绘制。当前实现保持直线、单段、本地展示。

## 来源

- Foundry 官方文章（访问日期 2026-12-17）：
  - [Measurement and Templates](https://foundryvtt.com/article/measurement/)（无版本页眉。正文含 V12/V13 说明）
  - [Scene Regions](https://foundryvtt.com/article/scene-regions/)（Updated October 18, 2026, Version 14.369）
  - [Walls](https://foundryvtt.com/article/walls/)（Updated October 24, 2026, Version 14.369）
  - [Tokens](https://foundryvtt.com/article/tokens/)（无版本页眉。部分控制说明过期）
  - [Game Controls](https://foundryvtt.com/article/controls/)（Updated October 20, 2025, Version 13.350）
  - [Year in Review: Sixth Anniversary Edition](https://foundryvtt.com/article/year-in-review-2026/)
- Foundry 发布说明：
  - [13.332](https://foundryvtt.com/releases/13.332)、[13.333](https://foundryvtt.com/releases/13.333)、[13.341](https://foundryvtt.com/releases/13.341)、[14.359](https://foundryvtt.com/releases/14.359)
- 实例侧：[实例实录](README.md)（FVTT 14 Build 371 实测记录）、隔离会话采集的 GM / 玩家工具清单与界面提示文本
- CoGM 代码：`apps/client/src/features/map/tokens/select-tool.ts`、`token-drag.ts`、`token-snap.ts`、`token-permissions.ts`。`apps/client/src/features/map/measure/ruler-renderer.ts`、`ruler-labels.ts`、`drag-ruler.ts`、`measure-context.ts`。`packages/shared/src/map/grid/base.ts`、`regions.ts`。`packages/shared/src/map/geometry/movement.ts`、`visibility.ts`。`apps/server/src/modules/maps/application/scene-doc-service.ts`、`scene-doc-handlers.ts`、`region-triggers.ts`
