# P2 战斗地图核心设计（2026-11-24）

上位约束：`2026-11-24-vtt-rules-roadmap-design.md`「地图」。本期交付：场景类型、全部网格、图片/视频底图、token、标尺、测量模板、绘图、贴图（含屋顶淡出）、地图笔记、ping 与光标、手动迷雾、素材链路，桌面与移动端同步。墙体/门/光照/视野/探索迷雾/区域/环境音区为 P4。

## 1. 数据模型

### 场景

- `scenes` 增加 `kind`（`stage` | `map`，默认 stage）与 `map_json`（地图配置，见下）。模组内的地图场景即「地图模板」。
- 新表 `session_scenes`：团内场景实例。GM 首次切到某模组地图场景时按模板复制（copy-on-first-use）；团内新建的地图只有实例（`module_scene_id` 为空）。团内修改不回写模组。舞台场景不复制，仍直接引用模组场景。
- `MapConfig`（`packages/shared/src/map/config.ts`）：
  - `grid`: `{ type: "square" | "hex-rows-odd" | "hex-rows-even" | "hex-cols-odd" | "hex-cols-even" | "gridless"; size: px; distance: number; units: string; color; alpha; offsetX; offsetY }`
  - `background`: `{ assetId; kind: "image" | "video"; width; height; tint? }`，`foreground?` 同结构
  - `padding`（0–0.5，画布四周留白比例）、`initialView?: { x; y; scale }`、`backgroundColor`
  - `measurement`: 规则可读的覆盖项（如对角线规则选择），默认取规则推荐值
  - `tokenVision`、`fogExploration`、`globalLight` 等 P4 字段预留为可选

### 场景文档集合

每个场景实例（或模组模板）下的文档集合，每类一张表：`id`、`scene_ref`（`session_scene_id` 或 `module_scene_id`，二选一）、`data_json`、`sort`、`hidden`、`created_by`、时间戳。本期集合：

| 集合 | 关键字段 |
|---|---|
| `tokens` | x, y, width/height（格数）, rotation, elevation, img, name, displayName（FVTT 六档）, disposition, characterId, linked, ownerUserIds, bars（规则状态字段键）, statusIds, locked, hidden, light/vision 预留 |
| `tiles` | x, y, w, h, rotation, img, z, layer（`below` \| `overhead`）, roof, occlusionAlpha, hidden |
| `drawings` | type（freehand/rect/ellipse/polygon/text）, points, stroke, fill, text, author, hidden |
| `templates` | shape（circle/cone/ray/rect）, x, y, distance, angle, direction, width, color, author, originTokenId? |
| `notes` | x, y, icon, label, handoutId?, hidden |
| `fogReveals` | 手动迷雾操作序列：`{ mode: reveal \| hide; polygon }` |

- 模板文档（模组）与实例文档同 schema；复制时整体克隆并换 id。
- **Token 与角色**：PC token `linked = true`，指向 `session_characters`，地图上改血即改角色。怪物/NPC token 默认不关联：放置时为每只创建一个 `session_characters`（kind npc，标记 `tokenInstance`，来源为模组 NPC 或内容包条目），复用全部规则状态机制；删除 token 时一并删除。角色卡新增 `prototypeToken`（img、尺寸、displayName、disposition、bars、P4 的 vision/light），放置时作为默认值。

## 2. 协议（服务端权威）

- 命令：`scene-doc:create | update | delete`，payload `{ sceneId, collection, docs }`（批量，最多 200）。每个集合一份 zod schema；服务端按集合与角色校验权限：
  - GM：全部集合全部操作。
  - 玩家：移动/旋转自己拥有的 token（`ownerUserIds` 含自己，PC token 默认为其玩家）；创建/删除自己的 templates；创建/删除自己的 drawings（团设置 `allowPlayerDrawings`，默认开）；不能改 hidden、tiles、notes、fogReveals。
  - 移动校验本期只校验所有权与场景边界；P4 加墙体碰撞。
- 事件：`scene-doc:created | updated | deleted`，按可见性下发：`hidden` 文档与 GM 层内容只发 GM（服务端过滤，玩家端拿不到）；玩家看到的 note 仅限其已获授的 handout。
- `scene:switch` 支持地图场景；切换时下发该实例的全量文档快照（按可见性过滤）。断线补发沿用事件环；快照包含当前场景全部文档。
- 临时通道（`DirectControlMessage`，不分配 eventId、不进日志）：`map:cursor`（可在团设置关闭）、`map:ping`、`map:ruler`（含中途点，他人可见）、`map:drag-preview`（限频 15Hz，松手后由 `scene-doc:update` 提交）。
- 历史与回滚（路线图 Q32）：tokens 位置与状态、templates 随回滚；tiles、drawings、notes、fogReveals、地图配置不回滚。checkpoint 记录各场景实例的 tokens 与 templates；体积超过阈值时改为记录相对上一个 checkpoint 的差量。

## 3. 网格与测量（`packages/shared/src/map/`，纯 TS，两端共用）

- `grid/`：`SquareGrid`、`HexGrid`（四种偏移；内部用 cube 坐标）、`GridlessGrid`，统一接口：`getOffset(point)`、`getCenter(offset)`、`getVertices`、`getNeighbors`、`getDirectPath(a,b)`（格子路径）、`snap(point, mode)`、`measurePath(waypoints, policy)`。
- 测量策略为规则职责：`packages/shared/src/rules/{ruleId}/measurement.ts` 导出 `MeasurementPolicy`：`diagonals`（`equidistant` | `alternating-1-2-1` | `alternating-2-1-2` | `exact` | `approximate` | `rectilinear` | `illegal`，取值与 FVTT v12 对齐）、`defaultUnits`、`defaultDistance`、`rangeBand?(distance)`（匕首之心距离档位）、`templateCoverage`（`center` 默认，即格子中心落在形状内则覆盖）、`movementCost?(segment)`。
  - dnd5r：equidistant（2024 规则每格 5 尺）；dnd5e：equidistant，场景可改为 alternating-1-2-1（DMG 变体）；coc7e：exact，单位米；daggerheart（P3）：定义距离换算 + 档位。
- 通用代码只调用策略接口，不写任何规则判定。

## 4. 渲染与前端

- 依赖：`pixi.js` v8、`pixi-viewport`（平移、缩放、惯性、双指）；更新 `docs/tech-stack.md`，并把 `docs/architecture.md`「场景画面不引入 Canvas/PixiJS」改为「舞台用 DOM，地图模式用 PixiJS」。
- `features/map/engine/`：命令式 `MapEngine` 类，管理图层（自下而上）：background → grid → tiles(below) → drawings → templates → tokens → tiles(overhead/roof) → fog → notes → controls（标尺、ping、光标、选框）。React 只负责 HUD、面板、菜单（shadcn），通过 engine 事件通信。
- `SceneDocStore` 接口两种实现：`SessionSceneDocStore`（WS，团内）与 `ModuleSceneDocStore`（REST，模组编辑器）。同一个地图编辑器组件用于团前准备和团内。
- 大图：`MapConfig.background` 的资源若被切片（见 6），engine 按视口加载瓦片；低画质档优先加载 2048 预览图。
- 视频底图：`HTMLVideoElement` 纹理，静音循环；视频地图音量走现有音频控制。
- 屋顶：overhead + roof 的 tile，当玩家拥有的 token 中心位于其范围内时降到 occlusionAlpha（P4 改为按视野）。
- 手动迷雾：GM 用多边形/矩形/画笔揭开或遮蔽；玩家端用遮罩渲染，GM 端半透明。

### 交互

- 桌面：滚轮缩放、右键/中键拖动平移、左键选择/拖动、框选、Shift 吸附切换、Ctrl 标尺、Alt+点击 ping、Delete 删除、方向键微移、`T` 选中目标。
- 选择工具的实现约定（任务 7）：空白处左键拖动仍是平移（与底图浏览一致），**Shift+左键拖动框选**（追加到已有选择）；触屏没有修饰键，改用「框选」开关，开启后空白处单指拖动即框选。点空白处取消选择；拖动 token 吸附网格（拖动中按住 Shift 临时关闭），整组按队形移动；方向键移动一格（六角取方向最接近的邻格）；`T` 对悬停（无悬停则选中）的 token 切换目标，Shift+T 追加。目标集合仅存在于本机，协议没有「目标」概念，也不经临时通道广播。名牌 / 资源条的「悬停」档位同时包含「选中」，因为触屏没有悬停。
- 移动端（与桌面同等功能）：单指拖动 token / 双指缩放平移；长按 token 弹出环形菜单（目标、状态、血量、旋转、删除、打开人物卡）；长按空地 ping；底部抽屉切换工具模式（选择 / 标尺 / 模板 / 绘图 / 贴图 / 笔记 / 迷雾），用按钮切换代替快捷键；画质分档（自动按设备，可手动调）。
- GM 工具栏（左侧，移动端为底部抽屉）：图层切换、网格设置、放置 token（从团内角色、模组 NPC、内容包条目拖入或点选放置）、贴图、绘图、笔记、迷雾、场景配置。
- Token HUD：血条/资源条（规则 `RuleComponent.tokenBars` 提供可选字段与当前值）、状态图标（规则 `RuleComponent.statusEffects` 提供图标与标签）、名牌、目标标记。
- 测量模板：放置时预览并高亮覆盖格与被覆盖 token，放下后这些 token 自动成为放置者的目标（FVTT 行为）；圆/锥/线/矩形的参数可编辑。
- 回合追踪器与地图联动：参战者带 `tokenId`；当前行动者 token 高亮；点击参战者平移到其 token。

### 舞台与地图共存

- `scene.kind = map` 时团内主区域渲染地图；聊天、掷骰、回合追踪在侧栏（移动端为底部面板）。演绎发言以浮动对话框显示在地图底部（沿用深色孤岛），立绘默认隐藏，可在团设置打开。

## 5. 素材链路

- `MediaPurpose` 新增 `map`、`token`、`tile`。`map` 上限 200MB，允许 png/jpeg/webp/gif/webm/mp4；其余沿用 10MB。
- 引入 `sharp`：上传图片后生成缩略图（512px）、2048px 预览；宽或高超过 4096px 时切成 4096 瓦片，元数据写入 `media_assets.metadata`（瓦片网格与 key）。视频只校验与记录尺寸，超过 4096 给出警告。
- 断点续传不在本期。

## 6. 模组编辑器

- 模组页的场景列表区分舞台/地图；新建地图场景向导：选择底图 → 自动读取尺寸 → 设网格（支持在底图上拖两点对齐网格）→ 预置 NPC token、贴图、笔记、迷雾。

## 非目标

- 墙体、门、光照、视野、探索迷雾、区域、环境音区（P4）；天气、多楼层（P7）。
- 自动化攻击/伤害流（随各规则期实现），本期 token 只承载状态显示与目标选择。

## 验证

- shared 网格与测量单测：四种六角偏移的坐标往返、邻居、路径；各对角线规则距离；模板覆盖（含边界）。
- 服务端：权限矩阵、隐藏文档过滤、copy-on-first-use、回滚 tokens/templates、checkpoint 体积。
- 前端：engine 的纯逻辑单测；手动/截图巡检桌面与手机宽度的全部工具；200 token 场景帧率抽查（桌面 60fps、中端手机 ≥ 30fps 目标）。
