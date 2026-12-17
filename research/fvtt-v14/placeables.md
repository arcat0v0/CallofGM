# FVTT 14 Placeables 调研与 CoGM GM 对象查找实现

本文保留首轮只读调研结果。更新见[第二轮接入与验收](integration.md)和[第三轮三端实战与复原](live-playtest.md)。

日期：2026-12-17。实例基准：Foundry VTT 14 Build 371，CoC7 世界（隔离会话只读实测）。本文只保留可复查结论，不记录服务器地址、账号、剧本、截图或素材。

## 证据分类

- **实例实测**：在 GM / 玩家两个隔离 Chromium 会话中的观察，见 [实例实录](README.md) 及 GM 与玩家工具清单。
- **实例提示**：同一实例的悬停说明、当前键位与可见控件。提示证明入口与设计意图，不等同于执行完整操作。
- **官方**：Foundry 官网公开文章。每项附可核实 URL 与页面标注的更新日期 / 版本。页面未标注更新日期时如实记为“未标注”。
- **推断**：由上述材料结合 CoGM 架构得出的判断，不冒充实测。
- **项目差异 / 本项目实现**：CoGM 当前数据模型、权限与本次改动。需要验收后才算线上行为。

官方资料核对时间 2026-12-17，均只取摘要与结论，不抄录素材和长段原文。

## 官方资料与版本

| 主题 | URL | 页面版本 / 更新 | 可核实要点 |
|---|---|---|---|
| V14 年度回顾 | https://foundryvtt.com/article/year-in-review-2026/ | 未标注更新日期。提到 14.359 / 14.362 等版本 | V14 引入 Scene Levels。Measured Templates 并入 Scene Regions。新增 Placeables Sidebar 统一查看场景内对象。除 Tokens 外各 Canvas Layer 提供 Palette 批量编辑 |
| 术语表 | https://foundryvtt.com/article/glossary/ | Updated 2026-08-20，Version 14.367 | Placeables / Placeables Palette / Scene Controls / HUD / Sidebar 定义。Placeables sidebar tab 管理画布内容 |
| 场景 | https://foundryvtt.com/article/scenes/ | 未标注更新日期 | 全团 active scene 与个人 viewed scene 不同。场景目录新建、文件夹、搜索、排序、右键菜单（View Scene / Activate / Configure / Preload / Toggle Navigation 等）。缩放场景时尝试重排画布对象 |
| 贴图 | https://foundryvtt.com/article/tiles/ | Updated 2026-09-22，Version 14.368 | Select 可点选 / 框选多个。Placeables sidebar 按 Placeable 类型分页并与 Scene Controls 图层同步。可按名称、viewed、level 及高级过滤。右键锁定 / 解锁。Palette 可批量编辑与 Clone。玩家无 Tiles 图层 |
| 区域 | https://foundryvtt.com/article/scene-regions/ | Updated 2026-10-18，Version 14.369 | 一个 Region 可含多个 Shape 与 Hole。Behaviors 提供困难地形、传送、切场景、触发等。V14 模板即 Scene Region。Measured Template Mode 默认供玩家及部分 GM 使用，会隐藏椭圆 / 多边形 / 挖洞 / Palette 等控件。Region Palette 对新建默认值或选中项批量改值。Clear 只清当前楼层未锁定区域 |
| 墙 | https://foundryvtt.com/article/walls/ | Updated 2026-10-24，Version 14.369 | 玩家不能创建、查看、编辑或删除墙。Placeables sidebar 的 Walls 页与图层选择同步，可按 viewed、level、category 过滤，并把墙归类为最接近类别（含 Blank Wall）。Shift 多选配合 Palette 批量编辑。Palette 覆盖核心墙字段。双击画布或目录条目打开配置 |
| 光照 | https://foundryvtt.com/article/lighting/ | 未标注更新日期 | Lighting Layer 画光源 / 黑暗源、转白天 / 转黑夜（同步所有用户）、重置探索、清空灯光。光源可右键开关、拖动吸附（Shift 关闭）。黑暗源会阻挡光与视野 |
| 环境音 | https://foundryvtt.com/article/ambient-sound/ | 未标注更新日期 | Sounds Layer 画声源并以拖动定半径。Preview Sound 切换后光标模拟角色听音，切层仍保留。Clear Sounds 清空。Radius 为距离单位。可设 darkness 激活范围与墙约束 |
| 地图笔记 | https://foundryvtt.com/article/map-notes/ | 未标注更新日期 | Journal Notes Layer 的选择 / 创建 / 显示切换 / 清空。Toggle Notes Display 是每用户设置。与 Journal Entry / Page 权限联动的可见性、Global Visibility。右键日记可 Jump to Pin |
| 日记 | https://foundryvtt.com/article/journal/ | Updated 2026-12-03，Version 14.371 | Journal Notes 是放在 Scene 里的画布对象，可链接 Entry / Page / Subheader，双击打开对应页 |
| 绘图 | https://foundryvtt.com/article/drawings/ | 未标注更新日期 | 绘制矩形、圆、多边形、自由线、文字。Configure Drawings 保存每用户默认外观。Clear Drawings 只清当前用户有所有权的绘图。右键快速切换可见性或前后次序 |
| 棋子 | https://foundryvtt.com/article/tokens/ | 未标注更新日期 | Token Controls：选择、指定目标、测量距离。只能操纵自己有控制权的 Token。选择工具下可多选但仅可操纵有权限者 |
| 快捷键 | https://foundryvtt.com/article/controls/ | Updated 2025-10-20，Version 13.350 | 官方页面仍标注 13.350，早于 V14 实例。实例中的具体绑定以 实例悬停提示 与 README 为准 |

版本差异：实例为 14 Build 371，而官方文章版本落在 14.367–14.369。`controls` 页面停留在 13.350。官方 `scenes` 页面仍按 Basic / Grid / Lighting / Ambience 四组描述场景配置，实例实际出现单独的楼层页（见 README），说明旧文章与 V14 界面存在出入。任何依赖版本的快捷键、面板与配置项都以实例提示和实测为准，并标明官方版本。

## 场景与视角

- **实测**：场景目录提供新建、文件夹、名称搜索、排序、全部折叠。缩略图右键把本机查看（View Scene）、激活全团（Activate）、编辑、预加载、导航显示、生成缩略图、导入导出、删除、复制分开。本次只打开编辑页，关闭后原活动场景不变。
- **官方**：`scenes` 与 `glossary` 明确全团活动场景与个人查看场景分开。Placeables sidebar 是右侧栏里管理画布内容的独立页签。
- **推断**：对象查找属于“本机观察辅助”，不应触发全团场景切换。CoGM 本次实现只在当前地图场景与当前楼层定位视角，不调用场景激活或文件夹逻辑。
- **项目差异**：CoGM 把“查看场景信息 / 本机查看地图数据”和“切换全团”拆开，模组编辑器与团内地图共用同一 `MapSession`。FVTT 的场景目录负责场景级操作。CoGM 的对象查找在主工具栏提供独立入口，不复制场景目录的右键管理。

## 楼层与当前视野

- **实测**：V14 场景配置包含楼层列表与初始视角。场景内文档带可选 `levelId`，空值表示地面。工具栏可为 GM 切换当前楼层。
- **官方**：`year-in-review-2026` 将 Scene Levels 作为 V14 核心特性。Tokens 可通过 Change Level region behavior 跨层。Regions 可定义 Surface 参与遮挡。`scene-regions` 的 Clear 明确只清当前楼层未锁定区域。Tiles / Walls 的 Placeables sidebar 均提供 level 过滤。
- **实例提示**：墙提示包含 `Select Chained Segments`、`Move Without Snapping` 等手势。各层工具的操作提示随所选工具变化。提示不等于跨层结算实测。
- **项目实现**：CoGM `MapConfig.levels` 存有序楼层。`LevelSceneDocStore` 把文档投影为当前楼层，切换楼层发 `reset`（`levelChanged: true`）。本次 `collectPlaceables` 再次用 `levelOfDoc(config, doc) === currentLevel` 显式过滤，并在点击定位时重新核对文档仍在当前楼层。楼层变化由 `useCollectionVersion` 订阅 `reset` / `config` 重算列表。
- **项目差异**：FVTT 对象目录可见层面提供 `viewed` / `level` 等过滤。本次按需求固定“当前楼层 + 对象种类 + 名称筛选”，不提供跨层列表，也不把“仅当前视野”作为过滤条件（GM 可全图定位）。
- **推断**：如果将来加入“仅当前视野 / 跨层浏览”，应作为独立过滤选项，并继续保证不改变文档与全团视角。

## 对象目录（Placeables sidebar）

- **实测**：对象目录按种类查找已放置对象，有名称、仅当前视野、楼层与高级过滤，右键可清空高级过滤。GM 看到八类，玩家只有棋子、区域、笔记（README 表格）。对象目录与“从人物库放置新棋子”是两条不同路径。
- **官方**：`glossary` 定义 Placeables 为可放进画布的任意对象，Placeables sidebar 是统一的场景内容页签。`tiles` 与 `walls` 说明该页签按 Placeable 类型分页并与 Scene Controls 的当前图层同步。`tiles` 列出名称、viewed、level、elevation / occlusion 等高级过滤。`walls` 额外提供 category 过滤与 Blank Wall 归类。`ambient-sound` 说明声源按距离单位定义半径。`map-notes` 说明笔记与 Journal Entry / Page 权限联动。
- **实例提示**：探测器/墙体/区域等提示包含 Shift 多选、双击编辑、右键 HUD、Delete、修饰键旋转 / 不吸附等。属于当前工具绑定说明，未实际增删世界文档。
- **项目实现**：GM 工具清单 的八个工具组对应普通墙（walls）、光源（lighting）、环境音（sounds）、区域（regions）、贴图（tiles）、绘图（drawings）、笔记（notes）、棋子（tokens）。CoGM 另保留独立测量模板集合 `templates`，因此查找目录列出九类：`tokens`、`tiles`、`notes`、`lights`、`walls`、`ambientSounds`、`regions`、`drawings`、`templates`。`fogReveals` 属于迷雾笔划而非可定位对象，未列入。
- **项目差异**：
  - FVTT 单对象类型可点选、多选并配合 Palette 批量编辑，右键配置 / 锁定 / 清空。CoGM 本次查找只做只读枚举与“点按本机定位”，不改文档、不选中、不打开配置、不发 ping、不切层、不切全团。
  - FVTT 玩家可在获准范围内访问部分目录页（棋子、区域、笔记）。CoGM 本次按要求只对 GM 开放，玩家 / OB 不渲染入口，也不调用 `getDocs` 枚举。
  - FVTT v14 已把测量模板并入 Scene Region。CoGM 仍保留独立 `templates` 集合（权限、历史回溯与服务端结算路径不同，见 `docs/architecture.md`），所以界面并列展示两类而不合并数据。
  - FVTT 声音、贴图可按素材路径 / 名称识别。CoGM `AssetId` 可能是 UUID 或长十六进制。本次对纯 UUID / 长十六进制素材名不显示为唯一标题，回退为“未命名贴图 / 未命名环境音”，再由坐标与类型区分。
  - FVTT 右键清空、锁定与批量编辑属于世界/文档变更。CoGM 本次全部排除。若未来要做批量编辑，必须走现有 `scene-doc:*` 命令、`packages/shared/src/map/permissions.ts` 与服务端权威校验，且不能靠本机选择替代权限判定。

## 图层与 Scene Controls

- **实测**：GM 工具分两列，第一列选对象类型，第二列只列当前类型操作。选中项不透明深色，普通项半透明，独立开关不同底色，按钮以 `aria-pressed` 暴露状态。悬停提示给出动作、手势与修饰键。三种状态并存：当前手势互斥（select 或某个绘制工具）、独立开关（切换笔记显示、试听、模板模式、Palette）和一次性操作（清空、关门、重置探索、转昼夜）。
- **GM 工具证据**（字段为 `[id, 标签, pressed, toggle]`）：
  - 棋子：select（pressed）、target、ruler、unconstrainedMovement（toggle）。
  - 贴图：select、tile、browse、togglePalette（toggle）。该组没有 clear 项。
  - 绘图：select、rect、ellipse、polygon、freehand、text、togglePalette（toggle）、clear。
  - 墙：select、wall、solid、terrain、invisible、ethereal、doors、secret、window、togglePalette（toggle）、closeDoors、clear。
  - 光照：select、light、day、night、reset、togglePalette（toggle）、clear。
  - 环境音：select、sound、preview（toggle）、togglePalette（toggle）、clear。
  - 区域：select、templateMode（toggle）、rectangle、circle、ellipse、cone、ring、line、emanation、polygon、hole（toggle）、togglePalette（toggle）、clear。
  - 笔记：select、journal、toggle（pressed 且 toggle）、togglePalette（toggle）、clear。
- **玩家工具证据**：
  - 棋子：select、target、ruler。无 unconstrainedMovement。
  - 区域：select、templateMode（pressed 且 toggle，默认开）、rectangle、circle、cone、ring、line、emanation、clear。缺 ellipse、polygon、hole、togglePalette。
  - 笔记：select、toggle（pressed 且 toggle）、togglePalette、clear。缺创建笔记 journal。
  - 玩家侧没有贴图、绘图、墙、光照、环境音组。未验证玩家 Clear Regions / Clear Notes 的实际删除范围。
- **官方**：`glossary` 说明 Placeables Palette 对除 Tokens 外的大多数类型可用。`scene-regions` 说明 Measured Template Mode 默认给玩家开启并会自动隐藏椭圆、多边形、挖洞与 Palette。`map-notes` 说明 Toggle Notes Display 是每用户偏好。`ambient-sound` 说明 Preview Sound 是持续切换且切层保留。`lighting` 说明转昼夜会同步所有连接用户，Reset Fog 同步重置探索，Clear 删除当前场景该类型全部对象。
- **项目实现**：CoGM 图层栈固定为 `background → grid → tilesBelow → drawings → templates → tokens → tilesOverhead → lighting → weather → vision → fog → notes → controls`。图层面板只提供本机显示开关（网格、贴图、绘图、测量模板、token、笔记、迷雾），迷雾仅 GM。开关只调用 `engine.setLayerVisible`，不写文档、不影响他人。对象查找对每类映射到控制图层：tokens → `tokens`。tiles → `tilesBelow` + `tilesOverhead`。notes → `notes`。lights → `lighting`。drawings → `drawings`。templates → `templates`。walls / ambientSounds / regions → `controls`。任一相关图层在本机隐藏时，该种类不出现在列表中，定位前再次读取引擎隐藏层，且绝不调用 `setLayerVisible(true)` 去“绕过”隐藏。
- **项目差异**：
  - FVTT 每种 Placeable 有独立 Scene Controls 和图层，玩家拥有不同子集。CoGM 把墙、区域、环境音等并入 `controls` 与若干专用渲染层，玩家工具由权限矩阵决定。
  - CoGM 的图层开关没有墙体 / 光源 / 环境音 / 区域独立开关。本次仍把它们映射到实际承载图层，以免未来增加开关时漏判。
  - FVTT 的切换按钮混合互斥手势、独立开关和一次性动作。CoGM 工具栏用模式切换 + 图层面板开关 + 各自工具，不把清空 / 关门等危险动作放进对象查找。
- **推断**：定位本机对象时若隐藏了对应图层，正确行为是“不列出 / 不定位”，而不是临时显示图层，否则会违背图层开关“只改本机显示”的约定并造成对象突然出现。

## 调色板（Palette）

- **实例实测**：GM 的贴图、绘图、墙、光照、环境音、区域、笔记都有 Palette 入口，均为 `toggle` 开关。玩家只有笔记与区域的 Palette（区域在模板模式下隐藏）。Palette 按钮当前 `pressed=false`，表示未开启。
- **官方**：
  - `year-in-review-2026` 说明各 Canvas Layer（Tokens 除外）提供 Palette tool 加速批量编辑。
  - `tiles`：绘制 / 放置时 Palette 控制新贴图初始值。选择既有贴图时变成批量编辑，改字段后 Apply 应用到全部选中。Clone 把选中项属性写入 Palette 供新对象复用。
  - `scene-regions`：有绘制工具且未控制既有区域时控制新区域初始值。选择工具下可对多个选中区域批量改值，Apply 应用、Clone 复制属性、Reset 清除待应用改动。Measurement Template Mode 默认值和隐藏控件也由该模式调整。
  - `walls`：Palette 覆盖所有核心墙字段，适合一次编辑多面墙。
  - `drawings`：Configure Drawings 保存每用户默认外观。实例实测将默认配置与 Palette 并列。
- **实例提示**：绘制 / 选择提示列出 Click + Drag、Shift 追加、Alt 比例、Ctrl+Scroll / Shift+Scroll 旋转、右键 HUD、双击编辑、Delete、Shift+拖动取消吸附等。说明 Palette 与多选手势配合使用。
- **项目实现**：CoGM 现有各工具面板（绘图、贴图、笔记、编辑、区域）按工具设置默认值或修改当前/选中对象，没有统一的 Palette 窗口，也没有批量 Apply/Clone。本次对象查找不提供批量编辑。列表每页最多渲染 60 条并提供“显示更多（还剩 N 个）”，避免大量对象时一次堆出全部按钮。搜索与种类过滤在内存完成。对象基础几何与可辨识标题只随文档版本 / 楼层 / 隐藏层变化重算，搜索输入不再重新遍历几何。
- **项目差异 / 后续**：如果未来在 CoGM 引入批量编辑，需要先定义选中语义（是否只本机、是否跨用户同步、是否影响本机 HUD 与拖动），并为墙 / 区域等结构化字段提供规则无关的批量命令。不能把 FVTT 的 Palette 行为直接套用到 CoGM 的规则系统与服务端权威路径。

## 批量编辑与选择

- **官方**：`tiles`、`walls`、`scene-regions` 都说明目录条目可点选、Shift 多选，再配合 Palette 批量编辑。`scene-regions` 的 Select 对区域按整体控制（多 Shape 一起移动），单 Shape 可单独调整。`year-in-review-2026` 把统一 Placeables 目录的“快速查找既有对象以复制或编辑”与 Palette 批量编辑并列。
- **实例提示**：选择类工具提示包含 Shift 多选、框选、Alt 选链、Shift 或 Ctrl+滚轮旋转、右键 HUD、双击编辑、Delete 删除、方括号调整层序等。墙链支持修饰键连画与链段选择。未在该世界实际执行删除、清空或批量改值。
- **项目现状**：CoGM 数据层支持批量文档命令（单次最多 200 条，见 `packages/shared/src/map/docs.ts` 的 `MAX_SCENE_DOCS_PER_COMMAND`），权限在 `packages/shared/src/map/permissions.ts` 与 `apps/client/src/features/map/store/scene-doc-store.ts` 共享。本次查找入口刻意不触碰这些写路径，只调用 `engine.focusOn` 与画布聚焦。
- **混合选择拖动**　从不可移动的棋子起拖会误移同组己方棋子的成因、修复和回归步骤见[移动尺与权限](movement.md)。

## CoGM 对象目录

- **几何对象与定位点**：棋子用 `tokenCenter`（格尺寸换算像素中心）。贴图用包围盒中心。笔记 / 光源 / 环境音 / 模板用文档坐标。墙用两端点中点。区域用所有合法 Shape 包围盒并集中心。绘图复用 `drawingBounds` 后取包围盒中心。无可靠几何（NaN、零尺寸、非法点列、空区域形状）直接跳过。
- **标题与详情**：棋子用名称。笔记用标签或正文首行。贴图 / 环境音用素材文件基名，不显示纯 UUID 或长十六进制素材 ID，回退为“未命名贴图 / 未命名环境音”。门 / 密门附开关锁状态。光源区分光源 / 黑暗源并显示亮暗半径。模板 / 绘图显示形状或文字。区域按首个 Behavior 显示困难地形 / 传送 / 换层 / 切场景等。详情附场景坐标。
- **列表与权限**：仅 `store.permissions.isGm` 时渲染。玩家 / OB 不渲染入口、不枚举文档。隐藏文档保留并显示“隐藏”徽标。本机隐藏对应图层时该种类不出现。名称筛选大小写不敏感并去首尾空白。种类选择提供全部 + 九类。空楼层显示空状态，过滤无结果显示无匹配。列表 `min-h-24`、`max-h-[min(16rem,45dvh)]`、`overflow-y-auto`，每页 60 条并加载更多。
- **定位**　点按后重新读取权限、图层、楼层和对象几何。按面板占据的宽度或高度平移镜头，在场景边界限制下重新计算落点。若面板仍然遮挡，或使用底部抽屉，关闭目录，把焦点交还画布。桌面无遮挡时保留列表，可以连续定位或按 Esc 退出。定位圈随视口移动，在 1.8 秒后清除，尊重减少动态效果偏好。
- **入口**　团内和模组编辑器的主持人从桌面「地图对象」进入，手机从「更多工具」进入。选择种类后可以继续按名称搜索。玩家、旁观者和向导预览没有入口。
- **边界**　当前场景的本层对象目录不提供跨层浏览、只看当前视野、高级条件、批量修改或跨场景预览。其他用户不会收到定位事件。
- **实现和测试**　见 [placeable-search.ts](../../apps/client/src/features/map/toolbar/placeable-search.ts)、[placeable-panel.tsx](../../apps/client/src/features/map/toolbar/placeable-panel.tsx)、[几何与筛选测试](../../apps/client/tests/map-placeable-search.test.ts)和[目录交互测试](../../apps/client/tests/map-placeable-panel.test.tsx)。
