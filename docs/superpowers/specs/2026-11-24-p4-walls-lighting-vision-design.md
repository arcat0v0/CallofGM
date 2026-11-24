# P4 墙体、光照、视野、探索迷雾、区域与环境音设计（2026-11-24）

上位约束：`2026-11-24-vtt-rules-roadmap-design.md`（Q19 第 4–7、10、14 项，Q20 可见性分级，Q24 移动端画质分档）。行为以 FVTT v12/v13 为参照。

## 新增场景文档集合

| 集合 | 关键字段 |
|---|---|
| `walls` | c: [x1,y1,x2,y2]；move（none/normal）、sight/light/sound（none/limited/normal/proximity）、direction（both/left/right）、door（none/door/secret）、ds（closed/open/locked）、threshold（proximity 距离） |
| `lights` | x, y, rotation, angle, bright, dim（单位为场景距离）, color, alpha, luminosity（负值为黑暗源）, animation（type/speed/intensity）, darkness 区间（只在场景昏暗度区间内生效）, walls（是否受墙阻挡）, hidden |
| `regions` | shapes（rect/ellipse/polygon）, elevation 区间, behaviors：`difficultTerrain`（倍率）、`trigger`（进入/离开/回合开始/回合结束 → 规则动作或伤害/状态/传送/切换场景/显示笔记）、`suppressWeather`（P7） |
| `ambientSounds` | x, y, radius, assetId, volume, easing, walls（受墙遮挡）, darkness 区间, hidden |

`MapConfig` 新增：`tokenVision`、`fogExploration`、`globalLight`（开关与阈值）、`darkness`（0–1，昼夜）、`fogColors`。

## 几何与计算（`packages/shared/src/map/geometry/`）

- 视线/光照多边形：clockwise-sweep 射线扫描（与 FVTT `ClockwiseSweepPolygon` 同算法），输入墙体集合与类型（sight/light/sound，limited 墙允许透过一层），输出可见多边形；带包围盒四叉树索引。
- 碰撞：`testMovement(from, to, walls)` 用于移动校验（move 类型墙、关闭/上锁的门阻挡）。
- 共享给服务端（移动校验、区域触发判定、声音遮挡可选）与客户端（渲染）。

## 权威与可见性

- 服务端：玩家移动 token 时校验墙体碰撞，失败回绝；GM 不校验。玩家可开关未上锁的门（`door:toggle`），秘密门对玩家不可见（服务端过滤）。区域触发由服务端在 token 提交移动后判定并执行（规则动作通过 RuleSystem）。
- 客户端：视线与光照可见性在客户端计算（Q20）；对玩家下发的 token 仍包含视线外的非隐藏 token，由客户端遮挡。
- 探索迷雾：每个玩家（按用户）每个场景实例一份探索位图，客户端累积后节流上传（压缩 PNG/RLE，≤ 每 10 秒一次），服务端存储；GM 可重置；不随历史回滚。

## 视野与感知

- token 新增 `sight`（enabled、range、angle、visionMode、brightness/saturation/contrast）与 `detectionModes`（列表：`{ id, range, enabled }`）。
- 规则提供感知类型：`packages/shared/src/rules/{ruleId}/senses.ts` 导出 visionMode 与 detectionMode 定义（如 dnd 的 darkvision、blindsight、tremorsense、truesight；daggerheart 按 SRD 能力；coc7e 仅基础视觉）。通用层只执行定义：范围、是否需要光照、是否穿透墙、是否看到隐形、渲染滤镜（黑暗视觉灰阶）。
- 玩家视角：拥有的 token 的视野并集；未选择 token 时显示全部拥有 token 的并集。GM 可切换为任意 token 视角或「全知」。

## 渲染（MapEngine 扩展）

- 光照层：每个光源一张受墙裁剪的多边形纹理，bright/dim 渐变，颜色混合，动画着色器（torch、pulse、chroma、wave、fog、sunburst 等常用 8 种）；黑暗源与场景 darkness 合成。
- 视野层：可见多边形 ∪ 光照区域 → 遮罩；探索迷雾层以较暗色显示已探索未可见区域。
- 屋顶：overhead roof 改为按视野判断淡出。
- 画质分档：高（全分辨率光照纹理 + 动画）、中（半分辨率、简化动画）、低（无动画、四分之一分辨率、静态软阴影）；移动端默认中，可调。

## 编辑工具

- 墙体工具：连续绘制、吸附网格顶点与已有墙端点、类型快捷切换、门/秘密门、批量改类型；移动端：点按端点、底部抽屉选类型。
- 光源、区域、环境音工具：放置、半径拖拽、属性面板；区域多边形绘制；行为编辑器（规则动作从 `RuleComponent.regionActions` 获取）。
- 门控件：门在地图上显示图标，玩家点按开关。

## 环境音

- 客户端按听者位置（拥有 token 或 GM 视角中心）计算距离衰减；`walls` 开启时用 sound 类型墙求遮挡多边形；与现有 BGM/SE 音频系统共用 GM 音量控制与混音。

## 非目标

- 天气粒子、多楼层（P7）。
- 地形高度视线（elevation 只做区域与 token 高度显示，不参与视线）。

## 验证

- 几何单测：扫描算法对照测试用例（墙交叉、共线、门开关、limited 墙、proximity 墙）；碰撞；区域进入判定。
- 服务端：穿墙拒绝、秘密门过滤、区域触发执行与历史记录。
- 性能：100 墙段 + 20 光源 + 30 视野 token，桌面 60fps、中端手机中档 ≥ 30fps；截图巡检。
